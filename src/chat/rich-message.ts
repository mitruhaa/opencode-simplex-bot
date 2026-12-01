import type { OutgoingFile } from "./api.js";

/**
 * Structured message content produced by the reply renderer. The transport turns it into
 * its own markup (SimpleX markdown); photos are sent as separate images.
 */

export interface RichTextFormatted {
  type:
    | "bold"
    | "italic"
    | "underline"
    | "strikethrough"
    | "spoiler"
    | "subscript"
    | "superscript"
    | "marked";
  text: RichText;
}

export interface RichTextUrl {
  type: "url";
  text: RichText;
  url: string;
}

export interface RichTextCode {
  type: "code";
  text: string;
}

export interface RichTextMathematicalExpression {
  type: "mathematical_expression";
  expression: string;
}

export type RichText =
  | string
  | RichText[]
  | RichTextFormatted
  | RichTextUrl
  | RichTextCode
  | RichTextMathematicalExpression;

export interface RichBlockTableCell {
  text: RichText;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
}

/** Photo media: a deferred source descriptor while rendering, a file once it is read. */
export type RichMedia = string | OutgoingFile;

export type RichBlock =
  | { type: "paragraph"; text: RichText }
  | { type: "heading"; text: RichText; size?: 1 | 2 | 3 | 4 | 5 | 6 }
  | { type: "blockquote"; blocks: RichBlock[] }
  | { type: "details"; summary: RichText; blocks: RichBlock[]; is_open?: boolean }
  | {
      type: "list";
      items: Array<{ blocks: RichBlock[] }>;
      ordered?: boolean;
      start?: number;
    }
  | { type: "pre"; text: string; language?: string }
  | { type: "mathematical_expression"; expression: string }
  | { type: "table"; cells: RichBlockTableCell[][]; is_bordered?: boolean }
  | { type: "divider" }
  | { type: "photo"; photo: { type: "photo"; media: RichMedia } };

export interface RichMessage {
  blocks: RichBlock[];
}
