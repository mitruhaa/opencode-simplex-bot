import { describe, expect, it, vi } from "vitest";
import type { ChatApi } from "../../src/chat/api.js";
import type { ChatContext } from "../../src/chat/context.js";
import { OWNER_CHAT, SimplexRouter } from "../../src/simplex/router.js";

function createApi() {
  return {
    sendMessage: vi.fn().mockResolvedValue({ message_id: 1, chat: { id: 1 } }),
    editMessageText: vi.fn().mockResolvedValue(true),
    editMessageReplyMarkup: vi.fn().mockResolvedValue(true),
    deleteMessage: vi.fn().mockResolvedValue(true),
    sendDocument: vi.fn().mockResolvedValue({ message_id: 2, chat: { id: 1 } }),
  };
}

function message(text: string) {
  return { message_id: 9, date: 0, chat: OWNER_CHAT, text };
}

describe("simplex/router", () => {
  it("routes commands with their arguments and passes other text on", async () => {
    const router = new SimplexRouter(createApi() as unknown as ChatApi);
    const seen: string[] = [];
    router.command("ls", (ctx) => {
      seen.push(`ls:${String(ctx.match)}`);
    });
    router.on("message:text", (ctx) => {
      seen.push(`text:${ctx.message.text}`);
    });

    await router.handle({ message: message("/ls src/app") });
    await router.handle({ message: message("/LS") });
    await router.handle({ message: message("/lsx") });
    await router.handle({ message: message("hello") });

    expect(seen).toEqual(["ls:src/app", "ls:", "text:/lsx", "text:hello"]);
  });

  it("matches text triggers and exposes the match", async () => {
    const router = new SimplexRouter(createApi() as unknown as ChatApi);
    const matches: string[] = [];
    router.hears(/^🧠 (.+)$/, (ctx) => {
      matches.push(ctx.match[1] ?? "");
    });

    await router.handle({ message: message("🧠 gpt-5") });
    await router.handle({ message: message("other") });

    expect(matches).toEqual(["gpt-5"]);
  });

  it("runs middleware in order and stops when next is not called", async () => {
    const router = new SimplexRouter(createApi() as unknown as ChatApi);
    const order: string[] = [];
    router.use(async (_ctx, next) => {
      order.push("first");
      await next();
      order.push("first-after");
    });
    router.use(() => {
      order.push("guard");
    });
    router.on("message", () => {
      order.push("never");
    });

    await router.handle({ message: message("x") });

    expect(order).toEqual(["first", "guard", "first-after"]);
  });

  it("filters photos, documents and callback queries", async () => {
    const router = new SimplexRouter(createApi() as unknown as ChatApi);
    const seen: string[] = [];
    router.on("message:photo", () => void seen.push("photo"));
    router.on("message:document", () => void seen.push("document"));
    router.on("callback_query:data", (ctx) => void seen.push(`callback:${ctx.callbackQuery.data}`));

    await router.handle({ message: { ...message(""), photo: [{ file_id: "1" }] } });
    await router.handle({ message: { ...message(""), document: { file_id: "2" } } });
    await router.handle({
      callbackQuery: { data: "a:b", message: { message_id: 5, chat: OWNER_CHAT } },
    });

    expect(seen).toEqual(["photo", "document", "callback:a:b"]);
  });

  it("acts on the message a tapped button belongs to", async () => {
    const api = createApi();
    const router = new SimplexRouter(api as unknown as ChatApi);
    let context: ChatContext | undefined;
    router.on("callback_query:data", (ctx) => {
      context = ctx;
    });

    await router.handle({
      callbackQuery: { data: "x", message: { message_id: 42, chat: OWNER_CHAT } },
    });
    await context?.editMessageText("updated");
    await context?.deleteMessage();

    expect(api.editMessageText).toHaveBeenCalledWith(OWNER_CHAT.id, 42, "updated", undefined);
    expect(api.deleteMessage).toHaveBeenCalledWith(OWNER_CHAT.id, 42);
  });

  it("turns only notable callback answers into chat messages", async () => {
    const api = createApi();
    const router = new SimplexRouter(
      api as unknown as ChatApi,
      (text, alert) => alert || text === "stale",
    );
    let context: ChatContext | undefined;
    router.on("callback_query:data", (ctx) => {
      context = ctx;
    });
    await router.handle({
      callbackQuery: { data: "x", message: { message_id: 1, chat: OWNER_CHAT } },
    });

    await context?.answerCallbackQuery({ text: "Saved" });
    await context?.answerCallbackQuery();
    await context?.answerCallbackQuery({ text: "stale" });
    await context?.answerCallbackQuery({ text: "Not configured", show_alert: true });

    expect(api.sendMessage.mock.calls.map((call) => call[1])).toEqual(["stale", "Not configured"]);
  });

  it("logs handler errors instead of throwing", async () => {
    const router = new SimplexRouter(createApi() as unknown as ChatApi);
    router.use(() => {
      throw new Error("boom");
    });

    await expect(router.handle({ message: message("x") })).resolves.toBeUndefined();
  });

  it("rejects filters it does not support", () => {
    const router = new SimplexRouter(createApi() as unknown as ChatApi);

    expect(() => (router.on as (filter: string) => void)("message:voice")).toThrow(/Unsupported/);
  });
});
