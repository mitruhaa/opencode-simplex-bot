import { createIncomingPrompt, type IncomingPrompt } from "../../app/types/prompt.js";

/**
 * The prompt an update carries. A handler that prepares richer input (files, photos) stores
 * it on the update; otherwise the message text is the prompt.
 */

const incomingPromptKey: unique symbol = Symbol("incomingPrompt");

type PromptCarrier = { readonly message?: { readonly text?: string } | undefined };

type ContextWithIncomingPrompt = PromptCarrier & {
  [incomingPromptKey]?: IncomingPrompt;
};

export function setIncomingPrompt(ctx: PromptCarrier, input: IncomingPrompt): void {
  (ctx as ContextWithIncomingPrompt)[incomingPromptKey] = input;
}

export function getIncomingPrompt(ctx: PromptCarrier): IncomingPrompt | null {
  const stored = (ctx as ContextWithIncomingPrompt)[incomingPromptKey];
  if (stored) {
    return stored;
  }

  const text = ctx.message?.text;
  return text === undefined ? null : createIncomingPrompt(text);
}
