import type { T } from "@simplex-chat/types";

/**
 * SimpleX network and relay settings, built from the bot configuration.
 * Pure functions: the client applies their results.
 */

export interface SimplexNetworkOptions {
  onion: boolean;
  /** host:port of the Tor SOCKS proxy; required when onion is on. */
  socksProxy?: string | undefined;
}

/**
 * With onion on, every connection goes through Tor, only onion relay addresses are used,
 * and each connection gets its own circuit. Private message routing is left off: Tor
 * already hides the address, and the bot's relays are onion-only.
 */
export function buildNetworkConfig(
  current: T.NetworkConfig,
  options: SimplexNetworkOptions,
): T.NetworkConfig {
  const rest: T.NetworkConfig = { ...current };
  delete rest.socksProxy;

  if (options.onion) {
    if (!options.socksProxy) {
      throw new Error("Onion mode needs a Tor SOCKS proxy address");
    }
    return {
      ...rest,
      socksProxy: options.socksProxy,
      socksMode: "always" as T.SocksMode,
      hostMode: "onion" as T.HostMode,
      requiredHostMode: true,
      sessionMode: "entity" as T.TransportSessionMode,
      smpProxyMode: "never" as T.SMPProxyMode,
      smpProxyFallback: "prohibit" as T.SMPProxyFallback,
    };
  }

  return {
    ...rest,
    socksMode: "always" as T.SocksMode,
    hostMode: "public" as T.HostMode,
    requiredHostMode: false,
    sessionMode: "session" as T.TransportSessionMode,
    smpProxyMode: "unknown" as T.SMPProxyMode,
    smpProxyFallback: "allowProtected" as T.SMPProxyFallback,
  };
}

export interface CustomServers {
  smp: string[];
  xftp: string[];
}

interface ServerEntry {
  serverId?: number;
  server: string;
  preset: boolean;
  tested?: boolean;
  enabled: boolean;
  deleted: boolean;
  roles: object;
}

export interface OperatorServersUpdate {
  operator?: T.ServerOperator;
  smpServers: ServerEntry[];
  xftpServers: ServerEntry[];
  chatRelays: T.UserChatRelay[];
}

function mergeCustom(list: ServerEntry[], wanted: string[]): ServerEntry[] {
  const kept = list
    .filter((server) => !server.preset)
    .map((server) => {
      const isWanted = wanted.includes(server.server);
      return { ...server, enabled: isWanted, deleted: !isWanted };
    });
  const added = wanted
    .filter((server) => !list.some((existing) => existing.server === server))
    .map((server) => ({ server, preset: false, enabled: true, deleted: false, roles: {} }));
  return [...kept, ...added];
}

/**
 * The relay list to send with `/_servers`: with custom relays the preset operators are
 * switched off and only those relays are used; without them the presets come back.
 * Relays are removed by marking them deleted, since leaving them out keeps them.
 */
export function buildServersUpdate(
  current: T.UserOperatorServers[],
  custom: CustomServers,
): OperatorServersUpdate[] {
  const useCustom = custom.smp.length > 0 || custom.xftp.length > 0;
  return current.map((entry) => {
    if (entry.operator) {
      return {
        operator: { ...entry.operator, enabled: !useCustom },
        smpServers: entry.smpServers,
        xftpServers: entry.xftpServers,
        chatRelays: entry.chatRelays,
      };
    }
    return {
      smpServers: mergeCustom(entry.smpServers, custom.smp),
      xftpServers: mergeCustom(entry.xftpServers, custom.xftp),
      chatRelays: entry.chatRelays,
    };
  });
}

const ONION_HOST = /^[a-z2-7]{56}\.onion$/;

/** Hosts named in an smp:// or xftp:// address (comma separates alternative hosts). */
export function serverHosts(address: string): string[] {
  const match = address.match(/^(smp|xftp):\/\/[^@]+@([^/:]+(?:,[^/:]+)*)(?::\d+)?/);
  return match?.[2]?.split(",") ?? [];
}

/** Whether every host of the address is a v3 onion service. */
export function isOnionOnlyServer(address: string): boolean {
  const hosts = serverHosts(address);
  return hosts.length > 0 && hosts.every((host) => ONION_HOST.test(host));
}
