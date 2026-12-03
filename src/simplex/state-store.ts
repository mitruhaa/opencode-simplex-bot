import fs from "node:fs/promises";
import path from "node:path";
import { logger } from "../utils/logger.js";

/**
 * Transport state that must survive restarts: who the owner is, the invitation waiting
 * to be used, the next free choice token, and how far ahead of the relay's clock the local
 * one is. Stored with owner-only permissions.
 */

export interface OwnerRecord {
  contactId: number;
  displayName: string;
  pairedAt: string;
}

export interface PendingInvitation {
  connectionId: number;
  link: string;
  createdAt: string;
}

export interface SimplexState {
  owner?: OwnerRecord | undefined;
  pending?: PendingInvitation | undefined;
  nextChoiceToken: number;
  clockAheadMs?: number | undefined;
}

const DEFAULT_STATE: SimplexState = { nextChoiceToken: 1 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseState(raw: unknown): SimplexState {
  if (!isRecord(raw)) {
    return { ...DEFAULT_STATE };
  }
  const state: SimplexState = {
    nextChoiceToken:
      typeof raw.nextChoiceToken === "number" &&
      Number.isSafeInteger(raw.nextChoiceToken) &&
      raw.nextChoiceToken > 0
        ? raw.nextChoiceToken
        : 1,
  };
  const owner = raw.owner;
  if (isRecord(owner) && typeof owner.contactId === "number") {
    state.owner = {
      contactId: owner.contactId,
      displayName: typeof owner.displayName === "string" ? owner.displayName : "",
      pairedAt: typeof owner.pairedAt === "string" ? owner.pairedAt : "",
    };
  }
  const pending = raw.pending;
  if (
    isRecord(pending) &&
    typeof pending.connectionId === "number" &&
    typeof pending.link === "string"
  ) {
    state.pending = {
      connectionId: pending.connectionId,
      link: pending.link,
      createdAt: typeof pending.createdAt === "string" ? pending.createdAt : "",
    };
  }
  if (typeof raw.clockAheadMs === "number" && raw.clockAheadMs > 0) {
    state.clockAheadMs = raw.clockAheadMs;
  }
  return state;
}

export class SimplexStateStore {
  private state: SimplexState = { ...DEFAULT_STATE };
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  async load(): Promise<SimplexState> {
    try {
      this.state = parseState(JSON.parse(await fs.readFile(this.filePath, "utf-8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw new Error(`Cannot read SimpleX state ${this.filePath}: ${String(error)}`);
      }
      this.state = { ...DEFAULT_STATE };
    }
    return this.get();
  }

  get(): SimplexState {
    return {
      ...this.state,
      ...(this.state.owner ? { owner: { ...this.state.owner } } : {}),
      ...(this.state.pending ? { pending: { ...this.state.pending } } : {}),
    };
  }

  update(change: Partial<SimplexState>): Promise<void> {
    this.state = { ...this.state, ...change };
    const snapshot = JSON.stringify(this.state, null, 2);
    this.writing = this.writing
      .then(() => this.write(snapshot))
      .catch((error: unknown) => {
        logger.error("[SimplexState] Failed to save state", error);
      });
    return this.writing;
  }

  private async write(content: string): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const tempPath = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(tempPath, content, { encoding: "utf-8", mode: 0o600 });
    await fs.rename(tempPath, this.filePath);
  }
}
