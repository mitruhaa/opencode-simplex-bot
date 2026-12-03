import fs from "node:fs/promises";
import path from "node:path";
import { CC, type ChatEvent, type T } from "@simplex-chat/types";
import { t } from "../i18n/index.js";
import { logger } from "../utils/logger.js";
import { SimplexChatApi } from "./api.js";
import { ChoiceRegistry } from "./choices.js";
import { openSimplexClient, type SimplexClient } from "./client.js";
import { CommandMenu } from "./command-menu.js";
import { SimplexFiles } from "./files.js";
import { handleNewChatItems } from "./inbound.js";
import type { CustomServers } from "./network.js";
import { Pairing, type PairingOutput } from "./pairing.js";
import { RelayClock } from "./relay-clock.js";
import { OWNER_CHAT, SimplexRouter, type SimplexUpdate } from "./router.js";
import { SimplexStateStore, type OwnerRecord } from "./state-store.js";
import { provideTor, type TorHandle } from "./tor.js";

export interface SimplexTransportOptions {
  simplexDir: string;
  torDir: string;
  botName: string;
  botDescription: string;
  dbKey: string;
  onion: boolean;
  torSocksProxy?: string | undefined;
  torBinary?: string | undefined;
  servers: CustomServers;
  messageTtlSeconds: number;
  chatItemTtlSeconds: number;
  maxInboundFileBytes: number;
  maxMessageAgeSeconds: number;
  pairingOutput: PairingOutput;
  onPaired: (owner: OwnerRecord, firstTime: boolean) => void;
  onStaleMessage: () => void;
  onFreshMessage: () => void;
}

/** Contact preferences the bot offers: files yes, voice and calls no, plus the menu. */
export function buildBotPreferences(
  commands: T.ChatBotCommand[],
  messageTtlSeconds: number,
): T.Preferences {
  return {
    timedMessages: {
      allow: "yes" as T.FeatureAllowed,
      ...(messageTtlSeconds > 0 ? { ttl: messageTtlSeconds } : {}),
    },
    fullDelete: { allow: "yes" as T.FeatureAllowed },
    reactions: { allow: "yes" as T.FeatureAllowed },
    voice: { allow: "no" as T.FeatureAllowed },
    files: { allow: "yes" as T.FeatureAllowed },
    calls: { allow: "no" as T.FeatureAllowed },
    commands,
  };
}

/** Callback answers become chat messages only when they carry an alert or an error. */
function shouldShowCallbackNotice(text: string, showAlert: boolean): boolean {
  return (
    showAlert || text === t("inline.inactive_callback") || text === t("callback.processing_error")
  );
}

const CHOICE_TOKEN_SAVE_DELAY_MS = 2_000;

export class SimplexTransport {
  private inbox: Promise<void> = Promise.resolve();
  private mediaInbox: Promise<void> = Promise.resolve();
  private started = false;
  private tokenSaveTimer: NodeJS.Timeout | null = null;
  private readonly subscriptions: Array<[string, (event: ChatEvent) => void]> = [];

  private constructor(
    private readonly options: SimplexTransportOptions,
    private readonly tor: TorHandle | null,
    private readonly client: SimplexClient,
    private readonly store: SimplexStateStore,
    private readonly files: SimplexFiles,
    private readonly choices: ChoiceRegistry,
    private readonly menu: CommandMenu,
    readonly api: SimplexChatApi,
    readonly router: SimplexRouter,
    private readonly pairing: Pairing,
    private readonly relayClock: RelayClock,
  ) {}

  static async open(options: SimplexTransportOptions): Promise<SimplexTransport> {
    let tor: TorHandle | null = null;
    if (options.onion) {
      tor = await provideTor({
        configuredProxy: options.torSocksProxy,
        torBinary: options.torBinary,
        dataDir: options.torDir,
      });
    }

    try {
      const store = new SimplexStateStore(path.join(options.simplexDir, "state.json"));
      const state = await store.load();
      const menu = new CommandMenu();
      const tempDir = path.join(options.simplexDir, "tmp");
      await fs.rm(tempDir, { recursive: true, force: true });
      await fs.mkdir(tempDir, { recursive: true, mode: 0o700 });
      const client = await openSimplexClient({
        dbFilePrefix: path.join(options.simplexDir, "bot"),
        dbKey: options.dbKey,
        tempDir,
        profile: { displayName: options.botName, description: options.botDescription },
        preferences: buildBotPreferences([], options.messageTtlSeconds),
        network: { onion: options.onion, socksProxy: tor?.socksProxy },
        servers: options.servers,
        chatItemTtlSeconds: options.chatItemTtlSeconds,
      });

      const files = new SimplexFiles(
        client.port.chat,
        path.join(options.simplexDir, "files"),
        options.maxInboundFileBytes,
      );
      await files.clear();

      const pairing = new Pairing(
        client.port.chat,
        client.port.userId,
        store,
        path.join(options.simplexDir, "pairing.txt"),
        options.pairingOutput,
      );

      let transport: SimplexTransport | null = null;
      const choices = new ChoiceRegistry(state.nextChoiceToken, (nextToken) =>
        transport?.saveChoiceToken(nextToken),
      );
      const api = new SimplexChatApi({
        port: client.port,
        files,
        choices,
        menu,
        getOwnerContactId: () => pairing.ownerContactId(),
        messageTtlSeconds: options.messageTtlSeconds,
        buildPreferences: (commands) => buildBotPreferences(commands, options.messageTtlSeconds),
      });
      const router = new SimplexRouter(api, shouldShowCallbackNotice);
      const relayClock = new RelayClock({
        aheadMs: state.clockAheadMs ?? 0,
        maxWaitMs: options.maxMessageAgeSeconds * 1000,
        pairedAt: () => Date.parse(store.get().owner?.pairedAt ?? ""),
        save: (clockAheadMs) => void store.update({ clockAheadMs }),
      });
      transport = new SimplexTransport(
        options,
        tor,
        client,
        store,
        files,
        choices,
        menu,
        api,
        router,
        pairing,
        relayClock,
      );
      return transport;
    } catch (error) {
      await tor?.stop();
      throw error;
    }
  }

  ownerContactId(): number | null {
    return this.pairing.ownerContactId();
  }

  private saveChoiceToken(nextToken: number): void {
    if (this.tokenSaveTimer) {
      clearTimeout(this.tokenSaveTimer);
    }
    this.tokenSaveTimer = setTimeout(() => {
      this.tokenSaveTimer = null;
      void this.store.update({ nextChoiceToken: nextToken });
    }, CHOICE_TOKEN_SAVE_DELAY_MS);
  }

  private subscribe(
    event: string,
    handler: (event: ChatEvent, receivedAt: number) => Promise<void>,
  ): void {
    const listener = (payload: ChatEvent) => {
      const receivedAt = Date.now();
      this.inbox = this.inbox
        .then(() => handler(payload, receivedAt))
        .catch((error: unknown) => logger.error(`[SimpleX] Failed to handle ${event}`, error));
    };
    this.subscriptions.push([event, listener]);
    this.client.port.chat.on(event as never, listener as never);
  }

  /** Downloads can take minutes, so messages with files must not hold up the others. */
  private async dispatch(update: SimplexUpdate): Promise<void> {
    if (!update.message?.photo && !update.message?.document) {
      await this.router.handle(update);
      return;
    }
    this.mediaInbox = this.mediaInbox
      .then(() => this.router.handle(update))
      .catch((error: unknown) => logger.error("[SimpleX] Failed to handle a file", error));
  }

  /** Starts handling events. Register the bot's handlers on the router first. */
  async start(): Promise<void> {
    if (this.started) {
      return;
    }
    this.started = true;

    this.subscribe("newChatItems", async (event, receivedAt) => {
      if (event.type !== "newChatItems") return;
      await handleNewChatItems(event.chatItems, {
        getOwnerContactId: () => this.pairing.ownerContactId(),
        choices: this.choices,
        menu: this.menu,
        files: this.files,
        dispatch: (update) => this.dispatch(update),
        notifyStaleChoice: async () => {
          await this.api.sendMessage(OWNER_CHAT.id, t("inline.inactive_callback")).catch(() => {});
        },
        onStaleMessage: () => this.options.onStaleMessage(),
        onFreshMessage: () => this.options.onFreshMessage(),
        relayClock: this.relayClock,
        receivedAt,
      });
    });

    this.subscribe("contactConnected", async (event) => {
      if (event.type !== "contactConnected") return;
      const owner = await this.pairing.onContactConnected(event.contact);
      if (owner) {
        await this.welcome(owner);
        this.options.onPaired(owner, true);
      }
    });

    this.subscribe("contactDeletedByContact", async (event) => {
      if (event.type !== "contactDeletedByContact") return;
      await this.pairing.onContactDeleted(event.contact.contactId);
    });

    this.subscribe("receivedContactRequest", async (event) => {
      if (event.type !== "receivedContactRequest") return;
      logger.warn("[SimpleX] Rejecting a contact request; the bot pairs only by invitation");
      await this.client.port.chat
        .sendChatCmd(
          CC.APIRejectContact.cmdString({
            contactReqId: event.contactRequest.contactRequestId,
            notify: false,
          }),
        )
        .catch(() => {});
    });

    this.subscribe("receivedGroupInvitation", async () => {
      logger.warn("[SimpleX] Ignoring a group invitation; the bot only serves its owner");
    });

    const status = await this.pairing.ensure();
    if (status === "paired") {
      const owner = this.store.get().owner;
      if (owner) {
        await this.api.publishMenu();
        this.options.onPaired(owner, false);
      }
    }
  }

  private async welcome(owner: OwnerRecord): Promise<void> {
    try {
      await this.api.sendMessage(
        OWNER_CHAT.id,
        t("simplex.pairing.welcome", { name: owner.displayName }),
      );
      await this.api.publishMenu();
    } catch (error) {
      logger.warn("[SimpleX] Could not send the welcome message", error);
    }
  }

  async stop(): Promise<void> {
    for (const [event, listener] of this.subscriptions.splice(0)) {
      this.client.port.chat.off(event as never, listener as never);
    }
    if (this.tokenSaveTimer) {
      clearTimeout(this.tokenSaveTimer);
      this.tokenSaveTimer = null;
    }
    this.api.dispose();
    await this.inbox.catch(() => {});
    await this.client.stop();
    await this.tor?.stop();
  }
}
