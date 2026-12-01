import type {
  AnswerCallbackQueryOptions,
  ChatApi,
  EditMessageReplyMarkupOptions,
  EditMessageTextOptions,
  OutgoingFile,
  SendDocumentOptions,
  SendMessageOptions,
  SentMessage,
} from "../chat/api.js";
import type {
  CallbackChatContext,
  CallbackQuery,
  ChatContext,
  ChatMessage,
  ChatMiddleware,
  ChatNext,
  ChatRef,
  ChatRouter,
  CommandChatContext,
  HearsChatContext,
  MessageChatContext,
  TextChatContext,
} from "../chat/context.js";
import { OWNER_CHAT_ID } from "../chat/owner.js";
import { logger } from "../utils/logger.js";

/** The single chat the bot serves; the transport maps it to the paired contact. */
export const OWNER_CHAT: ChatRef = { id: OWNER_CHAT_ID, type: "private" };

export interface SimplexUpdate {
  message?: ChatMessage;
  callbackQuery?: CallbackQuery & { data: string };
}

/** Decides whether a callback answer is worth a chat message, since SimpleX has no toasts. */
export type CallbackNotice = (text: string, showAlert: boolean) => boolean;

class SimplexContext implements ChatContext {
  readonly chat = OWNER_CHAT;
  readonly from = { id: OWNER_CHAT.id };
  readonly message: ChatMessage | undefined;
  readonly callbackQuery: (CallbackQuery & { data: string }) | undefined;
  match: string | RegExpMatchArray | undefined;

  constructor(
    readonly api: ChatApi,
    update: SimplexUpdate,
    private readonly callbackNotice: CallbackNotice,
  ) {
    this.message = update.message;
    this.callbackQuery = update.callbackQuery;
  }

  private targetMessageId(): number {
    const id = this.callbackQuery?.message?.message_id ?? this.message?.message_id;
    if (id === undefined) {
      throw new Error("This update has no message to act on");
    }
    return id;
  }

  reply(text: string, other?: SendMessageOptions): Promise<SentMessage> {
    return this.api.sendMessage(this.chat.id, text, other);
  }

  replyWithDocument(document: OutgoingFile, other?: SendDocumentOptions): Promise<SentMessage> {
    return this.api.sendDocument(this.chat.id, document, other);
  }

  editMessageText(text: string, other?: EditMessageTextOptions): Promise<unknown> {
    return this.api.editMessageText(this.chat.id, this.targetMessageId(), text, other);
  }

  editMessageReplyMarkup(other?: EditMessageReplyMarkupOptions): Promise<unknown> {
    return this.api.editMessageReplyMarkup(this.chat.id, this.targetMessageId(), other);
  }

  deleteMessage(): Promise<unknown> {
    return this.api.deleteMessage(this.chat.id, this.targetMessageId());
  }

  async answerCallbackQuery(other?: string | AnswerCallbackQueryOptions): Promise<unknown> {
    const options = typeof other === "string" ? { text: other } : (other ?? {});
    if (options.text && this.callbackNotice(options.text, options.show_alert === true)) {
      await this.reply(options.text);
    }
    return true;
  }
}

type Predicate = (ctx: SimplexContext) => boolean;

const COMMAND_PATTERN = /^\/([A-Za-z0-9_]+)(?:@\S+)?(?:\s+([\s\S]*))?$/;

/**
 * Registers handlers like grammY: middleware runs in registration order, and a filtered
 * handler that does not match passes the update on.
 */
export class SimplexRouter implements ChatRouter {
  private readonly chain: Array<ChatMiddleware<SimplexContext>> = [];

  constructor(
    readonly api: ChatApi,
    private readonly callbackNotice: CallbackNotice = () => false,
  ) {}

  private add(predicate: Predicate, middleware: ChatMiddleware<never>[]): void {
    const handlers = middleware as unknown as ChatMiddleware<SimplexContext>[];
    this.chain.push(async (ctx, next) => {
      if (!predicate(ctx)) {
        await next();
        return;
      }
      await runChain(handlers, ctx, next);
    });
  }

  use(...middleware: ChatMiddleware[]): void {
    this.add(() => true, middleware as ChatMiddleware<never>[]);
  }

  command(command: string | string[], ...middleware: ChatMiddleware<CommandChatContext>[]): void {
    const names = new Set(
      (Array.isArray(command) ? command : [command]).map((name) => name.toLowerCase()),
    );
    this.add((ctx) => {
      const match = ctx.message?.text?.match(COMMAND_PATTERN);
      if (!match || !names.has((match[1] ?? "").toLowerCase())) {
        return false;
      }
      ctx.match = (match[2] ?? "").trim();
      return true;
    }, middleware as ChatMiddleware<never>[]);
  }

  hears(trigger: RegExp, ...middleware: ChatMiddleware<HearsChatContext>[]): void {
    this.add((ctx) => {
      const text = ctx.message?.text;
      if (text === undefined) {
        return false;
      }
      trigger.lastIndex = 0;
      const match = trigger.exec(text);
      if (!match) {
        return false;
      }
      ctx.match = match;
      return true;
    }, middleware as ChatMiddleware<never>[]);
  }

  on(filter: "message", ...middleware: ChatMiddleware<MessageChatContext>[]): void;
  on(filter: "message:text", ...middleware: ChatMiddleware<TextChatContext>[]): void;
  on(filter: "message:photo", ...middleware: ChatMiddleware<MessageChatContext>[]): void;
  on(filter: "message:document", ...middleware: ChatMiddleware<MessageChatContext>[]): void;
  on(filter: "callback_query:data", ...middleware: ChatMiddleware<CallbackChatContext>[]): void;
  on(filter: string, ...middleware: ChatMiddleware<never>[]): void {
    const predicates: Record<string, Predicate> = {
      message: (ctx) => ctx.message !== undefined,
      "message:text": (ctx) => ctx.message?.text !== undefined,
      "message:photo": (ctx) => (ctx.message?.photo?.length ?? 0) > 0,
      "message:document": (ctx) => ctx.message?.document !== undefined,
      "callback_query:data": (ctx) => ctx.callbackQuery?.data !== undefined,
    };
    const predicate = predicates[filter];
    if (!predicate) {
      throw new Error(`Unsupported update filter: ${filter}`);
    }
    this.add(predicate, middleware);
  }

  createContext(update: SimplexUpdate): ChatContext {
    return new SimplexContext(this.api, update, this.callbackNotice);
  }

  /** Runs one update through the handlers; errors are logged, not thrown. */
  async handle(update: SimplexUpdate): Promise<void> {
    const ctx = new SimplexContext(this.api, update, this.callbackNotice);
    try {
      await runChain(this.chain, ctx, async () => {});
    } catch (error) {
      logger.error("[SimpleX] Unhandled error while handling an update", error);
    }
  }
}

async function runChain<C extends ChatContext>(
  chain: Array<ChatMiddleware<C>>,
  ctx: C,
  done: ChatNext,
): Promise<void> {
  const step = async (index: number): Promise<void> => {
    const middleware = chain[index];
    if (!middleware) {
      await done();
      return;
    }
    await middleware(ctx, () => step(index + 1));
  };
  await step(0);
}
