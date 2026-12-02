import type { T } from "@simplex-chat/types";
import { logger } from "../utils/logger.js";
import {
  buildNetworkConfig,
  buildServersUpdate,
  type CustomServers,
  type SimplexNetworkOptions,
} from "./network.js";
import type { SimplexPort } from "./port.js";

/**
 * Opens the SimpleX chat core in this process. This is the only module that loads the
 * native library; it is imported lazily so the rest of the bot (and its tests) never do.
 */

export interface BotProfileOptions {
  displayName: string;
  description: string;
}

export interface SimplexClientOptions {
  dbFilePrefix: string;
  dbKey: string;
  /** Where the core assembles transfers; must be on the same filesystem as received files. */
  tempDir: string;
  profile: BotProfileOptions;
  preferences: T.Preferences;
  network: SimplexNetworkOptions;
  servers: CustomServers;
  /** Seconds the bot keeps its own chat history; 0 keeps it. */
  chatItemTtlSeconds: number;
}

export interface SimplexClient {
  port: SimplexPort;
  user: T.User;
  stop(): Promise<void>;
}

/** JSON with object keys sorted, so equal values compare equal whatever their key order. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)))
      : inner,
  );
}

function sameJson(a: unknown, b: unknown): boolean {
  return stableJson(a) === stableJson(b);
}

export async function openSimplexClient(options: SimplexClientOptions): Promise<SimplexClient> {
  const { api, core, util } = await import("simplex-chat");
  const chat = await api.ChatApi.init({
    type: "sqlite",
    filePrefix: options.dbFilePrefix,
    encryptionKey: options.dbKey,
  });

  try {
    const profile: T.Profile = {
      displayName: options.profile.displayName,
      fullName: "",
      ...(options.profile.description ? { shortDescr: options.profile.description } : {}),
      peerType: "bot" as T.ChatPeerType,
      preferences: options.preferences,
    };

    let user = await chat.apiGetActiveUser();
    if (!user) {
      logger.info("[SimpleX] Creating the bot profile");
      user = await chat.apiCreateActiveUser(profile);
    }

    // Applied before the chat starts, so no connection is ever made outside the proxy.
    const currentNetwork = await chat.apiGetNetworkConfig();
    await chat.apiSetNetworkConfig(buildNetworkConfig(currentNetwork, options.network));

    // The core renames finished downloads into place, which fails across filesystems, and
    // its default is the system temporary directory.
    await chat.sendChatCmd(`/_temp_folder ${options.tempDir}`);

    await chat.startChat();

    const currentServers = await chat.apiGetUserServers(user.userId);
    const serversUpdate = buildServersUpdate(currentServers, options.servers);
    const validation = await chat.sendChatCmd(
      `/_validate_servers ${user.userId} ${JSON.stringify(serversUpdate)}`,
    );
    // Not part of the typed bot API: `{ type: "userServersValidation", serverErrors: [...] }`.
    const serverErrors = (validation as { serverErrors?: unknown[] }).serverErrors ?? [];
    if (serverErrors.length > 0) {
      throw new Error(`SimpleX relay configuration is invalid: ${JSON.stringify(serverErrors)}`);
    }
    await chat.sendChatCmd(`/_servers ${user.userId} ${JSON.stringify(serversUpdate)}`);

    if (options.chatItemTtlSeconds > 0) {
      await chat.sendChatCmd(`/_ttl ${user.userId} ${options.chatItemTtlSeconds}`);
    }

    const currentProfile: Partial<T.Profile> = { ...util.fromLocalProfile(user.profile) };
    delete currentProfile.contactDomain;
    if (!sameJson(currentProfile, profile)) {
      logger.info("[SimpleX] Updating the bot profile");
      await chat.apiUpdateProfile(user.userId, profile);
    }

    const port: SimplexPort = {
      chat,
      userId: user.userId,
      imagePreview: async (image) => {
        try {
          return await core.resizeImage(image, core.ImageSize.MessagePreview);
        } catch (error) {
          logger.warn("[SimpleX] Could not build an image preview", error);
          return null;
        }
      },
    };

    return {
      port,
      user,
      stop: async () => {
        await chat.stopChat().catch(() => {});
        await chat.close();
      },
    };
  } catch (error) {
    await chat.close().catch(() => {});
    throw error;
  }
}

/**
 * Whether the native SimpleX libraries are already on disk. The library downloads them on
 * first use without any proxy, so onion mode requires them to be installed beforehand.
 */
export async function nativeLibrariesInstalled(
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const libs = await import("simplex-chat/dist/libs.js");
  const release = await import("simplex-chat/dist/release.js");
  const tag = libs.platformTag(process.platform, process.arch);
  const libDir = env.SIMPLEX_LIBS_DIR
    ? path.resolve(env.SIMPLEX_LIBS_DIR)
    : path.join(libs.cacheRoot(process.platform, env), release.LIBS_RELEASE, "sqlite");
  const addon = env.SIMPLEX_ADDON_PATH
    ? path.resolve(env.SIMPLEX_ADDON_PATH)
    : path.join(
        libs.cacheRoot(process.platform, env),
        release.ADDON_RELEASE ?? "",
        libs.addonAsset(tag),
      );
  return fs.existsSync(libs.libPath(libDir)) && fs.existsSync(addon);
}
