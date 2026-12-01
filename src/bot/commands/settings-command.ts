import type { CommandChatContext } from "../../chat/context.js";
import { buildSettingsMenuView } from "../menus/settings-menu.js";
import { replyWithInlineMenu, type InlineMenuDeps } from "../menus/inline-menu.js";

export async function settingsCommand(
  ctx: CommandChatContext,
  deps: InlineMenuDeps,
): Promise<void> {
  const { text, keyboard } = buildSettingsMenuView();

  await replyWithInlineMenu(ctx, {
    menuKind: "settings",
    text,
    keyboard,
  }, deps);
}
