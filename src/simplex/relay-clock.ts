import { logger } from "../utils/logger.js";

/**
 * Tells messages that waited while the bot was offline from messages that only look old
 * because the local clock is ahead. SMP relays stamp messages with their own clock, so the
 * time from that stamp to the arrival (the lag) is the wait plus the local clock's lead.
 */

/** Waiting messages arrive in a burst; messages this far apart were sent one by one. */
const MIN_ARRIVAL_GAP_MS = 10_000;
/** How much the lag of two messages that did not wait may differ. */
const LAG_TOLERANCE_MS = 5_000;

export interface RelayClockOptions {
  /** How far ahead the local clock was found to be in an earlier run. */
  aheadMs: number;
  maxWaitMs: number;
  /** When the owner paired, on the local clock; NaN if unknown. */
  pairedAt: () => number;
  save: (aheadMs: number) => void;
}

export class RelayClock {
  private aheadMs: number;
  private suspect: { lag: number; receivedAt: number } | null = null;

  constructor(private readonly options: RelayClockOptions) {
    this.aheadMs = options.aheadMs;
  }

  isStale(relayTime: number, receivedAt: number): boolean {
    const lag = receivedAt - relayTime;
    // No message waits a negative time, so the clock is never further ahead than any lag.
    if (lag < this.aheadMs) {
      this.setAhead(Math.max(0, lag));
    }
    if (!(lag - this.aheadMs > this.options.maxWaitMs)) {
      this.suspect = null;
      return false;
    }

    if (this.isJustPaired(receivedAt) || this.repeatsSuspect(lag, receivedAt)) {
      logger.warn(
        `[SimpleX] The clock of this machine is about ${Math.round(lag / 1000)} s ahead of the relay's; allowing for it`,
      );
      this.setAhead(lag);
      this.suspect = null;
      return false;
    }
    return true;
  }

  /** The owner could not write before pairing, so nothing waited longer than that. */
  private isJustPaired(receivedAt: number): boolean {
    const sincePairing = receivedAt - this.options.pairedAt();
    return sincePairing >= 0 && sincePairing <= this.options.maxWaitMs;
  }

  private repeatsSuspect(lag: number, receivedAt: number): boolean {
    if (!this.suspect || Math.abs(lag - this.suspect.lag) > LAG_TOLERANCE_MS) {
      this.suspect = { lag, receivedAt };
      return false;
    }
    return receivedAt - this.suspect.receivedAt >= MIN_ARRIVAL_GAP_MS;
  }

  private setAhead(aheadMs: number): void {
    if (aheadMs !== this.aheadMs) {
      this.aheadMs = aheadMs;
      this.options.save(aheadMs);
    }
  }
}
