import { PARENT_LOCKOUT_SECONDS } from "@kidboard/shared";
import { z } from "zod";

/*
 * The unlock limiter of the worker (`apps/worker/src/parent/lockout.ts`, ADR-0013) in
 * memory, for the two test doubles of the unlock route: the demo server
 * (`demoApi.ts`) and the e2e mock (`e2e/mockApi.ts`). One module, so they cannot drift
 * apart; `unlockLimiter.test.ts` runs the worker's own lockout scenarios against it.
 *
 * Rules (worker numbers in brackets):
 *
 * * Wrong PINs count since the last right PIN and never age out (`lockout.ts:6-12`).
 * * Every 5th wrong PIN locks the route (`MAX_FAILURES`, `lockout.ts:13`) and answers
 *   429 `parent_lockout` with the full duration right away, not a 403 with
 *   `attemptsLeft: 0` (`lockout.ts:244-249`, `routes.ts:131-134`).
 * * The first lockout lasts 15 min ({@link PARENT_LOCKOUT_SECONDS}); every further one
 *   without a right PIN in between doubles it (30, 60, 120 min), capped at 2 h
 *   (`MAX_LOCKOUT_SECONDS`, `lockout.ts:19,220-221`).
 * * During a lockout no PIN is compared at all, not even the right one; the answer is
 *   429 with the seconds left (`lockout.ts:157-161`).
 * * In the second a lockout ends, the next attempt counts as the first of a fresh
 *   count; the level stays escalated (`lockout.ts:113-120`).
 * * A right PIN clears the count and the level (`lockout.ts:264-274`).
 * * Time is whole epoch seconds, floored as in `routes.ts:118`.
 */

/** Wrong PINs that lock the route (worker `MAX_FAILURES`; not in `@kidboard/shared`). */
export const UNLOCK_MAX_FAILURES = 5;
/** Longest lockout, 2 h (worker `MAX_LOCKOUT_SECONDS`; not in `@kidboard/shared`). */
export const UNLOCK_MAX_LOCKOUT_SECONDS = 2 * 60 * 60;

/** What one unlock attempt came to. */
export type UnlockOutcome =
  | { kind: "ok" }
  /** 403 `wrong_pin`. */
  | { kind: "wrong"; attemptsLeft: number }
  /** 429 `parent_lockout`: the attempt that started the lockout or one during it. */
  | { kind: "locked"; retryAfterSeconds: number };

export interface UnlockLimiter {
  /**
   * One unlock attempt at `nowMs` (epoch ms). `isRight` compares the PIN and is only
   * called outside a lockout, as the worker compares nothing during one.
   */
  attempt(nowMs: number, isRight: () => boolean): UnlockOutcome;
  /** Wrong PINs counted since the last right PIN or the end of the last lockout. */
  failures(): number;
  /** Lockouts since the last right PIN. */
  level(): number;
}

export function createUnlockLimiter(): UnlockLimiter {
  let count = 0;
  let level = 0;
  /** End of the latest lockout, epoch seconds; 0 before the first one. */
  let lockedUntil = 0;
  return {
    attempt(nowMs, isRight) {
      const now = Math.floor(nowMs / 1000);
      if (lockedUntil > now) {
        return {
          kind: "locked",
          retryAfterSeconds: Math.max(1, lockedUntil - now),
        };
      }
      if (count >= UNLOCK_MAX_FAILURES) {
        // The lockout has ended: the failures that caused it were paid for with it.
        count = 0;
      }
      if (isRight()) {
        count = 0;
        level = 0;
        return { kind: "ok" };
      }
      count += 1;
      if (count >= UNLOCK_MAX_FAILURES) {
        level += 1;
        const seconds = Math.min(
          PARENT_LOCKOUT_SECONDS * 2 ** (level - 1),
          UNLOCK_MAX_LOCKOUT_SECONDS,
        );
        lockedUntil = now + seconds;
        return { kind: "locked", retryAfterSeconds: seconds };
      }
      return { kind: "wrong", attemptsLeft: UNLOCK_MAX_FAILURES - count };
    },
    failures: () => count,
    level: () => level,
  };
}

/** Body of `POST /api/parent/unlock`, as the worker takes it (`routes.ts:39`). */
const UnlockBodySchema = z.strictObject({ pin: z.string().max(64) });

/**
 * The PIN of a raw unlock body, or `null` if the worker would answer 400 `bad_request`
 * (not JSON, other fields, `pin` not a string or over 64 characters). Such a request
 * is refused before the limiter, so it does not count as a wrong PIN.
 */
export function parseUnlockBody(raw: string | null): string | null {
  let value: unknown;
  try {
    value = JSON.parse(raw ?? "") as unknown;
  } catch {
    return null;
  }
  const parsed = UnlockBodySchema.safeParse(value);
  return parsed.success ? parsed.data.pin : null;
}

export interface UnlockRefusal {
  status: 400 | 403 | 429;
  json: unknown;
  headers?: Record<string, string>;
}

/** The worker's answer to an unlock body it refuses (400 `bad_request`). */
export function badUnlockBody(): UnlockRefusal {
  return {
    status: 400,
    json: { error: "bad_request", message: "Invalid request body" },
  };
}

/** The worker's answer (`routes.ts:136-143,199-208`) to an attempt that did not unlock. */
export function unlockRefusal(
  outcome: Exclude<UnlockOutcome, { kind: "ok" }>,
): UnlockRefusal {
  if (outcome.kind === "wrong") {
    return {
      status: 403,
      json: {
        error: "wrong_pin",
        message: "Wrong PIN",
        attemptsLeft: outcome.attemptsLeft,
      },
    };
  }
  return {
    status: 429,
    headers: { "Retry-After": String(Math.max(1, outcome.retryAfterSeconds)) },
    json: {
      error: "parent_lockout",
      message: "Too many wrong PINs; try again later",
      retryAfterSeconds: outcome.retryAfterSeconds,
    },
  };
}
