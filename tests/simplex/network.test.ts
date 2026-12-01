import { describe, expect, it } from "vitest";
import type { T } from "@simplex-chat/types";
import {
  buildNetworkConfig,
  buildServersUpdate,
  isOnionOnlyServer,
  serverHosts,
} from "../../src/simplex/network.js";

const BASE = {
  socksMode: "always",
  hostMode: "onionViaSocks",
  requiredHostMode: false,
  sessionMode: "session",
  smpProxyMode: "never",
  smpProxyFallback: "allow",
  smpWebPortServers: "preset",
  tcpConnectTimeout: { backgroundTimeout: 1, interactiveTimeout: 1 },
  tcpTimeout: { backgroundTimeout: 1, interactiveTimeout: 1 },
  tcpTimeoutPerKb: 5000,
  rcvConcurrency: 8,
  smpPingInterval: 600000000,
  smpPingCount: 3,
  logTLSErrors: false,
} as unknown as T.NetworkConfig;

const ONION_A = "a".repeat(56) + ".onion";
const ONION_B = "b".repeat(56) + ".onion";

describe("simplex/network", () => {
  it("routes everything through Tor with onion hosts only in onion mode", () => {
    const config = buildNetworkConfig(BASE, { onion: true, socksProxy: "127.0.0.1:9050" });

    expect(config).toMatchObject({
      socksProxy: "127.0.0.1:9050",
      socksMode: "always",
      hostMode: "onion",
      requiredHostMode: true,
      sessionMode: "entity",
      smpProxyMode: "never",
      tcpTimeoutPerKb: 5000,
    });
  });

  it("refuses onion mode without a proxy", () => {
    expect(() => buildNetworkConfig(BASE, { onion: true })).toThrow(/SOCKS/);
  });

  it("drops a previous proxy and uses private routing when onion mode is off", () => {
    const config = buildNetworkConfig({ ...BASE, socksProxy: "127.0.0.1:9050" }, { onion: false });

    expect(config.socksProxy).toBeUndefined();
    expect(config).toMatchObject({
      hostMode: "public",
      requiredHostMode: false,
      smpProxyMode: "unknown",
    });
  });

  describe("buildServersUpdate", () => {
    const operator = {
      operatorId: 1,
      tradeName: "SimpleX Chat",
      enabled: true,
    } as T.ServerOperator;
    const preset = {
      serverId: 1,
      server: "smp://x@smp10.simplex.im",
      preset: true,
      enabled: true,
      deleted: false,
      roles: {},
    };
    const stale = {
      serverId: 9,
      server: `smp://old@${ONION_B}`,
      preset: false,
      enabled: true,
      deleted: false,
      roles: {},
    };
    const current = [
      { operator, smpServers: [preset], xftpServers: [], chatRelays: [] },
      { smpServers: [stale], xftpServers: [], chatRelays: [] },
    ] as unknown as T.UserOperatorServers[];

    it("disables operators, adds wanted relays and deletes unwanted ones", () => {
      const update = buildServersUpdate(current, {
        smp: [`smp://new@${ONION_A}`],
        xftp: [`xftp://f@${ONION_A}`],
      });

      expect(update[0]?.operator?.enabled).toBe(false);
      expect(update[0]?.smpServers).toEqual([preset]);
      expect(update[1]?.smpServers).toEqual([
        { ...stale, enabled: false, deleted: true },
        { server: `smp://new@${ONION_A}`, preset: false, enabled: true, deleted: false, roles: {} },
      ]);
      expect(update[1]?.xftpServers).toEqual([
        { server: `xftp://f@${ONION_A}`, preset: false, enabled: true, deleted: false, roles: {} },
      ]);
    });

    it("keeps a wanted relay that already exists", () => {
      const update = buildServersUpdate(current, { smp: [stale.server], xftp: [] });

      expect(update[1]?.smpServers).toEqual([{ ...stale, enabled: true, deleted: false }]);
    });

    it("restores the operators when no custom relays are configured", () => {
      const update = buildServersUpdate(current, { smp: [], xftp: [] });

      expect(update[0]?.operator?.enabled).toBe(true);
      expect(update[1]?.smpServers).toEqual([{ ...stale, enabled: false, deleted: true }]);
    });
  });

  it("recognizes onion-only relay addresses", () => {
    expect(serverHosts(`smp://fp:pass@smp.example.com,${ONION_A}:5223`)).toEqual([
      "smp.example.com",
      ONION_A,
    ]);
    expect(isOnionOnlyServer(`smp://fp:pass@${ONION_A}`)).toBe(true);
    expect(isOnionOnlyServer(`xftp://fp@${ONION_A},${ONION_B}`)).toBe(true);
    expect(isOnionOnlyServer(`smp://fp@smp.example.com,${ONION_A}`)).toBe(false);
    expect(isOnionOnlyServer("smp://fp@short.onion")).toBe(false);
    expect(isOnionOnlyServer("not a server")).toBe(false);
  });
});

describe("simplex/client profile comparison", () => {
  it("ignores key order when comparing stored and wanted profiles", async () => {
    const { stableJson } = await import("../../src/simplex/client.js");

    expect(stableJson({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: 3 } })).toBe(
      stableJson({ a: { c: 3, d: [2, { x: 2, y: 1 }] }, b: 1 }),
    );
    expect(stableJson({ a: [1, 2] })).not.toBe(stableJson({ a: [2, 1] }));
  });
});
