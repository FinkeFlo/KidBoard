import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ApiError } from "../data";
import { useApiClient } from "../data/apiContext";
import {
  PARENT_IDLE_LOCK_MS,
  PARENT_IDLE_WARNING_MS,
  PARENT_LOCK_CHECK_MS,
  PARENT_REENTRY_MS,
  type ParentGate,
  ParentGateContext,
  type ParentSession,
  sessionLockAt,
  type UnlockOutcome,
} from "./parentGate";

/** Input that counts as "a parent is still using the editor". */
const ACTIVITY_EVENTS = [
  "pointerdown",
  "pointermove",
  "touchstart",
  "keydown",
] as const;

/** A session and the end of its re-entry window (unlock + {@link PARENT_REENTRY_MS}). */
interface OpenSession {
  session: ParentSession;
  reentryUntil: number;
}

/**
 * `kept`: the session the parent's own close kept for re-entry (ADR-0017), memory only.
 * Every other way to the board drops it.
 */
type GateState =
  | { stage: "closed"; kept?: OpenSession }
  | { stage: "pin" }
  | ({ stage: "editor" } & OpenSession);

const CLOSED: GateState = { stage: "closed" };

/** Whether `kept` may open the editor again at `now`. */
function canReenter(
  kept: OpenSession | undefined,
  now: number,
  rejected: ReadonlySet<string>,
): kept is OpenSession {
  return (
    kept !== undefined &&
    now < kept.reentryUntil &&
    now < kept.session.lockAt &&
    !rejected.has(kept.session.token)
  );
}

/**
 * Auto-lock while the gate is open (ADR-0013): after {@link PARENT_IDLE_LOCK_MS} without
 * pointer, touch or key input, at the session's `lockAt`, and as soon as the tab is
 * hidden. Idle time and expiry are compared with `Date.now()` on a short tick instead of
 * one long timer, so a tablet whose timers were suspended (screen off) still locks at
 * once when it wakes up. From {@link PARENT_IDLE_WARNING_MS} before the idle lock,
 * `warn(secondsLeft)` shows the "locking soon" warning with the real seconds left;
 * any input (or `stayActive`) hides it (`warn(null)`).
 */
function useAutoLock(
  open: boolean,
  lockAt: number | undefined,
  lock: () => void,
  warn: (secondsLeft: number | null) => void,
): { stayActive: () => void } {
  const lastActivity = useRef(0);
  const stayActive = useCallback(() => {
    lastActivity.current = Date.now();
    warn(null);
  }, [warn]);
  useEffect(() => {
    if (!open) return undefined;
    lastActivity.current = Date.now();
    const touch = stayActive;
    const check = (): void => {
      const now = Date.now();
      const idle = now - lastActivity.current;
      if (
        idle >= PARENT_IDLE_LOCK_MS ||
        (lockAt !== undefined && now >= lockAt)
      ) {
        lock();
        return;
      }
      warn(
        idle >= PARENT_IDLE_LOCK_MS - PARENT_IDLE_WARNING_MS
          ? Math.max(1, Math.ceil((PARENT_IDLE_LOCK_MS - idle) / 1000))
          : null,
      );
    };
    const onVisibility = (): void => {
      if (document.visibilityState === "hidden") {
        lock();
      } else {
        check();
      }
    };
    for (const name of ACTIVITY_EVENTS) {
      document.addEventListener(name, touch, { capture: true, passive: true });
    }
    document.addEventListener("visibilitychange", onVisibility);
    const timer = setInterval(check, PARENT_LOCK_CHECK_MS);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const name of ACTIVITY_EVENTS) {
        document.removeEventListener(name, touch, { capture: true });
      }
    };
  }, [open, lockAt, lock, warn, stayActive]);
  return { stayActive };
}

/**
 * Parent lock state (ADR-0013): board → PIN pad → editor. The session token lives only
 * in this component's state (never in storage). The parent's own close keeps it for
 * re-entry until {@link PARENT_REENTRY_MS} after the unlock (ADR-0017); every other lock
 * (idle, tab hidden, session end, editor off) and a rejection by the worker drop it. Unlock
 * calls go through the app's {@link ApiClient} (same access token as the board) but are
 * no TanStack queries, so a 403 or 429 never wipes the board's data or token.
 */
export function ParentGateProvider({
  children,
}: {
  children?: ReactNode;
}): React.JSX.Element {
  const api = useApiClient();
  const [state, setState] = useState<GateState>({ stage: "closed" });
  const [lockoutUntil, setLockoutUntil] = useState<number | null>(null);
  // Seconds until the idle lock while the warning shows, else `null`.
  const [idleSecondsLeft, setIdleSecondsLeft] = useState<number | null>(null);
  // Mirrors `idleSecondsLeft`, so frequent input (pointermove) re-renders nothing.
  const idleShown = useRef<number | null>(null);
  const warn = useCallback((secondsLeft: number | null) => {
    if (idleShown.current === secondsLeft) return;
    idleShown.current = secondsLeft;
    setIdleSecondsLeft(secondsLeft);
  }, []);
  // Bumped on every lock: an unlock answer that arrives later is discarded.
  const generation = useRef(0);
  const inFlight = useRef<AbortController | null>(null);

  // Session tokens the worker rejected (403 `parent_locked`): never kept for re-entry.
  const rejected = useRef(new Set<string>());

  // Ends what the open gate was doing: a pending unlock and the idle warning.
  const stopOpenGate = useCallback(() => {
    generation.current += 1;
    inFlight.current?.abort();
    inFlight.current = null;
    warn(null);
  }, [warn]);

  const lock = useCallback(() => {
    stopOpenGate();
    setState((current) =>
      current.stage === "closed" && current.kept === undefined
        ? current
        : CLOSED,
    );
  }, [stopOpenGate]);

  const entryRef = useRef<HTMLButtonElement | null>(null);
  // Set by `close`: move focus to the entry after the board is no longer inert.
  const focusEntry = useRef(false);
  const close = useCallback(() => {
    focusEntry.current = true;
    stopOpenGate();
    const now = Date.now();
    const dead = new Set(rejected.current);
    setState((current) => {
      if (current.stage !== "editor") return CLOSED;
      const open: OpenSession = {
        session: current.session,
        reentryUntil: current.reentryUntil,
      };
      return canReenter(open, now, dead)
        ? { stage: "closed", kept: open }
        : CLOSED;
    });
  }, [stopOpenGate]);

  const forget = useCallback((token: string) => {
    rejected.current.add(token);
    setState((current) =>
      current.stage === "closed" && current.kept?.session.token === token
        ? CLOSED
        : current,
    );
  }, []);

  useEffect(() => {
    if (state.stage !== "closed") {
      focusEntry.current = false;
      return;
    }
    if (!focusEntry.current) return;
    focusEntry.current = false;
    // Runs after the commit that removed `inert`; a missing entry is fine (no-op).
    entryRef.current?.focus();
  }, [state.stage]);

  const openPin = useCallback(() => {
    const now = Date.now();
    const dead = new Set(rejected.current);
    setState((current) => {
      if (current.stage !== "closed") return current;
      // ADR-0017: the same session, a fresh idle time (the auto-lock restarts on open).
      return canReenter(current.kept, now, dead)
        ? { stage: "editor", ...current.kept }
        : { stage: "pin" };
    });
  }, []);

  // While a session is kept on the board (ADR-0017), a one-shot timer drops it at the end
  // of the re-entry window or the session, whichever comes first: a timer's delay does
  // not follow a wall-clock step back (NTP, a manual change), which the `Date.now()`
  // check in `openPin` alone would. A hidden tab drops it at once (timers may sleep).
  const kept = state.stage === "closed" ? state.kept : undefined;
  useEffect(() => {
    if (kept === undefined) return undefined;
    const delay = Math.min(kept.reentryUntil, kept.session.lockAt) - Date.now();
    const timer = setTimeout(lock, Math.max(0, delay));
    const onVisibility = (): void => {
      if (document.visibilityState === "hidden") lock();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [kept, lock]);

  const unlock = useCallback(
    async (pin: string): Promise<UnlockOutcome> => {
      const started = generation.current;
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;
      try {
        const result = await api.unlockParent(pin, controller.signal);
        if (generation.current !== started || controller.signal.aborted) {
          return { kind: "cancelled" };
        }
        switch (result.kind) {
          case "unlocked": {
            const now = Date.now();
            const session: ParentSession = {
              token: result.token,
              lockAt: sessionLockAt(now, result.expiresAt),
              weakPin: result.weakPin,
            };
            setLockoutUntil(null);
            // ADR-0017: the re-entry window counts from the unlock, not from the close.
            setState({
              stage: "editor",
              session,
              reentryUntil: now + PARENT_REENTRY_MS,
            });
            return { kind: "unlocked" };
          }
          case "wrong-pin":
            return { kind: "wrong-pin", attemptsLeft: result.attemptsLeft };
          case "lockout":
            break;
        }
        const until = Date.now() + result.retryAfterSeconds * 1000;
        setLockoutUntil(until);
        return { kind: "lockout", until };
      } catch (error) {
        if (generation.current !== started || controller.signal.aborted) {
          return { kind: "cancelled" };
        }
        if (error instanceof ApiError && error.kind === "unauthorized") {
          return { kind: "error", error: "unauthorized" };
        }
        if (error instanceof ApiError && error.status === 404) {
          return { kind: "error", error: "unavailable" };
        }
        return { kind: "error", error: "failed" };
      } finally {
        if (inFlight.current === controller) inFlight.current = null;
      }
    },
    [api],
  );

  // Abort a pending unlock when the provider goes away.
  useEffect(
    () => () => {
      inFlight.current?.abort();
    },
    [],
  );

  const session = state.stage === "editor" ? state.session : null;
  const { stayActive } = useAutoLock(
    state.stage !== "closed",
    session?.lockAt,
    lock,
    warn,
  );

  const value = useMemo<ParentGate>(
    () => ({
      stage: state.stage,
      session,
      lockoutUntil,
      idleWarning: state.stage !== "closed" && idleSecondsLeft !== null,
      idleSecondsLeft:
        state.stage !== "closed" && idleSecondsLeft !== null
          ? idleSecondsLeft
          : 0,
      stayActive,
      openPin,
      unlock,
      lock,
      close,
      forget,
      entryRef,
    }),
    [
      state.stage,
      session,
      lockoutUntil,
      idleSecondsLeft,
      stayActive,
      openPin,
      unlock,
      lock,
      close,
      forget,
    ],
  );
  return <ParentGateContext value={value}>{children}</ParentGateContext>;
}
