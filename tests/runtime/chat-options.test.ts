import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { readChatOptions, saveChatOption } from "../../src/runtime/chat-options.js";

const state = vi.hoisted(() => ({ home: "" }));
vi.mock("../../src/runtime/paths.js", () => ({ getRuntimePaths: () => ({ appHome: state.home }) }));

it("persists valid OpenCode settings without saving invalid ports or arbitrary environment keys", () => {
  state.home = mkdtempSync(path.join(tmpdir(), "chat-options-"));
  try {
    expect(readChatOptions()).toEqual({});
    expect(saveChatOption("OPENCODE_SERVER_VERSION", "v2")).toBe(true);
    expect(saveChatOption("OPENCODE_PORT", "4097")).toBe(true);
    for (const port of ["0", "65536", "8080oops"]) expect(saveChatOption("OPENCODE_PORT", port)).toBe(false);
    expect(saveChatOption("NODE_OPTIONS", "arbitrary")).toBe(false);
    expect(readChatOptions()).toEqual({ OPENCODE_SERVER_VERSION: "v2", OPENCODE_PORT: "4097" });
  } finally {
    rmSync(state.home, { recursive: true, force: true });
  }
});