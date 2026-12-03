import os from "node:os";
import path from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

const mocked = vi.hoisted(() => ({
  registerBotHandlersMock: vi.fn(),
  restoreFollowedSessionOnStartMock: vi.fn(),
  transportOpenMock: vi.fn(),
  detectSystemSqliteLinkMock: vi.fn(),
  checkOnionModeMock: vi.fn(),
  loadCustomServersMock: vi.fn(),
  resolveDatabaseKeyMock: vi.fn(),
  nativeLibrariesInstalledMock: vi.fn(),
  cleanupProcessMock: vi.fn(),
  autoRestartStartMock: vi.fn(),
  autoRestartStopMock: vi.fn(),
  healthServerStartMock: vi.fn(),
  healthServerStopMock: vi.fn(),
  notifyOpencodeReadyIfHealthyMock: vi.fn(),
  registerOpenCodeReadyRefreshHandlerMock: vi.fn(),
  loadSettingsMock: vi.fn(),
  flushSettingsMock: vi.fn(),
  scheduledTaskInitializeMock: vi.fn(),
  scheduledTaskShutdownMock: vi.fn(),
  reconcileStoredModelSelectionMock: vi.fn(),
  startModelCatalogWarmupMock: vi.fn(),
  clearServiceStateFileMock: vi.fn(),
  isServiceChildProcessMock: vi.fn(),
  getServiceStateFilePathFromEnvMock: vi.fn(),
  loggerInfoMock: vi.fn(),
  loggerWarnMock: vi.fn(),
  loggerDebugMock: vi.fn(),
  loggerErrorMock: vi.fn(),
  initializeLoggerMock: vi.fn(),
  getLogFilePathMock: vi.fn(),
  flushLoggerMock: vi.fn(),
  flushConnectionNoticesMock: vi.fn(),
  config: {
    health: { port: 3100 },
    opencode: { apiUrl: "http://localhost:4096" },
    docExtractor: { apiUrl: "" },
    simplex: {
      botName: "OpenCode",
      botDescription: "",
      dbKey: "",
      onionMode: false,
      torSocksProxy: "127.0.0.1:9050",
      torBinary: "",
      smpServers: [] as string[],
      xftpServers: [] as string[],
      relaysFile: "",
      messageTtlSeconds: 0,
      historyTtlSeconds: 86400,
      maxFileSizeMb: 20,
      staleMessageSeconds: 300,
    },
  },
}));

const container = vi.hoisted(() => ({
  cleanupProcess: mocked.cleanupProcessMock,
  healthServer: { start: mocked.healthServerStartMock, stop: mocked.healthServerStopMock },
  opencodeAutoRestartService: { start: mocked.autoRestartStartMock, stop: mocked.autoRestartStopMock },
  scheduledTaskRuntime: {
    initialize: mocked.scheduledTaskInitializeMock,
    shutdown: mocked.scheduledTaskShutdownMock,
  },
  keyboardManager: { flushConnectionNotices: mocked.flushConnectionNoticesMock },
}));

vi.mock("../../src/app/bootstrap/app-container.js", () => ({
  createAppContainer: () => container,
}));
vi.mock("../../src/bot/index.js", () => ({
  registerBotHandlers: mocked.registerBotHandlersMock,
  restoreFollowedSessionOnStart: mocked.restoreFollowedSessionOnStartMock,
}));
vi.mock("../../src/simplex/transport.js", () => ({
  SimplexTransport: { open: mocked.transportOpenMock },
}));
vi.mock("../../src/simplex/bootstrap.js", () => ({
  detectSystemSqliteLink: mocked.detectSystemSqliteLinkMock,
  checkOnionMode: mocked.checkOnionModeMock,
  loadCustomServers: mocked.loadCustomServersMock,
  resolveDatabaseKey: mocked.resolveDatabaseKeyMock,
}));
vi.mock("../../src/simplex/client.js", () => ({
  nativeLibrariesInstalled: mocked.nativeLibrariesInstalledMock,
}));
vi.mock("../../src/simplex/pairing-output.js", () => ({
  createTerminalPairingOutput: () => ({ showInvitation: vi.fn(), paired: vi.fn() }),
}));
vi.mock("../../src/config.js", () => ({ config: mocked.config }));
vi.mock("../../src/opencode/ready-refresh.js", () => ({
  notifyOpencodeReadyIfHealthy: mocked.notifyOpencodeReadyIfHealthyMock,
  registerOpenCodeReadyRefreshHandler: mocked.registerOpenCodeReadyRefreshHandlerMock,
}));
vi.mock("../../src/app/stores/settings-store.js", () => ({
  flushSettings: mocked.flushSettingsMock,
  loadSettings: mocked.loadSettingsMock,
}));
vi.mock("../../src/app/services/model-selection-service.js", () => ({
  reconcileStoredModelSelection: mocked.reconcileStoredModelSelectionMock,
  startModelCatalogWarmup: mocked.startModelCatalogWarmupMock,
}));
vi.mock("../../src/runtime/mode.js", () => ({ getRuntimeMode: () => "source" }));
vi.mock("../../src/runtime/paths.js", () => ({
  getRuntimePaths: () => ({ envFilePath: ".env", simplexDirPath: "/home/simplex", torDirPath: "/home/tor" }),
}));
vi.mock("../../src/runtime/service/manager.js", () => ({
  clearServiceStateFile: mocked.clearServiceStateFileMock,
}));
vi.mock("../../src/runtime/service/env.js", () => ({
  getServiceStateFilePathFromEnv: mocked.getServiceStateFilePathFromEnvMock,
  isServiceChildProcess: mocked.isServiceChildProcessMock,
}));
vi.mock("../../src/utils/logger.js", () => ({
  getLogFilePath: mocked.getLogFilePathMock,
  initializeLogger: mocked.initializeLoggerMock,
  flushLogger: mocked.flushLoggerMock,
  logger: {
    debug: mocked.loggerDebugMock,
    info: mocked.loggerInfoMock,
    warn: mocked.loggerWarnMock,
    error: mocked.loggerErrorMock,
  },
}));

import { startBotApp } from "../../src/app/bootstrap/start-bot-app.js";
import { telegramOutageNoticeService } from "../../src/app/services/telegram-outage-notice-service.js";
import { OWNER_CHAT_ID } from "../../src/chat/owner.js";
import { t } from "../../src/i18n/index.js";
import { defined } from "../helpers/defined.js";

function createTransport() {
  return {
    router: { api: { sendMessage: vi.fn() } },
    api: { sendMessage: vi.fn() },
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
  };
}

async function flushBackgroundTasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("app/start-bot-app", () => {
  const registeredProcessHandlers = new Map<string, (...args: unknown[]) => void>();
  let processExitSpy: MockInstance;
  let transport: ReturnType<typeof createTransport>;

  function expectHandler(event: string): (...args: unknown[]) => void {
    const handler = registeredProcessHandlers.get(event);
    if (!handler) {
      throw new Error(`No handler registered for "${event}"`);
    }
    return handler;
  }

  /** Starts the app and waits until it runs; `releaseStart` stops it like SIGTERM does. */
  async function startAppWithPendingBot() {
    const appPromise = startBotApp();
    await vi.waitFor(() => {
      expect(transport.start).toHaveBeenCalledTimes(1);
    });
    return {
      transport,
      appPromise,
      releaseStart: () => expectHandler("SIGTERM")(),
    };
  }

  async function runAppToCompletion(): Promise<void> {
    const { appPromise, releaseStart } = await startAppWithPendingBot();
    releaseStart();
    await appPromise;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    telegramOutageNoticeService.__resetForTests();
    transport = createTransport();
    mocked.transportOpenMock.mockResolvedValue(transport);
    mocked.detectSystemSqliteLinkMock.mockReturnValue(false);
    mocked.checkOnionModeMock.mockReturnValue([]);
    mocked.loadCustomServersMock.mockReturnValue({ smp: [], xftp: [] });
    mocked.resolveDatabaseKeyMock.mockReturnValue("db-key");
    mocked.nativeLibrariesInstalledMock.mockResolvedValue(true);
    mocked.config.simplex.onionMode = false;
    mocked.autoRestartStartMock.mockResolvedValue(false);
    mocked.healthServerStartMock.mockResolvedValue(undefined);
    mocked.healthServerStopMock.mockResolvedValue(undefined);
    mocked.notifyOpencodeReadyIfHealthyMock.mockResolvedValue(false);
    mocked.loadSettingsMock.mockResolvedValue(undefined);
    mocked.flushSettingsMock.mockResolvedValue(undefined);
    mocked.scheduledTaskInitializeMock.mockResolvedValue(undefined);
    mocked.reconcileStoredModelSelectionMock.mockResolvedValue(undefined);
    mocked.isServiceChildProcessMock.mockReturnValue(false);
    mocked.initializeLoggerMock.mockResolvedValue(undefined);
    mocked.getLogFilePathMock.mockReturnValue(null);
    mocked.flushLoggerMock.mockResolvedValue(undefined);

    registeredProcessHandlers.clear();
    vi.spyOn(process, "on").mockImplementation(((
      event: string,
      handler: (...args: unknown[]) => void,
    ) => {
      registeredProcessHandlers.set(event, handler);
      return process;
    }) as unknown as typeof process.on);
    vi.spyOn(process, "off").mockImplementation((() => process) as unknown as typeof process.off);
    processExitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation((() => undefined) as unknown as typeof process.exit);
  });

  it("registers ready refresh and performs startup health notification", async () => {
    await runAppToCompletion();
    await flushBackgroundTasks();

    expect(mocked.registerOpenCodeReadyRefreshHandlerMock).toHaveBeenCalledWith(container);
    expect(mocked.notifyOpencodeReadyIfHealthyMock).toHaveBeenCalledWith("startup", container);
  });

  it("opens the model catalog warm-up window before the startup stored-model check", async () => {
    await runAppToCompletion();

    expect(mocked.startModelCatalogWarmupMock.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.reconcileStoredModelSelectionMock.mock.invocationCallOrder[0]!,
    );
  });

  it("starts the transport without waiting for OpenCode startup checks", async () => {
    let resolveAutoRestart: (value: boolean) => void = () => undefined;
    mocked.autoRestartStartMock.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveAutoRestart = resolve;
      }),
    );

    const { appPromise, releaseStart } = await startAppWithPendingBot();
    expect(mocked.notifyOpencodeReadyIfHealthyMock).not.toHaveBeenCalled();

    resolveAutoRestart(false);
    await flushBackgroundTasks();
    expect(mocked.notifyOpencodeReadyIfHealthyMock).toHaveBeenCalledWith("startup", container);
    releaseStart();
    await appPromise;
  });

  it("starts the health server before opening the transport", async () => {
    await runAppToCompletion();

    expect(mocked.healthServerStartMock).toHaveBeenCalledWith(3100, expect.any(String));
    expect(defined(mocked.healthServerStartMock.mock.invocationCallOrder[0])).toBeLessThan(
      defined(mocked.transportOpenMock.mock.invocationCallOrder[0]),
    );
  });

  it("opens the transport with the SimpleX settings and registers handlers before starting it", async () => {
    await runAppToCompletion();

    expect(mocked.resolveDatabaseKeyMock).toHaveBeenCalledWith("/home/simplex", "");
    expect(mocked.transportOpenMock).toHaveBeenCalledWith(
      expect.objectContaining({
        simplexDir: "/home/simplex",
        torDir: "/home/tor",
        dbKey: "db-key",
        onion: false,
        maxInboundFileBytes: 20 * 1024 * 1024,
        maxMessageAgeSeconds: 300,
      }),
    );
    expect(mocked.registerBotHandlersMock).toHaveBeenCalledWith(
      container,
      transport.router,
      expect.anything(),
    );
    expect(mocked.scheduledTaskInitializeMock).toHaveBeenCalledWith(transport.router, expect.anything());
    expect(defined(mocked.registerBotHandlersMock.mock.invocationCallOrder[0])).toBeLessThan(
      defined(transport.start.mock.invocationCallOrder[0]),
    );
  });

  it("restores the followed session once the owner is paired", async () => {
    const { appPromise, releaseStart } = await startAppWithPendingBot();
    const options = mocked.transportOpenMock.mock.calls[0]?.[0] as { onPaired: () => void };

    options.onPaired();

    expect(mocked.restoreFollowedSessionOnStartMock).toHaveBeenCalledWith(transport.router, container);
    expect(mocked.flushConnectionNoticesMock).toHaveBeenCalled();
    releaseStart();
    await appPromise;
  });

  it("tells the owner about a skipped message without waiting for a fresh one", async () => {
    const { appPromise, releaseStart } = await startAppWithPendingBot();
    const options = mocked.transportOpenMock.mock.calls[0]?.[0] as { onStaleMessage: () => void };

    options.onStaleMessage();

    await vi.waitFor(() =>
      expect(transport.api.sendMessage).toHaveBeenCalledWith(
        OWNER_CHAT_ID,
        t("bot.stale_messages_skipped"),
      ),
    );
    releaseStart();
    await appPromise;
  });

  it("refuses to start on a Node.js build that links the system SQLite", async () => {
    mocked.detectSystemSqliteLinkMock.mockReturnValue(true);

    await expect(startBotApp()).rejects.toThrow(/libsqlite3/);
    expect(mocked.transportOpenMock).not.toHaveBeenCalled();
  });

  it("refuses onion mode with configuration problems", async () => {
    mocked.config.simplex.onionMode = true;
    mocked.checkOnionModeMock.mockReturnValue(["needs onion relays"]);

    await expect(startBotApp()).rejects.toThrow("needs onion relays");
    expect(mocked.transportOpenMock).not.toHaveBeenCalled();
  });

  it("refuses onion mode when the native libraries would have to be downloaded", async () => {
    mocked.config.simplex.onionMode = true;
    mocked.nativeLibrariesInstalledMock.mockResolvedValue(false);

    await expect(startBotApp()).rejects.toThrow(/native libraries/);
    expect(mocked.transportOpenMock).not.toHaveBeenCalled();
  });

  it("logs an unhandled rejection and keeps the process alive", async () => {
    const { releaseStart, appPromise } = await startAppWithPendingBot();
    const reason = new Error("background task failed");

    expectHandler("unhandledRejection")(reason);
    // The old implementation exited only after a microtask tick, so the flush is
    // what makes this assertion catch a reintroduced process.exit.
    await flushBackgroundTasks();

    expect(mocked.loggerErrorMock).toHaveBeenCalledWith(
      "[App] Unhandled promise rejection",
      reason,
    );
    expect(processExitSpy).not.toHaveBeenCalled();
    expect(mocked.clearServiceStateFileMock).not.toHaveBeenCalled();

    releaseStart();
    await appPromise;
  });

  it("survives repeated unhandled rejections", async () => {
    const { releaseStart, appPromise } = await startAppWithPendingBot();
    const handler = expectHandler("unhandledRejection");

    handler(new Error("first"));
    handler(new Error("second"));
    handler(new Error("third"));
    await flushBackgroundTasks();

    expect(mocked.loggerErrorMock).toHaveBeenCalledTimes(3);
    expect(processExitSpy).not.toHaveBeenCalled();

    releaseStart();
    await appPromise;
  });

  it("flushes settings before exiting on uncaught exception", async () => {
    let resolveFlush: () => void = () => undefined;
    mocked.flushSettingsMock.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveFlush = resolve;
      }),
    );
    const { releaseStart, appPromise } = await startAppWithPendingBot();

    expectHandler("uncaughtException")(new Error("boom"));
    await vi.waitFor(() => {
      expect(mocked.flushSettingsMock).toHaveBeenCalledTimes(1);
    });

    expect(processExitSpy).not.toHaveBeenCalled();

    resolveFlush();
    await vi.waitFor(() => {
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    releaseStart();
    await appPromise;
  });

  it("exits on uncaught exception even when clearing service state fails", async () => {
    const stateDir = await mkdtemp(path.join(os.tmpdir(), "opencode-simplex-service-state-"));
    const stateFilePath = path.join(stateDir, "bot-service.json");
    await writeFile(stateFilePath, "{}");
    mocked.isServiceChildProcessMock.mockReturnValue(true);
    mocked.getServiceStateFilePathFromEnvMock.mockReturnValue(stateFilePath);
    mocked.clearServiceStateFileMock.mockRejectedValue(new Error("state file is locked"));

    const { releaseStart, appPromise } = await startAppWithPendingBot();

    expectHandler("uncaughtException")(new Error("boom"));
    await vi.waitFor(() => {
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    // Without the catch around clearManagedServiceState the rejection would skip
    // the rest of the chain, so the flush is what proves the guard is in place.
    expect(mocked.flushSettingsMock).toHaveBeenCalledTimes(1);

    releaseStart();
    await appPromise;
    await rm(stateDir, { recursive: true, force: true });
  });

  it("flushes the log file after settings on uncaught exception", async () => {
    const { releaseStart, appPromise } = await startAppWithPendingBot();

    expectHandler("uncaughtException")(new Error("boom"));
    await vi.waitFor(() => {
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    expect(mocked.flushLoggerMock).toHaveBeenCalledTimes(1);
    expect(defined(mocked.flushLoggerMock.mock.invocationCallOrder[0])).toBeGreaterThan(
      defined(mocked.flushSettingsMock.mock.invocationCallOrder[0]),
    );

    releaseStart();
    await appPromise;
  });

  it("cleans up the container runtime beside auto-restart and the scheduler on SIGINT", async () => {
    const { transport: started, releaseStart, appPromise } = await startAppWithPendingBot();

    expectHandler("SIGINT")();

    expect(mocked.cleanupProcessMock).toHaveBeenCalledWith("app_shutdown_sigint");
    expect(mocked.autoRestartStopMock).toHaveBeenCalledTimes(1);
    expect(mocked.scheduledTaskShutdownMock).toHaveBeenCalledTimes(1);
    expect(mocked.healthServerStopMock).toHaveBeenCalledTimes(1);
    expect(started.start).toHaveBeenCalledTimes(1);

    releaseStart();
    await appPromise;

    expect(mocked.cleanupProcessMock).toHaveBeenLastCalledWith("app_shutdown_complete");
  });

  it("flushes the log file after settings before the forced shutdown exit", async () => {
    transport.stop.mockReturnValue(new Promise(() => {}));
    const { appPromise } = await startAppWithPendingBot();

    vi.useFakeTimers();
    expectHandler("SIGINT")();
    await vi.advanceTimersByTimeAsync(5000);
    await flushBackgroundTasks();

    expect(mocked.loggerWarnMock).toHaveBeenCalledWith(expect.stringContaining("forcing exit"));
    expect(mocked.flushSettingsMock).toHaveBeenCalledTimes(1);
    expect(mocked.flushLoggerMock).toHaveBeenCalledTimes(1);
    expect(defined(mocked.flushLoggerMock.mock.invocationCallOrder[0])).toBeGreaterThan(
      defined(mocked.flushSettingsMock.mock.invocationCallOrder[0]),
    );
    expect(processExitSpy).toHaveBeenCalledWith(0);

    vi.useRealTimers();
    // The app stays stuck in the hanging cleanup; the forced exit is what ends it.
    void appPromise;
  });

  it("flushes settings before the forced shutdown exit", async () => {
    transport.stop.mockReturnValue(new Promise(() => {}));
    const { appPromise } = await startAppWithPendingBot();

    vi.useFakeTimers();
    expectHandler("SIGINT")();
    await vi.advanceTimersByTimeAsync(5000);
    await flushBackgroundTasks();

    expect(mocked.loggerWarnMock).toHaveBeenCalledWith(expect.stringContaining("forcing exit"));
    expect(mocked.flushSettingsMock).toHaveBeenCalledTimes(1);
    expect(processExitSpy).toHaveBeenCalledWith(0);

    vi.useRealTimers();
    // The app stays stuck in the hanging cleanup; the forced exit is what ends it.
    void appPromise;
  });

  it("stops the transport, the scheduler and the health server on shutdown", async () => {
    await runAppToCompletion();

    expect(transport.stop).toHaveBeenCalledTimes(1);
    expect(mocked.healthServerStopMock).toHaveBeenCalled();
    expect(mocked.cleanupProcessMock).toHaveBeenLastCalledWith("app_shutdown_complete");
  });

  it("flushes settings after the scheduler shuts down", async () => {
    await runAppToCompletion();

    expect(defined(mocked.flushSettingsMock.mock.invocationCallOrder.at(-1))).toBeGreaterThan(
      defined(mocked.scheduledTaskShutdownMock.mock.invocationCallOrder[0]),
    );
  });
});
