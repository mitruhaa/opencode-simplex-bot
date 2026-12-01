import fs from "node:fs/promises";
import path from "node:path";
import { CC, type T } from "@simplex-chat/types";
import { logger } from "../utils/logger.js";
import type { SimplexChat } from "./port.js";
import type { OwnerRecord, SimplexStateStore } from "./state-store.js";

/**
 * Pairs the bot with its single owner. The bot has no public address: it creates a
 * one-time invitation, and the contact that connects through that very invitation becomes
 * the owner. Any other contact is removed.
 */

export interface PairingOutput {
  /** Shows a new invitation link to whoever runs the bot. */
  showInvitation(link: string, pairingFile: string): void;
  paired(owner: OwnerRecord): void;
}

const DIRECT = "direct" as T.ChatType;

export class Pairing {
  constructor(
    private readonly chat: SimplexChat,
    private readonly userId: number,
    private readonly store: SimplexStateStore,
    private readonly pairingFile: string,
    private readonly output: PairingOutput,
  ) {}

  ownerContactId(): number | null {
    return this.store.get().owner?.contactId ?? null;
  }

  /** Makes sure the bot is paired or waiting with a fresh invitation. */
  async ensure(): Promise<"paired" | "waiting"> {
    const { owner } = this.store.get();
    const contacts = await this.chat.apiListContacts(this.userId);

    if (
      owner &&
      contacts.some(
        (contact) => contact.contactId === owner.contactId && contact.contactStatus === "active",
      )
    ) {
      await this.removeContacts(
        contacts.filter((contact) => contact.contactId !== owner.contactId),
      );
      await fs.rm(this.pairingFile, { force: true });
      return "paired";
    }

    if (owner) {
      logger.warn("[Pairing] The paired contact is gone; issuing a new invitation");
    }
    await this.removeContacts(contacts);
    await this.issueInvitation();
    return "waiting";
  }

  private async removeContacts(contacts: T.Contact[]): Promise<void> {
    for (const contact of contacts) {
      try {
        await this.chat.apiDeleteChat(DIRECT, contact.contactId, {
          type: "full",
          notify: false,
        } as T.ChatDeleteMode);
        logger.info(`[Pairing] Removed contact ${contact.contactId} that is not the owner`);
      } catch (error) {
        logger.warn(`[Pairing] Could not remove contact ${contact.contactId}`, error);
      }
    }
  }

  private async issueInvitation(): Promise<void> {
    // The old link stops working below, so it must not be shown in the meantime.
    await fs.rm(this.pairingFile, { force: true });
    const previous = this.store.get().pending;
    if (previous) {
      await this.chat.sendChatCmd(`/_delete :${previous.connectionId}`).catch(() => {});
    }

    const response = await this.chat.sendChatCmd(
      CC.APIAddContact.cmdString({ userId: this.userId, incognito: false }),
    );
    if (response.type !== "invitation") {
      throw new Error(`Could not create a SimpleX invitation: ${response.type}`);
    }
    const link =
      response.connLinkInvitation.connShortLink ?? response.connLinkInvitation.connFullLink;
    await this.store.update({
      owner: undefined,
      pending: {
        connectionId: response.connection.pccConnId,
        link,
        createdAt: new Date().toISOString(),
      },
    });
    await fs.mkdir(path.dirname(this.pairingFile), { recursive: true, mode: 0o700 });
    await fs.writeFile(this.pairingFile, `${link}\n`, { encoding: "utf-8", mode: 0o600 });
    logger.info("[Pairing] Waiting for the owner to connect with the one-time invitation");
    this.output.showInvitation(link, this.pairingFile);
  }

  /** Returns the owner when this contact completed the pairing, otherwise removes it. */
  async onContactConnected(contact: T.Contact): Promise<OwnerRecord | null> {
    const { owner, pending } = this.store.get();
    if (owner?.contactId === contact.contactId) {
      return null;
    }
    if (!owner && pending && contact.activeConn?.connId === pending.connectionId) {
      const record: OwnerRecord = {
        contactId: contact.contactId,
        displayName: contact.profile.displayName,
        pairedAt: new Date().toISOString(),
      };
      await this.store.update({ owner: record, pending: undefined });
      await fs.rm(this.pairingFile, { force: true });
      logger.info(`[Pairing] Paired with contact ${contact.contactId}`);
      this.output.paired(record);
      return record;
    }
    logger.warn(`[Pairing] Removing unexpected contact ${contact.contactId}`);
    await this.removeContacts([contact]);
    return null;
  }

  /** The owner deleted the bot from their contacts: start over with a new invitation. */
  async onContactDeleted(contactId: number): Promise<void> {
    if (this.store.get().owner?.contactId !== contactId) {
      return;
    }
    await this.store.update({ owner: undefined });
    await this.issueInvitation();
  }
}
