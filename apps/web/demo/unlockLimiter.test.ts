// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import {
  badUnlockBody,
  createUnlockLimiter,
  parseUnlockBody,
  UNLOCK_MAX_FAILURES,
  UNLOCK_MAX_LOCKOUT_SECONDS,
  unlockRefusal,
} from "./unlockLimiter.ts";

/** Monday 2026-03-09, 09:00 UTC, as in the worker's `lockout.test.ts` (`T0`). */
const T0 = Date.parse("2026-03-09T09:00:00Z");
const SECOND = 1000;

describe("unlock limiter (the worker's rule, ADR-0013)", () => {
  it("locks for 15, 30, 60, 120 min and then stays at 2 h, until a right PIN", () => {
    const limiter = createUnlockLimiter();
    let now = T0;
    const lockouts: number[] = [];
    for (let round = 0; round < 6; round++) {
      let last = limiter.attempt(now, () => false);
      for (let i = 1; i < UNLOCK_MAX_FAILURES; i++) {
        now += SECOND;
        last = limiter.attempt(now, () => false);
      }
      if (last.kind !== "locked") throw new Error("expected a lockout");
      lockouts.push(last.retryAfterSeconds);
      now += last.retryAfterSeconds * SECOND;
    }
    expect(lockouts).toEqual([900, 1800, 3600, 7200, 7200, 7200]);
    expect(UNLOCK_MAX_LOCKOUT_SECONDS).toBe(7200);
    expect(limiter.level()).toBe(6);
    // A right PIN resets the level: the next lockout is 15 min again.
    expect(limiter.attempt(now, () => true)).toEqual({ kind: "ok" });
    expect(limiter.level()).toBe(0);
    let last = limiter.attempt(now, () => false);
    for (let i = 1; i < UNLOCK_MAX_FAILURES; i++) {
      last = limiter.attempt(now, () => false);
    }
    expect(last).toEqual({ kind: "locked", retryAfterSeconds: 900 });
  });

  it("never compares a PIN during a lockout, not even the right one", () => {
    const limiter = createUnlockLimiter();
    for (let i = 0; i < UNLOCK_MAX_FAILURES; i++) {
      limiter.attempt(T0, () => false);
    }
    const isRight = vi.fn(() => true);
    expect(limiter.attempt(T0 + 100 * SECOND, isRight)).toEqual({
      kind: "locked",
      retryAfterSeconds: 800,
    });
    expect(isRight).not.toHaveBeenCalled();
    // Still locked, and the lockout was not cleared by the refused right PIN.
    expect(limiter.attempt(T0 + 899 * SECOND, isRight)).toEqual({
      kind: "locked",
      retryAfterSeconds: 1,
    });
    expect(isRight).not.toHaveBeenCalled();
    // In the second the lockout ends the PIN is compared again.
    expect(limiter.attempt(T0 + 900 * SECOND, isRight)).toEqual({ kind: "ok" });
    expect(isRight).toHaveBeenCalledTimes(1);
  });

  it("counts whole seconds like the worker (floored), so Retry-After is never 0", () => {
    const limiter = createUnlockLimiter();
    // 4 wrong PINs, the 5th at 09:00:00.900 locks until 09:15:00 (epoch seconds).
    for (let i = 0; i < 4; i++) limiter.attempt(T0, () => false);
    expect(limiter.attempt(T0 + 900, () => false)).toEqual({
      kind: "locked",
      retryAfterSeconds: 900,
    });
    // 09:14:59.999: still the second before the end, one second left.
    expect(limiter.attempt(T0 + 899_999, () => true)).toEqual({
      kind: "locked",
      retryAfterSeconds: 1,
    });
    expect(limiter.attempt(T0 + 900 * SECOND, () => true)).toEqual({
      kind: "ok",
    });
  });

  it("restarts the count at 0 after a lockout and keeps wrong PINs until a right one", () => {
    const limiter = createUnlockLimiter();
    for (let i = 0; i < 3; i++) limiter.attempt(T0 + i * SECOND, () => false);
    // A day later they still count.
    expect(limiter.attempt(T0 + 24 * 3600 * SECOND, () => false)).toEqual({
      kind: "wrong",
      attemptsLeft: 1,
    });
    expect(limiter.failures()).toBe(4);
    limiter.attempt(T0 + 25 * 3600 * SECOND, () => false); // locks
    const end = T0 + (25 * 3600 + 900) * SECOND;
    expect(limiter.attempt(end, () => false)).toEqual({
      kind: "wrong",
      attemptsLeft: 4,
    });
    expect(limiter.level()).toBe(1);
  });
});

describe("unlock body (the worker's `UnlockBodySchema`)", () => {
  it("takes a JSON object with exactly a string pin of at most 64 characters", () => {
    expect(parseUnlockBody('{"pin":"246810"}')).toBe("246810");
    expect(parseUnlockBody(JSON.stringify({ pin: "1".repeat(64) }))).toBe(
      "1".repeat(64),
    );
    // An empty string is a guess like any other; only the length is capped.
    expect(parseUnlockBody('{"pin":""}')).toBe("");
  });

  it.each([
    ["no body", null],
    ["not JSON", "{"],
    ["null", "null"],
    ["no pin", "{}"],
    ["a number as pin", '{"pin":123456}'],
    ["a pin over 64 characters", JSON.stringify({ pin: "1".repeat(65) })],
    ["another field next to the pin", '{"pin":"246810","x":1}'],
  ])("refuses %s (a 400 that is not counted as a wrong PIN)", (_name, raw) => {
    expect(parseUnlockBody(raw)).toBeNull();
  });
});

describe("unlock answers (routes.ts)", () => {
  it("answers a wrong PIN 403 with the tries left", () => {
    expect(unlockRefusal({ kind: "wrong", attemptsLeft: 3 })).toEqual({
      status: 403,
      json: { error: "wrong_pin", message: "Wrong PIN", attemptsLeft: 3 },
    });
  });

  it("answers a lockout 429 with Retry-After and retryAfterSeconds", () => {
    expect(unlockRefusal({ kind: "locked", retryAfterSeconds: 1800 })).toEqual({
      status: 429,
      headers: { "Retry-After": "1800" },
      json: {
        error: "parent_lockout",
        message: "Too many wrong PINs; try again later",
        retryAfterSeconds: 1800,
      },
    });
  });

  it("answers a refused body 400 bad_request", () => {
    expect(badUnlockBody().status).toBe(400);
    expect(badUnlockBody().json).toMatchObject({ error: "bad_request" });
  });
});
