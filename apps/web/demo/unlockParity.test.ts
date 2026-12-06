// @vitest-environment node
import { PublicConfigSchema } from "@kidboard/shared";
import { describe, expect, it } from "vitest";

import {
  answerParent,
  MOCK_PARENT_PIN,
  type MockParent,
  type ParentRequest,
} from "../e2e/mockApi.ts";
import { createDemoApi, DEMO_PARENT_PIN } from "./demoApi.ts";
import { createFakeEditor } from "./fakeEditorApi.ts";
import { createUnlockLimiter, unlockRefusal } from "./unlockLimiter.ts";

/*
 * The unlock limiter exists three times: the worker's (D1, `apps/worker/src/parent/
 * lockout.ts`), and in memory for the demo server and the e2e mock. The scenarios below
 * are the worker's own (`lockout.test.ts`, same numbers: T0, 900 s, 1800 s, 899 s, the
 * boundary second) and run against both test doubles, so a drift of either shows up
 * here. A change of the worker rule changes `lockout.test.ts` first; mirror it in
 * `unlockLimiter.ts` and these tables.
 */

/** Monday 2026-03-09, 09:00 UTC, in epoch seconds (the worker's `T0`). */
const T0 = Date.parse("2026-03-09T09:00:00Z") / 1000;
const DAY = 24 * 3600;

interface Answer {
  status: number;
  json: unknown;
  headers?: Record<string, string>;
}

/** Sends one PIN (right or wrong) to an unlock route at epoch second `at`. */
type Unlock = (kind: "wrong" | "right", atSeconds: number) => Answer;

const WRONG_PIN = "000000";

function demoDriver(): Unlock {
  let now = 0;
  const api = createDemoApi(() => now);
  return (kind, atSeconds) => {
    now = atSeconds * 1000;
    const answer = api.handle({
      method: "POST",
      path: "/api/parent/unlock",
      search: "",
      body: JSON.stringify({
        pin: kind === "right" ? DEMO_PARENT_PIN : WRONG_PIN,
      }),
      session: null,
    });
    if (answer === null) throw new Error("not served");
    return answer;
  };
}

const MOCK_CONFIG = PublicConfigSchema.parse({
  locale: "en",
  timeZone: "Europe/Berlin",
  calendars: [{ id: "family", kind: "events" }],
  children: [{ id: "mia", name: "Mia", color: "child-1", avatar: "🦊" }],
  editor: true,
});

function mockDriver(): Unlock {
  const parent: MockParent = {
    pin: MOCK_PARENT_PIN,
    weakPin: false,
    limiter: createUnlockLimiter(),
    unlocks: [],
  };
  const api = {
    config: MOCK_CONFIG,
    parent,
    editor: createFakeEditor({
      config: () => MOCK_CONFIG,
      isSession: () => false,
    }),
  };
  return (kind, atSeconds) => {
    const request: ParentRequest = {
      method: () => "POST",
      url: () => "http://127.0.0.1/api/parent/unlock",
      postData: () =>
        JSON.stringify({ pin: kind === "right" ? MOCK_PARENT_PIN : WRONG_PIN }),
      headers: () => ({}),
    };
    return answerParent(api, "/api/parent/unlock", request, atSeconds * 1000);
  };
}

/** The limiter alone, answering like `routes.ts`: the base the two doubles must equal. */
function limiterDriver(): Unlock {
  const limiter = createUnlockLimiter();
  return (kind, atSeconds) => {
    const outcome = limiter.attempt(atSeconds * 1000, () => kind === "right");
    return outcome.kind === "ok"
      ? { status: 200, json: {} }
      : unlockRefusal(outcome);
  };
}

const drivers: [string, () => Unlock][] = [
  ["the limiter", limiterDriver],
  ["the demo API", demoDriver],
  ["the e2e mock", mockDriver],
];

/** What the worker answers: 403 + tries left, 429 + seconds, or 200. */
type Expected = { wrong: number } | { locked: number } | "ok";

function expectAnswer(answer: Answer, expected: Expected): void {
  if (expected === "ok") {
    expect(answer.status).toBe(200);
  } else if ("wrong" in expected) {
    expect(answer.status).toBe(403);
    expect(answer.json).toMatchObject({
      error: "wrong_pin",
      attemptsLeft: expected.wrong,
    });
  } else {
    // 429 parent_lockout, header and body agree (`routes.ts:199-208`).
    expect(answer.status).toBe(429);
    expect(answer.headers).toEqual({
      "Retry-After": String(expected.locked),
    });
    expect(answer.json).toMatchObject({
      error: "parent_lockout",
      retryAfterSeconds: expected.locked,
    });
  }
}

/** A step of a scenario: the PIN sent at an epoch second and the answer it gets. */
type Step = [kind: "wrong" | "right", atSeconds: number, expected: Expected];

function run(unlock: Unlock, steps: Step[]): void {
  for (const [kind, at, expected] of steps) {
    expectAnswer(unlock(kind, at), expected);
  }
}

describe.each(drivers)(
  "unlock lockout of %s mirrors the worker",
  (_name, make) => {
    it("counts the tries down, the 5th wrong PIN locks 15 min and answers 429 at once", () => {
      run(make(), [
        ["wrong", T0, { wrong: 4 }],
        ["wrong", T0 + 1, { wrong: 3 }],
        ["wrong", T0 + 2, { wrong: 2 }],
        ["wrong", T0 + 3, { wrong: 1 }],
        ["wrong", T0 + 4, { locked: 900 }],
        // Retry-After counts down; even the right PIN waits and is not compared.
        ["wrong", T0 + 5, { locked: 899 }],
        ["right", T0 + 300, { locked: 604 }],
        ["right", T0 + 4 + 899, { locked: 1 }],
        // In the second the lockout ends: a fresh count, the right PIN opens.
        ["right", T0 + 4 + 900, "ok"],
      ]);
    });

    it("does not age wrong PINs out: 15 min between them do not help, the next lockout doubles", () => {
      const rest = 15 * 60 + 1;
      run(make(), [
        ["wrong", T0, { wrong: 4 }],
        ["wrong", T0 + 1, { wrong: 3 }],
        ["wrong", T0 + 2, { wrong: 2 }],
        ["wrong", T0 + 3, { wrong: 1 }],
        // More than 15 minutes after the 4th: the 5th still locks.
        ["wrong", T0 + 3 + rest, { locked: 900 }],
        // After the lockout: a fresh count of 5 at the escalated level.
        ["wrong", T0 + 3 + rest + 900, { wrong: 4 }],
        ["wrong", T0 + 3 + rest + 901, { wrong: 3 }],
        ["wrong", T0 + 3 + rest + 902, { wrong: 2 }],
        ["wrong", T0 + 3 + rest + 903, { wrong: 1 }],
        ["wrong", T0 + 3 + rest + 903 + rest, { locked: 1800 }],
      ]);
    });

    it("doubles per lockout up to 2 h: 15, 30, 60, 120, 120 min", () => {
      const unlock = make();
      let now = T0;
      for (const seconds of [900, 1800, 3600, 7200, 7200]) {
        for (let i = 0; i < 4; i++) {
          expectAnswer(unlock("wrong", now), { wrong: 4 - i });
          now += 1;
        }
        expectAnswer(unlock("wrong", now), { locked: seconds });
        now += seconds;
      }
    });

    it("a right PIN clears the count and, after a lockout, the escalation", () => {
      run(make(), [
        ["wrong", T0, { wrong: 4 }],
        ["right", T0 + 10, "ok"],
        // Weeks later the count starts at 5 again.
        ["wrong", T0 + 30 * DAY, { wrong: 4 }],
        ["wrong", T0 + 30 * DAY + 1, { wrong: 3 }],
        ["wrong", T0 + 30 * DAY + 2, { wrong: 2 }],
        ["wrong", T0 + 30 * DAY + 3, { wrong: 1 }],
        ["wrong", T0 + 30 * DAY + 4, { locked: 900 }],
        ["right", T0 + 30 * DAY + 4 + 900, "ok"],
        // Level back to 0: the next lockout is 15 min, not 30.
        ["wrong", T0 + 31 * DAY, { wrong: 4 }],
        ["wrong", T0 + 31 * DAY + 1, { wrong: 3 }],
        ["wrong", T0 + 31 * DAY + 2, { wrong: 2 }],
        ["wrong", T0 + 31 * DAY + 3, { wrong: 1 }],
        ["wrong", T0 + 31 * DAY + 4, { locked: 900 }],
      ]);
    });

    it("keeps old wrong PINs counted until a right PIN (a day later: 1 try left)", () => {
      run(make(), [
        ["wrong", T0, { wrong: 4 }],
        ["wrong", T0 + 1, { wrong: 3 }],
        ["wrong", T0 + 2, { wrong: 2 }],
        ["wrong", T0 + DAY, { wrong: 1 }],
      ]);
    });

    it("starts a new count in the very second a lockout ends, at the escalated level", () => {
      const end = T0 + 4 + 900;
      run(make(), [
        ["wrong", T0, { wrong: 4 }],
        ["wrong", T0 + 1, { wrong: 3 }],
        ["wrong", T0 + 2, { wrong: 2 }],
        ["wrong", T0 + 3, { wrong: 1 }],
        ["wrong", T0 + 4, { locked: 900 }],
        ["wrong", end - 1, { locked: 1 }],
        ["wrong", end, { wrong: 4 }],
        ["wrong", end + 1, { wrong: 3 }],
        ["wrong", end + 2, { wrong: 2 }],
        ["wrong", end + 3, { wrong: 1 }],
        ["wrong", end + 4, { locked: 1800 }],
      ]);
    });
  },
);

describe("unlock bodies the worker refuses (400, not counted)", () => {
  const bodies: [string, string | null][] = [
    ["no body", null],
    ["not JSON", "{"],
    ["a numeric pin", JSON.stringify({ pin: 123456 })],
    ["an extra field", JSON.stringify({ pin: WRONG_PIN, other: 1 })],
  ];

  it.each(bodies)(
    "the demo API answers %s with 400 and counts no wrong PIN",
    (_name, body) => {
      const api = createDemoApi(() => T0 * 1000);
      for (let i = 0; i < 10; i++) {
        const answer = api.handle({
          method: "POST",
          path: "/api/parent/unlock",
          search: "",
          body,
          session: null,
        });
        expect(answer?.status).toBe(400);
        expect(answer?.json).toMatchObject({ error: "bad_request" });
      }
      // Ten refused bodies later all 5 tries are still there.
      const wrong = api.handle({
        method: "POST",
        path: "/api/parent/unlock",
        search: "",
        body: JSON.stringify({ pin: WRONG_PIN }),
        session: null,
      });
      expect(wrong?.json).toMatchObject({ attemptsLeft: 4 });
    },
  );

  it.each(bodies)(
    "the e2e mock answers %s with 400 and counts no wrong PIN",
    (_name, body) => {
      const parent: MockParent = {
        pin: MOCK_PARENT_PIN,
        weakPin: false,
        limiter: createUnlockLimiter(),
        unlocks: [],
      };
      const api = {
        config: MOCK_CONFIG,
        parent,
        editor: createFakeEditor({
          config: () => MOCK_CONFIG,
          isSession: () => false,
        }),
      };
      const request: ParentRequest = {
        method: () => "POST",
        url: () => "http://127.0.0.1/api/parent/unlock",
        postData: () => body,
        headers: () => ({}),
      };
      for (let i = 0; i < 10; i++) {
        const answer = answerParent(
          api,
          "/api/parent/unlock",
          request,
          T0 * 1000,
        );
        expect(answer.status).toBe(400);
      }
      expect(parent.limiter.failures()).toBe(0);
      expect(parent.unlocks).toEqual([]);
    },
  );
});
