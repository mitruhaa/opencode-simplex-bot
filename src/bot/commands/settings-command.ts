import type { CommandChatContext } from "../../chat/context.js";
import { privateOption, saveChatOption } from "../../runtime/chat-options.js";
import { runtimeView } from "../menus/runtime-settings.js";
import { t } from "../../i18n/index.js";
import { buildSettingsMenuView } from "../menus/settings-menu.js";
import { replyWithInlineMenu, type InlineMenuDeps } from "../menus/inline-menu.js";

export async function settingsCommand(
  ctx: CommandChatContext,
  deps: InlineMenuDeps,
): Promise<void> {
  if (typeof ctx.match === "string" && ctx.match.trim()) {
    const args = ctx.match.trim();
    if (args === "runtime") {
      await runtimeView(ctx, deps);
      return;
    }
    const [, key, value] = /^set\s+([A-Z_]+)\s+(.+)$/.exec(args) ?? [];
    if (!key || !value || privateOption(key) || process.env.SIMPLEX_WORKER_RELOAD !== "1") {
      await ctx.reply(t("settings.runtime.help"));
      return;
    }
    if (!saveChatOption(key, value)) {
      await ctx.reply(t("settings.runtime.invalid"));
      return;
    }
    await ctx.reply(t("settings.runtime.applying"));
    process.exitCode = 75;
    process.kill(process.pid, "SIGTERM");
    return;
  }
  const { text, keyboard } = buildSettingsMenuView();

  await replyWithInlineMenu(ctx, {
    menuKind: "settings",
    text,
    keyboard,
  }, deps);
}
