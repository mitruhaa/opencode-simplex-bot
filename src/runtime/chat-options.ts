import { readFileSync, writeFileSync, renameSync } from "node:fs";
import path from "node:path";
import { getRuntimePaths } from "./paths.js";

const rules: Record<string, RegExp> = {};
function register(keys: string, rule: RegExp): void {
  for (const key of keys.split(" ")) rules[key] = rule;
}
register("OPENCODE_SERVER_VERSION", /^v[12]$/);
register("OPENCODE_PORT", /^\d{1,5}$/);
register("LOG_LEVEL", /^(debug|info|warn|error)$/);
register("MESSAGE_FORMAT_MODE", /^(raw|markdown)$/);
register("BOT_LOCALE", /^(en|ar|de|es|fr|id|it|ja|ko|pl|pt|ru|tr|zh)$/);
register("OPENCODE_AUTO_RESTART_ENABLED TRACK_BACKGROUND_SESSIONS", /^(true|false)$/);
register("LOG_RETENTION OPENCODE_MONITOR_INTERVAL_SEC SESSIONS_LIST_LIMIT MESSAGES_LIST_LIMIT PROJECTS_LIST_LIMIT COMMANDS_LIST_LIMIT MODELS_LIST_LIMIT TASK_LIMIT SCHEDULED_TASK_EXECUTION_TIMEOUT_MINUTES BASH_TOOL_DISPLAY_MAX_LENGTH CODE_FILE_MAX_SIZE_KB OUTGOING_DOCUMENT_MAX_SIZE_MB SIMPLEX_MAX_FILE_MB SIMPLEX_STALE_MESSAGE_SECONDS", /^[1-9]\d{0,6}$/);
register("MESSAGE_MERGE_WINDOW_MS FILE_INBOX_RETENTION_DAYS SIMPLEX_MESSAGE_TTL_SECONDS SIMPLEX_HISTORY_TTL_SECONDS", /^(0|[1-9]\d{0,6})$/);
register("SIMPLEX_BOT_NAME SIMPLEX_BOT_DESCRIPTION", /^[^\p{C}]{1,128}$/u);

export function chatOptionNames(): string[] { return Object.keys(rules); }

export function valid(key: string, value: unknown): value is string {
  return typeof value === "string" && Object.hasOwn(rules, key) && !!rules[key]?.test(value) &&
    (key !== "OPENCODE_PORT" || (+value > 0 && +value <= 65535)) &&
    (key !== "OUTGOING_DOCUMENT_MAX_SIZE_MB" || +value <= 50);
}

function file(): string { return path.join(getRuntimePaths().appHome, "chat-options.json"); }

export function readChatOptions(): Record<string, string> {
  let text: string;
  try { text = readFileSync(file(), "utf8"); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const entries = Object.entries(JSON.parse(text) as Record<string, unknown>);
  if (!entries.every(([key, value]) => valid(key, value))) throw new Error("Invalid chat-options.json");
  return Object.fromEntries(entries) as Record<string, string>;
}

export function saveChatOption(key: string, value: string): boolean {
  if (!valid(key, value)) return false;
  const next = { ...readChatOptions(), [key]: value };
  writeFileSync(file() + ".tmp", JSON.stringify(next), { mode: 0o600 });
  renameSync(file() + ".tmp", file());
  return true;
}