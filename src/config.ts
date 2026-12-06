import dotenv from "dotenv";
import { readChatOptions } from "./runtime/chat-options.js";
import { getRuntimePaths } from "./runtime/paths.js";
import { isContainerRuntime } from "./runtime/container.js";
import { BOT_HEALTH_PORT_ENV, resolveHealthPort } from "./runtime/health-port.js";
import { normalizeLocale, type Locale } from "./i18n/index.js";

const runtimePaths = getRuntimePaths();
dotenv.config({ path: runtimePaths.envFilePath, quiet: true });
const { OPENCODE_PORT: chatPort, ...chatOverrides } =
  process.env.SIMPLEX_WORKER_RELOAD === "1" ? readChatOptions() : {};
Object.assign(process.env, chatOverrides);

export type MessageFormatMode = "raw" | "markdown";

function getEnvVar(key: string, required: boolean = true): string {
  const value = process.env[key];
  if (required && !value) {
    throw new Error(
      `Missing required environment variable: ${key} (expected in ${runtimePaths.envFilePath})`,
    );
  }
  return value || "";
}

function getOptionalPathListEnvVar(key: string, delimiter: string = ","): string[] {
  const value = getEnvVar(key, false);
  if (!value || value.trim() === "") {
    return [];
  }
  return value
    .split(delimiter)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function getOptionalPositiveIntEnvVar(key: string, defaultValue: number): number {
  const value = getEnvVar(key, false);

  if (!value) {
    return defaultValue;
  }

  const parsedValue = Number.parseInt(value, 10);
  if (Number.isNaN(parsedValue) || parsedValue <= 0) {
    return defaultValue;
  }

  return parsedValue;
}

// Like getOptionalPositiveIntEnvVar, but also accepts 0 (used to disable a feature).
function getOptionalNonNegativeIntEnvVar(key: string, defaultValue: number): number {
  const value = getEnvVar(key, false);

  if (!value) {
    return defaultValue;
  }

  const parsedValue = Number.parseInt(value, 10);
  if (Number.isNaN(parsedValue) || parsedValue < 0) {
    return defaultValue;
  }

  return parsedValue;
}

function getOptionalLocaleEnvVar(key: string, defaultValue: Locale): Locale {
  const value = getEnvVar(key, false);
  return normalizeLocale(value, defaultValue);
}

function getOptionalBooleanEnvVar(key: string, defaultValue: boolean): boolean {
  const value = getEnvVar(key, false);

  if (!value) {
    return defaultValue;
  }

  const normalized = value.trim().toLowerCase();

  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }

  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }

  return defaultValue;
}

export type OpencodeServerVersion = "v1" | "v2";
export type OpencodeServerMode = "service" | "standalone";

const DEFAULT_OPENCODE_API_URLS: Record<OpencodeServerVersion, string> = {
  v1: "http://localhost:4096",
  v2: "http://127.0.0.1:49374",
};

/**
 * V1 ignores the mode. On V2, empty means the registered background server.
 * A typo must not fall through to that path.
 */
export function resolveOpencodeServerMode(version: OpencodeServerVersion): OpencodeServerMode {
  if (version !== "v2") {
    return "service";
  }

  const raw = getEnvVar("OPENCODE_SERVER_MODE", false).trim().toLowerCase();
  if (!raw || raw === "service") {
    return "service";
  }
  if (raw === "standalone") {
    return "standalone";
  }

  throw new Error(
    "Invalid OPENCODE_SERVER_MODE. Expected service or standalone. " +
      "Refusing to start, because an unknown value must not enable the V2 background server.",
  );
}

/** Standalone never falls back to the V2 service port. */
export function resolveOpencodeApiUrl(
  version: OpencodeServerVersion,
  mode: OpencodeServerMode,
): string {
  const fromEnv = getEnvVar("OPENCODE_API_URL", false).trim();
  if (version === "v2" && mode === "standalone" && !fromEnv) {
    throw new Error(
      "OPENCODE_SERVER_MODE=standalone requires OPENCODE_API_URL. " +
        "Refusing to default to the V2 service port.",
    );
  }
  const address = fromEnv || DEFAULT_OPENCODE_API_URLS[version];
  if (!chatPort) return address;
  const target = new URL(address);
  target.port = chatPort;
  return target.href.replace(/\/$/, "");
}

function getOptionalOpencodeServerVersionEnvVar(key: string): OpencodeServerVersion {
  const normalized = getEnvVar(key, false).trim().toLowerCase();
  return !normalized || normalized === "v2" ? "v2" : "v1";
}

function getOptionalMessageFormatModeEnvVar(
  key: string,
  defaultValue: MessageFormatMode,
): MessageFormatMode {
  const value = getEnvVar(key, false);

  if (!value) {
    return defaultValue;
  }

  const normalized = value.trim().toLowerCase();
  if (normalized === "raw" || normalized === "markdown") {
    return normalized;
  }

  return defaultValue;
}

export function parseInitialSettingsPreset(): Record<string, unknown> {
  const raw = getEnvVar("INITIAL_SETTINGS_PRESET", false).trim();
  if (!raw) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      "INITIAL_SETTINGS_PRESET contains invalid JSON. Fix or unset the variable.",
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(
      "INITIAL_SETTINGS_PRESET must be a JSON object.",
    );
  }
  return parsed as Record<string, unknown>;
}

function getOptionalListEnvVar(key: string): string[] {
  return getEnvVar(key, false)
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function buildSimplexConfig(): {
  botName: string;
  botDescription: string;
  dbKey: string;
  onionMode: boolean;
  torSocksProxy: string;
  torBinary: string;
  smpServers: string[];
  xftpServers: string[];
  relaysFile: string;
  messageTtlSeconds: number;
  historyTtlSeconds: number;
  maxFileSizeMb: number;
  staleMessageSeconds: number;
} {
  return {
    botName: getEnvVar("SIMPLEX_BOT_NAME", false).trim() || "OpenCode",
    botDescription: getEnvVar("SIMPLEX_BOT_DESCRIPTION", false).trim(),
    dbKey: getEnvVar("SIMPLEX_DB_KEY", false),
    onionMode: getOptionalBooleanEnvVar("ONION_MODE", false),
    torSocksProxy: getEnvVar("TOR_SOCKS_PROXY", false).trim() || "127.0.0.1:9050",
    torBinary: getEnvVar("TOR_BINARY", false).trim(),
    smpServers: getOptionalListEnvVar("SIMPLEX_SMP_SERVERS"),
    xftpServers: getOptionalListEnvVar("SIMPLEX_XFTP_SERVERS"),
    relaysFile: getEnvVar("SIMPLEX_RELAYS_FILE", false).trim(),
    messageTtlSeconds: getOptionalNonNegativeIntEnvVar("SIMPLEX_MESSAGE_TTL_SECONDS", 0),
    historyTtlSeconds: getOptionalNonNegativeIntEnvVar("SIMPLEX_HISTORY_TTL_SECONDS", 86_400),
    maxFileSizeMb: getOptionalPositiveIntEnvVar("SIMPLEX_MAX_FILE_MB", 20),
    staleMessageSeconds: getOptionalPositiveIntEnvVar("SIMPLEX_STALE_MESSAGE_SECONDS", 300),
  };
}

const opencodeServerVersion = getOptionalOpencodeServerVersionEnvVar("OPENCODE_SERVER_VERSION");
const opencodeServerMode = resolveOpencodeServerMode(opencodeServerVersion);

export const config = {
  simplex: buildSimplexConfig(),
  opencode: {
    serverVersion: opencodeServerVersion,
    serverMode: opencodeServerMode,
    apiUrl: resolveOpencodeApiUrl(opencodeServerVersion, opencodeServerMode),
    username: getEnvVar("OPENCODE_SERVER_USERNAME", false) || "opencode",
    password: getEnvVar("OPENCODE_SERVER_PASSWORD", false),
    autoRestartEnabled: getOptionalBooleanEnvVar("OPENCODE_AUTO_RESTART_ENABLED", false),
    monitorIntervalSec: getOptionalPositiveIntEnvVar("OPENCODE_MONITOR_INTERVAL_SEC", 300),
    model: {
      provider: getEnvVar("OPENCODE_MODEL_PROVIDER", false),
      modelId: getEnvVar("OPENCODE_MODEL_ID", false),
    },
  },
  server: {
    logLevel: getEnvVar("LOG_LEVEL", false) || "info",
  },
  health: {
    port: resolveHealthPort(getEnvVar(BOT_HEALTH_PORT_ENV, false), isContainerRuntime()),
  },
  bot: {
    sessionsListLimit: getOptionalPositiveIntEnvVar("SESSIONS_LIST_LIMIT", 10),
    messagesListLimit: getOptionalPositiveIntEnvVar("MESSAGES_LIST_LIMIT", 10),
    projectsListLimit: getOptionalPositiveIntEnvVar("PROJECTS_LIST_LIMIT", 10),
    commandsListLimit: getOptionalPositiveIntEnvVar("COMMANDS_LIST_LIMIT", 10),
    modelsListLimit: getOptionalPositiveIntEnvVar("MODELS_LIST_LIMIT", 10),
    taskLimit: getOptionalPositiveIntEnvVar("TASK_LIMIT", 10),
    scheduledTaskExecutionTimeoutMinutes: getOptionalPositiveIntEnvVar(
      "SCHEDULED_TASK_EXECUTION_TIMEOUT_MINUTES",
      120,
    ),
    scheduledTaskNotificationsSilent: getOptionalBooleanEnvVar(
      "SCHEDULED_TASK_DISABLE_NOTIFICATION",
      false,
    ),
    bashToolDisplayMaxLength: getOptionalPositiveIntEnvVar("BASH_TOOL_DISPLAY_MAX_LENGTH", 128),
    locale: getOptionalLocaleEnvVar("BOT_LOCALE", "en"),
    trackBackgroundSessions: getOptionalBooleanEnvVar("TRACK_BACKGROUND_SESSIONS", true),
    messageFormatMode: getOptionalMessageFormatModeEnvVar("MESSAGE_FORMAT_MODE", "markdown"),
    // Buffer near-limit text for this window so Telegram-split chunks can be merged.
    // Short messages are processed immediately; 0 disables merging entirely.
    messageMergeWindowMs: getOptionalNonNegativeIntEnvVar("MESSAGE_MERGE_WINDOW_MS", 1500),
    initialSettingsPreset: parseInitialSettingsPreset(),
    excludedProjectPaths: getOptionalPathListEnvVar("PROJECTS_EXCLUDED_PATHS"),
  },
  files: {
    maxFileSizeKb: parseInt(getEnvVar("CODE_FILE_MAX_SIZE_KB", false) || "100", 10),
    outgoingDocumentMaxSizeMb: Math.min(
      getOptionalPositiveIntEnvVar("OUTGOING_DOCUMENT_MAX_SIZE_MB", 50),
      50,
    ),
    // Local storage for documents that cannot be passed to the model directly.
    // Empty means `<bot home>/inbox`.
    inboxDir: getEnvVar("FILE_INBOX_DIR", false),
    inboxRetentionDays: getOptionalNonNegativeIntEnvVar("FILE_INBOX_RETENTION_DAYS", 7),
  },
  open: {
    browserRoots: getEnvVar("OPEN_BROWSER_ROOTS", false),
  },
  docExtractor: {
    apiUrl: getEnvVar("DOC_EXTRACTOR_URL", false),
    apiKey: getEnvVar("DOC_EXTRACTOR_API_KEY", false),
  },
};
