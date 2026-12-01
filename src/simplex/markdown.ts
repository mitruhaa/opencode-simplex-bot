import type { MessageEntity, ParseMode } from "../chat/api.js";
import { buildAlignedTableText } from "../bot/render/block-plain-text.js";

/**
 * Converts the text formats the bot produces (Telegram parse modes, entities and rich
 * blocks) into SimpleX markdown.
 *
 * SimpleX formats: *bold*, _italic_, ~strike~, `code`, #secret#, [label](url), fenced
 * code blocks, "> " quotes, "- " lists and "#" headings. Text outside formats is escaped,
 * and a "/" that starts a word is escaped too, so no text can turn into a tappable bot
 * command; only the transport adds those.
 */

type InlineFormat = "bold" | "italic" | "strike" | "spoiler" | "underline";

export type Inline =
  | { kind: "text"; text: string }
  | { kind: InlineFormat; children: Inline[] }
  | { kind: "code"; text: string; language?: string | undefined }
  | { kind: "link"; url: string; children: Inline[] }
  | { kind: "pre"; text: string; language?: string | undefined }
  | { kind: "quote"; children: Inline[] };

const URL_PATTERN = /\bhttps?:\/\/[^\s<>]+/g;

/**
 * Escapes plain text so SimpleX shows it as typed. URLs stay untouched so they keep working.
 * A bot command named in `liveCommands` stays tappable; choice tokens (`/'12 …'`) never do.
 */
export function escapeSimplexText(text: string, liveCommands?: ReadonlySet<string>): string {
  let result = "";
  let lastIndex = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    result += escapeSegment(text.slice(lastIndex, match.index), liveCommands);
    result += match[0];
    lastIndex = match.index + match[0].length;
  }
  return result + escapeSegment(text.slice(lastIndex), liveCommands);
}

function escapeSegment(segment: string, liveCommands: ReadonlySet<string> | undefined): string {
  const escaped = segment.replace(/([\\*_~`#[\]])/g, "\\$1");
  return escaped.replace(
    /(^|\s)([/@!<>])/g,
    (match, space: string, char: string, offset: number) => {
      if (char === "/" && liveCommands) {
        const rest = escaped.slice(offset + match.length);
        const command = rest.match(/^([A-Za-z0-9]+(?:\\_[A-Za-z0-9]+)*)(?=$|[\s.,;:!?)])/)?.[1];
        if (command && liveCommands.has(command.replace(/\\_/g, "_"))) {
          return `${space}/`;
        }
      }
      return `${space}\\${char}`;
    },
  );
}

function plainText(nodes: Inline[]): string {
  return nodes
    .map((node) => {
      switch (node.kind) {
        case "text":
        case "code":
        case "pre":
          return node.text;
        default:
          return plainText(node.children);
      }
    })
    .join("");
}

function containsLink(nodes: Inline[]): boolean {
  return nodes.some(
    (node) => node.kind === "link" || ("children" in node && containsLink(node.children)),
  );
}

const DELIMITERS: Record<Exclude<InlineFormat, "underline">, string> = {
  bold: "*",
  italic: "_",
  strike: "~",
  spoiler: "#",
};

function wrap(delimiter: string, text: string): string {
  const leading = text.match(/^\s*/)?.[0] ?? "";
  const trailing = text.slice(leading.length).match(/\s*$/)?.[0] ?? "";
  const core = text.slice(leading.length, text.length - trailing.length);
  if (!core) {
    return text;
  }
  return `${leading}${delimiter}${core}${delimiter}${trailing}`;
}

function fence(text: string, language: string | undefined): string {
  let marker = "```";
  while (text.includes(marker)) {
    marker += "`";
  }
  const body = text.endsWith("\n") ? text : `${text}\n`;
  return `${marker}${language ?? ""}\n${body}${marker}`;
}

function quoteLines(text: string): string {
  return text
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
}

function encodeLinkTarget(url: string): string {
  return url.replace(
    /[\s()]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
  );
}

/** Serializes inline nodes. Formats do not nest in SimpleX, so only the outer one is kept. */
export function serializeInlines(nodes: Inline[], liveCommands?: ReadonlySet<string>): string {
  return nodes.map((node) => serializeInline(node, liveCommands)).join("");
}

function serializeInline(node: Inline, liveCommands: ReadonlySet<string> | undefined): string {
  switch (node.kind) {
    case "text":
      return escapeSimplexText(node.text, liveCommands);
    case "code":
      return node.text.includes("`") || node.text.includes("\n")
        ? escapeSimplexText(node.text)
        : node.text.trim()
          ? `\`${node.text}\``
          : node.text;
    case "pre":
      return `\n${fence(node.text, node.language)}\n`;
    case "quote":
      return quoteLines(serializeInlines(node.children, liveCommands).replace(/^\n+|\n+$/g, ""));
    case "link": {
      const label = plainText(node.children);
      if (!label.trim() || label.trim() === node.url) {
        return node.url;
      }
      return `[${escapeSimplexText(label)}](${encodeLinkTarget(node.url)})`;
    }
    case "underline":
      return serializeInlines(node.children, liveCommands);
    default:
      if (containsLink(node.children)) {
        return serializeInlines(node.children, liveCommands);
      }
      return wrap(DELIMITERS[node.kind], escapeSimplexText(plainText(node.children)));
  }
}

/* ---------- Telegram MarkdownV2 and legacy Markdown ---------- */

interface MarkdownDialect {
  underline: boolean;
  strike: boolean;
  spoiler: boolean;
}

const MARKDOWN_V2: MarkdownDialect = { underline: true, strike: true, spoiler: true };
const LEGACY_MARKDOWN: MarkdownDialect = { underline: false, strike: false, spoiler: false };

class MarkdownParser {
  private index = 0;

  constructor(
    private readonly source: string,
    private readonly dialect: MarkdownDialect,
  ) {}

  parse(): Inline[] {
    return this.parseUntil(null);
  }

  private startsWith(token: string): boolean {
    return this.source.startsWith(token, this.index);
  }

  private parseUntil(closing: string | null): Inline[] {
    const nodes: Inline[] = [];
    let text = "";
    const flush = () => {
      if (text) {
        nodes.push({ kind: "text", text });
        text = "";
      }
    };

    while (this.index < this.source.length) {
      if (closing && this.startsWith(closing)) {
        flush();
        this.index += closing.length;
        return nodes;
      }

      const char = this.source[this.index] ?? "";
      if (char === "\\" && this.index + 1 < this.source.length) {
        text += this.source[this.index + 1];
        this.index += 2;
        continue;
      }

      const node = this.tryParseEntity();
      if (node) {
        flush();
        nodes.push(node);
        continue;
      }

      text += char;
      this.index += 1;
    }

    flush();
    if (closing) {
      // Unterminated: the opening delimiter was literal text.
      return [{ kind: "text", text: closing }, ...nodes];
    }
    return nodes;
  }

  private tryParseEntity(): Inline | null {
    const start = this.index;

    if (this.startsWith("```")) {
      const end = this.source.indexOf("```", start + 3);
      if (end !== -1) {
        const raw = this.source.slice(start + 3, end);
        const newline = raw.indexOf("\n");
        const firstLine = newline === -1 ? "" : raw.slice(0, newline);
        const hasLanguage = newline !== -1 && /^[\w+-]+$/.test(firstLine);
        const body = hasLanguage ? raw.slice(newline + 1) : raw.replace(/^\n/, "");
        this.index = end + 3;
        return {
          kind: "pre",
          text: unescapeCode(body),
          language: hasLanguage ? firstLine : undefined,
        };
      }
    }

    if (this.startsWith("`")) {
      const end = findUnescaped(this.source, "`", start + 1);
      if (end !== -1) {
        this.index = end + 1;
        return { kind: "code", text: unescapeCode(this.source.slice(start + 1, end)) };
      }
    }

    if (this.startsWith("[")) {
      const link = this.tryParseLink();
      if (link) {
        return link;
      }
    }

    const formats: Array<[string, InlineFormat, boolean]> = [
      ["||", "spoiler", this.dialect.spoiler],
      ["__", "underline", this.dialect.underline],
      ["*", "bold", true],
      ["_", "italic", true],
      ["~", "strike", this.dialect.strike],
    ];
    for (const [token, kind, enabled] of formats) {
      if (!enabled || !this.startsWith(token)) {
        continue;
      }
      const closing = findUnescaped(this.source, token, start + token.length);
      if (closing === -1) {
        continue;
      }
      this.index = start + token.length;
      const children = this.parseUntil(token);
      return { kind, children };
    }

    return null;
  }

  private tryParseLink(): Inline | null {
    const start = this.index;
    const labelEnd = findUnescaped(this.source, "]", start + 1);
    if (labelEnd === -1 || this.source[labelEnd + 1] !== "(") {
      return null;
    }
    const urlEnd = findUnescaped(this.source, ")", labelEnd + 2);
    if (urlEnd === -1) {
      return null;
    }
    const label = new MarkdownParser(this.source.slice(start + 1, labelEnd), this.dialect).parse();
    const url = this.source.slice(labelEnd + 2, urlEnd).replace(/\\(.)/g, "$1");
    this.index = urlEnd + 1;
    return { kind: "link", url, children: label };
  }
}

function findUnescaped(source: string, token: string, from: number): number {
  let index = from;
  while (index < source.length) {
    if (source[index] === "\\") {
      index += 2;
      continue;
    }
    if (source.startsWith(token, index)) {
      return index;
    }
    index += 1;
  }
  return -1;
}

function unescapeCode(text: string): string {
  return text.replace(/\\([`\\])/g, "$1");
}

function parseMarkdown(text: string, dialect: MarkdownDialect): Inline[] {
  if (dialect !== MARKDOWN_V2) {
    return new MarkdownParser(text, dialect).parse();
  }

  // MarkdownV2 quotes are lines starting with ">" ("**>" opens an expandable one).
  const nodes: Inline[] = [];
  const lines = text.split("\n");
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.startsWith(">") || line.startsWith("**>")) {
      const quoted: string[] = [];
      while (index < lines.length) {
        const current = lines[index] ?? "";
        if (!current.startsWith(">") && !current.startsWith("**>")) {
          break;
        }
        quoted.push(current.replace(/^\*\*>|^>/, "").replace(/\|\|$/, ""));
        index += 1;
      }
      nodes.push({
        kind: "quote",
        children: new MarkdownParser(quoted.join("\n"), dialect).parse(),
      });
      if (index < lines.length) {
        nodes.push({ kind: "text", text: "\n" });
      }
      continue;
    }

    const plain: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? "";
      if (current.startsWith(">") || current.startsWith("**>")) {
        break;
      }
      plain.push(current);
      index += 1;
    }
    const joined = plain.join("\n") + (index < lines.length ? "\n" : "");
    nodes.push(...new MarkdownParser(joined, dialect).parse());
  }
  return nodes;
}

/* ---------- Telegram HTML ---------- */

const HTML_ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) {
      return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    }
    if (name.startsWith("#")) {
      return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
    }
    return HTML_ENTITIES[name.toLowerCase()] ?? match;
  });
}

interface HtmlFrame {
  tag: string;
  attributes: string;
  children: Inline[];
}

function htmlNode(frame: HtmlFrame): Inline[] {
  const attribute = (name: string): string | undefined =>
    frame.attributes.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`, "i"))?.[1];

  switch (frame.tag) {
    case "b":
    case "strong":
      return [{ kind: "bold", children: frame.children }];
    case "i":
    case "em":
      return [{ kind: "italic", children: frame.children }];
    case "u":
    case "ins":
      return [{ kind: "underline", children: frame.children }];
    case "s":
    case "strike":
    case "del":
      return [{ kind: "strike", children: frame.children }];
    case "tg-spoiler":
      return [{ kind: "spoiler", children: frame.children }];
    case "span":
      return attribute("class") === "tg-spoiler"
        ? [{ kind: "spoiler", children: frame.children }]
        : frame.children;
    case "a": {
      const href = attribute("href");
      return href
        ? [{ kind: "link", url: decodeHtmlEntities(href), children: frame.children }]
        : frame.children;
    }
    case "code": {
      const language = attribute("class")?.replace(/^language-/, "");
      return [{ kind: "code", text: plainText(frame.children), language }];
    }
    case "pre": {
      const inner = frame.children.length === 1 ? frame.children[0] : undefined;
      const language = inner?.kind === "code" ? inner.language : undefined;
      return [{ kind: "pre", text: plainText(frame.children), language }];
    }
    case "blockquote":
      return [{ kind: "quote", children: frame.children }];
    default:
      return frame.children;
  }
}

function parseHtml(html: string): Inline[] {
  const root: HtmlFrame = { tag: "", attributes: "", children: [] };
  const stack: HtmlFrame[] = [root];
  const tagPattern = /<(\/?)([a-z][a-z0-9-]*)([^>]*)>/gi;
  let lastIndex = 0;

  const appendText = (text: string) => {
    if (text) {
      stack[stack.length - 1]?.children.push({ kind: "text", text: decodeHtmlEntities(text) });
    }
  };

  for (const match of html.matchAll(tagPattern)) {
    appendText(html.slice(lastIndex, match.index));
    lastIndex = match.index + match[0].length;
    const closing = match[1] === "/";
    const tag = (match[2] ?? "").toLowerCase();
    if (tag === "br") {
      appendText("\n");
      continue;
    }
    if (!closing) {
      stack.push({ tag, attributes: match[3] ?? "", children: [] });
      continue;
    }
    const openIndex = stack.map((frame) => frame.tag).lastIndexOf(tag);
    if (openIndex <= 0) {
      continue;
    }
    while (stack.length > openIndex) {
      const frame = stack.pop();
      if (frame) {
        stack[stack.length - 1]?.children.push(...htmlNode(frame));
      }
    }
  }
  appendText(html.slice(lastIndex));
  while (stack.length > 1) {
    const frame = stack.pop();
    if (frame) {
      stack[stack.length - 1]?.children.push(...htmlNode(frame));
    }
  }
  return root.children;
}

/* ---------- Telegram entities ---------- */

function entityNode(entity: MessageEntity, children: Inline[], text: string): Inline[] {
  switch (entity.type) {
    case "bold":
      return [{ kind: "bold", children }];
    case "italic":
      return [{ kind: "italic", children }];
    case "underline":
      return [{ kind: "underline", children }];
    case "strikethrough":
      return [{ kind: "strike", children }];
    case "spoiler":
      return [{ kind: "spoiler", children }];
    case "code":
      return [{ kind: "code", text }];
    case "pre":
      return [{ kind: "pre", text, language: entity.language }];
    case "text_link":
      return entity.url ? [{ kind: "link", url: entity.url, children }] : children;
    case "blockquote":
    case "expandable_blockquote":
      return [{ kind: "quote", children }];
    default:
      return children;
  }
}

function parseEntities(text: string, entities: MessageEntity[]): Inline[] {
  const sorted = [...entities].sort((a, b) => a.offset - b.offset || b.length - a.length);

  const build = (start: number, end: number, pending: MessageEntity[]): Inline[] => {
    const nodes: Inline[] = [];
    let cursor = start;
    let index = 0;
    while (index < pending.length) {
      const entity = pending[index];
      index += 1;
      if (!entity || entity.offset < cursor || entity.offset >= end) {
        continue;
      }
      const entityEnd = Math.min(end, entity.offset + entity.length);
      if (entity.offset > cursor) {
        nodes.push({ kind: "text", text: text.slice(cursor, entity.offset) });
      }
      const inner = pending.filter(
        (candidate) =>
          candidate !== entity && candidate.offset >= entity.offset && candidate.offset < entityEnd,
      );
      const children = build(entity.offset, entityEnd, inner);
      nodes.push(...entityNode(entity, children, text.slice(entity.offset, entityEnd)));
      cursor = entityEnd;
    }
    if (cursor < end) {
      nodes.push({ kind: "text", text: text.slice(cursor, end) });
    }
    return nodes;
  };

  return build(0, text.length, sorted);
}

/** Converts bot text in any Telegram format to SimpleX markdown. */
export function toSimplexMarkdown(
  text: string,
  options: {
    parse_mode?: ParseMode | undefined;
    entities?: MessageEntity[] | undefined;
    /** Bot commands that stay tappable; only for text the bot composes itself. */
    liveCommands?: ReadonlySet<string> | undefined;
  } = {},
): string {
  let nodes: Inline[];
  if (options.parse_mode === "MarkdownV2") {
    nodes = parseMarkdown(text, MARKDOWN_V2);
  } else if (options.parse_mode === "Markdown") {
    nodes = parseMarkdown(text, LEGACY_MARKDOWN);
  } else if (options.parse_mode === "HTML") {
    nodes = parseHtml(text);
  } else if (options.entities?.length) {
    nodes = parseEntities(text, options.entities);
  } else {
    nodes = [{ kind: "text", text }];
  }
  return serializeInlines(nodes, options.liveCommands)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/* ---------- Rich blocks ---------- */

export type RichTextValue =
  | string
  | RichTextValue[]
  | { type: string; text?: RichTextValue | string; url?: string; expression?: string };

export interface RichBlockValue {
  type: string;
  text?: RichTextValue | string;
  size?: number;
  blocks?: RichBlockValue[];
  items?: Array<{ blocks: RichBlockValue[] }>;
  ordered?: boolean;
  start?: number;
  language?: string;
  expression?: string;
  cells?: Array<Array<{ text: RichTextValue }>>;
  summary?: RichTextValue;
  photo?: { media: unknown };
}

function richTextToInlines(value: RichTextValue | undefined): Inline[] {
  if (value === undefined) {
    return [];
  }
  if (typeof value === "string") {
    return value ? [{ kind: "text", text: value }] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap(richTextToInlines);
  }
  const children = richTextToInlines(value.text);
  switch (value.type) {
    case "bold":
      return [{ kind: "bold", children }];
    case "italic":
    case "marked":
      return [{ kind: "italic", children }];
    case "strikethrough":
      return [{ kind: "strike", children }];
    case "spoiler":
      return [{ kind: "spoiler", children }];
    case "code":
      return [
        { kind: "code", text: typeof value.text === "string" ? value.text : plainText(children) },
      ];
    case "url":
      return value.url ? [{ kind: "link", url: value.url, children }] : children;
    case "mathematical_expression":
      return [{ kind: "code", text: value.expression ?? "" }];
    default:
      return children;
  }
}

function richTextPlain(value: RichTextValue | undefined): string {
  return plainText(richTextToInlines(value));
}

function indentContinuation(text: string, width: number): string {
  const pad = " ".repeat(width);
  return text.replace(/\n/g, `\n${pad}`);
}

export interface SimplexRichConversion {
  text: string;
  /** Photo media in reading order, for the transport to send as images. */
  images: unknown[];
}

/** Converts rich blocks to SimpleX markdown; photos are collected instead of inlined. */
export function richBlocksToSimplex(blocks: RichBlockValue[]): SimplexRichConversion {
  const images: unknown[] = [];

  const block = (value: RichBlockValue): string => {
    switch (value.type) {
      case "paragraph":
        return serializeInlines(richTextToInlines(value.text));
      case "heading": {
        const level = Math.min(6, Math.max(1, value.size ?? 1));
        return `${"#".repeat(level)} ${serializeInlines(richTextToInlines(value.text))}`;
      }
      case "blockquote":
        return quoteLines(blocksText(value.blocks ?? []));
      case "details":
        return [
          wrap("*", escapeSimplexText(richTextPlain(value.summary))),
          blocksText(value.blocks ?? []),
        ]
          .filter(Boolean)
          .join("\n");
      case "list":
        return (value.items ?? [])
          .map((item, index) => {
            const marker = value.ordered ? `${(value.start ?? 1) + index}. ` : "- ";
            return marker + indentContinuation(blocksText(item.blocks), marker.length);
          })
          .join("\n");
      case "pre":
        return fence(
          typeof value.text === "string" ? value.text : richTextPlain(value.text),
          value.language,
        );
      case "mathematical_expression":
        return value.expression ? `\`${value.expression}\`` : "";
      case "table": {
        const rows = (value.cells ?? []).map((row) => row.map((cell) => richTextPlain(cell.text)));
        return rows.length ? fence(buildAlignedTableText(rows), undefined) : "";
      }
      case "divider":
        return "———";
      case "photo":
        if (value.photo?.media !== undefined) {
          images.push(value.photo.media);
        }
        return "";
      default:
        return serializeInlines(richTextToInlines(value.text));
    }
  };

  const blocksText = (values: RichBlockValue[]): string =>
    values
      .map(block)
      .filter((text) => text.length > 0)
      .join("\n\n");

  return { text: blocksText(blocks).trim(), images };
}
