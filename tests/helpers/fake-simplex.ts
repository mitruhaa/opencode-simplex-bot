import { vi } from "vitest";
import type { SimplexChat, SimplexPort } from "../../src/simplex/port.js";

/** A SimpleX chat item as the bot's sends come back from `/_send`. */
export function sentItem(itemId: number, fileId?: number) {
  return {
    chatInfo: { type: "direct" },
    chatItem: {
      meta: { itemId, itemTs: "2026-12-01T10:00:00Z" },
      ...(fileId === undefined ? {} : { file: { fileId } }),
    },
  };
}

/** An error shaped like the SimpleX core's command errors. */
export function chatError(type: string): Error {
  return Object.assign(new Error("Chat command error (see chatError property)"), {
    chatError: { type: "errorStore", storeError: { type } },
  });
}

export interface FakeSimplex {
  chat: SimplexChat & {
    sendChatCmd: ReturnType<typeof vi.fn>;
    apiUpdateChatItem: ReturnType<typeof vi.fn>;
    apiDeleteChatItems: ReturnType<typeof vi.fn>;
    apiChatItemReaction: ReturnType<typeof vi.fn>;
    apiReceiveFile: ReturnType<typeof vi.fn>;
    apiSetContactPrefs: ReturnType<typeof vi.fn>;
    apiListContacts: ReturnType<typeof vi.fn>;
    apiDeleteChat: ReturnType<typeof vi.fn>;
    wait: ReturnType<typeof vi.fn>;
  };
  port: SimplexPort;
  /** The commands passed to `sendChatCmd`, in order. */
  commands: () => string[];
  /** The composed messages of every `/_send` command, in order. */
  sentMessages: () => Array<{
    msgContent: { type: string; text: string };
    fileSource?: { filePath: string };
  }>;
}

export function createFakeSimplex(): FakeSimplex {
  let nextItemId = 100;
  const sendChatCmd = vi.fn(async (command: string) => {
    if (command.startsWith("/_send ")) {
      const messages = JSON.parse(command.slice(command.indexOf(" json ") + 6)) as unknown[];
      return { type: "newChatItems", chatItems: messages.map(() => sentItem(nextItemId++)) };
    }
    return { type: "cmdOk" };
  });
  const chat = {
    sendChatCmd,
    apiUpdateChatItem: vi.fn().mockResolvedValue({}),
    apiDeleteChatItems: vi.fn().mockResolvedValue([]),
    apiChatItemReaction: vi.fn().mockResolvedValue({}),
    apiReceiveFile: vi.fn().mockResolvedValue({}),
    apiCancelFile: vi.fn().mockResolvedValue(undefined),
    apiSetContactPrefs: vi.fn().mockResolvedValue(undefined),
    apiListContacts: vi.fn().mockResolvedValue([]),
    apiDeleteChat: vi.fn().mockResolvedValue(undefined),
    wait: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(),
    off: vi.fn(),
  };
  const port: SimplexPort = {
    chat: chat as unknown as SimplexChat,
    userId: 1,
    imagePreview: vi.fn().mockResolvedValue("data:image/jpg;base64,AAAA"),
  };
  const commands = () => sendChatCmd.mock.calls.map((call) => String(call[0]));
  return {
    chat: chat as unknown as FakeSimplex["chat"],
    port,
    commands,
    sentMessages: () =>
      commands()
        .filter((command) => command.startsWith("/_send "))
        .flatMap((command) => JSON.parse(command.slice(command.indexOf(" json ") + 6))),
  };
}
