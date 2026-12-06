import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isOnionOnlyServer, type CustomServers } from "./network.js";

/**
 * Startup checks and secrets for the SimpleX transport.
 */

/** The SQLCipher key: SIMPLEX_DB_KEY, or a random key kept next to the database. */
export function resolveDatabaseKey(simplexDir: string, configuredKey: string): string {
  if (configuredKey) {
    return configuredKey;
  }
  const keyFile = path.join(simplexDir, "db.key");
  try {
    const existing = fs.readFileSync(keyFile, "utf-8").trim();
    if (existing) {
      return existing;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
  fs.mkdirSync(simplexDir, { recursive: true, mode: 0o700 });
  const key = randomBytes(32).toString("hex");
  fs.writeFileSync(keyFile, `${key}\n`, { encoding: "utf-8", mode: 0o600, flag: "wx" });
  return key;
}

/** Relays from the environment, plus the file a relay setup writes (Docker). */
export function loadCustomServers(
  smp: string[],
  xftp: string[],
  relaysFile: string,
): CustomServers {
  const servers: CustomServers = { smp: [...smp], xftp: [...xftp] };
  if (!relaysFile) {
    return servers;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(relaysFile, "utf-8"));
  } catch (error) {
    throw new Error(`Cannot read SIMPLEX_RELAYS_FILE ${relaysFile}: ${String(error)}`);
  }
  const record = (parsed ?? {}) as { smp?: unknown; xftp?: unknown };
  const strings = (value: unknown) =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  servers.smp.push(...strings(record.smp).filter((server) => !servers.smp.includes(server)));
  servers.xftp.push(...strings(record.xftp).filter((server) => !servers.xftp.includes(server)));
  return servers;
}

function isLoopbackUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "::1" || /^127\./.test(host);
  } catch {
    return false;
  }
}

/** The configuration problems that make onion mode unsafe, as messages; empty when fine. */
export function checkOnionMode(options: {
  servers: CustomServers;
  docExtractorUrl: string;
}): string[] {
  const problems: string[] = [];
  if (options.servers.smp.length === 0 || options.servers.xftp.length === 0) {
    problems.push(
      "ONION_MODE needs the bot's own onion relays: set SIMPLEX_SMP_SERVERS and SIMPLEX_XFTP_SERVERS (or SIMPLEX_RELAYS_FILE).",
    );
  }
  for (const server of [...options.servers.smp, ...options.servers.xftp]) {
    if (!isOnionOnlyServer(server)) {
      problems.push(
        "ONION_MODE allows only onion relays, but a configured relay has another host.",
      );
    }
  }
  if (options.docExtractorUrl && !isLoopbackUrl(options.docExtractorUrl)) {
    problems.push(
      "ONION_MODE refuses DOC_EXTRACTOR_URL outside this machine; use a local extractor or unset it.",
    );
  }
  return problems;
}

/**
 * Node builds that link the system libsqlite3 (Fedora's nodejs, for one) crash the SimpleX
 * core, whose bundled SQLCipher resolves to the system library instead.
 */
export function detectSystemSqliteLink(mapsFile = "/proc/self/maps"): boolean {
  if (process.platform !== "linux") {
    return false;
  }
  try {
    return /\/libsqlite3\.so/.test(fs.readFileSync(mapsFile, "utf-8"));
  } catch {
    return false;
  }
}
