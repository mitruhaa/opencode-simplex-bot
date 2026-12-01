import type { ChatContext } from "../../chat/context.js";
import { t } from "../../i18n/index.js";

export async function replyBusyBlocked(ctx: ChatContext): Promise<void> {
  const message = t("bot.session_busy");

  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery({ text: message }).catch(() => {});
    return;
  }

  if (ctx.chat) {
    await ctx.reply(message).catch(() => {});
  }
}
