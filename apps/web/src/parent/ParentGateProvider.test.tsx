import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../data/apiClient";
import { ApiClientContext } from "../data/apiContext";
import { useConfig } from "../data/queries";
import { createQueryClient } from "../data/queryClient";
import {
  configFixture,
  createFakeFetch,
  createMemoryStorage,
  dataWrapper,
  type FakeFetch,
  TEST_TOKEN,
} from "../data/testing.test-utils";
import {
  PARENT_IDLE_LOCK_MS,
  PARENT_IDLE_WARNING_MS,
  PARENT_REENTRY_MS,
  PARENT_SESSION_TTL_MS,
  type UnlockOutcome,
  useLockWhenEditorOff,
  useParentGate,
} from "./parentGate";
import { ParentGateProvider } from "./ParentGateProvider";

const T0 = Date.parse("2026-11-22T11:00:00Z");
const SESSION = "v1.1795000000.TESTONLY-not-a-signature";
const UNLOCKED = {
  status: 200,
  body: {
    token: SESSION,
    expiresAt: new Date(T0 + PARENT_SESSION_TTL_MS).toISOString(),
  },
};

let fake: FakeFetch;
let visibility: DocumentVisibilityState;

function renderGate(): ReturnType<
  typeof renderHook<ReturnType<typeof useParentGate>, unknown>
> {
  const api = createApiClient({ fetch: fake.fetch, token: TEST_TOKEN });
  function Wrapper({ children }: { children: ReactNode }): ReactNode {
    return createElement(
      ApiClientContext,
      { value: api },
      createElement(ParentGateProvider, null, children),
    );
  }
  return renderHook(() => useParentGate(), { wrapper: Wrapper });
}

async function unlockWith(
  gate: { current: ReturnType<typeof useParentGate> },
  pin = "123456",
): Promise<UnlockOutcome> {
  let outcome: UnlockOutcome | undefined;
  await act(async () => {
    outcome = await gate.current.unlock(pin);
  });
  if (outcome === undefined) throw new Error("no outcome");
  return outcome;
}

function setVisibility(state: DocumentVisibilityState): void {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  fake = createFakeFetch();
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(document, "visibilityState");
});

describe("ParentGateProvider", () => {
  it("goes board → PIN pad → editor and keeps the token in memory only", async () => {
    fake.setReplies("/api/parent/unlock", UNLOCKED);
    const storage = vi.spyOn(Storage.prototype, "setItem");
    const { result } = renderGate();
    expect(result.current.stage).toBe("closed");

    act(() => {
      result.current.openPin();
    });
    expect(result.current.stage).toBe("pin");
    expect(await unlockWith(result)).toEqual({ kind: "unlocked" });

    expect(result.current.stage).toBe("editor");
    expect(result.current.session).toEqual({
      token: SESSION,
      lockAt: T0 + PARENT_SESSION_TTL_MS,
      weakPin: false,
    });
    expect(storage).not.toHaveBeenCalled();
    storage.mockRestore();

    act(() => {
      result.current.lock();
    });
    expect(result.current.stage).toBe("closed");
    expect(result.current.session).toBeNull();
  });

  it("stays on the PIN pad after a wrong PIN and reports the attempts left", async () => {
    fake.setReplies("/api/parent/unlock", {
      status: 403,
      body: { error: "wrong_pin", attemptsLeft: 2 },
    });
    const { result } = renderGate();
    act(() => {
      result.current.openPin();
    });
    expect(await unlockWith(result)).toEqual({
      kind: "wrong-pin",
      attemptsLeft: 2,
    });
    expect(result.current.stage).toBe("pin");
    expect(result.current.session).toBeNull();
  });

  it("remembers a lockout (from Retry-After) across closing the pad, until an unlock", async () => {
    fake.setReplies(
      "/api/parent/unlock",
      {
        status: 429,
        body: { error: "parent_lockout" },
        headers: { "Retry-After": "600" },
      },
      UNLOCKED,
    );
    const { result } = renderGate();
    act(() => {
      result.current.openPin();
    });
    expect(await unlockWith(result)).toEqual({
      kind: "lockout",
      until: T0 + 600_000,
    });
    act(() => {
      result.current.lock();
      result.current.openPin();
    });
    expect(result.current.lockoutUntil).toBe(T0 + 600_000);
    await unlockWith(result);
    expect(result.current.lockoutUntil).toBeNull();
  });

  it.each([
    [{ status: 401, body: { error: "unauthorized" } }, "unauthorized"],
    [{ status: 404, body: { error: "not_found" } }, "unavailable"],
    [{ status: 500, body: { error: "internal" } }, "failed"],
    [{ status: 200, body: { nope: true } }, "failed"],
    ["network-error" as const, "failed"],
  ])("maps %j to the error %s", async (reply, error) => {
    fake.setReplies("/api/parent/unlock", reply);
    const { result } = renderGate();
    act(() => {
      result.current.openPin();
    });
    expect(await unlockWith(result)).toEqual({ kind: "error", error });
    expect(result.current.stage).toBe("pin");
  });

  it("discards an unlock answer that arrives after the gate was locked", async () => {
    fake.setReplies("/api/parent/unlock", "hang");
    const { result } = renderGate();
    act(() => {
      result.current.openPin();
    });
    let pending: Promise<UnlockOutcome> | undefined;
    act(() => {
      pending = result.current.unlock("123456");
    });
    act(() => {
      result.current.lock();
    });
    let outcome: UnlockOutcome | undefined;
    await act(async () => {
      outcome = await pending;
    });
    expect(outcome).toEqual({ kind: "cancelled" });
    expect(fake.calls[0]?.init?.signal?.aborted).toBe(true);
    expect(result.current.stage).toBe("closed");
    expect(result.current.session).toBeNull();
  });

  describe("auto-lock", () => {
    async function unlocked(): Promise<{
      current: ReturnType<typeof useParentGate>;
    }> {
      fake.setReplies("/api/parent/unlock", UNLOCKED);
      const { result } = renderGate();
      act(() => {
        result.current.openPin();
      });
      await unlockWith(result);
      expect(result.current.stage).toBe("editor");
      return result;
    }

    it("locks after 3 minutes without a touch; every touch or key restarts it", async () => {
      const result = await unlocked();
      act(() => {
        vi.advanceTimersByTime(PARENT_IDLE_LOCK_MS - 2000);
      });
      expect(result.current.stage).toBe("editor");
      act(() => {
        document.dispatchEvent(new Event("pointerdown"));
        vi.advanceTimersByTime(PARENT_IDLE_LOCK_MS - 2000);
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
        vi.advanceTimersByTime(PARENT_IDLE_LOCK_MS - 2000);
      });
      expect(result.current.stage).toBe("editor");
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(result.current.stage).toBe("closed");
      expect(result.current.session).toBeNull();
    });

    it("also closes an idle PIN pad", () => {
      const { result } = renderGate();
      act(() => {
        result.current.openPin();
      });
      act(() => {
        vi.advanceTimersByTime(PARENT_IDLE_LOCK_MS - 1000);
      });
      expect(result.current.stage).toBe("pin");
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(result.current.stage).toBe("closed");
    });

    it("locks at once when the tab is hidden, not when it becomes visible", async () => {
      const result = await unlocked();
      act(() => {
        setVisibility("visible");
      });
      expect(result.current.stage).toBe("editor");
      act(() => {
        setVisibility("hidden");
      });
      expect(result.current.stage).toBe("closed");
      expect(result.current.session).toBeNull();
    });

    it("locks when the session expires, even while in use", async () => {
      const result = await unlocked();
      for (let minute = 0; minute < 14; minute += 1) {
        act(() => {
          vi.advanceTimersByTime(60_000);
          document.dispatchEvent(new Event("pointermove"));
        });
      }
      expect(result.current.stage).toBe("editor");
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(result.current.stage).toBe("closed");
    });

    it("locks on wake-up when the clock jumped past the idle limit (timers were asleep)", async () => {
      const result = await unlocked();
      act(() => {
        vi.setSystemTime(T0 + PARENT_IDLE_LOCK_MS + 1000);
        setVisibility("visible");
      });
      expect(result.current.stage).toBe("closed");
    });

    it("warns 30 s before the idle lock; any input or stayActive hides the warning and restarts the time", async () => {
      const result = await unlocked();
      const warnAt = PARENT_IDLE_LOCK_MS - PARENT_IDLE_WARNING_MS;
      act(() => {
        vi.advanceTimersByTime(warnAt - 1000);
      });
      expect(result.current.idleWarning).toBe(false);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(result.current.idleWarning).toBe(true);

      // A touch hides it at once (no tick needed) and restarts the idle time.
      act(() => {
        document.dispatchEvent(new Event("pointerdown"));
      });
      expect(result.current.idleWarning).toBe(false);
      act(() => {
        vi.advanceTimersByTime(warnAt);
      });
      expect(result.current.idleWarning).toBe(true);

      // "Keep editing": the full 3 minutes again.
      act(() => {
        result.current.stayActive();
      });
      expect(result.current.idleWarning).toBe(false);
      act(() => {
        vi.advanceTimersByTime(PARENT_IDLE_LOCK_MS - 1000);
      });
      expect(result.current.stage).toBe("editor");
      expect(result.current.idleWarning).toBe(true);

      // Ignored: it locks at 3 minutes and the warning goes with it.
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(result.current.stage).toBe("closed");
      expect(result.current.idleWarning).toBe(false);
    });

    it("counts the real seconds left down while the warning shows", async () => {
      const result = await unlocked();
      expect(result.current.idleSecondsLeft).toBe(0);
      act(() => {
        vi.advanceTimersByTime(PARENT_IDLE_LOCK_MS - PARENT_IDLE_WARNING_MS);
      });
      expect(result.current.idleSecondsLeft).toBe(30);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(result.current.idleSecondsLeft).toBe(29);
      act(() => {
        vi.advanceTimersByTime(27_000);
      });
      expect(result.current.idleSecondsLeft).toBe(2);
      act(() => {
        result.current.stayActive();
      });
      expect(result.current.idleSecondsLeft).toBe(0);
    });

    it("drops the warning when the tab is hidden (locks at once) and on reopening", async () => {
      const result = await unlocked();
      act(() => {
        vi.advanceTimersByTime(PARENT_IDLE_LOCK_MS - 10_000);
      });
      expect(result.current.idleWarning).toBe(true);
      act(() => {
        setVisibility("hidden");
      });
      expect(result.current.stage).toBe("closed");
      expect(result.current.idleWarning).toBe(false);
      act(() => {
        setVisibility("visible");
        result.current.openPin();
      });
      expect(result.current.stage).toBe("pin");
      expect(result.current.idleWarning).toBe(false);
    });

    it("stops listening once locked", async () => {
      const result = await unlocked();
      act(() => {
        result.current.lock();
      });
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

describe("ParentGateProvider re-entry (ADR-0017)", () => {
  type GateResult = { current: ReturnType<typeof useParentGate> };

  async function unlocked(
    reply: typeof UNLOCKED = UNLOCKED,
  ): Promise<GateResult> {
    fake.setReplies("/api/parent/unlock", reply);
    const { result } = renderGate();
    act(() => {
      result.current.openPin();
    });
    await unlockWith(result);
    expect(result.current.stage).toBe("editor");
    return result;
  }

  function at(gate: GateResult, ms: number, action: "close" | "openPin"): void {
    act(() => {
      vi.setSystemTime(T0 + ms);
      gate.current[action]();
    });
  }

  it("after Done inside the window, the next hold opens the editor with the same session and a fresh idle time", async () => {
    const storage = vi.spyOn(Storage.prototype, "setItem");
    const gate = await unlocked();
    const session = gate.current.session;
    at(gate, 50_000, "close");
    expect(gate.current.stage).toBe("closed");
    // Nothing of the kept session is handed out on the board.
    expect(gate.current.session).toBeNull();
    // Only the one-shot eviction of the kept session runs (no tick while closed).
    expect(vi.getTimerCount()).toBe(1);
    at(gate, 55_000, "openPin");
    expect(gate.current.stage).toBe("editor");
    expect(gate.current.session).toBe(session);
    expect(fake.calls.filter((c) => c.url.endsWith("/unlock"))).toHaveLength(1);
    // Kept and reopened in memory only, never in storage.
    expect(storage).not.toHaveBeenCalled();
    storage.mockRestore();
    // The idle time starts again at the re-entry, not at the unlock.
    act(() => {
      vi.advanceTimersByTime(PARENT_IDLE_LOCK_MS - 1000);
    });
    expect(gate.current.stage).toBe("editor");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(gate.current.stage).toBe("closed");
    // The idle lock forgot it although the session itself is still valid.
    act(() => {
      gate.current.openPin();
    });
    expect(gate.current.stage).toBe("pin");
  });

  it("counts the 60 s from the unlock, not from closing: re-entering does not extend it", async () => {
    const gate = await unlocked();
    at(gate, 20_000, "close");
    at(gate, 30_000, "openPin");
    expect(gate.current.stage).toBe("editor");
    at(gate, 50_000, "close");
    at(gate, PARENT_REENTRY_MS - 1, "openPin");
    expect(gate.current.stage).toBe("editor");
    at(gate, PARENT_REENTRY_MS - 1, "close");
    at(gate, PARENT_REENTRY_MS, "openPin");
    expect(gate.current.stage).toBe("pin");
    expect(gate.current.session).toBeNull();
  });

  it("drops the kept session after 60 s of real time even when the wall clock steps back", async () => {
    const gate = await unlocked();
    at(gate, 10_000, "close");
    // NTP or a manual change moves the clock 5 minutes back after Done.
    act(() => {
      vi.setSystemTime(T0 - 5 * 60_000);
    });
    act(() => {
      vi.advanceTimersByTime(PARENT_REENTRY_MS);
    });
    // By the clock this is still "inside" the window, but the timer has evicted it.
    expect(Date.now()).toBeLessThan(T0 + PARENT_REENTRY_MS);
    expect(vi.getTimerCount()).toBe(0);
    act(() => {
      gate.current.openPin();
    });
    expect(gate.current.stage).toBe("pin");
  });

  it("evicts the kept session at the end of the window, also without a hold", async () => {
    const gate = await unlocked();
    at(gate, 10_000, "close");
    act(() => {
      vi.advanceTimersByTime(PARENT_REENTRY_MS - 10_000 - 1);
    });
    expect(vi.getTimerCount()).toBe(1);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(vi.getTimerCount()).toBe(0);
    act(() => {
      gate.current.openPin();
    });
    expect(gate.current.stage).toBe("pin");
  });

  it("keeps nothing when Done comes after the window", async () => {
    const gate = await unlocked();
    act(() => {
      vi.advanceTimersByTime(PARENT_REENTRY_MS + 1000);
    });
    act(() => {
      gate.current.close();
    });
    act(() => {
      gate.current.openPin();
    });
    expect(gate.current.stage).toBe("pin");
  });

  it("a new unlock starts a new window", async () => {
    const second = "v1.1795000900.TESTONLY-second-signature";
    fake.setReplies("/api/parent/unlock", UNLOCKED, {
      status: 200,
      body: { ...UNLOCKED.body, token: second },
    });
    const { result } = renderGate();
    act(() => {
      result.current.openPin();
    });
    await unlockWith(result);
    at(result, 61_000, "close");
    at(result, 61_000, "openPin");
    expect(result.current.stage).toBe("pin");
    await unlockWith(result);
    at(result, 61_000 + 59_000, "close");
    at(result, 61_000 + 59_000, "openPin");
    expect(result.current.session?.token).toBe(second);
  });

  it.each([
    [
      "the idle lock",
      (gate: GateResult) => {
        act(() => {
          vi.advanceTimersByTime(PARENT_IDLE_LOCK_MS);
        });
        expect(gate.current.stage).toBe("closed");
      },
    ],
    [
      "a hidden tab",
      () => {
        act(() => {
          setVisibility("hidden");
        });
      },
    ],
    [
      "lock() (editor off, access token wiped)",
      (gate: GateResult) => {
        act(() => {
          gate.current.lock();
        });
      },
    ],
  ] as const)(
    "%s while the editor is open forgets the session",
    async (_, forgetting) => {
      const gate = await unlocked();
      forgetting(gate);
      expect(gate.current.stage).toBe("closed");
      act(() => {
        setVisibility("visible");
        gate.current.openPin();
      });
      expect(gate.current.stage).toBe("pin");
      expect(gate.current.session).toBeNull();
    },
  );

  it("a hidden tab after Done forgets the kept session; a visible one does not", async () => {
    const gate = await unlocked();
    at(gate, 10_000, "close");
    act(() => {
      setVisibility("visible");
    });
    at(gate, 11_000, "openPin");
    expect(gate.current.stage).toBe("editor");
    at(gate, 12_000, "close");
    act(() => {
      setVisibility("hidden");
    });
    act(() => {
      setVisibility("visible");
    });
    at(gate, 13_000, "openPin");
    expect(gate.current.stage).toBe("pin");
  });

  it("lock() after Done (the editor turned off or the token wiped) forgets the kept session", async () => {
    const gate = await unlocked();
    at(gate, 10_000, "close");
    act(() => {
      gate.current.lock();
    });
    at(gate, 11_000, "openPin");
    expect(gate.current.stage).toBe("pin");
  });

  it("an ended session is not reopened, even inside the window", async () => {
    // The worker's session ends 30 s after the unlock (a plausible expiry on this clock).
    const gate = await unlocked({
      status: 200,
      body: { token: SESSION, expiresAt: new Date(T0 + 30_000).toISOString() },
    });
    at(gate, 10_000, "close");
    at(gate, 30_000, "openPin");
    expect(gate.current.stage).toBe("pin");
  });

  describe("a session the worker rejected (forget)", () => {
    it("is not kept by Done or the in-editor pad's Cancel", async () => {
      const gate = await unlocked();
      act(() => {
        gate.current.forget(SESSION);
      });
      // The open editor stays (its own PIN pad renews the session).
      expect(gate.current.stage).toBe("editor");
      expect(gate.current.session?.token).toBe(SESSION);
      at(gate, 10_000, "close");
      at(gate, 11_000, "openPin");
      expect(gate.current.stage).toBe("pin");
      expect(gate.current.session).toBeNull();
    });

    it("drops a kept session at once", async () => {
      const gate = await unlocked();
      at(gate, 10_000, "close");
      act(() => {
        gate.current.forget(SESSION);
      });
      at(gate, 11_000, "openPin");
      expect(gate.current.stage).toBe("pin");
    });

    it("of another token leaves the kept session alone", async () => {
      const gate = await unlocked();
      at(gate, 10_000, "close");
      act(() => {
        gate.current.forget("v1.0.TESTONLY-some-older-session");
      });
      at(gate, 11_000, "openPin");
      expect(gate.current.stage).toBe("editor");
    });

    it("a new unlock after the rejection is kept again", async () => {
      const renewed = "v1.1795000900.TESTONLY-renewed-signature";
      fake.setReplies("/api/parent/unlock", UNLOCKED, {
        status: 200,
        body: { ...UNLOCKED.body, token: renewed },
      });
      const { result } = renderGate();
      act(() => {
        result.current.openPin();
      });
      await unlockWith(result);
      act(() => {
        result.current.forget(SESSION);
      });
      // The editor's PIN pad: a right PIN renews the session in place.
      await unlockWith(result);
      expect(result.current.session?.token).toBe(renewed);
      at(result, 10_000, "close");
      at(result, 11_000, "openPin");
      expect(result.current.session?.token).toBe(renewed);
    });
  });

  it("carries the worker's weakPin flag on the session", async () => {
    const gate = await unlocked({
      status: 200,
      body: { ...UNLOCKED.body, weakPin: true } as typeof UNLOCKED.body,
    });
    expect(gate.current.session?.weakPin).toBe(true);
  });

  it("useLockWhenEditorOff forgets a kept session too, and closes an open gate", async () => {
    fake.setReplies("/api/parent/unlock", UNLOCKED, UNLOCKED);
    const api = createApiClient({ fetch: fake.fetch, token: TEST_TOKEN });
    function Wrapper({ children }: { children: ReactNode }): ReactNode {
      return createElement(
        ApiClientContext,
        { value: api },
        createElement(ParentGateProvider, null, children),
      );
    }
    const { result, rerender } = renderHook(
      ({ editor }: { editor: boolean }) => {
        useLockWhenEditorOff(editor);
        return useParentGate();
      },
      { wrapper: Wrapper, initialProps: { editor: true } },
    );
    act(() => {
      result.current.openPin();
    });
    await unlockWith(result);
    at(result, 10_000, "close");
    // The access token was wiped after a 401 (the config is gone): editor off.
    rerender({ editor: false });
    rerender({ editor: true });
    at(result, 11_000, "openPin");
    expect(result.current.stage).toBe("pin");
    await unlockWith(result);
    expect(result.current.stage).toBe("editor");
    rerender({ editor: false });
    expect(result.current.stage).toBe("closed");
  });
});

describe("ParentGateProvider and the board's access token", () => {
  it("never wipes the board's data or token on 403, 429 or 401 from the unlock", async () => {
    vi.useRealTimers();
    fake.setReplies("/api/config", { status: 200, body: configFixture() });
    fake.setReplies(
      "/api/parent/unlock",
      { status: 403, body: { error: "wrong_pin", attemptsLeft: 4 } },
      {
        status: 429,
        body: { error: "parent_lockout" },
        headers: { "Retry-After": "900" },
      },
      { status: 401, body: { error: "unauthorized" } },
    );
    const onUnauthorized = vi.fn();
    const client = createQueryClient({ retry: false, onUnauthorized });
    const DataWrapper = dataWrapper(
      createApiClient({ fetch: fake.fetch, token: TEST_TOKEN }),
      client,
      createMemoryStorage(),
    );
    function Wrapper({ children }: { children: ReactNode }): ReactNode {
      return createElement(
        DataWrapper,
        null,
        createElement(ParentGateProvider, null, children),
      );
    }
    const { result } = renderHook(
      () => ({ gate: useParentGate(), config: useConfig() }),
      { wrapper: Wrapper },
    );
    await waitFor(() => {
      expect(result.current.config.data).toBeDefined();
    });
    act(() => {
      result.current.gate.openPin();
    });

    const outcomes: UnlockOutcome[] = [];
    for (let i = 0; i < 3; i += 1) {
      await act(async () => {
        outcomes.push(await result.current.gate.unlock("123456"));
      });
    }
    expect(outcomes.map((o) => o.kind)).toEqual([
      "wrong-pin",
      "lockout",
      "error",
    ]);
    // Same access token as the board on every parent call.
    for (const call of fake.calls) {
      expect(new Headers(call.init?.headers).get("Authorization")).toBe(
        `Bearer ${TEST_TOKEN}`,
      );
    }
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(result.current.config.data).toBeDefined();
    expect(result.current.config.status).toBe("success");
    client.clear();
  });
});
