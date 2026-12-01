/**
 * Transport-neutral keyboard builders.
 *
 * The shapes match the Telegram Bot API markup objects, so a transport that speaks that
 * API can send them as they are; other transports render them in their own way.
 */

export interface InlineKeyboardButton {
  text: string;
  callback_data: string;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export interface KeyboardButton {
  text: string;
}

export interface ReplyKeyboardMarkup {
  keyboard: KeyboardButton[][];
  resize_keyboard?: boolean;
  is_persistent?: boolean;
}

export interface ReplyKeyboardRemove {
  remove_keyboard: true;
}

export type ReplyMarkup = InlineKeyboardMarkup | ReplyKeyboardMarkup | ReplyKeyboardRemove;

/** Buttons attached to one message; a tap reports the button's callback data. */
export class InlineKeyboard implements InlineKeyboardMarkup {
  readonly inline_keyboard: InlineKeyboardButton[][];

  constructor(inlineKeyboard: InlineKeyboardButton[][] = [[]]) {
    this.inline_keyboard = inlineKeyboard;
  }

  /** Adds a button to the current row. */
  text(text: string, data: string = text): this {
    this.currentRow().push({ text, callback_data: data });
    return this;
  }

  /** Starts a new row, optionally with buttons already in it. */
  row(...buttons: InlineKeyboardButton[]): this {
    this.inline_keyboard.push(buttons);
    return this;
  }

  private currentRow(): InlineKeyboardButton[] {
    let row = this.inline_keyboard[this.inline_keyboard.length - 1];
    if (!row) {
      row = [];
      this.inline_keyboard.push(row);
    }
    return row;
  }
}

/** The persistent keyboard below the input field; a tap sends the button label as text. */
export class Keyboard implements ReplyKeyboardMarkup {
  readonly keyboard: KeyboardButton[][];
  resize_keyboard?: boolean;
  is_persistent?: boolean;

  constructor(keyboard: KeyboardButton[][] = [[]]) {
    this.keyboard = keyboard;
  }

  text(text: string): this {
    let row = this.keyboard[this.keyboard.length - 1];
    if (!row) {
      row = [];
      this.keyboard.push(row);
    }
    row.push({ text });
    return this;
  }

  row(...buttons: KeyboardButton[]): this {
    this.keyboard.push(buttons);
    return this;
  }

  resized(isEnabled = true): this {
    this.resize_keyboard = isEnabled;
    return this;
  }

  persistent(isEnabled = true): this {
    this.is_persistent = isEnabled;
    return this;
  }
}
