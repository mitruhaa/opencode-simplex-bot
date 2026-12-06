import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkOnionMode,
  detectSystemSqliteLink,
  loadCustomServers,
  resolveDatabaseKey,
} from "../../src/simplex/bootstrap.js";
import { SimplexStateStore } from "../../src/simplex/state-store.js";

const ONION = `${"a".repeat(56)}.onion`;

describe("simplex/bootstrap", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "simplex-bootstrap-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("uses a configured database key without writing a key file", () => {
    expect(resolveDatabaseKey(path.join(dir, "simplex"), "secret")).toBe("secret");
    expect(fs.existsSync(path.join(dir, "simplex", "db.key"))).toBe(false);
  });

  it("generates a random database key once and keeps it", () => {
    const simplexDir = path.join(dir, "simplex");

    const key = resolveDatabaseKey(simplexDir, "");

    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(resolveDatabaseKey(simplexDir, "")).toBe(key);
    if (process.platform !== "win32") {
      expect(fs.statSync(path.join(simplexDir, "db.key")).mode & 0o777).toBe(0o600);
    }
  });

  it("merges relays from the environment and the relays file", () => {
    const file = path.join(dir, "relays.json");
    fs.writeFileSync(file, JSON.stringify({ smp: ["smp://b", "smp://a"], xftp: ["xftp://c", 5] }));

    expect(loadCustomServers(["smp://a"], [], file)).toEqual({
      smp: ["smp://a", "smp://b"],
      xftp: ["xftp://c"],
    });
    expect(loadCustomServers(["smp://a"], ["xftp://x"], "")).toEqual({
      smp: ["smp://a"],
      xftp: ["xftp://x"],
    });
    expect(() => loadCustomServers([], [], path.join(dir, "missing.json"))).toThrow(
      /SIMPLEX_RELAYS_FILE/,
    );
  });

  it("accepts onion mode with own onion relays and a local extractor", () => {
    expect(
      checkOnionMode({
        servers: { smp: [`smp://fp:pw@${ONION}`], xftp: [`xftp://fp:pw@${ONION}`] },
        docExtractorUrl: "http://127.0.0.1:8080/extract",
      }),
    ).toEqual([]);
  });

  it("lists every reason onion mode would not be safe", () => {
    const problems = checkOnionMode({
      servers: { smp: ["smp://fp@smp.example.com"], xftp: [] },
      docExtractorUrl: "https://extract.example.com",
    });

    expect(problems).toHaveLength(3);
    expect(problems.join("\n")).toMatch(/SIMPLEX_XFTP_SERVERS/);
    expect(problems.join("\n")).toMatch(/another host/);
    expect(problems.join("\n")).not.toContain("smp://");
    expect(problems.join("\n")).toMatch(/DOC_EXTRACTOR_URL/);
  });

  it.skipIf(process.platform !== "linux")("detects a Node.js that links the system SQLite", () => {
    const maps = path.join(dir, "maps");
    fs.writeFileSync(maps, "7f00 r-xp /usr/lib64/libsqlite3.so.0.8.6\n");
    expect(detectSystemSqliteLink(maps)).toBe(true);

    fs.writeFileSync(maps, "7f00 r-xp /usr/lib64/libssl.so.3\n");
    expect(detectSystemSqliteLink(maps)).toBe(false);
    expect(detectSystemSqliteLink(path.join(dir, "none"))).toBe(false);
  });
});

describe("simplex/state-store", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "simplex-state-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("starts empty and keeps changes across restarts with owner-only permissions", async () => {
    const file = path.join(dir, "simplex", "state.json");
    const store = new SimplexStateStore(file);
    expect(await store.load()).toEqual({ nextChoiceToken: 1 });

    await store.update({
      owner: { contactId: 3, displayName: "me", pairedAt: "t" },
      nextChoiceToken: 40,
    });

    expect(await new SimplexStateStore(file).load()).toEqual({
      owner: { contactId: 3, displayName: "me", pairedAt: "t" },
      nextChoiceToken: 40,
    });
    if (process.platform !== "win32") {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
  });

  it("ignores malformed fields but refuses an unreadable file", async () => {
    const file = path.join(dir, "state.json");
    fs.writeFileSync(file, JSON.stringify({ owner: { contactId: "x" }, nextChoiceToken: -1 }));
    expect(await new SimplexStateStore(file).load()).toEqual({ nextChoiceToken: 1 });

    fs.writeFileSync(file, "{not json");
    await expect(new SimplexStateStore(file).load()).rejects.toThrow(/Cannot read SimpleX state/);
  });
});
