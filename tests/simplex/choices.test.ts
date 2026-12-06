import { describe, expect, it, vi } from "vitest";
import { InlineKeyboard, Keyboard } from "../../src/chat/keyboards.js";
import { ChoiceRegistry } from "../../src/simplex/choices.js";
import { CommandMenu } from "../../src/simplex/command-menu.js";

describe("simplex/choices", () => {
  it("renders each tappable command on its own line even for shared keyboard rows", () => {
    const registry = new ChoiceRegistry(10);
    const keyboard = new InlineKeyboard()
      .text("Allow", "p:once")
      .text("Deny", "p:reject")
      .row()
      .text("It's fine", "x");

    const rendered = registry.render(keyboard);

    expect(rendered.text).toBe("/'10 Allow'\n\n/'11 Deny'\n\n/'12 It’s fine'");
    expect(rendered.tokens).toEqual([10, 11, 12]);
  });

  it("resolves a tap to the button data and its message once bound", () => {
    const registry = new ChoiceRegistry(1);
    const { tokens } = registry.render(new InlineKeyboard().text("A", "a:1").text("B", "b:2"));

    expect(registry.resolve("/'2 B'")).toEqual({ kind: "stale" });
    registry.bind(77, tokens);

    expect(registry.resolve("/'2 B'")).toEqual({ kind: "choice", data: "b:2", messageId: 77 });
    expect(registry.resolve("/1")).toEqual({ kind: "choice", data: "a:1", messageId: 77 });
    expect(registry.resolve("hello")).toEqual({ kind: "none" });
    expect(registry.resolve("/status")).toEqual({ kind: "none" });
  });

  it("resolves a tap as the SimpleX apps send it, without the quotes", () => {
    const registry = new ChoiceRegistry(1);
    const { tokens } = registry.render(
      new InlineKeyboard()
        .text("✅ Allow once", "once")
        .text("📁 It's [/home/me/my app…", "dir")
        .text("", "bare"),
    );
    registry.bind(77, tokens);
    const tapped = (data: string) => ({ kind: "choice", data, messageId: 77 });

    expect(registry.resolve("/1 ✅ Allow once")).toEqual(tapped("once"));
    expect(registry.resolve("/2 📁 It’s [/home/me/my app…")).toEqual(tapped("dir"));
    expect(registry.resolve("/3")).toEqual(tapped("bare"));
    expect(registry.resolve("/99 Old option")).toEqual({ kind: "stale" });
  });

  it("does not mistake other text that starts with a slash for a tap", () => {
    const registry = new ChoiceRegistry(1);
    registry.bind(77, registry.render(new InlineKeyboard().text("A", "a")).tokens);

    for (const text of ["/1a", "/1/2", "/k1", "/status 1", "1 A", "see /1 A", "/'1 A"]) {
      expect(registry.resolve(text)).toEqual({ kind: "none" });
    }
  });

  it("treats buttons of an edited or deleted message as stale", () => {
    const registry = new ChoiceRegistry(1);
    const first = registry.render(new InlineKeyboard().text("Old", "old"));
    registry.bind(5, first.tokens);
    const second = registry.render(new InlineKeyboard().text("New", "new"));
    registry.bind(5, second.tokens);

    expect(registry.resolve("/'1 Old'")).toEqual({ kind: "stale" });
    expect(registry.resolve("/'2 New'")).toEqual({ kind: "choice", data: "new", messageId: 5 });

    registry.release(5);
    expect(registry.resolve("/'2 New'")).toEqual({ kind: "stale" });
    expect(registry.hasChoices(5)).toBe(false);
  });

  it("reports the next free token so it survives restarts", () => {
    const onAdvance = vi.fn();
    const registry = new ChoiceRegistry(40, onAdvance);

    registry.render(new InlineKeyboard().text("A", "a").text("B", "b"));

    expect(onAdvance).toHaveBeenCalledWith(42);
  });

  it("shortens long labels", () => {
    const registry = new ChoiceRegistry(1);
    const { text } = registry.render(new InlineKeyboard().text("x".repeat(80), "d"));

    expect(text).toBe(`/'1 ${"x".repeat(47)}…'`);
  });
});

describe("simplex/command-menu", () => {
  it("turns reply keyboard buttons into menu commands and back", () => {
    const menu = new CommandMenu();
    const keyboard = new Keyboard().text("🧠 gpt-5").text("📊 12%").row().text("📋 [p] s");

    expect(menu.applyReplyMarkup(keyboard)).toBe(true);
    expect(
      menu.applyReplyMarkup(new Keyboard().text("🧠 gpt-5").text("📊 12%").row().text("📋 [p] s")),
    ).toBe(false);
    expect(menu.build("Commands")).toEqual([
      { type: "command", keyword: "k1", label: "🧠 gpt-5" },
      { type: "command", keyword: "k2", label: "📊 12%" },
      { type: "command", keyword: "k3", label: "📋 [p] s" },
    ]);
    expect(menu.resolveKeyboardCommand("/k2")).toBe("📊 12%");
    expect(menu.resolveKeyboardCommand("/k9")).toBeNull();
    expect(menu.resolveKeyboardCommand("k2")).toBeNull();
  });

  it("adds slash commands as a submenu and clears the keyboard on removal", () => {
    const menu = new CommandMenu();
    menu.applyReplyMarkup(new Keyboard().text("A"));

    expect(menu.setCommands([{ command: "status", description: "Show status" }])).toBe(true);
    expect(menu.setCommands([{ command: "status", description: "Show status" }])).toBe(false);
    expect(menu.applyReplyMarkup({ remove_keyboard: true })).toBe(true);
    expect(menu.build("Commands")).toEqual([
      {
        type: "menu",
        label: "Commands",
        commands: [{ type: "command", keyword: "status", label: "Show status" }],
      },
    ]);
  });

  it("ignores inline keyboards and missing markup", () => {
    const menu = new CommandMenu();
    expect(menu.applyReplyMarkup(new InlineKeyboard().text("x", "y"))).toBe(false);
    expect(menu.applyReplyMarkup(undefined)).toBe(false);
  });
});
