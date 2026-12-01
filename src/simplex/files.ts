import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { ChatEvent } from "@simplex-chat/types";
import type { DownloadedFile } from "../chat/api.js";
import { logger } from "../utils/logger.js";
import type { SimplexChat } from "./port.js";

/**
 * Files through SimpleX (XFTP). Received files are written to a private directory, read
 * once and deleted; files the bot sends are staged there until the upload completes.
 */

const RECEIVE_TIMEOUT_MS = 10 * 60_000;
const SEND_CLEANUP_TIMEOUT_MS = 30 * 60_000;

export interface OfferedFile {
  fileName: string;
  fileSize: number;
}

function safeName(fileName: string): string {
  const base = path
    .basename(fileName.replace(/\\/g, "/"))
    .replace(/[^\w.\- ]+/g, "_")
    .trim();
  return base.slice(-100) || "file";
}

function eventFileId(event: ChatEvent): number | undefined {
  if ("chatItem" in event && event.chatItem && typeof event.chatItem === "object") {
    const item = (event.chatItem as { chatItem?: { file?: { fileId?: number } } }).chatItem;
    return item?.file?.fileId;
  }
  return undefined;
}

export class SimplexFiles {
  private readonly offered = new Map<number, OfferedFile>();

  constructor(
    private readonly chat: SimplexChat,
    private readonly directory: string,
    private readonly maxReceiveBytes: number,
  ) {}

  private async ensureDirectory(): Promise<void> {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
  }

  /** Remembers a file the owner offered so it can be downloaded when a handler asks. */
  offer(fileId: number, file: OfferedFile): void {
    this.offered.set(fileId, file);
  }

  async receive(fileId: number): Promise<DownloadedFile> {
    const file = this.offered.get(fileId);
    if (!file) {
      throw new Error(`Unknown file ${fileId}`);
    }
    if (file.fileSize > this.maxReceiveBytes) {
      throw new Error(
        `File too large: ${(file.fileSize / (1024 * 1024)).toFixed(2)}MB (max ${Math.round(this.maxReceiveBytes / (1024 * 1024))}MB)`,
      );
    }

    await this.ensureDirectory();
    const filePath = path.join(this.directory, `${randomUUID()}-${safeName(file.fileName)}`);
    const matchesFile = (event: ChatEvent) => eventFileId(event) === fileId;
    const completed = this.chat.wait("rcvFileComplete", matchesFile, RECEIVE_TIMEOUT_MS);
    const failed = this.chat.wait("rcvFileError", matchesFile, RECEIVE_TIMEOUT_MS);

    try {
      // Files come only from the owner, so relays the bot does not know are accepted.
      await this.chat.apiReceiveFile(fileId, filePath, true);
      const result = await Promise.race([
        completed.then((event) => (event ? "complete" : "timeout")),
        failed.then((event) => (event ? "error" : "timeout")),
      ]);
      if (result !== "complete") {
        throw new Error(result === "error" ? "File transfer failed" : "File transfer timed out");
      }
      const buffer = await fs.readFile(filePath);
      return { buffer, filePath: file.fileName };
    } finally {
      this.offered.delete(fileId);
      await fs.rm(filePath, { force: true }).catch(() => {});
    }
  }

  /** Writes an outgoing file to the staging directory with owner-only permissions. */
  async stage(data: Uint8Array, fileName: string): Promise<string> {
    await this.ensureDirectory();
    const filePath = path.join(this.directory, `${randomUUID()}-${safeName(fileName)}`);
    await fs.writeFile(filePath, data, { mode: 0o600 });
    return filePath;
  }

  /** Deletes a staged file once its upload finished, failed, or took too long. */
  cleanupAfterSend(fileId: number | undefined, filePath: string): void {
    const remove = () => {
      void fs.rm(filePath, { force: true }).catch((error: unknown) => {
        logger.warn(`[SimplexFiles] Could not remove staged file ${filePath}`, error);
      });
    };
    if (fileId === undefined) {
      remove();
      return;
    }
    const matchesFile = (event: ChatEvent) => eventFileId(event) === fileId;
    void Promise.race([
      this.chat.wait("sndFileCompleteXFTP", matchesFile, SEND_CLEANUP_TIMEOUT_MS),
      this.chat.wait("sndFileError", matchesFile, SEND_CLEANUP_TIMEOUT_MS),
    ]).finally(remove);
  }

  /** Removes staged files left behind by an earlier run. */
  async clear(): Promise<void> {
    await fs.rm(this.directory, { recursive: true, force: true }).catch(() => {});
  }
}
