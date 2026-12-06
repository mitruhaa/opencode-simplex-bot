import { CC, type T } from "@simplex-chat/types";
import type {
  BotCommand,
  ChatApi,
  DownloadedFile,
  EditMessageReplyMarkupOptions,
  EditMessageTextOptions,
  OutgoingFile,
  RichMessage,
  SendDocumentOptions,
  SendMessageOptions,
  SendRichMessageOptions,
  SentMessage,
  SetMyCommandsOptions,
} from "../chat/api.js";
import type { InlineKeyboardMarkup, ReplyMarkup } from "../chat/keyboards.js";
import { t } from "../i18n/index.js";
import { logger } from "../utils/logger.js";
import { ChoiceRegistry } from "./choices.js";
import { CommandMenu } from "./command-menu.js";
import type { SimplexFiles } from "./files.js";
import { richBlocksToSimplex, toSimplexMarkdown, type RichBlockValue } from "./markdown.js";
import type { SimplexPort } from "./port.js";

/** SimpleX rejects texts over ~15.4KB; leave room for the choice lines. */
export const MAX_MESSAGE_BYTES = 12_000;
const MENU_PUBLISH_DELAY_MS = 3_000;
const DIRECT = "direct" as T.ChatType;

export interface SimplexChatApiOptions {
  port: SimplexPort;
  files: SimplexFiles;
  choices: ChoiceRegistry;
  menu: CommandMenu;
  /** The owner's contact id, or null before pairing. */
  getOwnerContactId: () => number | null;
  /** Seconds after which messages disappear; 0 keeps them. */
  messageTtlSeconds: number;
  /** Contact preferences to publish with the command menu. */
  buildPreferences: (commands: T.ChatBotCommand[]) => T.Preferences;
}

class ChatApiError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "ChatApiError";
  }
}

function chatErrorType(error: unknown): string | undefined {
  const chatError = (error as { chatError?: Record<string, unknown> } | null)?.chatError;
  if (!chatError) {
    return undefined;
  }
  const store = chatError.storeError as { type?: string } | undefined;
  const nested = chatError.errorType as { type?: string } | undefined;
  return store?.type ?? nested?.type ?? (chatError.type as string | undefined);
}

function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, "utf-8");
}

/** Cuts text to a byte budget without splitting a character. */
export function truncateToBytes(text: string, maxBytes: number): string {
  if (utf8Bytes(text) <= maxBytes) {
    return text;
  }
  let result = "";
  let used = 0;
  const budget = maxBytes - utf8Bytes("…");
  for (const char of text) {
    const size = utf8Bytes(char);
    if (used + size > budget) {
      break;
    }
    result += char;
    used += size;
  }
  return `${result}…`;
}

function isInlineKeyboard(markup: ReplyMarkup | undefined): markup is InlineKeyboardMarkup {
  return !!markup && "inline_keyboard" in markup;
}

/**
 * The bot's chat operations over SimpleX. Every message goes to the paired owner, so the
 * chat id the handlers pass is not used.
 */
export class SimplexChatApi implements ChatApi {
  /** Message text without choice lines, kept so buttons can be swapped on their own. */
  private readonly bodies = new Map<number, string>();
  private menuTimer: NodeJS.Timeout | null = null;

  constructor(private readonly options: SimplexChatApiOptions) {}

  private ownerContactId(): number {
    const contactId = this.options.getOwnerContactId();
    if (contactId === null) {
      throw new ChatApiError("No paired SimpleX contact to send to");
    }
    return contactId;
  }

  private compose(
    body: string,
    markup: ReplyMarkup | undefined,
  ): { text: string; tokens: number[] } {
    if (!isInlineKeyboard(markup) || markup.inline_keyboard.every((row) => row.length === 0)) {
      return { text: truncateToBytes(body, MAX_MESSAGE_BYTES), tokens: [] };
    }
    const choices = this.options.choices.render(markup);
    const divider = "\n\n---\n\n";
    const budget = MAX_MESSAGE_BYTES - utf8Bytes(choices.text) - divider.length;
    const text = body ? `${truncateToBytes(body, budget)}${divider}${choices.text}` : choices.text;
    return { text, tokens: choices.tokens };
  }

  private noteReplyMarkup(markup: ReplyMarkup | undefined): void {
    if (this.options.menu.applyReplyMarkup(markup)) {
      this.scheduleMenuPublish();
    }
  }

  private scheduleMenuPublish(): void {
    if (this.menuTimer) {
      clearTimeout(this.menuTimer);
    }
    this.menuTimer = setTimeout(() => {
      this.menuTimer = null;
      void this.publishMenu();
    }, MENU_PUBLISH_DELAY_MS);
  }

  /** Sends the current command menu to the owner's client. */
  async publishMenu(): Promise<void> {
    const contactId = this.options.getOwnerContactId();
    if (contactId === null) {
      return;
    }
    try {
      const commands = this.options.menu.build(t("simplex.menu.commands"));
      await this.options.port.chat.apiSetContactPrefs(
        contactId,
        this.options.buildPreferences(commands),
      );
    } catch (error) {
      logger.warn("[SimpleX] Could not update the command menu", error);
    }
  }

  dispose(): void {
    if (this.menuTimer) {
      clearTimeout(this.menuTimer);
      this.menuTimer = null;
    }
  }

  private async sendComposed(messages: T.ComposedMessage[]): Promise<T.AChatItem[]> {
    const contactId = this.ownerContactId();
    const ttl = this.options.messageTtlSeconds > 0 ? this.options.messageTtlSeconds : undefined;
    try {
      const response = await this.options.port.chat.sendChatCmd(
        CC.APISendMessages.cmdString({
          sendRef: { chatType: DIRECT, chatId: contactId },
          liveMessage: false,
          ...(ttl ? { ttl } : {}),
          signMessages: false,
          composedMessages: messages,
        }),
      );
      if (response.type !== "newChatItems") {
        throw new ChatApiError(`Unexpected response to send: ${response.type}`);
      }
      return response.chatItems;
    } catch (error) {
      if (chatErrorType(error) === "largeMsg") {
        throw new ChatApiError("Bad Request: message is too long", error);
      }
      throw error;
    }
  }

  private sent(item: T.AChatItem | undefined): SentMessage {
    if (!item) {
      throw new ChatApiError("SimpleX returned no chat item");
    }
    return {
      message_id: item.chatItem.meta.itemId,
      chat: { id: this.ownerContactId() },
      date: Math.floor(Date.parse(item.chatItem.meta.itemTs) / 1000),
    };
  }

  async sendMessage(
    _chatId: number,
    text: string,
    other?: SendMessageOptions,
  ): Promise<SentMessage> {
    this.noteReplyMarkup(other?.reply_markup);
    const body = toSimplexMarkdown(text, {
      ...other,
      liveCommands: this.options.menu.commandKeywords(),
    });
    return this.sendBody(body, other?.reply_markup);
  }

  private async sendBody(body: string, markup: ReplyMarkup | undefined): Promise<SentMessage> {
    const { text, tokens } = this.compose(body, markup);
    try {
      const [item] = await this.sendComposed([
        { msgContent: { type: "text", text }, mentions: {} },
      ]);
      const sent = this.sent(item);
      this.options.choices.bind(sent.message_id, tokens);
      this.bodies.set(sent.message_id, body);
      return sent;
    } catch (error) {
      this.options.choices.discard(tokens);
      throw error;
    }
  }

  async editMessageText(
    _chatId: number,
    messageId: number,
    text: string | RichMessage,
    other?: EditMessageTextOptions,
  ): Promise<unknown> {
    const body =
      typeof text === "string"
        ? toSimplexMarkdown(text, { ...other, liveCommands: this.options.menu.commandKeywords() })
        : richBlocksToSimplex((text.blocks ?? []) as RichBlockValue[]).text;
    return this.updateBody(messageId, body, other?.reply_markup);
  }

  private async updateBody(
    messageId: number,
    body: string,
    markup: InlineKeyboardMarkup | undefined,
  ): Promise<true> {
    const contactId = this.ownerContactId();
    const { text, tokens } = this.compose(body, markup);
    try {
      await this.options.port.chat.apiUpdateChatItem(
        DIRECT,
        contactId,
        messageId,
        { type: "text", text },
        false,
      );
    } catch (error) {
      this.options.choices.discard(tokens);
      const type = chatErrorType(error);
      if (type === "chatItemNotFound" || type === "invalidChatItemUpdate") {
        throw new ChatApiError("Bad Request: message to edit not found", error);
      }
      if (type === "largeMsg") {
        throw new ChatApiError("Bad Request: message is too long", error);
      }
      throw error;
    }
    // Like Telegram, an edit without buttons removes the old ones.
    this.options.choices.bind(messageId, tokens);
    this.bodies.set(messageId, body);
    return true;
  }

  async editMessageReplyMarkup(
    _chatId: number,
    messageId: number,
    other?: EditMessageReplyMarkupOptions,
  ): Promise<unknown> {
    const body = this.bodies.get(messageId);
    if (body === undefined) {
      this.options.choices.release(messageId);
      return true;
    }
    return this.updateBody(messageId, body, other?.reply_markup);
  }

  async deleteMessage(_chatId: number, messageId: number): Promise<unknown> {
    const contactId = this.ownerContactId();
    this.options.choices.release(messageId);
    this.bodies.delete(messageId);
    try {
      await this.options.port.chat.apiDeleteChatItems(
        DIRECT,
        contactId,
        [messageId],
        "broadcast" as T.CIDeleteMode,
      );
    } catch (error) {
      const type = chatErrorType(error);
      if (type === "chatItemNotFound" || type === "invalidChatItemUpdate") {
        throw new ChatApiError("Bad Request: message to delete not found", error);
      }
      throw error;
    }
    return true;
  }

  async sendDocument(
    _chatId: number,
    document: OutgoingFile,
    other?: SendDocumentOptions,
  ): Promise<SentMessage> {
    this.noteReplyMarkup(other?.reply_markup);
    const caption = other?.caption
      ? truncateToBytes(
          toSimplexMarkdown(other.caption, {
            parse_mode: other.parse_mode,
            entities: other.caption_entities,
          }),
          MAX_MESSAGE_BYTES,
        )
      : "";
    const filePath = await this.options.files.stage(document.data, document.filename);
    try {
      const [item] = await this.sendComposed([
        { fileSource: { filePath }, msgContent: { type: "file", text: caption }, mentions: {} },
      ]);
      this.options.files.cleanupAfterSend(item?.chatItem.file?.fileId, filePath);
      return this.sent(item);
    } catch (error) {
      this.options.files.cleanupAfterSend(undefined, filePath);
      throw error;
    }
  }

  private async sendImage(image: OutgoingFile): Promise<void> {
    const preview = await this.options.port.imagePreview(image.data);
    const filePath = await this.options.files.stage(image.data, image.filename);
    try {
      const msgContent: T.MsgContent = preview
        ? { type: "image", text: "", image: preview }
        : { type: "file", text: "" };
      const [item] = await this.sendComposed([
        { fileSource: { filePath }, msgContent, mentions: {} },
      ]);
      this.options.files.cleanupAfterSend(item?.chatItem.file?.fileId, filePath);
    } catch (error) {
      this.options.files.cleanupAfterSend(undefined, filePath);
      throw error;
    }
  }

  async sendRichMessage(
    _chatId: number,
    message: RichMessage,
    other?: SendRichMessageOptions,
  ): Promise<SentMessage> {
    this.noteReplyMarkup(other?.reply_markup);
    const { text, images } = richBlocksToSimplex((message.blocks ?? []) as RichBlockValue[]);
    const sent = await this.sendBody(text || " ", other?.reply_markup);
    for (const image of images) {
      if (isOutgoingFile(image)) {
        await this.sendImage(image);
      }
    }
    return sent;
  }

  async sendChatAction(): Promise<unknown> {
    return true;
  }

  async setMyCommands(commands: BotCommand[], other?: SetMyCommandsOptions): Promise<unknown> {
    // Clearing the commands of other chats (a Telegram concern) has no SimpleX meaning.
    if (other?.scope?.type === "chat" && commands.length === 0) {
      return true;
    }
    if (this.options.menu.setCommands(commands)) {
      this.scheduleMenuPublish();
    }
    return true;
  }

  async downloadFile(fileId: string): Promise<DownloadedFile> {
    return this.options.files.receive(Number(fileId));
  }

  async react(messageId: number, emoji: string): Promise<void> {
    const contactId = this.ownerContactId();
    await this.options.port.chat.apiChatItemReaction(DIRECT, contactId, messageId, true, {
      type: "emoji",
      emoji,
    } as T.MsgReaction);
  }
}

function isOutgoingFile(value: unknown): value is OutgoingFile {
  return (
    typeof value === "object" &&
    value !== null &&
    "data" in value &&
    "filename" in value &&
    (value as { data: unknown }).data instanceof Uint8Array
  );
}
