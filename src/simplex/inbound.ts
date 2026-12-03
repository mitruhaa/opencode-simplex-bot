import type { T } from "@simplex-chat/types";
import type { ChatMessage } from "../chat/context.js";
import { t } from "../i18n/index.js";
import { logger } from "../utils/logger.js";
import type { ChoiceRegistry } from "./choices.js";
import type { CommandMenu } from "./command-menu.js";
import type { SimplexFiles } from "./files.js";
import type { RelayClock } from "./relay-clock.js";
import { OWNER_CHAT, type SimplexUpdate } from "./router.js";

/**
 * Turns chat items the owner sent into updates for the router. Items from anyone else,
 * and anything older than the stale limit, never reach the handlers.
 */

export interface InboundDeps {
  getOwnerContactId: () => number | null;
  choices: ChoiceRegistry;
  menu: CommandMenu;
  files: SimplexFiles;
  dispatch: (update: SimplexUpdate) => Promise<void>;
  /** Tells the owner that a tapped button belongs to a menu that is gone. */
  notifyStaleChoice: () => Promise<void>;
  onStaleMessage: (ageSeconds: number) => void;
  onFreshMessage: () => void;
  relayClock: Pick<RelayClock, "isStale">;
  /** When the event arrived, on the local clock. */
  receivedAt: number;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  xml: "application/xml",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export function guessMimeType(fileName: string): string | undefined {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension];
}

function contactIdOf(chatInfo: T.ChatInfo): number | null {
  return chatInfo.type === "direct" ? chatInfo.contact.contactId : null;
}

function toMessage(item: T.ChatItem, msgContent: T.MsgContent, files: SimplexFiles): ChatMessage {
  const message: ChatMessage = {
    message_id: item.meta.itemId,
    date: Math.floor(Date.parse(item.meta.itemTs) / 1000),
    chat: OWNER_CHAT,
  };
  const text = msgContent.text;
  const file = item.file;

  if (file && (msgContent.type === "image" || msgContent.type === "file")) {
    files.offer(file.fileId, { fileName: file.fileName, fileSize: file.fileSize });
    if (text) {
      message.caption = text;
    }
    if (msgContent.type === "image") {
      message.photo = [{ file_id: String(file.fileId), file_size: file.fileSize }];
    } else {
      const mimeType = guessMimeType(file.fileName);
      message.document = {
        file_id: String(file.fileId),
        file_name: file.fileName,
        file_size: file.fileSize,
        ...(mimeType ? { mime_type: mimeType } : {}),
      };
    }
    return message;
  }

  if (msgContent.type === "voice" || msgContent.type === "video") {
    // Unsupported content; the handlers answer it by field name.
    return Object.assign(message, { [msgContent.type]: {} });
  }

  message.text = text;
  return message;
}

/** Handles one `newChatItems` event. */
export async function handleNewChatItems(items: T.AChatItem[], deps: InboundDeps): Promise<void> {
  const ownerContactId = deps.getOwnerContactId();
  const fresh: Array<{ item: T.ChatItem; content: T.MsgContent }> = [];

  for (const { chatInfo, chatItem } of items) {
    if (chatItem.content.type !== "rcvMsgContent") {
      continue;
    }
    const contactId = contactIdOf(chatInfo);
    if (ownerContactId === null || contactId !== ownerContactId) {
      logger.warn(
        `[SimpleX] Ignored a message from a chat that is not the owner: type=${chatInfo.type}`,
      );
      continue;
    }
    // itemTs is set by the SMP relay, not by this machine's clock.
    const relayTime = Date.parse(chatItem.meta.itemTs);
    if (deps.relayClock.isStale(relayTime, deps.receivedAt)) {
      const ageSeconds = Math.floor((deps.receivedAt - relayTime) / 1000);
      logger.warn(
        `[SimpleX] Ignored a stale message: ageSeconds=${ageSeconds}, itemId=${chatItem.meta.itemId}, ` +
          `relayTime=${chatItem.meta.itemTs}, localTime=${new Date(deps.receivedAt).toISOString()}. ` +
          "If it was just sent, the clock of this machine is ahead.",
      );
      deps.onStaleMessage(ageSeconds);
      continue;
    }
    deps.onFreshMessage();
    fresh.push({ item: chatItem, content: chatItem.content.msgContent });
  }

  // Several media items sent together play the part of a Telegram album.
  const mediaCount = fresh.filter(
    ({ content }) => content.type === "image" || content.type === "file",
  ).length;
  const mediaGroupId = mediaCount > 1 ? `simplex-${fresh[0]?.item.meta.itemId ?? 0}` : undefined;

  for (const { item, content } of fresh) {
    const text = content.type === "text" || content.type === "link" ? content.text : undefined;

    if (text !== undefined) {
      const choice = deps.choices.resolve(text);
      if (choice.kind === "choice") {
        await deps.dispatch({
          callbackQuery: {
            data: choice.data,
            message: { message_id: choice.messageId, chat: OWNER_CHAT },
          },
        });
        continue;
      }
      if (choice.kind === "stale") {
        await deps.notifyStaleChoice();
        continue;
      }
      const label = deps.menu.resolveKeyboardCommand(text);
      if (label !== null) {
        const message = toMessage(item, content, deps.files);
        message.text = label;
        await deps.dispatch({ message });
        continue;
      }
    }

    const message = toMessage(item, content, deps.files);
    if (mediaGroupId && (message.photo || message.document)) {
      message.media_group_id = mediaGroupId;
    }
    await deps.dispatch({ message });
  }
}

export function staleChoiceText(): string {
  return t("inline.inactive_callback");
}
