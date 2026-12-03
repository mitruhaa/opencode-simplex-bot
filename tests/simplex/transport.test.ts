import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSimplex, type FakeSimplex } from "../helpers/fake-simplex.js";

const mocked = vi.hoisted(() => ({ openSimplexClient: vi.fn() }));

vi.mock("../../src/simplex/client.js", () => ({ openSimplexClient: mocked.openSimplexClient }));

import { SimplexTransport } from "../../src/simplex/transport.js";

const OWNER_CONTACT_ID = 7;

function ownerItem(itemId: number, msgContent: object, file?: object) {
  return {
    chatInfo: { type: "direct", contact: { contactId: OWNER_CONTACT_ID } },
    chatItem: {
      meta: { itemId, itemTs: new Date().toISOString() },
      content: { type: "rcvMsgContent", msgContent },
      ...(file ? { file } : {}),
    },
  };
}

describe("simplex/transport", () => {
  let simplexDir: string;
  let fake: FakeSimplex;

  beforeEach(async () => {
    simplexDir = await fs.mkdtemp(path.join(os.tmpdir(), "simplex-transport-"));
    await fs.writeFile(
      path.join(simplexDir, "state.json"),
      JSON.stringify({
        owner: { contactId: OWNER_CONTACT_ID, displayName: "owner", pairedAt: "2026-12-01" },
        nextChoiceToken: 1,
      }),
    );
    fake = createFakeSimplex();
    fake.chat.apiListContacts.mockResolvedValue([
      { contactId: OWNER_CONTACT_ID, contactStatus: "active" },
    ]);
    mocked.openSimplexClient.mockReset();
    mocked.openSimplexClient.mockResolvedValue({ port: fake.port, user: {}, stop: vi.fn() });
  });

  afterEach(async () => {
    await fs.rm(simplexDir, { recursive: true, force: true });
  });

  async function openTransport(): Promise<SimplexTransport> {
    return SimplexTransport.open({
      simplexDir,
      torDir: path.join(simplexDir, "tor"),
      botName: "OpenCode",
      botDescription: "",
      dbKey: "key",
      onion: false,
      servers: { smp: [], xftp: [] },
      messageTtlSeconds: 0,
      chatItemTtlSeconds: 0,
      maxInboundFileBytes: 1024,
      maxMessageAgeSeconds: 300,
      pairingOutput: { showInvitation: vi.fn(), showPaired: vi.fn() } as never,
      onPaired: vi.fn(),
      onStaleMessage: vi.fn(),
      onFreshMessage: vi.fn(),
    });
  }

  it("gives the core an empty private temporary directory inside its own directory", async () => {
    const tempDir = path.join(simplexDir, "tmp");
    await fs.mkdir(tempDir);
    await fs.writeFile(path.join(tempDir, "leftover"), "decrypted");

    await openTransport();

    expect(mocked.openSimplexClient).toHaveBeenCalledWith(expect.objectContaining({ tempDir }));
    expect(await fs.readdir(tempDir)).toEqual([]);
  });

  it("keeps handling messages while a file is still downloading", async () => {
    const transport = await openTransport();
    const handled: string[] = [];
    let finishDownload = () => {};
    transport.router.on("message:document", async () => {
      handled.push("document started");
      await new Promise<void>((resolve) => (finishDownload = resolve));
      handled.push("document done");
    });
    transport.router.command("abort", async () => void handled.push("abort"));
    await transport.start();
    const onNewItems = vi
      .mocked(fake.chat.on)
      .mock.calls.find(
        ([event]) => (event as unknown as string) === "newChatItems",
      )?.[1] as unknown as (event: object) => void;
    const file = { fileId: 5, fileName: "note.txt", fileSize: 10 };

    onNewItems({
      type: "newChatItems",
      chatItems: [ownerItem(1, { type: "file", text: "" }, file)],
    });
    onNewItems({
      type: "newChatItems",
      chatItems: [ownerItem(2, { type: "text", text: "/abort" })],
    });

    await vi.waitFor(() => expect(handled).toEqual(["document started", "abort"]));
    finishDownload();
    await vi.waitFor(() => expect(handled.at(-1)).toBe("document done"));
  });

  it("keeps working, also after a restart, when the local clock is ahead of the relay's", async () => {
    const HOUR = 3_600_000;
    const trueNow = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(trueNow + HOUR);
    const handled: string[] = [];
    let itemId = 0;

    async function startTransport() {
      fake.chat.on = vi.fn() as never;
      const transport = await openTransport();
      transport.router.command("status", async () => void handled.push("status"));
      await transport.start();
      const listener = vi
        .mocked(fake.chat.on)
        .mock.calls.find(
          ([event]) => (event as unknown as string) === "newChatItems",
        )?.[1] as unknown as (event: object) => void;
      const send = (sentAt: number) => {
        const item = ownerItem(++itemId, { type: "text", text: "/status" });
        item.chatItem.meta.itemTs = new Date(sentAt).toISOString();
        clock.mockReturnValue(sentAt + HOUR + 1000);
        listener({ type: "newChatItems", chatItems: [item] });
      };
      return { transport, send };
    }

    const first = await startTransport();
    first.send(trueNow);
    first.send(trueNow + 15_000);
    await vi.waitFor(() => expect(handled).toEqual(["status"]));
    await vi.waitFor(async () =>
      expect(
        JSON.parse(await fs.readFile(path.join(simplexDir, "state.json"), "utf-8")),
      ).toMatchObject({ clockAheadMs: HOUR + 1000 }),
    );
    await first.transport.stop();

    const second = await startTransport();
    second.send(trueNow + 60_000);
    await vi.waitFor(() => expect(handled).toEqual(["status", "status"]));
    await second.transport.stop();
    clock.mockRestore();
  });
});
