import {
  addCalendarDays,
  type AgendaResponse,
  type PublicConfig,
} from "@kidboard/shared";

import {
  demoAgenda,
  demoAgendaStart,
  demoConfig,
  demoToday,
  demoWeather,
} from "./demoData";
import {
  createFakeEditor,
  type DateRange,
  type FakeEditor,
  type FakeRequest,
  type FakeResponse,
} from "./fakeEditorApi";
import {
  badUnlockBody,
  createUnlockLimiter,
  parseUnlockBody,
  unlockRefusal,
} from "./unlockLimiter";

/*
 * The whole API of the demo server (`pnpm dev:demo`): the synthetic board data and
 * weather of `demoData.ts` plus the parent editor against the in-memory fake (`fakeEditorApi.ts`),
 * so the editor can be tried without a worker, D1 or a calendar. The PIN is
 * {@link DEMO_PARENT_PIN}, shown on the PIN pad in demo mode only. Entries live in the
 * dev server's memory until it restarts and appear on the board like the worker's app
 * entries. The unlock route follows the worker's lockout (`unlockLimiter.ts`, ADR-0013):
 * wrong PINs count until the right PIN, every 5th locks for 15 min, 30, 60, 120 min on
 * repeat; restarting the demo server resets it.
 */

/**
 * PIN of the demo parent area (synthetic; the real PIN is a worker secret). A rising
 * run, so weak (ADR-0017): the demo unlock says `weakPin: true` and the editor shows its
 * hint, as the worker would.
 */
export const DEMO_PARENT_PIN = "123456";
/** Session length, as on the worker (ADR-0013). */
const SESSION_MS = 15 * 60_000;
/** Low-entropy synthetic session token prefix (not a signature). */
const SESSION_PREFIX = "demo-session-";

/** The demo config with the editor switched on. */
export function demoEditorConfig(): PublicConfig {
  return { ...demoConfig(), editor: true };
}

export interface DemoApi {
  /** Answers an API request; `null` for paths it does not serve. */
  handle(request: FakeRequest): FakeResponse | null;
  editor: FakeEditor;
}

/** Synthetic phone-feed URL of the demo (a made-up token, no real data). */
export const DEMO_FEED_URL =
  "/api/feed.ics?token=demo-feed-not-a-secret-0123456789";

export function createDemoApi(now: () => number = Date.now): DemoApi {
  const sessions = new Map<string, number>();
  const limiter = createUnlockLimiter();
  let counter = 0;
  const google = (range: DateRange): ReturnType<FakeEditor["agendaItems"]> => {
    const agenda = demoAgenda(demoToday(now()), new Date(now()).toISOString());
    const inRange = (date: string): boolean =>
      date >= range.from && date < range.to;
    return {
      events: agenda.events.filter((event) =>
        inRange(event.start.slice(0, 10)),
      ),
      meals: agenda.meals.filter((meal) => inRange(meal.date)),
    };
  };
  const editor = createFakeEditor({
    config: demoEditorConfig,
    now,
    google,
    feedUrl: DEMO_FEED_URL,
    // The demo board's weather comes from its "configuration" (no town named).
    configWeather: { unit: "celsius", coordinates: true },
    isSession: (token) => {
      const until = token === null ? undefined : sessions.get(token);
      return until !== undefined && until > now();
    },
  });

  const agenda = (search: string): AgendaResponse => {
    const from = demoAgendaStart(search, now());
    const generatedAt = new Date(now()).toISOString();
    const base = demoAgenda(from, generatedAt);
    const app = editor.agendaItems({ from, to: addCalendarDays(from, 31) });
    return {
      ...base,
      sources: [
        ...base.sources,
        { id: "app-events", status: "ok", fetchedAt: generatedAt },
        { id: "app-meals", status: "ok", fetchedAt: generatedAt },
      ],
      events: [...base.events, ...app.events],
      meals: [...base.meals, ...app.meals],
    };
  };

  return {
    editor,
    handle(request) {
      const { method, path } = request;
      // The editor's weather setting (T-56) turns the demo weather on or off.
      const weatherOn = editor.weatherOn(demoEditorConfig().weather);
      if (path === "/api/config") {
        return {
          status: 200,
          json: { ...demoEditorConfig(), weather: weatherOn },
        };
      }
      if (path === "/api/agenda") {
        return { status: 200, json: agenda(request.search) };
      }
      if (path === "/api/weather" && method === "GET") {
        if (!weatherOn) {
          return {
            status: 404,
            json: { error: "weather_off", message: "" },
          };
        }
        return {
          status: 200,
          json: demoWeather(demoToday(now()), new Date(now()).toISOString()),
        };
      }
      if (path === "/api/parent/unlock" && method === "POST") {
        // Like the worker: a body it refuses is a 400 and does not count as a wrong PIN.
        const pin = parseUnlockBody(request.body);
        if (pin === null) return badUnlockBody();
        const outcome = limiter.attempt(now(), () => pin === DEMO_PARENT_PIN);
        if (outcome.kind !== "ok") return unlockRefusal(outcome);
        counter += 1;
        const token = `${SESSION_PREFIX}${String(counter)}`;
        const expiresAt = now() + SESSION_MS;
        sessions.set(token, expiresAt);
        return {
          status: 200,
          json: {
            token,
            expiresAt: new Date(expiresAt).toISOString(),
            weakPin: true,
          },
        };
      }
      if (path === "/api/parent/session" && method === "GET") {
        const until =
          request.session === null ? undefined : sessions.get(request.session);
        return until !== undefined && until > now()
          ? {
              status: 200,
              json: { expiresAt: new Date(until).toISOString() },
            }
          : { status: 403, json: { error: "parent_locked", message: "" } };
      }
      return editor.handle(request);
    },
  };
}
