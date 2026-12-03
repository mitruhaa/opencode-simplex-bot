import { describe, expect, it, vi } from "vitest";
import { RelayClock } from "../../src/simplex/relay-clock.js";

const SECOND = 1000;
const HOUR = 3600 * SECOND;
const START = Date.parse("2026-12-01T10:00:00Z");

function setup(options: { aheadMs?: number; pairedAt?: number } = {}) {
  const save = vi.fn();
  const clock = new RelayClock({
    aheadMs: options.aheadMs ?? 0,
    maxWaitMs: 300 * SECOND,
    pairedAt: () => options.pairedAt ?? NaN,
    save,
  });
  /** Whether a message is skipped: sent and received at true times, on a clock that is ahead. */
  const isStale = (sentAt: number, receivedAt: number, aheadMs = 0) =>
    clock.isStale(START + sentAt, START + receivedAt + aheadMs);
  return { isStale, save };
}

describe("simplex/relay-clock", () => {
  it("skips only messages that waited too long when the clocks agree", () => {
    const { isStale, save } = setup();

    expect(isStale(0, 2 * SECOND)).toBe(false);
    expect(isStale(0, 300 * SECOND)).toBe(false);
    expect(isStale(0, 301 * SECOND)).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it("learns that the local clock is ahead from the second command", () => {
    const { isStale, save } = setup();

    expect(isStale(0, SECOND, HOUR)).toBe(true);
    expect(isStale(20 * SECOND, 22 * SECOND, HOUR)).toBe(false);
    expect(isStale(21 * SECOND, 22 * SECOND, HOUR)).toBe(false);
    expect(isStale(9 * HOUR, 9 * HOUR + SECOND, HOUR)).toBe(false);
    expect(save).toHaveBeenCalled();
  });

  it("still learns it when the owner resends too quickly at first", () => {
    const { isStale } = setup();

    expect(isStale(0, SECOND, HOUR)).toBe(true);
    expect(isStale(4 * SECOND, 5 * SECOND, HOUR)).toBe(true);
    expect(isStale(8 * SECOND, 9 * SECOND, HOUR)).toBe(true);
    expect(isStale(12 * SECOND, 13 * SECOND, HOUR)).toBe(false);
  });

  it("uses the remembered offset after a restart", () => {
    const { isStale } = setup({ aheadMs: HOUR });

    expect(isStale(0, SECOND, HOUR)).toBe(false);
  });

  it("still skips messages that really waited once the offset is known", () => {
    const { isStale } = setup({ aheadMs: HOUR });

    expect(isStale(0, 301 * SECOND, HOUR)).toBe(true);
    expect(isStale(0, 2 * HOUR, HOUR)).toBe(true);
  });

  it("never takes a burst of waiting messages for a wrong clock", () => {
    const { isStale, save } = setup();

    // Sent over minutes or within seconds, they arrive together.
    expect(isStale(0, HOUR)).toBe(true);
    expect(isStale(60 * SECOND, HOUR + SECOND)).toBe(true);
    expect(isStale(120 * SECOND, HOUR + 2 * SECOND)).toBe(true);
    expect(isStale(121 * SECOND, HOUR + 3 * SECOND)).toBe(true);
    // Even when a slow network stretches the burst.
    expect(isStale(180 * SECOND, HOUR + 30 * SECOND)).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it("does not compare messages across a fresh one", () => {
    const { isStale } = setup();

    expect(isStale(0, HOUR)).toBe(true);
    expect(isStale(HOUR, HOUR + SECOND)).toBe(false);
    expect(isStale(2 * HOUR, 3 * HOUR)).toBe(true);
  });

  it("forgets the offset when the clock is corrected", () => {
    const { isStale, save } = setup({ aheadMs: HOUR });

    expect(isStale(0, SECOND)).toBe(false);
    expect(save).toHaveBeenLastCalledWith(SECOND);
    expect(isStale(HOUR, HOUR + 310 * SECOND)).toBe(true);
  });

  it("learns again when the clock jumps further ahead", () => {
    const { isStale } = setup({ aheadMs: HOUR });

    expect(isStale(0, SECOND, 2 * HOUR)).toBe(true);
    expect(isStale(15 * SECOND, 16 * SECOND, 2 * HOUR)).toBe(false);
  });

  it("accepts messages right after pairing, as none can have waited longer than that", () => {
    const { isStale, save } = setup({ pairedAt: START + HOUR });

    expect(isStale(10 * SECOND, 12 * SECOND, HOUR)).toBe(false);
    expect(save).toHaveBeenLastCalledWith(HOUR + 2 * SECOND);
    expect(isStale(HOUR, HOUR + SECOND, HOUR)).toBe(false);
  });

  it("gives no such credit long after pairing, or before it", () => {
    expect(setup({ pairedAt: START }).isStale(0, 301 * SECOND)).toBe(true);
    expect(setup({ pairedAt: START + 2 * HOUR }).isStale(0, HOUR)).toBe(true);
  });

  it("accepts messages when the local clock is behind", () => {
    const { isStale, save } = setup();

    expect(isStale(0, SECOND, -HOUR)).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });
});
