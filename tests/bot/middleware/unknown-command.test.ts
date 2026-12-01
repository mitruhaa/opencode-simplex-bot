import type { ChatContext, ChatNext } from "../../../src/chat/context.js";
import { describe, expect, it, vi } from "vitest";
import { unknownCommandMiddleware } from "../../../src/bot/middleware/unknown-command.js";
import { t } from "../../../src/i18n/index.js";

function createTextContext(text: string): ChatContext {
  return {
    message: { text } as ChatContext["message"],
    reply: vi.fn().mockResolvedValue(undefined),
  } as unknown as ChatContext;
}

describe("unknownCommandMiddleware", () => {
  it("replies for unknown slash command in idle flow", async () => {
    const ctx = createTextContext("/foobar");
    const next: ChatNext = vi.fn().mockResolvedValue(undefined);

    await unknownCommandMiddleware(ctx, next);

    expect(next).not.toHaveBeenCalled();
    expect(ctx.reply).toHaveBeenCalledWith(
      t("bot.unknown_command", {
        command: "/foobar",
      }),
    );
  });

  it("passes through known command", async () => {
    const ctx = createTextContext("/status");
    const next: ChatNext = vi.fn().mockResolvedValue(undefined);

    await unknownCommandMiddleware(ctx, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(ctx.reply).not.toHaveBeenCalled();
  });

  it("passes through known command with bot mention", async () => {
    const ctx = createTextContext("/help@MyBot");
    const next: ChatNext = vi.fn().mockResolvedValue(undefined);

    await unknownCommandMiddleware(ctx, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(ctx.reply).not.toHaveBeenCalled();
  });

  it("passes through non-command text", async () => {
    const ctx = createTextContext("hello there");
    const next: ChatNext = vi.fn().mockResolvedValue(undefined);

    await unknownCommandMiddleware(ctx, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(ctx.reply).not.toHaveBeenCalled();
  });
});
