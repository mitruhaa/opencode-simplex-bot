import type { InlineKeyboardMarkup } from "../chat/keyboards.js";

/**
 * Inline keyboards for SimpleX. SimpleX has no buttons, but a quoted bot command such as
 * `/'12 Claude Sonnet'` is shown tappable and sent back, without the quotes, when tapped.
 * Each button gets a numeric token; the registry maps a sent token back to the button's callback data and
 * the message the buttons belong to.
 */

const MAX_LABEL_LENGTH = 48;

/** A tapped choice: `/12 label` as the apps send it, `/12`, or `/'12 label'` copied by hand. */
const CHOICE_PATTERN = /^\/'(\d+)(?:\s[^']*)?'$|^\/(\d+)(?:\s.*)?$/s;

export interface RenderedChoices {
  /** Lines to append to the message text. */
  text: string;
  tokens: number[];
}

export type ChoiceResolution =
  { kind: "choice"; data: string; messageId: number } | { kind: "stale" } | { kind: "none" };

interface ChoiceEntry {
  data: string;
  messageId: number | null;
}

function sanitizeLabel(label: string): string {
  const flat = label.replace(/'/g, "’").replace(/\s+/g, " ").trim();
  return flat.length > MAX_LABEL_LENGTH ? `${flat.slice(0, MAX_LABEL_LENGTH - 1)}…` : flat;
}

export class ChoiceRegistry {
  private readonly entries = new Map<number, ChoiceEntry>();
  private readonly tokensByMessage = new Map<number, number[]>();

  /**
   * @param nextToken first token to hand out; persisted across restarts so a menu left
   *   from an earlier run never maps onto a new one
   * @param onAdvance called with the next free token after tokens are handed out
   */
  constructor(
    private nextToken = 1,
    private readonly onAdvance?: (nextToken: number) => void,
  ) {}

  render(markup: InlineKeyboardMarkup): RenderedChoices {
    const tokens: number[] = [];
    const lines: string[] = [];
    for (const row of markup.inline_keyboard) {
      const parts = row.map((button) => {
        const token = this.nextToken++;
        tokens.push(token);
        this.entries.set(token, { data: button.callback_data, messageId: null });
        const label = sanitizeLabel(button.text);
        return label ? `/'${token} ${label}'` : `/'${token}'`;
      });
      if (parts.length > 0) {
        lines.push(parts.join("   "));
      }
    }
    if (tokens.length > 0) {
      this.onAdvance?.(this.nextToken);
    }
    return { text: lines.join("\n"), tokens };
  }

  /** Ties rendered tokens to the message they were sent with, replacing its old ones. */
  bind(messageId: number, tokens: number[]): void {
    this.release(messageId);
    for (const token of tokens) {
      const entry = this.entries.get(token);
      if (entry) {
        entry.messageId = messageId;
      }
    }
    if (tokens.length > 0) {
      this.tokensByMessage.set(messageId, tokens);
    }
  }

  /** Forgets tokens that were rendered but never sent. */
  discard(tokens: number[]): void {
    for (const token of tokens) {
      this.entries.delete(token);
    }
  }

  /** Forgets the buttons of a message that was edited without them or deleted. */
  release(messageId: number): void {
    const tokens = this.tokensByMessage.get(messageId);
    if (!tokens) {
      return;
    }
    this.discard(tokens);
    this.tokensByMessage.delete(messageId);
  }

  hasChoices(messageId: number): boolean {
    return this.tokensByMessage.has(messageId);
  }

  resolve(text: string): ChoiceResolution {
    const match = text.trim().match(CHOICE_PATTERN);
    if (!match) {
      return { kind: "none" };
    }
    const token = Number(match[1] ?? match[2]);
    const entry = this.entries.get(token);
    if (!entry || entry.messageId === null) {
      return { kind: "stale" };
    }
    return { kind: "choice", data: entry.data, messageId: entry.messageId };
  }
}
