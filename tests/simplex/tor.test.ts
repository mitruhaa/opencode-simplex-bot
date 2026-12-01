import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findTorBinary, probeSocks5, provideTor, startManagedTor } from "../../src/simplex/tor.js";

const servers: net.Server[] = [];
const tempDirs: string[] = [];

function listen(onConnection: (socket: net.Socket) => void): Promise<number> {
  return new Promise((resolve) => {
    const server = net.createServer(onConnection);
    servers.push(server);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tor-test-"));
  tempDirs.push(dir);
  return dir;
}

/** Writes a stand-in `tor` that prints the given lines (POSIX shells only). */
function fakeTor(lines: string[], exitCode: number | null): string {
  const dir = tempDir();
  const file = path.join(dir, "tor");
  const body = lines.map((line) => `echo "${line}"`).join("\n");
  const tail = exitCode === null ? "sleep 30" : `exit ${exitCode}`;
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n${tail}\n`, { mode: 0o755 });
  return file;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const server of servers.splice(0)) server.close();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("simplex/tor", () => {
  it("accepts a proxy that answers the SOCKS5 greeting", async () => {
    const port = await listen((socket) => {
      socket.once("data", () => socket.write(Buffer.from([0x05, 0x00])));
    });

    await expect(probeSocks5(`127.0.0.1:${port}`)).resolves.toBe(true);
    const tor = await provideTor({ configuredProxy: `127.0.0.1:${port}`, dataDir: tempDir() });
    expect(tor).toMatchObject({ socksProxy: `127.0.0.1:${port}`, managed: false });
  });

  it("rejects a server that is not a SOCKS5 proxy, and bad addresses", async () => {
    const port = await listen((socket) => {
      socket.once("data", () => socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"));
    });

    await expect(probeSocks5(`127.0.0.1:${port}`)).resolves.toBe(false);
    await expect(probeSocks5("not-an-address")).resolves.toBe(false);
  });

  it("fails closed when neither a proxy nor a binary is available", async () => {
    vi.stubEnv("PATH", tempDir());

    await expect(
      provideTor({ configuredProxy: "127.0.0.1:1", dataDir: tempDir() }),
    ).rejects.toThrow(/no Tor is available/);
  });

  it("finds the tor binary on PATH without a shell", () => {
    const binary = fakeTor([], 0);
    const dir = path.dirname(binary);

    if (process.platform === "win32") {
      expect(findTorBinary(dir, "win32")).toBeNull();
    } else {
      expect(findTorBinary(`/nonexistent${path.delimiter}${dir}`, "linux")).toBe(binary);
    }
  });

  it.skipIf(process.platform === "win32")("waits for bootstrap of a managed Tor", async () => {
    const binary = fakeTor(["Bootstrapped 10% (conn)", "Bootstrapped 100% (done)"], null);
    const dataDir = path.join(tempDir(), "tor-data");

    const tor = await startManagedTor(binary, dataDir, 5_000);

    expect(tor.managed).toBe(true);
    expect(tor.socksProxy).toMatch(/^127\.0\.0\.1:\d+$/);
    expect(fs.statSync(dataDir).mode & 0o777).toBe(0o700);
    await tor.stop();
  });

  it.skipIf(process.platform === "win32")(
    "reports a Tor that exits before bootstrapping",
    async () => {
      const binary = fakeTor(["[err] something broke"], 1);

      await expect(startManagedTor(binary, path.join(tempDir(), "d"), 5_000)).rejects.toThrow(
        /exited before bootstrapping.*something broke/,
      );
    },
  );

  it.skipIf(process.platform === "win32")("gives up when bootstrap takes too long", async () => {
    const binary = fakeTor(["Bootstrapped 5%"], null);

    await expect(startManagedTor(binary, path.join(tempDir(), "d"), 300)).rejects.toThrow(
      /did not bootstrap/,
    );
  });
});
