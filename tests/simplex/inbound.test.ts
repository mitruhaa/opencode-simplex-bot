import { describe, expect, it, vi } from "vitest";
import type { T } from "@simplex-chat/types";
import { InlineKeyboard, Keyboard } from "../../src/chat/keyboards.js";
import { ChoiceRegistry } from "../../src/simplex/choices.js";
import { CommandMenu } from "../../src/simplex/command-menu.js";
import type { SimplexFiles } from "../../src/simplex/files.js";
import { guessMimeType, handleNewChatItems, type InboundDeps } from "../../src/simplex/inbound.js";
import { RelayClock } from "../../src/simplex/relay-clock.js";
import type { SimplexUpdate } from "../../src/simplex/router.js";
import { logger } from "../../src/utils/logger.js";

const OWNER = 7;
const NOW = Date.parse("2026-12-01T10:00:00Z");

function item(
  msgContent: Record<string, unknown>,
  options: { contactId?: number; itemId?: number; ageSeconds?: number; file?: object } = {},
): T.AChatItem {
  return {
    chatInfo: { type: "direct", contact: { contactId: options.contactId ?? OWNER } },
    chatItem: {
      chatDir: { type: "directRcv" },
      meta: {
        itemId: options.itemId ?? 1,
        itemTs: new Date(NOW - (options.ageSeconds ?? 0) * 1000).toISOString(),
      },
      content: { type: "rcvMsgContent", msgContent },
      ...(options.file ? { file: options.file } : {}),
    },
  } as unknown as T.AChatItem;
}

function setup() {
  const updates: SimplexUpdate[] = [];
  const files = { offer: vi.fn() };
  const deps: InboundDeps = {
    getOwnerContactId: () => OWNER,
    choices: new ChoiceRegistry(1),
    menu: new CommandMenu(),
    files: files as unknown as SimplexFiles,
    dispatch: async (update) => {
      updates.push(update);
    },
    notifyStaleChoice: vi.fn().mockResolvedValue(undefined),
    onStaleMessage: vi.fn(),
    onFreshMessage: vi.fn(),
    relayClock: new RelayClock({
      aheadMs: 0,
      maxWaitMs: 300_000,
      pairedAt: () => NaN,
      save: vi.fn(),
    }),
    receivedAt: NOW,
  };
  return { deps, updates, files };
}

describe("simplex/inbound", () => {
  it("passes the owner's text on as a message", async () => {
    const { deps, updates } = setup();

    await handleNewChatItems([item({ type: "text", text: "fix the bug" }, { itemId: 3 })], deps);

    expect(updates).toEqual([
      {
        message: {
          message_id: 3,
          date: Math.floor(NOW / 1000),
          chat: { id: 1, type: "private" },
          text: "fix the bug",
        },
      },
    ]);
    expect(deps.onFreshMessage).toHaveBeenCalled();
  });

  it("ignores everyone but the owner, and everything before pairing", async () => {
    const { deps, updates } = setup();

    await handleNewChatItems([item({ type: "text", text: "hi" }, { contactId: 99 })], deps);
    await handleNewChatItems([item({ type: "text", text: "hi" })], {
      ...deps,
      getOwnerContactId: () => null,
    });

    expect(updates).toEqual([]);
  });

  it("skips messages older than the stale limit", async () => {
    const { deps, updates } = setup();

    await handleNewChatItems([item({ type: "text", text: "old" }, { ageSeconds: 301 })], deps);

    expect(updates).toEqual([]);
    expect(deps.onStaleMessage).toHaveBeenCalledWith(301);
  });

  it("logs both clocks for a skipped message, so a wrong local clock can be told apart", async () => {
    const { deps } = setup();
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});

    await handleNewChatItems([item({ type: "text", text: "hi" }, { ageSeconds: 3600 })], deps);

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        "relayTime=2026-12-01T09:00:00.000Z, localTime=2026-12-01T10:00:00.000Z",
      ),
    );
    warn.mockRestore();
  });

  it("turns a tapped choice into a callback query on the menu message", async () => {
    const { deps, updates } = setup();
    const { tokens } = deps.choices.render(new InlineKeyboard().text("Allow", "permission:once"));
    deps.choices.bind(50, tokens);

    await handleNewChatItems([item({ type: "text", text: "/1 Allow" })], deps);

    expect(updates).toEqual([
      {
        callbackQuery: {
          data: "permission:once",
          message: { message_id: 50, chat: { id: 1, type: "private" } },
        },
      },
    ]);
  });

  it("answers a tap on a menu that is gone", async () => {
    const { deps, updates } = setup();

    await handleNewChatItems([item({ type: "text", text: "/9 Old" })], deps);

    expect(updates).toEqual([]);
    expect(deps.notifyStaleChoice).toHaveBeenCalled();
  });

  it("turns a menu command back into the keyboard button text", async () => {
    const { deps, updates } = setup();
    deps.menu.applyReplyMarkup(new Keyboard().text("🧠 gpt-5").text("📊 5%"));

    await handleNewChatItems([item({ type: "text", text: "/k2" })], deps);

    expect(updates[0]?.message?.text).toBe("📊 5%");
  });

  it("offers images and files for download with their metadata", async () => {
    const { deps, updates, files } = setup();

    await handleNewChatItems(
      [
        item(
          { type: "image", text: "look", image: "data:" },
          { file: { fileId: 4, fileName: "a.png", fileSize: 10 } },
        ),
        item(
          { type: "file", text: "" },
          { itemId: 2, file: { fileId: 5, fileName: "r.pdf", fileSize: 20 } },
        ),
      ],
      deps,
    );

    expect(files.offer).toHaveBeenCalledWith(4, { fileName: "a.png", fileSize: 10 });
    expect(updates[0]?.message).toMatchObject({
      caption: "look",
      photo: [{ file_id: "4", file_size: 10 }],
      media_group_id: "simplex-1",
    });
    expect(updates[1]?.message).toMatchObject({
      document: { file_id: "5", file_name: "r.pdf", file_size: 20, mime_type: "application/pdf" },
      media_group_id: "simplex-1",
    });
  });

  it("marks voice messages so the unsupported-message reply handles them", async () => {
    const { deps, updates } = setup();

    await handleNewChatItems([item({ type: "voice", text: "", duration: 3 })], deps);

    expect(updates[0]?.message && "voice" in updates[0].message).toBe(true);
  });

  it("guesses common MIME types from file names", () => {
    expect(guessMimeType("Report.PDF")).toBe("application/pdf");
    expect(guessMimeType("notes")).toBeUndefined();
  });
});
