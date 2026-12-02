import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SimplexFiles } from "../../src/simplex/files.js";
import { createFakeSimplex, type FakeSimplex } from "../helpers/fake-simplex.js";

/** Delivers a transfer event to whoever listens for it now. */
function emit(fake: FakeSimplex, type: string, fileId: number): void {
  for (const [event, listener] of listeners(fake)) {
    if (event === type) {
      listener({ type, chatItem: { chatItem: { file: { fileId } } } });
    }
  }
}

type Listener = (event: object) => void;

function listeners(fake: FakeSimplex): Array<[string, Listener]> {
  const added = vi.mocked(fake.chat.on).mock.calls as unknown as Array<[string, Listener]>;
  const removed = vi.mocked(fake.chat.off).mock.calls as unknown as Array<[string, Listener]>;
  return added.filter(([, listener]) => !removed.some(([, other]) => other === listener));
}

describe("simplex/files", () => {
  let dir: string;
  let fake: FakeSimplex;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "simplex-files-"));
    fake = createFakeSimplex();
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("receives an offered file, returns its bytes and deletes the copy", async () => {
    const files = new SimplexFiles(fake.chat, path.join(dir, "files"), 1024);
    files.offer(4, { fileName: "../../etc/report.txt", fileSize: 5 });
    let written = "";
    fake.chat.apiReceiveFile.mockImplementation(async (_id: number, filePath: string) => {
      written = filePath;
      fs.writeFileSync(filePath, "hello");
      emit(fake, "rcvFileError", 99);
      emit(fake, "rcvFileComplete", 4);
    });

    const result = await files.receive(4);

    expect(result).toEqual({ buffer: Buffer.from("hello"), filePath: "../../etc/report.txt" });
    expect(path.dirname(written)).toBe(path.join(dir, "files"));
    expect(path.basename(written)).toMatch(/-report\.txt$/);
    expect(fake.chat.apiReceiveFile).toHaveBeenCalledWith(4, written, true);
    expect(fs.existsSync(written)).toBe(false);
    await expect(files.receive(4)).rejects.toThrow(/Unknown file/);
  });

  it("refuses files over the size limit without downloading", async () => {
    const files = new SimplexFiles(fake.chat, dir, 1024 * 1024);
    files.offer(5, { fileName: "big.bin", fileSize: 3 * 1024 * 1024 });

    await expect(files.receive(5)).rejects.toThrow(/File too large/);
    expect(fake.chat.apiReceiveFile).not.toHaveBeenCalled();
  });

  it("reports a failed transfer", async () => {
    const files = new SimplexFiles(fake.chat, dir, 1024);
    files.offer(6, { fileName: "a.txt", fileSize: 1 });
    fake.chat.apiReceiveFile.mockImplementation(async () => emit(fake, "rcvFileError", 6));

    await expect(files.receive(6)).rejects.toThrow("File transfer failed");
  });

  it("leaves no timer or listener behind, so a finished transfer cannot delay shutdown", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const files = new SimplexFiles(fake.chat, dir, 1024);
      files.offer(7, { fileName: "a.txt", fileSize: 1 });
      fake.chat.apiReceiveFile.mockImplementation(async (_id: number, filePath: string) => {
        fs.writeFileSync(filePath, "a");
        emit(fake, "rcvFileComplete", 7);
      });

      await files.receive(7);

      expect(listeners(fake)).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stages outgoing files privately and removes them after the upload", async () => {
    const files = new SimplexFiles(fake.chat, path.join(dir, "out"), 1024);
    const staged = await files.stage(Buffer.from("data"), "r.txt");
    if (process.platform !== "win32") {
      expect(fs.statSync(staged).mode & 0o777).toBe(0o600);
    }
    files.cleanupAfterSend(9, staged);
    expect(fs.existsSync(staged)).toBe(true);

    emit(fake, "sndFileCompleteXFTP", 9);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fs.existsSync(staged)).toBe(false);
  });
});
