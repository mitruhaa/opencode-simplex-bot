import type { ChatContext } from "../../chat/context.js";
import { InlineKeyboard } from "../../chat/keyboards.js";
import { config } from "../../config.js";
import { getLocaleOptions, t } from "../../i18n/index.js";
import { saveChatOption, valid } from "../../runtime/chat-options.js";
import { replyWithInlineMenu, type InlineMenuDeps } from "./inline-menu.js";

const groups = {
  OpenCode: { OPENCODE_SERVER_VERSION: "API version", OPENCODE_PORT: "Server port", OPENCODE_AUTO_RESTART_ENABLED: "Restart server automatically", OPENCODE_MONITOR_INTERVAL_SEC: "Server check interval (seconds)" },
  Chat: { BOT_LOCALE: "Language", SIMPLEX_BOT_NAME: "Profile name", SIMPLEX_BOT_DESCRIPTION: "Profile description", MESSAGE_FORMAT_MODE: "Message formatting", TRACK_BACKGROUND_SESSIONS: "Track background sessions", MESSAGE_MERGE_WINDOW_MS: "Combine messages within (milliseconds)", SIMPLEX_MESSAGE_TTL_SECONDS: "Disappearing messages (seconds)", SIMPLEX_HISTORY_TTL_SECONDS: "History retention (seconds)", SIMPLEX_STALE_MESSAGE_SECONDS: "Ignore messages older than (seconds)" },
  Lists: { SESSIONS_LIST_LIMIT: "Sessions per page", MESSAGES_LIST_LIMIT: "Messages per page", PROJECTS_LIST_LIMIT: "Projects per page", COMMANDS_LIST_LIMIT: "Commands per page", MODELS_LIST_LIMIT: "Models per page" },
  Tasks: { TASK_LIMIT: "Maximum scheduled tasks", SCHEDULED_TASK_EXECUTION_TIMEOUT_MINUTES: "Task timeout (minutes)", BASH_TOOL_DISPLAY_MAX_LENGTH: "Shell output preview (characters)" },
  Files: { CODE_FILE_MAX_SIZE_KB: "Code file limit (KB)", OUTGOING_DOCUMENT_MAX_SIZE_MB: "Outgoing document limit (MB)", SIMPLEX_MAX_FILE_MB: "Incoming file limit (MB)", FILE_INBOX_RETENTION_DAYS: "Keep inbox files (days)" },
  Logs: { LOG_LEVEL: "Logging detail", LOG_RETENTION: "Log retention" },
};
const options = Object.assign({}, ...Object.values(groups)) as Record<string, string>;
const choices: Record<string, string[]> = {
  OPENCODE_SERVER_VERSION: ["v1", "v2"], OPENCODE_PORT: ["4096", "49374"],
  LOG_LEVEL: ["debug", "info", "warn", "error"], MESSAGE_FORMAT_MODE: ["markdown", "raw"],
  OPENCODE_AUTO_RESTART_ENABLED: ["true", "false"], TRACK_BACKGROUND_SESSIONS: ["true", "false"],
  BOT_LOCALE: getLocaleOptions().map(({ code }) => code),
};
function display(key: string, value: string): string {
  if (key === "BOT_LOCALE") return getLocaleOptions().find(({code}) => code === value)?.label ?? value;
  if (value === "true" || value === "false") return t(value === "true" ? "settings.value.on" : "settings.value.off");
  return value;
}
function current(key: string): string {
  if (key === "OPENCODE_SERVER_VERSION") return config.opencode.serverVersion;
  if (key === "OPENCODE_PORT") {
    const url = new URL(config.opencode.apiUrl);
    return url.port || (url.protocol === "https:" ? "443" : "80");
  }
  return process.env[key] || "Default";
}
const prefix = "settings:runtime";
export async function runtimeView(ctx: ChatContext, deps: InlineMenuDeps, action = "", id = "", value = ""): Promise<void> {
  const keyboard = new InlineKeyboard();
  const button = (label: string, data: string) => keyboard.text(label, `${prefix}:${data}`).row();
  let text = t("settings.runtime.label");
  const metadata: Record<string, string> = {};
  if (action === "group" && Object.hasOwn(groups, id)) {
    text = id;
    for (const [key, label] of Object.entries(groups[id as keyof typeof groups])) button(label, `option:${key}`);
    button(t("messages.button.back"), "home");
  } else if (Object.hasOwn(options, id) && (action === "option" || action === "choose")) {
    const group = Object.entries(groups).find(([, entries]) => Object.hasOwn(entries, id))![0];
    text = `${options[id]} · ${display(id, current(id))}`;
    if (action === "choose" && valid(id, value)) {
      text += ` → ${display(id, value)}\n\nApplying reconnects the bot and may interrupt active work.`;
      metadata.pendingKey = id;
      metadata.pendingValue = value;
      button("Apply and reconnect", "apply");
      button(t("messages.button.back"), `option:${id}`);
    } else {
      for (const choice of choices[id] ?? []) button(display(id, choice), `choose:${id}:${choice}`);
      if (!choices[id] || id === "OPENCODE_PORT") {
        text += id === "OPENCODE_PORT" ? "\nChoose a port below or send a number from 1 to 65535." : "\nSend the new value in this chat.";
        metadata.inputKey = id;
      }
      button(t("messages.button.back"), `group:${group}`);
    }
  } else {
    for (const group of Object.keys(groups)) button(group, `group:${group}`);
  }
  await replyWithInlineMenu(ctx, { menuKind: "settings", text, keyboard, metadata }, deps);
  if (metadata.inputKey) deps.interactionManager.transition({ expectedInput: "mixed" });
}

export async function runtimeText(ctx: ChatContext, deps: InlineMenuDeps): Promise<boolean> {
  const state = deps.interactionManager.getSnapshot();
  const key = state?.metadata.inputKey;
  if (state?.kind !== "inline" || state.metadata.menuKind !== "settings" || typeof key !== "string") return false;
  const value = ctx.message?.text?.trim();
  if (!valid(key, value)) await ctx.reply(t("settings.runtime.invalid"));
  else await runtimeView(ctx, deps, "choose", key, value);
  return true;
}

export async function runtimeCallback(ctx: ChatContext, deps: InlineMenuDeps, data: string): Promise<void> {
  await ctx.answerCallbackQuery();
  const [, , action, id, value] = data.split(":");
  if (action !== "apply") return runtimeView(ctx, deps, action, id, value);
  const meta = deps.interactionManager.getSnapshot()?.metadata;
  if (process.env.SIMPLEX_WORKER_RELOAD !== "1") { await ctx.reply("Runtime changes require the Docker worker launcher."); return; }
  if (typeof meta?.pendingKey !== "string" || typeof meta.pendingValue !== "string" || !saveChatOption(meta.pendingKey, meta.pendingValue)) return;
  deps.interactionManager.clear("runtime_setting_applied");
  await ctx.reply(t("settings.runtime.applying"));
  process.exitCode = 75;
  process.kill(process.pid, "SIGTERM");
}