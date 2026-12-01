import type { T } from "@simplex-chat/types";
import type { BotCommand } from "../chat/api.js";
import type { ReplyMarkup } from "../chat/keyboards.js";

/**
 * The SimpleX command menu stands in for Telegram's reply keyboard. Each keyboard button
 * becomes a menu command `/kN` labeled with the button text; tapping it sends `/kN`,
 * which the transport turns back into the button text so the usual text routes apply.
 * The bot's slash commands follow in a submenu.
 */

const MAX_LABEL_LENGTH = 64;
const KEYBOARD_COMMAND = /^\/k(\d+)(?:\s.*)?$/;

function trimLabel(label: string): string {
  const flat = label.replace(/\s+/g, " ").trim();
  return flat.length > MAX_LABEL_LENGTH ? `${flat.slice(0, MAX_LABEL_LENGTH - 1)}…` : flat;
}

export class CommandMenu {
  private keyboardLabels: string[] = [];
  private commands: BotCommand[] = [];

  /** Applies the reply markup of an outgoing message; returns whether the menu changed. */
  applyReplyMarkup(markup: ReplyMarkup | undefined): boolean {
    if (!markup) {
      return false;
    }
    let labels: string[];
    if ("keyboard" in markup) {
      labels = markup.keyboard.flat().map((button) => button.text);
    } else if ("remove_keyboard" in markup) {
      labels = [];
    } else {
      return false;
    }
    if (
      labels.length === this.keyboardLabels.length &&
      labels.every((label, i) => label === this.keyboardLabels[i])
    ) {
      return false;
    }
    this.keyboardLabels = labels;
    return true;
  }

  /** Replaces the slash commands; returns whether they changed. */
  setCommands(commands: BotCommand[]): boolean {
    const same =
      commands.length === this.commands.length &&
      commands.every(
        (command, i) =>
          command.command === this.commands[i]?.command &&
          command.description === this.commands[i]?.description,
      );
    if (same) {
      return false;
    }
    this.commands = commands.map((command) => ({ ...command }));
    return true;
  }

  /** Names of the bot's slash commands. */
  commandKeywords(): ReadonlySet<string> {
    return new Set(this.commands.map((command) => command.command));
  }

  build(commandsLabel: string): T.ChatBotCommand[] {
    const keyboard: T.ChatBotCommand[] = this.keyboardLabels.map((label, index) => ({
      type: "command",
      keyword: `k${index + 1}`,
      label: trimLabel(label),
    }));
    if (this.commands.length === 0) {
      return keyboard;
    }
    const commands: T.ChatBotCommand[] = this.commands.map((command) => ({
      type: "command",
      keyword: command.command,
      label: trimLabel(command.description || `/${command.command}`),
    }));
    return [...keyboard, { type: "menu", label: commandsLabel, commands }];
  }

  /** The button text behind a tapped `/kN`, or null for any other text. */
  resolveKeyboardCommand(text: string): string | null {
    const match = text.trim().match(KEYBOARD_COMMAND);
    if (!match) {
      return null;
    }
    return this.keyboardLabels[Number(match[1]) - 1] ?? null;
  }
}
