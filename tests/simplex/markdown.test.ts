import { describe, expect, it } from "vitest";
import {
  escapeSimplexText,
  richBlocksToSimplex,
  toSimplexMarkdown,
} from "../../src/simplex/markdown.js";

describe("simplex/markdown", () => {
  describe("escapeSimplexText", () => {
    it("escapes format delimiters", () => {
      expect(escapeSimplexText("a *b* _c_ ~d~ `e` #f# [g]")).toBe(
        "a \\*b\\* \\_c\\_ \\~d\\~ \\`e\\` \\#f\\# \\[g\\]",
      );
    });

    it("neutralizes commands, mentions and colors at the start of a word", () => {
      expect(escapeSimplexText("/opencode_stop now")).toBe("\\/opencode\\_stop now");
      expect(escapeSimplexText("run /'1 x' or @bob !1 red!")).toBe(
        "run \\/'1 x' or \\@bob \\!1 red!",
      );
      expect(escapeSimplexText("> not a quote")).toBe("\\> not a quote");
    });

    it("keeps slashes inside words and URLs intact", () => {
      expect(escapeSimplexText("src/app and https://example.com/a_b/c?x=1#y")).toBe(
        "src/app and https://example.com/a_b/c?x=1#y",
      );
    });
  });

  describe("toSimplexMarkdown", () => {
    it("returns escaped plain text without a parse mode", () => {
      expect(toSimplexMarkdown("Use *this* /now")).toBe("Use \\*this\\* \\/now");
    });

    it("converts Telegram MarkdownV2", () => {
      const text = "*Bold* \\- _it_ ~gone~ ||hidden|| __under__ `c\\`d` [label](https://x.y/a\\)b)";
      expect(toSimplexMarkdown(text, { parse_mode: "MarkdownV2" })).toBe(
        "*Bold* - _it_ ~gone~ #hidden# under c\\`d [label](https://x.y/a%29b)",
      );
    });

    it("converts MarkdownV2 code blocks and quotes", () => {
      const text = "Intro\n```ts\nconst a = 1;\n```\n>quoted *line*\n>second";
      expect(toSimplexMarkdown(text, { parse_mode: "MarkdownV2" })).toBe(
        "Intro\n\n```ts\nconst a = 1;\n```\n\n> quoted *line*\n> second",
      );
    });

    it("treats an unterminated delimiter as text", () => {
      expect(toSimplexMarkdown("a*b", { parse_mode: "MarkdownV2" })).toBe("a\\*b");
    });

    it("converts legacy Markdown", () => {
      expect(
        toSimplexMarkdown("*Title* _note_ `x` [a](https://a.b)", { parse_mode: "Markdown" }),
      ).toBe("*Title* _note_ `x` [a](https://a.b)");
    });

    it("converts Telegram HTML", () => {
      const html =
        '<b>Bold</b> &lt;tag&gt; <i>it</i> <a href="https://x.y">link</a> <code>/cmd</code>\n<pre><code class="language-ts">let a;</code></pre><blockquote>q</blockquote>';
      expect(toSimplexMarkdown(html, { parse_mode: "HTML" })).toBe(
        "*Bold* \\<tag> _it_ [link](https://x.y) `/cmd`\n\n```ts\nlet a;\n```\n> q",
      );
    });

    it("converts entities, including the reasoning quote", () => {
      const text = "Thinking\nstep one";
      expect(
        toSimplexMarkdown(text, {
          entities: [{ type: "expandable_blockquote", offset: 9, length: 8 }],
        }),
      ).toBe("Thinking\n> step one");
    });

    it("keeps the outer format when formats nest", () => {
      expect(toSimplexMarkdown("<b>a <i>b</i></b>", { parse_mode: "HTML" })).toBe("*a b*");
    });

    it("moves spaces outside of format delimiters", () => {
      expect(toSimplexMarkdown("<b> spaced </b>x", { parse_mode: "HTML" })).toBe("*spaced* x");
    });
  });

  describe("richBlocksToSimplex", () => {
    it("renders paragraphs, headings, lists and code", () => {
      const { text, images } = richBlocksToSimplex([
        { type: "heading", size: 2, text: "Plan" },
        {
          type: "paragraph",
          text: [
            "Run ",
            { type: "code", text: "npm test" },
            " then ",
            { type: "bold", text: "ship" },
          ],
        },
        {
          type: "list",
          ordered: true,
          items: [
            { blocks: [{ type: "paragraph", text: "first" }] },
            { blocks: [{ type: "paragraph", text: "second\nline" }] },
          ],
        },
        { type: "pre", text: "echo ```", language: "sh" },
      ]);

      expect(text).toBe(
        "## Plan\n\nRun `npm test` then *ship*\n\n1. first\n2. second\n   line\n\n````sh\necho ```\n````",
      );
      expect(images).toEqual([]);
    });

    it("renders links, quotes, tables and math, and collects photos", () => {
      const media = { name: "chart.png" };
      const { text, images } = richBlocksToSimplex([
        { type: "paragraph", text: { type: "url", text: "docs", url: "https://d.e" } },
        { type: "blockquote", blocks: [{ type: "paragraph", text: "quoted" }] },
        { type: "photo", photo: { media } },
        {
          type: "table",
          cells: [
            [{ text: "a" }, { text: "b" }],
            [{ text: "1" }, { text: "22" }],
          ],
        },
        { type: "mathematical_expression", expression: "x^2" },
        { type: "divider" },
      ]);

      expect(text).toContain("[docs](https://d.e)");
      expect(text).toContain("> quoted");
      expect(text).toMatch(/```\n[\s\S]*a[\s\S]*22[\s\S]*\n```/);
      expect(text).toContain("`x^2`");
      expect(text).toContain("———");
      expect(images).toEqual([media]);
    });

    it("escapes agent text so it cannot carry tappable commands", () => {
      const { text } = richBlocksToSimplex([{ type: "paragraph", text: "/opencode_stop please" }]);
      expect(text).toBe("\\/opencode\\_stop please");
    });
  });
});

describe("simplex/markdown live commands", () => {
  const live = new Set(["status", "opencode_start"]);

  it("keeps known bot commands tappable in bot text", () => {
    expect(
      toSimplexMarkdown("/status - Status\n/opencode_start, then /rm", { liveCommands: live }),
    ).toBe("/status - Status\n/opencode\\_start, then \\/rm");
  });

  it("never leaves choice tokens or keyboard commands tappable", () => {
    expect(toSimplexMarkdown("/'12 Allow' /k1 /statusx", { liveCommands: live })).toBe(
      "\\/'12 Allow' \\/k1 \\/statusx",
    );
  });
});
