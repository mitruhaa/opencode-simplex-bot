import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { T } from "@simplex-chat/types";
import { Pairing, type PairingOutput } from "../../src/simplex/pairing.js";
import { SimplexStateStore } from "../../src/simplex/state-store.js";
import { createFakeSimplex, type FakeSimplex } from "../helpers/fake-simplex.js";

function contact(contactId: number, connId: number, status = "active"): T.Contact {
  return {
    contactId,
    contactStatus: status,
    activeConn: { connId },
    profile: { displayName: `user${contactId}` },
  } as unknown as T.Contact;
}

describe("simplex/pairing", () => {
  let dir: string;
  let fake: FakeSimplex;
  let store: SimplexStateStore;
  let output: {
    showInvitation: Mock<PairingOutput["showInvitation"]>;
    paired: Mock<PairingOutput["paired"]>;
  };
  let pairingFile: string;

  function createPairing() {
    return new Pairing(fake.chat, 1, store, pairingFile, output);
  }

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pairing-test-"));
    pairingFile = path.join(dir, "pairing.txt");
    fake = createFakeSimplex();
    fake.chat.sendChatCmd.mockImplementation(async (command: string) =>
      command.startsWith("/_connect")
        ? {
            type: "invitation",
            connLinkInvitation: {
              connFullLink: "simplex:/full",
              connShortLink: "https://smp/i#short",
            },
            connection: { pccConnId: 11 },
          }
        : { type: "cmdOk" },
    );
    store = new SimplexStateStore(path.join(dir, "state.json"));
    await store.load();
    output = { showInvitation: vi.fn(), paired: vi.fn() };
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("issues a one-time invitation when unpaired and removes stray contacts", async () => {
    fake.chat.apiListContacts.mockResolvedValue([contact(3, 1)]);

    await expect(createPairing().ensure()).resolves.toBe("waiting");

    expect(fake.chat.apiDeleteChat).toHaveBeenCalledWith("direct", 3, {
      type: "full",
      notify: false,
    });
    expect(store.get().pending).toMatchObject({ connectionId: 11, link: "https://smp/i#short" });
    expect(fs.readFileSync(pairingFile, "utf-8")).toBe("https://smp/i#short\n");
    if (process.platform !== "win32") {
      expect(fs.statSync(pairingFile).mode & 0o777).toBe(0o600);
    }
    expect(output.showInvitation).toHaveBeenCalledWith("https://smp/i#short", pairingFile);
  });

  it("replaces a previous invitation instead of reusing it", async () => {
    await store.update({ pending: { connectionId: 4, link: "old", createdAt: "" } });

    await createPairing().ensure();

    expect(fake.commands()).toContain("/_delete :4");
    expect(store.get().pending?.connectionId).toBe(11);
  });

  it("binds the owner to the contact that used the invitation", async () => {
    const pairing = createPairing();
    await pairing.ensure();

    const owner = await pairing.onContactConnected(contact(8, 11));

    expect(owner).toMatchObject({ contactId: 8, displayName: "user8" });
    expect(store.get()).toMatchObject({ owner: { contactId: 8 }, pending: undefined });
    expect(pairing.ownerContactId()).toBe(8);
    expect(fs.existsSync(pairingFile)).toBe(false);
    expect(output.paired).toHaveBeenCalled();
  });

  it("removes a contact that did not come through the invitation", async () => {
    const pairing = createPairing();
    await pairing.ensure();

    await expect(pairing.onContactConnected(contact(9, 99))).resolves.toBeNull();

    expect(fake.chat.apiDeleteChat).toHaveBeenCalledWith("direct", 9, {
      type: "full",
      notify: false,
    });
    expect(pairing.ownerContactId()).toBeNull();
  });

  it("keeps an existing owner and removes everyone else", async () => {
    await store.update({ owner: { contactId: 8, displayName: "me", pairedAt: "" } });
    fake.chat.apiListContacts.mockResolvedValue([contact(8, 11), contact(9, 12)]);

    await expect(createPairing().ensure()).resolves.toBe("paired");

    expect(fake.chat.apiDeleteChat).toHaveBeenCalledTimes(1);
    expect(fake.chat.apiDeleteChat).toHaveBeenCalledWith("direct", 9, {
      type: "full",
      notify: false,
    });
    expect(output.showInvitation).not.toHaveBeenCalled();
  });

  it("pairs again when the owner's contact is gone", async () => {
    await store.update({ owner: { contactId: 8, displayName: "me", pairedAt: "" } });
    fake.chat.apiListContacts.mockResolvedValue([contact(8, 11, "deletedByUser")]);

    await expect(createPairing().ensure()).resolves.toBe("waiting");
    expect(store.get().owner).toBeUndefined();
  });

  it("issues a new invitation when the owner deletes the bot", async () => {
    const pairing = createPairing();
    await pairing.ensure();
    await pairing.onContactConnected(contact(8, 11));

    await pairing.onContactDeleted(8);

    expect(pairing.ownerContactId()).toBeNull();
    expect(output.showInvitation).toHaveBeenCalledTimes(2);
  });
});
