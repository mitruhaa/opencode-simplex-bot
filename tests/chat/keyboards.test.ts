import { describe, expect, it } from "vitest";
import { InlineKeyboard, Keyboard } from "../../src/chat/keyboards.js";

describe("chat/keyboards", () => {
  it("builds inline keyboard rows with callback data", () => {
    const keyboard = new InlineKeyboard().text("A", "a").text("B").row().text("C", "c").row();

    expect(JSON.parse(JSON.stringify(keyboard))).toEqual({
      inline_keyboard: [
        [
          { text: "A", callback_data: "a" },
          { text: "B", callback_data: "B" },
        ],
        [{ text: "C", callback_data: "c" }],
        [],
      ],
    });
  });

  it("starts with one empty row", () => {
    expect(new InlineKeyboard().inline_keyboard).toEqual([[]]);
  });

  it("builds a resized, persistent reply keyboard", () => {
    const keyboard = new Keyboard()
      .text("One")
      .text("Two")
      .row()
      .text("Three")
      .resized()
      .persistent();

    expect(JSON.parse(JSON.stringify(keyboard))).toEqual({
      keyboard: [[{ text: "One" }, { text: "Two" }], [{ text: "Three" }]],
      resize_keyboard: true,
      is_persistent: true,
    });
  });
});
