import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OutgoingFile } from "../../src/chat/api.js";
import { InlineKeyboard, Keyboard } from "../../src/chat/keyboards.js";
import { SimplexChatApi, truncateToBytes } from "../../src/simplex/api.js";
import { ChoiceRegistry } from "../../src/simplex/choices.js";
import { CommandMenu } from "../../src/simplex/command-menu.js";
import type { SimplexFiles } from "../../src/simplex/files.js";
import {
  chatError,
  createFakeSimplex,
  sentItem,
  type FakeSimplex,
} from "../helpers/fake-simplex.js";

const OWNER = 7;

function createFiles() {
  return {
    stage: vi.fn(async (_data: Uint8Array, name: string) => `/staged/${name}`),
    cleanupAfterSend: vi.fn(),
    receive: vi.fn(),
  };
}

describe("simplex/api", () => {
  let fake: FakeSimplex;
  let choices: ChoiceRegistry;
  let menu: CommandMenu;
  let files: ReturnType<typeof createFiles>;
  let owner: number | null;

  function createApi(messageTtlSeconds = 0) {
    return new SimplexChatApi({
      port: fake.port,
      files: files as unknown as SimplexFiles,
      choices,
      menu,
      getOwnerContactId: () => owner,
      messageTtlSeconds,
      buildPreferences: (commands) => ({ commands }),
    });
  }

  beforeEach(() => {
    fake = createFakeSimplex();
    choices = new ChoiceRegistry(1);
    menu = new CommandMenu();
    files = createFiles();
    owner = OWNER;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends converted text to the owner and returns the chat item id", async () => {
    const api = createApi();

    const sent = await api.sendMessage(1, "<b>Done</b> /now", { parse_mode: "HTML" });

    expect(sent).toMatchObject({ message_id: 100, chat: { id: OWNER } });
    expect(fake.commands()[0]).toMatch(new RegExp(`^/_send @${OWNER} json `));
    expect(fake.sentMessages()[0]?.msgContent).toEqual({ type: "text", text: "*Done* \\/now" });
  });

  it("adds a disappearing-message timer when configured", async () => {
    await createApi(3600).sendMessage(1, "hi");

    expect(fake.commands()[0]).toContain(`/_send @${OWNER} ttl=3600 json`);
  });

  it("refuses to send before pairing", async () => {
    owner = null;

    await expect(createApi().sendMessage(1, "hi")).rejects.toThrow(/No paired SimpleX contact/);
    expect(fake.commands()).toEqual([]);
  });

  it("appends tappable choices and binds them to the sent message", async () => {
    const api = createApi();

    await api.sendMessage(1, "Allow?", {
      reply_markup: new InlineKeyboard().text("Yes", "p:once").text("No", "p:reject"),
    });

    expect(fake.sentMessages()[0]?.msgContent.text).toBe("Allow?\n\n---\n\n/'1 Yes'\n\n/'2 No'");
    expect(choices.resolve("/'2 No'")).toEqual({
      kind: "choice",
      data: "p:reject",
      messageId: 100,
    });
  });

  it("forgets choices when the send fails", async () => {
    fake.chat.sendChatCmd.mockRejectedValueOnce(new Error("offline"));

    await expect(
      createApi().sendMessage(1, "Allow?", { reply_markup: new InlineKeyboard().text("Yes", "y") }),
    ).rejects.toThrow("offline");
    expect(choices.resolve("/1")).toEqual({ kind: "stale" });
  });

  it("maps an oversized message to a too-long error", async () => {
    fake.chat.sendChatCmd.mockRejectedValueOnce(chatError("largeMsg"));

    await expect(createApi().sendMessage(1, "x")).rejects.toThrow("message is too long");
  });

  it("publishes reply keyboard buttons as the command menu after a short delay", async () => {
    vi.useFakeTimers();
    const api = createApi();

    await api.sendMessage(1, "Ready", {
      reply_markup: new Keyboard().text("🧠 model").text("📊 5%"),
    });
    expect(fake.chat.apiSetContactPrefs).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3_000);

    expect(fake.chat.apiSetContactPrefs).toHaveBeenCalledWith(OWNER, {
      commands: [
        { type: "command", keyword: "k1", label: "🧠 model" },
        { type: "command", keyword: "k2", label: "📊 5%" },
      ],
    });
    api.dispose();
  });

  it("publishes the slash commands, but ignores clearing another chat's commands", async () => {
    vi.useFakeTimers();
    const api = createApi();

    await api.setMyCommands([], { scope: { type: "chat", chat_id: 99 } });
    await api.setMyCommands([{ command: "status", description: "Status" }]);
    await vi.advanceTimersByTimeAsync(3_000);

    expect(fake.chat.apiSetContactPrefs).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(fake.chat.apiSetContactPrefs.mock.calls[0])).toContain(
      '"keyword":"status"',
    );
    api.dispose();
  });

  it("edits text and drops the buttons when the edit has none", async () => {
    const api = createApi();
    await api.sendMessage(1, "Pick", { reply_markup: new InlineKeyboard().text("A", "a") });

    await api.editMessageText(1, 100, "Picked A");

    expect(fake.chat.apiUpdateChatItem).toHaveBeenCalledWith(
      "direct",
      OWNER,
      100,
      { type: "text", text: "Picked A" },
      false,
    );
    expect(choices.resolve("/1")).toEqual({ kind: "stale" });
  });

  it("re-renders buttons on the stored text when only the markup changes", async () => {
    const api = createApi();
    await api.sendMessage(1, "Pick", { reply_markup: new InlineKeyboard().text("A", "a") });

    await api.editMessageReplyMarkup(1, 100, { reply_markup: new InlineKeyboard().text("B", "b") });

    expect(fake.chat.apiUpdateChatItem).toHaveBeenLastCalledWith(
      "direct",
      OWNER,
      100,
      { type: "text", text: "Pick\n\n---\n\n/'2 B'" },
      false,
    );
  });

  it.each(["chatItemNotFound", "invalidChatItemUpdate"])(
    "reports a missing message on edit and delete (%s)",
    async (type) => {
      const api = createApi();
      fake.chat.apiUpdateChatItem.mockRejectedValueOnce(chatError(type));
      fake.chat.apiDeleteChatItems.mockRejectedValueOnce(chatError(type));

      await expect(api.editMessageText(1, 5, "x")).rejects.toThrow("message to edit not found");
      await expect(api.deleteMessage(1, 5)).rejects.toThrow("message to delete not found");
    },
  );

  it("deletes for everyone and releases the message's buttons", async () => {
    const api = createApi();
    await api.sendMessage(1, "Pick", { reply_markup: new InlineKeyboard().text("A", "a") });

    await api.deleteMessage(1, 100);

    expect(fake.chat.apiDeleteChatItems).toHaveBeenCalledWith("direct", OWNER, [100], "broadcast");
    expect(choices.resolve("/1")).toEqual({ kind: "stale" });
  });

  it("sends documents from a staged file and cleans it up after upload", async () => {
    fake.chat.sendChatCmd.mockResolvedValueOnce({
      type: "newChatItems",
      chatItems: [sentItem(55, 9)],
    });

    const sent = await createApi().sendDocument(1, new OutgoingFile(Buffer.from("d"), "r.txt"), {
      caption: "<i>report</i>",
      parse_mode: "HTML",
    });

    expect(sent.message_id).toBe(55);
    expect(fake.sentMessages()[0]).toMatchObject({
      fileSource: { filePath: "/staged/r.txt" },
      msgContent: { type: "file", text: "_report_" },
    });
    expect(files.cleanupAfterSend).toHaveBeenCalledWith(9, "/staged/r.txt");
  });

  it("sends a rich reply as text, then its photos as images", async () => {
    await createApi().sendRichMessage(1, {
      blocks: [
        { type: "paragraph", text: "Chart:" },
        {
          type: "photo",
          photo: { type: "photo", media: new OutgoingFile(Buffer.from("png"), "c.png") },
        },
      ],
    });

    const sent = fake.sentMessages();
    expect(sent[0]?.msgContent).toEqual({ type: "text", text: "Chart:" });
    expect(sent[1]).toMatchObject({
      fileSource: { filePath: "/staged/c.png" },
      msgContent: { type: "image", image: "data:image/jpg;base64,AAAA" },
    });
  });

  it("falls back to a file when no image preview can be made", async () => {
    vi.mocked(fake.port.imagePreview).mockResolvedValueOnce(null);

    await createApi().sendRichMessage(1, {
      blocks: [
        {
          type: "photo",
          photo: { type: "photo", media: new OutgoingFile(Buffer.from("x"), "x.png") },
        },
      ],
    });

    expect(fake.sentMessages()[1]?.msgContent.type).toBe("file");
  });

  it("downloads files through the file store", async () => {
    files.receive.mockResolvedValue({ buffer: Buffer.from("x"), filePath: "a.txt" });

    await expect(createApi().downloadFile("12")).resolves.toEqual({
      buffer: Buffer.from("x"),
      filePath: "a.txt",
    });
    expect(files.receive).toHaveBeenCalledWith(12);
  });

  it("cuts text to a byte budget without splitting characters", () => {
    expect(truncateToBytes("abc", 10)).toBe("abc");
    expect(truncateToBytes("😀😀😀", 9)).toBe("😀…");
    expect(Buffer.byteLength(truncateToBytes("é".repeat(100), 21))).toBeLessThanOrEqual(21);
  });
});
