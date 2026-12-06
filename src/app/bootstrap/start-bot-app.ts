import fs from "node:fs/promises";
import { registerBotHandlers, restoreFollowedSessionOnStart } from "../../bot/index.js";
import { createScheduledTaskDeliverySender } from "../../bot/messages/scheduled-task-delivery.js";
import { config } from "../../config.js";
import {
  notifyOpencodeReadyIfHealthy,
  registerOpenCodeReadyRefreshHandler,
} from "../../opencode/ready-refresh.js";
import { flushSettings, loadSettings } from "../stores/settings-store.js";
import { LocalCommandRegistry } from "../services/local-command-registry.js";
import { BUILT_IN_COMMAND_NAMES } from "../../bot/commands/definitions.js";
import {
  reconcileStoredModelSelection,
  startModelCatalogWarmup,
} from "../services/model-selection-service.js";
import { getBotVersion } from "../../runtime/bot-version.js";
import { getRuntimeMode } from "../../runtime/mode.js";
import { getRuntimePaths } from "../../runtime/paths.js";
import { clearServiceStateFile } from "../../runtime/service/manager.js";
import { getServiceStateFilePathFromEnv, isServiceChildProcess } from "../../runtime/service/env.js";
import { flushLogger, getLogFilePath, initializeLogger, logger } from "../../utils/logger.js";
import { safeBackgroundTask } from "../../utils/safe-background-task.js";
import { createAppContainer } from "./app-container.js";
import { OWNER_CHAT_ID } from "../../chat/owner.js";
import { telegramOutageNoticeService } from "../services/telegram-outage-notice-service.js";
import { flushTelegramOutageNotices } from "../../bot/telegram-outage-notices.js";
import {
  checkOnionMode,
  detectSystemSqliteLink,
  loadCustomServers,
  resolveDatabaseKey,
} from "../../simplex/bootstrap.js";
import { nativeLibrariesInstalled } from "../../simplex/client.js";
import { createTerminalPairingOutput } from "../../simplex/pairing-output.js";
import { SimplexTransport } from "../../simplex/transport.js";

const SHUTDOWN_TIMEOUT_MS = 5000;
const SETTINGS_FLUSH_TIMEOUT_MS = 1000;
const LOG_FLUSH_TIMEOUT_MS = 1000;
const SYSTEM_SQLITE_ERROR =
  "This Node.js build links the system libsqlite3, which crashes the SimpleX chat core. " +
  "Run the bot with an official Node.js build from nodejs.org, or use the Docker image.";
const MISSING_LIBRARIES_ERROR =
  "ONION_MODE is on, but the SimpleX native libraries are not installed, and downloading them " +
  "would bypass Tor. Install them once with `npx simplex-chat install`, or set SIMPLEX_LIBS_DIR " +
  "and SIMPLEX_ADDON_PATH.";

function isLoopbackUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "::1" || /^127\./.test(host);
  } catch {
    return false;
  }
}

export async function startBotApp(): Promise<void> {
  await initializeLogger();

  const mode = getRuntimeMode();
  const runtimePaths = getRuntimePaths();
  const version = await getBotVersion();
  const logFilePath = getLogFilePath();

  logger.info(`Starting OpenCode SimpleX Bot v${version}...`);
  logger.info(`Node.js ${process.version} on ${process.platform} ${process.arch}`);
  logger.info(`Config loaded from ${runtimePaths.envFilePath}`);
  if (logFilePath) {
    logger.info(`Logs are written to ${logFilePath}`);
  }
  logger.info(`Onion mode: ${config.simplex.onionMode ? "on" : "off"}`);
  logger.debug(`[Runtime] Application start mode: ${mode}`);

  let serviceStateCleared = false;

  const clearManagedServiceState = async (): Promise<void> => {
    if (!isServiceChildProcess() || serviceStateCleared) {
      return;
    }

    const stateFilePath = getServiceStateFilePathFromEnv();
    if (!stateFilePath) {
      return;
    }

    try {
      await fs.access(stateFilePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        serviceStateCleared = true;
        return;
      }

      throw error;
    }

    await clearServiceStateFile(stateFilePath);
    serviceStateCleared = true;
  };

  // Bounded so a stalled write cannot cancel an emergency exit.
  const flushSettingsWithTimeout = (): Promise<void> =>
    Promise.race([
      flushSettings(),
      new Promise<void>((resolve) => setTimeout(resolve, SETTINGS_FLUSH_TIMEOUT_MS)),
    ]);

  // Same bound for the file log, so the records written right before the exit
  // (the crash report or the forcing-exit warning itself) reach the file.
  const flushLoggerWithTimeout = (): Promise<void> =>
    Promise.race([
      flushLogger(),
      new Promise<void>((resolve) => setTimeout(resolve, LOG_FLUSH_TIMEOUT_MS)),
    ]);

  // Keep the process alive: a single unhandled rejection must not take the bot
  // down while the user is away and there is no supervisor to restart it.
  const unhandledRejectionHandler = (reason: unknown): void => {
    logger.error("[App] Unhandled promise rejection", reason);
  };

  const uncaughtExceptionHandler = (error: Error): void => {
    logger.error("[App] Uncaught exception", error);
    void clearManagedServiceState()
      .catch(() => {})
      .then(() => flushSettingsWithTimeout())
      .then(() => flushLoggerWithTimeout())
      .finally(() => process.exit(1));
  };

  process.on("unhandledRejection", unhandledRejectionHandler);
  process.on("uncaughtException", uncaughtExceptionHandler);

  await loadSettings();
  // The server may have been started together with the bot and still be registering providers.
  startModelCatalogWarmup();
  await reconcileStoredModelSelection();
  const container = createAppContainer();
  registerOpenCodeReadyRefreshHandler(container);
  const { healthServer, opencodeAutoRestartService, scheduledTaskRuntime } = container;
  await healthServer.start(config.health.port, version);
  const localCommandRegistry = await LocalCommandRegistry.load({
    directoryPath: runtimePaths.localCommandsDirPath,
    builtInCommands: BUILT_IN_COMMAND_NAMES,
  });
  if (detectSystemSqliteLink()) {
    throw new Error(SYSTEM_SQLITE_ERROR);
  }
  const simplex = config.simplex;
  const servers = loadCustomServers(simplex.smpServers, simplex.xftpServers, simplex.relaysFile);
  if (simplex.onionMode) {
    const problems = checkOnionMode({ servers, docExtractorUrl: config.docExtractor.apiUrl });
    if (problems.length > 0) {
      throw new Error(problems.join("\n"));
    }
    if (!(await nativeLibrariesInstalled())) {
      throw new Error(MISSING_LIBRARIES_ERROR);
    }
    if (!isLoopbackUrl(config.opencode.apiUrl)) {
      logger.warn("[App] OPENCODE_API_URL is not on this machine; that connection does not use Tor");
    }
  }

  let router: SimplexTransport["router"] | null = null;
  const transport = await SimplexTransport.open({
    simplexDir: runtimePaths.simplexDirPath,
    torDir: runtimePaths.torDirPath,
    botName: simplex.botName,
    botDescription: simplex.botDescription,
    dbKey: resolveDatabaseKey(runtimePaths.simplexDirPath, simplex.dbKey),
    onion: simplex.onionMode,
    torSocksProxy: simplex.torSocksProxy,
    torBinary: simplex.torBinary,
    servers,
    messageTtlSeconds: simplex.messageTtlSeconds,
    chatItemTtlSeconds: simplex.historyTtlSeconds,
    maxInboundFileBytes: simplex.maxFileSizeMb * 1024 * 1024,
    maxMessageAgeSeconds: simplex.staleMessageSeconds,
    pairingOutput: createTerminalPairingOutput(),
    onPaired: () => {
      if (!router) return;
      restoreFollowedSessionOnStart(router, container);
      void container.keyboardManager.flushConnectionNotices(OWNER_CHAT_ID);
    },
    onStaleMessage: () => {
      telegramOutageNoticeService.markMessagesSkipped();
      // Not left for the next fresh message: with a wrong clock there never is one.
      void flushTelegramOutageNotices({ api: transport.api, chatId: OWNER_CHAT_ID });
    },
    onFreshMessage: () => {
      telegramOutageNoticeService.closeBurst();
      void flushTelegramOutageNotices({ api: transport.api, chatId: OWNER_CHAT_ID });
    },
  });
  router = transport.router;
  registerBotHandlers(container, transport.router, localCommandRegistry);
  await scheduledTaskRuntime.initialize(
    transport.router,
    createScheduledTaskDeliverySender(transport.router.api, OWNER_CHAT_ID),
  );
  safeBackgroundTask({
    taskName: "app.opencodeStartup",
    task: async () => {
      await opencodeAutoRestartService.start();
      await notifyOpencodeReadyIfHealthy("startup", container);
    },
  });

  let shutdownStarted = false;
  let shutdownTimeout: ReturnType<typeof setTimeout> | null = null;
  let resolveStopped: () => void = () => {};
  const stopped = new Promise<void>((resolve) => {
    resolveStopped = resolve;
  });

  const shutdown = (signal: NodeJS.Signals): void => {
    if (shutdownStarted) {
      return;
    }

    shutdownStarted = true;
    logger.info(`[App] Received ${signal}, shutting down...`);
    container.cleanupProcess(`app_shutdown_${signal.toLowerCase()}`);
    opencodeAutoRestartService.stop();
    scheduledTaskRuntime.shutdown();
    void healthServer.stop();

    shutdownTimeout = setTimeout(() => {
      logger.warn(`[App] Shutdown did not finish in ${SHUTDOWN_TIMEOUT_MS}ms, forcing exit.`);
      void flushSettingsWithTimeout()
        .then(() => flushLoggerWithTimeout())
        .finally(() => process.exit(process.exitCode === 75 ? 75 : 0));
    }, SHUTDOWN_TIMEOUT_MS);
    shutdownTimeout.unref?.();

    resolveStopped();

    void clearManagedServiceState().catch((error) => {
      logger.warn("[App] Failed to clear managed service state", error);
    });
  };

  const handleSigint = (): void => shutdown("SIGINT");
  const handleSigterm = (): void => shutdown("SIGTERM");
  process.on("SIGINT", handleSigint);
  process.on("SIGTERM", handleSigterm);

  try {
    await transport.start();
    logger.info("[App] SimpleX transport started");
    await stopped;
  } finally {
    process.off("unhandledRejection", unhandledRejectionHandler);
    process.off("uncaughtException", uncaughtExceptionHandler);
    process.off("SIGINT", handleSigint);
    process.off("SIGTERM", handleSigterm);
    container.cleanupProcess("app_shutdown_complete");
    await transport.stop().catch((error) => {
      logger.warn("[App] Failed to stop the SimpleX transport cleanly", error);
    });
    opencodeAutoRestartService.stop();
    scheduledTaskRuntime.shutdown();
    await healthServer.stop();
    await clearManagedServiceState().catch((error) => {
      logger.warn("[App] Failed to clear managed service state", error);
    });
    await flushSettings();
    // Cleared last: the forced exit stays armed while the cleanup above may hang.
    if (shutdownTimeout) {
      clearTimeout(shutdownTimeout);
      shutdownTimeout = null;
    }
  }
}
