import fs from "node:fs/promises";
import path from "node:path";
import qrcode from "qrcode-terminal";
import { t } from "../i18n/index.js";
import { logger } from "../utils/logger.js";
import type { PairingOutput } from "./pairing.js";
import type { SimplexStateStore } from "./state-store.js";

/**
 * Shows pairing links to the person running the bot. The link goes to the terminal only,
 * never to the log file; without a terminal the log points to the owner-only link file.
 */

function renderQr(link: string): Promise<string> {
  return new Promise((resolve) => {
    qrcode.generate(link, { small: true }, (code) => resolve(code));
  });
}

/** Writes the QR code and the link to the terminal. */
export async function printPairingLink(
  link: string,
  write = (text: string) => process.stdout.write(text),
): Promise<void> {
  const qr = await renderQr(link);
  write(`\n${t("simplex.pairing.terminal_scan")}\n\n${qr}\n${link}\n\n`);
}

export function createTerminalPairingOutput(isTty = process.stdout.isTTY === true): PairingOutput {
  return {
    showInvitation(link, pairingFile) {
      if (isTty) {
        void printPairingLink(link).then(() => {
          process.stdout.write(`${t("simplex.pairing.terminal_file", { path: pairingFile })}\n\n`);
        });
      } else {
        logger.info(`[Pairing] ${t("simplex.pairing.terminal_headless", { path: pairingFile })}`);
      }
    },
    paired(owner) {
      logger.info(`[Pairing] ${t("simplex.pairing.terminal_paired", { name: owner.displayName })}`);
    },
  };
}

/** `pair`: shows the waiting invitation again. Returns false when none is waiting. */
export async function showWaitingInvitation(simplexDir: string): Promise<boolean> {
  try {
    const link = (await fs.readFile(path.join(simplexDir, "pairing.txt"), "utf-8")).trim();
    if (!link) {
      return false;
    }
    await printPairingLink(link);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

/** `pair --reset`: forgets the owner, so the next start issues a new invitation. */
export async function resetPairing(store: SimplexStateStore): Promise<void> {
  await store.load();
  await store.update({ owner: undefined, pending: undefined });
}
