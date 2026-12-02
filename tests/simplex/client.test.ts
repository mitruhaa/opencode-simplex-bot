import { beforeEach, describe, expect, it, vi } from "vitest";
import type { T } from "@simplex-chat/types";

const mocked = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("simplex-chat", () => {
  const user = { userId: 1, profile: {} };
  const chat = {
    apiGetActiveUser: async () => user,
    apiGetNetworkConfig: async () => ({}),
    apiSetNetworkConfig: async () => {},
    apiGetUserServers: async () => [],
    apiUpdateProfile: async () => {},
    startChat: async () => void mocked.calls.push("startChat"),
    sendChatCmd: async (command: string) => {
      mocked.calls.push(command);
      return { type: "cmdOk" };
    },
    close: async () => {},
  };
  return {
    api: { ChatApi: { init: async () => chat } },
    core: {},
    util: { fromLocalProfile: (profile: unknown) => profile },
  };
});

import { openSimplexClient } from "../../src/simplex/client.js";

describe("simplex/client", () => {
  beforeEach(() => {
    mocked.calls.length = 0;
  });

  it("keeps the core's temporary files next to the received files before it starts", async () => {
    await openSimplexClient({
      dbFilePrefix: "/home/bot/simplex/bot",
      dbKey: "key",
      tempDir: "/home/bot/simplex/tmp",
      profile: { displayName: "OpenCode", description: "" },
      preferences: {} as T.Preferences,
      network: { onion: false },
      servers: { smp: [], xftp: [] },
      chatItemTtlSeconds: 0,
    });

    const tempFolder = mocked.calls.indexOf("/_temp_folder /home/bot/simplex/tmp");
    expect(tempFolder).toBeGreaterThanOrEqual(0);
    expect(tempFolder).toBeLessThan(mocked.calls.indexOf("startChat"));
  });
});
