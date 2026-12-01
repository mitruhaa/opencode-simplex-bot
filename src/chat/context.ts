import type {
  AnswerCallbackQueryOptions,
  ChatApi,
  ChatBot,
  EditMessageReplyMarkupOptions,
  EditMessageTextOptions,
  MessageEntity,
  OutgoingFile,
  SendDocumentOptions,
  SendMessageOptions,
  SentMessage,
} from "./api.js";

/**
 * One incoming update as the handlers see it, independent of the transport.
 * Field names follow the Telegram Bot API so the existing handlers keep their shape.
 */

export interface ChatRef {
  id: number;
  type?: string;
}

export interface PhotoSize {
  file_id: string;
  file_unique_id?: string;
  width?: number;
  height?: number;
  file_size?: number;
}

export interface ChatDocument {
  file_id: string;
  file_unique_id?: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

export interface ChatMessage {
  message_id: number;
  date: number;
  chat: ChatRef;
  text?: string;
  caption?: string;
  entities?: MessageEntity[];
  caption_entities?: MessageEntity[];
  photo?: PhotoSize[];
  document?: ChatDocument;
  media_group_id?: string;
}

export interface CallbackQuery {
  data?: string;
  message?: { message_id: number; chat: ChatRef };
}

export interface ChatContext {
  readonly api: ChatApi;
  readonly chat?: ChatRef | undefined;
  readonly from?: { id: number } | undefined;
  readonly message?: ChatMessage | undefined;
  readonly callbackQuery?: CallbackQuery | undefined;
  /** Command arguments, or the match of a text trigger. */
  readonly match?: string | RegExpMatchArray | undefined;
  reply(text: string, other?: SendMessageOptions): Promise<SentMessage>;
  replyWithDocument(document: OutgoingFile, other?: SendDocumentOptions): Promise<SentMessage>;
  /** Edits the message the tapped button belongs to. */
  editMessageText(text: string, other?: EditMessageTextOptions): Promise<unknown>;
  editMessageReplyMarkup(other?: EditMessageReplyMarkupOptions): Promise<unknown>;
  /** Deletes the message the tapped button belongs to. */
  deleteMessage(): Promise<unknown>;
  answerCallbackQuery(other?: string | AnswerCallbackQueryOptions): Promise<unknown>;
}

export type CommandChatContext = ChatContext & {
  readonly chat: ChatRef;
  readonly message: ChatMessage & { text: string };
  readonly match: string;
};

export type MessageChatContext = ChatContext & {
  readonly chat: ChatRef;
  readonly message: ChatMessage;
};

export type TextChatContext = MessageChatContext & {
  readonly message: ChatMessage & { text: string };
};

export type HearsChatContext = TextChatContext & {
  readonly match: RegExpMatchArray;
};

export type CallbackChatContext = ChatContext & {
  readonly callbackQuery: CallbackQuery & { data: string };
};

export type ChatNext = () => Promise<void>;

export type ChatMiddleware<C extends ChatContext = ChatContext> = (
  ctx: C,
  next: ChatNext,
) => unknown;

/** Where handlers are registered; the transport decides how updates reach them. */
export interface ChatRouter extends ChatBot {
  use(...middleware: ChatMiddleware[]): void;
  command(command: string | string[], ...middleware: ChatMiddleware<CommandChatContext>[]): void;
  hears(trigger: RegExp, ...middleware: ChatMiddleware<HearsChatContext>[]): void;
  on(filter: "message", ...middleware: ChatMiddleware<MessageChatContext>[]): void;
  on(filter: "message:text", ...middleware: ChatMiddleware<TextChatContext>[]): void;
  on(filter: "message:photo", ...middleware: ChatMiddleware<MessageChatContext>[]): void;
  on(filter: "message:document", ...middleware: ChatMiddleware<MessageChatContext>[]): void;
  on(filter: "callback_query:data", ...middleware: ChatMiddleware<CallbackChatContext>[]): void;
}
