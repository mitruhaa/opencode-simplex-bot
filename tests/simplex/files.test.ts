import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SimplexFiles } from "../../src/simplex/files.js";
import { createFakeSimplex, type FakeSimplex } from "../helpers/fake-simplex.js";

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
    });
    fake.chat.wait.mockImplementation(async (event: string) =>
      event === "rcvFileComplete" ? { type: event } : new Promise(() => {}),
    );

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
    fake.chat.wait.mockImplementation(async (event: string) =>
      event === "rcvFileError" ? { type: event } : new Promise(() => {}),
    );

    await expect(files.receive(6)).rejects.toThrow("File transfer failed");
  });

  it("stages outgoing files privately and removes them after the upload", async () => {
    const files = new SimplexFiles(fake.chat, path.join(dir, "out"), 1024);
    let finishUpload: (value: unknown) => void = () => {};
    fake.chat.wait.mockImplementation(
      (event: string) =>
        new Promise((resolve) => {
          if (event === "sndFileCompleteXFTP") finishUpload = resolve;
        }),
    );

    const staged = await files.stage(Buffer.from("data"), "r.txt");
    if (process.platform !== "win32") {
      expect(fs.statSync(staged).mode & 0o777).toBe(0o600);
    }
    files.cleanupAfterSend(9, staged);
    expect(fs.existsSync(staged)).toBe(true);

    finishUpload({ type: "sndFileCompleteXFTP" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fs.existsSync(staged)).toBe(false);
  });
});
