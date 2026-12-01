import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { logger } from "../utils/logger.js";

/**
 * Provides a Tor SOCKS proxy for onion mode: a configured proxy when it answers, otherwise
 * a private Tor started from the `tor` binary on PATH. Fails closed when neither works.
 */

export interface TorHandle {
  /** host:port of the SOCKS proxy. */
  socksProxy: string;
  /** Whether the bot started this Tor and owns its lifetime. */
  managed: boolean;
  stop(): Promise<void>;
}

export interface TorOptions {
  configuredProxy?: string | undefined;
  torBinary?: string | undefined;
  dataDir: string;
  bootstrapTimeoutMs?: number;
}

const DEFAULT_BOOTSTRAP_TIMEOUT_MS = 180_000;
const PROBE_TIMEOUT_MS = 5_000;

function parseHostPort(address: string): { host: string; port: number } | null {
  const match = address.trim().match(/^(?:socks5h?:\/\/)?(\[[^\]]+\]|[^:]+):(\d{1,5})$/);
  if (!match) {
    return null;
  }
  const port = Number(match[2]);
  return port > 0 && port < 65536 ? { host: (match[1] ?? "").replace(/^\[|\]$/g, ""), port } : null;
}

/** Checks that a SOCKS5 server answers the no-authentication greeting. */
export function probeSocks5(address: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  const target = parseHostPort(address);
  if (!target) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const socket = net.connect(target.port, target.host);
    const finish = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("error", () => finish(false));
    socket.once("connect", () => socket.write(Buffer.from([0x05, 0x01, 0x00])));
    socket.once("data", (data) => finish(data.length >= 2 && data[0] === 0x05 && data[1] === 0x00));
  });
}

/** Looks for the Tor executable on PATH without running a shell. */
export function findTorBinary(
  envPath = process.env.PATH ?? "",
  platform = process.platform,
): string | null {
  const names = platform === "win32" ? ["tor.exe"] : ["tor"];
  for (const directory of envPath.split(path.delimiter)) {
    if (!directory) {
      continue;
    }
    for (const name of names) {
      const candidate = path.join(directory, name);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        if (fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // Not here.
      }
    }
  }
  return null;
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function stopProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, 5_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

/** Starts a private Tor and resolves once it has bootstrapped. */
export async function startManagedTor(
  binary: string,
  dataDir: string,
  bootstrapTimeoutMs = DEFAULT_BOOTSTRAP_TIMEOUT_MS,
): Promise<TorHandle> {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") {
    fs.chmodSync(dataDir, 0o700);
  }
  const port = await findFreePort();
  const socksProxy = `127.0.0.1:${port}`;
  const args = [
    "--DataDirectory",
    dataDir,
    "--SocksPort",
    socksProxy,
    "--ControlPort",
    "0",
    "--ClientOnly",
    "1",
    "--AvoidDiskWrites",
    "1",
    "--Log",
    "notice stdout",
    "--__OwningControllerProcess",
    String(process.pid),
  ];

  logger.info(`[Tor] Starting a private Tor instance on ${socksProxy}`);
  const child = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });

  await new Promise<void>((resolve, reject) => {
    const recent: string[] = [];
    const timer = setTimeout(() => {
      void stopProcess(child);
      reject(new Error(`Tor did not bootstrap within ${Math.round(bootstrapTimeoutMs / 1000)}s`));
    }, bootstrapTimeoutMs);

    const onOutput = (chunk: Buffer) => {
      for (const line of chunk.toString("utf-8").split(/\r?\n/)) {
        if (!line) {
          continue;
        }
        recent.push(line);
        if (recent.length > 10) {
          recent.shift();
        }
        const progress = line.match(/Bootstrapped (\d+)%/);
        if (progress) {
          logger.debug(`[Tor] Bootstrapped ${progress[1]}%`);
          if (progress[1] === "100") {
            clearTimeout(timer);
            resolve();
          }
        }
      }
    };
    child.stdout?.on("data", onOutput);
    child.stderr?.on("data", onOutput);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`Could not start Tor: ${error.message}`));
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Tor exited before bootstrapping (code ${code}): ${recent.join(" | ")}`));
    });
  });

  logger.info("[Tor] Private Tor instance is ready");
  return { socksProxy, managed: true, stop: () => stopProcess(child) };
}

export async function provideTor(options: TorOptions): Promise<TorHandle> {
  if (options.configuredProxy) {
    if (await probeSocks5(options.configuredProxy)) {
      logger.info(`[Tor] Using the Tor SOCKS proxy at ${options.configuredProxy}`);
      return { socksProxy: options.configuredProxy, managed: false, stop: async () => {} };
    }
    logger.warn(`[Tor] The Tor SOCKS proxy at ${options.configuredProxy} does not answer`);
  }

  const binary = options.torBinary || findTorBinary();
  if (!binary) {
    throw new Error(
      "Onion mode is on, but no Tor is available: TOR_SOCKS_PROXY does not answer and no `tor` binary was found on PATH.",
    );
  }
  return startManagedTor(binary, options.dataDir, options.bootstrapTimeoutMs);
}
