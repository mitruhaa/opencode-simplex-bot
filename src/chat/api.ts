import type { RichMessage } from "./rich-message.js";
import type { InlineKeyboardMarkup, ReplyMarkup } from "./keyboards.js";

/**
 * The chat operations the bot uses, independent of the transport behind them.
 *
 * Method names and option fields follow the Telegram Bot API so the existing handlers keep
 * their shape; a transport implements them in its own way.
 */

export type ParseMode = "HTML" | "Markdown" | "MarkdownV2";

export interface MessageEntity {
  type: string;
  offset: number;
  length: number;
  url?: string;
  language?: string;
  custom_emoji_id?: string;
}

export interface LinkPreviewOptions {
  is_disabled?: boolean;
}

export interface SendMessageOptions {
  reply_markup?: ReplyMarkup;
  parse_mode?: ParseMode;
  entities?: MessageEntity[];
  link_preview_options?: LinkPreviewOptions;
  disable_notification?: boolean;
}

export interface EditMessageTextOptions {
  reply_markup?: InlineKeyboardMarkup;
  parse_mode?: ParseMode;
  entities?: MessageEntity[];
  link_preview_options?: LinkPreviewOptions;
}

export interface EditMessageReplyMarkupOptions {
  reply_markup?: InlineKeyboardMarkup;
}

export interface SendDocumentOptions {
  caption?: string;
  parse_mode?: ParseMode;
  caption_entities?: MessageEntity[];
  reply_markup?: ReplyMarkup;
  disable_notification?: boolean;
}

export interface SendRichMessageOptions {
  reply_markup?: ReplyMarkup;
  link_preview_options?: LinkPreviewOptions;
  disable_notification?: boolean;
}

export interface AnswerCallbackQueryOptions {
  text?: string;
  show_alert?: boolean;
}

export interface BotCommand {
  command: string;
  description: string;
}

export interface SetMyCommandsOptions {
  scope?: { type: "default" } | { type: "all_private_chats" } | { type: "chat"; chat_id: number };
}

export interface SentMessage {
  message_id: number;
  chat: { id: number };
  date?: number;
}

/** A file the bot sends, held in memory. */
export class OutgoingFile {
  constructor(
    readonly data: Buffer | Uint8Array,
    readonly filename: string,
  ) {}
}

export interface DownloadedFile {
  buffer: Buffer;
  filePath: string;
  mimeType?: string;
}

export type { RichMessage } from "./rich-message.js";

export interface ChatApi {
  sendMessage(chatId: number, text: string, other?: SendMessageOptions): Promise<SentMessage>;
  editMessageText(
    chatId: number,
    messageId: number,
    text: string | RichMessage,
    other?: EditMessageTextOptions,
  ): Promise<unknown>;
  editMessageReplyMarkup(
    chatId: number,
    messageId: number,
    other?: EditMessageReplyMarkupOptions,
  ): Promise<unknown>;
  deleteMessage(chatId: number, messageId: number): Promise<unknown>;
  sendDocument(
    chatId: number,
    document: OutgoingFile,
    other?: SendDocumentOptions,
  ): Promise<SentMessage>;
  sendChatAction(chatId: number, action: "typing"): Promise<unknown>;
  setMyCommands(commands: BotCommand[], other?: SetMyCommandsOptions): Promise<unknown>;
  /** Downloads a file the user sent, by the id the transport gave it. */
  downloadFile(fileId: string): Promise<DownloadedFile>;
  sendRichMessage(
    chatId: number,
    message: RichMessage,
    other?: SendRichMessageOptions,
  ): Promise<SentMessage>;
}

/** The bot as the app layer sees it: something to send through. */
export interface ChatBot {
  readonly api: ChatApi;
}
