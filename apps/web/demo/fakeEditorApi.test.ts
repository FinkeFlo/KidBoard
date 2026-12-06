import {
  AppEntrySchema,
  EditorListResponseSchema,
  EditorTemplatesResponseSchema,
  PublicConfigSchema,
} from "@kidboard/shared";
import { describe, expect, it } from "vitest";

import {
  createFakeEditor,
  type FakeEditor,
  type FakeResponse,
} from "./fakeEditorApi.ts";

/** Sunday 2026-11-22 12:00 in Berlin. */
const NOW = Date.parse("2026-11-22T12:00:00+01:00");
const TODAY = "2026-11-22";
const SESSION = "TESTONLY-not-a-session";

const CONFIG = PublicConfigSchema.parse({
  locale: "en",
  timeZone: "Europe/Berlin",
  calendars: [{ id: "family", kind: "events" }],
  children: [
    { id: "mia", name: "Mia", color: "child-1", avatar: "🦊" },
    { id: "ben", name: "Ben", color: "child-2", avatar: "🐻" },
  ],
  editor: true,
});

const SWIM = {
  kind: "event",
  childIds: ["mia"],
  icon: "🏊",
  title: "Swimming",
  allDay: false,
  date: TODAY,
  startTime: "15:00",
  endTime: "16:00",
  repeat: { weekly: { weekdays: [7], interval: 1 } },
};

function fake(maxEntries?: number): FakeEditor {
  return createFakeEditor({
    config: () => CONFIG,
    now: () => NOW,
    isSession: (token) => token === SESSION,
    ...(maxEntries === undefined ? {} : { maxEntries }),
  });
}

function call(
  editor: FakeEditor,
  method: string,
  pathAndQuery: string,
  body?: unknown,
  session: string | null = SESSION,
): FakeResponse {
  const [path = "", search = ""] = pathAndQuery.split("?");
  const answer = editor.handle({
    method,
    path,
    search,
    body: body === undefined ? null : JSON.stringify(body),
    session,
  });
  if (answer === null) throw new Error(`not an editor route: ${path}`);
  return answer;
}

function errorOf(response: FakeResponse): unknown {
  return (response.json as { error?: unknown }).error;
}

describe("fake editor API: phone feed", () => {
  const FEED = "/api/feed.ics?token=TESTONLY-not-a-secret-feed-0123456789";

  it("answers the relative URL only to a session, and {} when the feed is off", () => {
    const editor = createFakeEditor({
      config: () => CONFIG,
      now: () => NOW,
      isSession: (token) => token === SESSION,
      feedUrl: FEED,
    });
    expect(call(editor, "GET", "/api/parent/feed").json).toEqual({
      feedUrl: FEED,
    });
    expect(
      errorOf(call(editor, "GET", "/api/parent/feed", undefined, null)),
    ).toBe("parent_locked");
    editor.setFeedUrl(undefined);
    expect(call(editor, "GET", "/api/parent/feed").json).toEqual({});
    expect(
      fake().handle({
        method: "GET",
        path: "/api/parent/feed",
        search: "",
        body: null,
        session: SESSION,
      })?.json,
    ).toEqual({});
  });
});

describe("fake editor API: weather setting (T-56)", () => {
  const PLACE = "TESTONLY-Weatherplace";

  it("follows the worker: none → editor town → off → back to the config", () => {
    const editor = fake();
    expect(call(editor, "GET", "/api/parent/weather").json).toEqual({
      source: "none",
      weather: null,
      status: "off",
    });
    expect(editor.weatherOn(false)).toBe(false);
    expect(
      call(editor, "PUT", "/api/parent/weather", {
        place: ` ${PLACE} `,
        unit: "fahrenheit",
      }).json,
    ).toEqual({
      source: "editor",
      weather: { place: PLACE, unit: "fahrenheit" },
      status: "ok",
    });
    expect(editor.weatherOn(false)).toBe(true);
    editor.setWeatherStatus("place_unknown");
    expect(
      (call(editor, "GET", "/api/parent/weather").json as { status: string })
        .status,
    ).toBe("place_unknown");
    call(editor, "PUT", "/api/parent/weather", { off: true });
    expect(editor.weatherSetting()).toEqual({ off: true });
    expect(editor.weatherOn(true)).toBe(false);
    call(editor, "DELETE", "/api/parent/weather");
    expect(editor.weatherSetting()).toBeNull();
    expect(editor.weatherOn(true)).toBe(true);
    expect(editor.writes.map((w) => w.method)).toEqual([
      "PUT",
      "PUT",
      "DELETE",
    ]);
  });

  it("describes the config's block and refuses invalid bodies and no session", () => {
    const editor = createFakeEditor({
      config: () => CONFIG,
      now: () => NOW,
      isSession: (token) => token === SESSION,
      configWeather: { unit: "celsius", coordinates: true },
    });
    expect(call(editor, "GET", "/api/parent/weather").json).toEqual({
      source: "config",
      weather: { unit: "celsius", coordinates: true },
      status: "ok",
    });
    expect(
      call(editor, "PUT", "/api/parent/weather", { place: PLACE }).status,
    ).toBe(400);
    expect(
      errorOf(call(editor, "GET", "/api/parent/weather", undefined, null)),
    ).toBe("parent_locked");
    expect(editor.weatherSetting()).toBeNull();
  });
});

describe("fake editor API", () => {
  it("serves only editor routes and only with a session (403, never 401)", () => {
    const editor = fake();
    expect(
      editor.handle({
        method: "GET",
        path: "/api/agenda",
        search: "",
        body: null,
        session: SESSION,
      }),
    ).toBeNull();
    const locked = call(editor, "GET", "/api/parent/entries", undefined, null);
    expect(locked.status).toBe(403);
    expect(errorOf(locked)).toBe("parent_locked");
  });

  it("creates, lists the series occurrences and exports them", () => {
    const editor = fake();
    const created = call(editor, "POST", "/api/parent/entries", SWIM);
    expect(created.status).toBe(201);
    const entry = AppEntrySchema.parse(
      (created.json as { entry: unknown }).entry,
    );
    expect(entry.revision).toBe(1);
    const list = EditorListResponseSchema.parse(
      call(editor, "GET", `/api/parent/entries?from=${TODAY}&days=14`).json,
    );
    expect(list.range).toEqual({ from: TODAY, to: "2026-12-06" });
    expect(list.items.map((item) => item.date)).toEqual([TODAY, "2026-11-29"]);
    expect(list.items[0]).toMatchObject({
      origin: "app",
      entryId: entry.id,
      occurrenceDate: TODAY,
      start: "2026-11-22T15:00:00+01:00",
    });
    const exported = call(editor, "GET", "/api/parent/export");
    expect(exported.headers?.["Content-Disposition"]).toBe(
      `attachment; filename="kidboard-entries-${TODAY}.json"`,
    );
    expect(exported.json).toMatchObject({
      format: "kidboard-entries",
      version: 1,
      entries: [{ id: entry.id }],
    });
  });

  it("rejects invalid entries with field issues and a full store with limit_reached", () => {
    const editor = fake(1);
    const invalid = call(editor, "POST", "/api/parent/entries", {
      ...SWIM,
      childIds: ["lea"],
    });
    expect(invalid.status).toBe(422);
    expect(invalid.json).toMatchObject({
      error: "invalid_entry",
      issues: [{ code: "unknown_child", path: "childIds.0" }],
    });
    expect(call(editor, "POST", "/api/parent/entries", SWIM).status).toBe(201);
    const full = call(editor, "POST", "/api/parent/entries", SWIM);
    expect(full.json).toMatchObject({
      error: "limit_reached",
      limit: "entries",
    });
  });

  it("checks the list window like the worker", () => {
    const editor = fake();
    expect(
      call(editor, "GET", `/api/parent/entries?from=${TODAY}&days=32`).status,
    ).toBe(400);
    expect(
      call(editor, "GET", "/api/parent/entries?from=2026-11-20&days=7").status,
    ).toBe(400);
    expect(
      call(editor, "GET", "/api/parent/entries?from=2026-11-21&days=31").status,
    ).toBe(200);
  });

  it("changes one day as an override and the series with revisions and conflicts", () => {
    const editor = fake();
    const { id } = editor.seed(SWIM);
    const one = call(
      editor,
      "PATCH",
      `/api/parent/entries/${id}?scope=one&date=2026-11-29`,
      {
        revision: 1,
        entry: {
          ...SWIM,
          date: "2026-11-29",
          repeat: "none",
          startTime: "16:00",
          endTime: "17:00",
        },
      },
    );
    expect(one.status).toBe(200);
    expect(Object.keys(editor.entries()[0]?.overrides ?? {})).toEqual([
      "2026-11-29",
    ]);
    // Not a day of the rule: no override.
    expect(
      call(
        editor,
        "PATCH",
        `/api/parent/entries/${id}?scope=one&date=2026-11-24`,
        {
          revision: 2,
          entry: SWIM,
        },
      ).status,
    ).toBe(422);
    // A single day cannot repeat (the shared rule, as in the worker).
    expect(
      call(
        editor,
        "PATCH",
        `/api/parent/entries/${id}?scope=one&date=2026-12-06`,
        { revision: 2, entry: SWIM },
      ).json,
    ).toMatchObject({
      error: "invalid_entry",
      issues: [{ path: "repeat" }],
    });
    const stale = call(
      editor,
      "PATCH",
      `/api/parent/entries/${id}?scope=series`,
      {
        revision: 1,
        entry: SWIM,
      },
    );
    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({ error: "conflict", revision: 2 });
    // Moving the series to Mondays drops the Sunday override.
    const moved = call(
      editor,
      "PATCH",
      `/api/parent/entries/${id}?scope=series`,
      {
        revision: 2,
        entry: {
          ...SWIM,
          date: "2026-11-23",
          repeat: { weekly: { weekdays: [1], interval: 1 } },
        },
      },
    );
    expect(moved.status).toBe(200);
    expect(editor.entries()[0]).toMatchObject({ revision: 3, overrides: {} });
    expect(
      call(editor, "PATCH", "/api/parent/entries/missing?scope=series", {
        revision: 1,
        entry: SWIM,
      }).status,
    ).toBe(404);
  });

  it("deletes one day as an exception or the whole entry", () => {
    const editor = fake();
    const { id } = editor.seed(SWIM);
    expect(
      call(editor, "DELETE", `/api/parent/entries/${id}?scope=series`).status,
    ).toBe(400);
    expect(
      call(
        editor,
        "DELETE",
        `/api/parent/entries/${id}?scope=one&date=${TODAY}&revision=1`,
      ).json,
    ).toMatchObject({ entry: { exdates: [TODAY], revision: 2 } });
    // Not a day of the rule: no exception.
    expect(
      call(
        editor,
        "DELETE",
        `/api/parent/entries/${id}?scope=one&date=2026-11-24&revision=2`,
      ).json,
    ).toMatchObject({ error: "invalid_entry", issues: [{ path: "date" }] });
    const list = EditorListResponseSchema.parse(
      call(editor, "GET", `/api/parent/entries?from=${TODAY}&days=14`).json,
    );
    expect(list.items.map((item) => item.date)).toEqual(["2026-11-29"]);
    expect(
      call(
        editor,
        "DELETE",
        `/api/parent/entries/${id}?scope=series&revision=2`,
      ).json,
    ).toEqual({ entry: null, boardRefresh: "now" });
    expect(editor.entries()).toEqual([]);
  });

  it("suggests templates and reports unresolved entries and missing storage", () => {
    let config = PublicConfigSchema.parse({
      ...CONFIG,
      children: [
        ...CONFIG.children,
        { id: "lea", name: "Lea", color: "child-3", avatar: "🦉" },
      ],
    });
    const editor = createFakeEditor({
      config: () => config,
      now: () => NOW,
      isSession: () => true,
    });
    editor.seed(SWIM);
    editor.seed({ ...SWIM, childIds: ["lea"], repeat: "none", title: "Lea" });
    config = CONFIG;
    const templates = EditorTemplatesResponseSchema.parse(
      call(editor, "GET", "/api/parent/templates").json,
    ).templates;
    expect(templates).toEqual([
      // Four Sundays in the 28-day template window.
      expect.objectContaining({
        title: "Swimming",
        count: 4,
        startTime: "15:00",
      }),
    ]);
    const list = EditorListResponseSchema.parse(
      call(editor, "GET", `/api/parent/entries?from=${TODAY}&days=14`).json,
    );
    expect(list.unresolved).toEqual([
      expect.objectContaining({
        issues: [expect.objectContaining({ code: "unknown_child" })],
      }),
    ]);
    editor.setStorageUnavailable(true);
    const without = EditorListResponseSchema.parse(
      call(editor, "GET", `/api/parent/entries?from=${TODAY}&days=14`).json,
    );
    expect(without).toMatchObject({
      storageUnavailable: true,
      items: [],
      unresolved: [],
    });
  });

  it("imports with merge or replace and validates the document", () => {
    const editor = fake();
    editor.seed(SWIM);
    const doc = JSON.parse(
      JSON.stringify(call(editor, "GET", "/api/parent/export").json),
    ) as { entries: { id: string }[] };
    const other = fake();
    other.seed({ ...SWIM, title: "Other" });
    expect(
      call(other, "POST", "/api/parent/import?mode=merge", doc).json,
    ).toMatchObject({ mode: "merge", imported: 1, created: 1, updated: 0 });
    expect(other.entries()).toHaveLength(2);
    // The same document again: its entry is stored now, so it counts as updated.
    expect(
      call(other, "POST", "/api/parent/import?mode=replace", doc).json,
    ).toMatchObject({ mode: "replace", imported: 1, created: 0, updated: 1 });
    expect(other.entries().map((e) => e.id)).toEqual([doc.entries[0]?.id]);
    expect(
      call(other, "POST", "/api/parent/import?mode=wipe", doc).status,
    ).toBe(400);
    expect(
      call(other, "POST", "/api/parent/import?mode=merge", { format: "x" })
        .status,
    ).toBe(422);
    // Entries are checked by the shared import rule: nothing is stored on an issue.
    const [first] = doc.entries;
    const bad = {
      ...doc,
      entries: [{ ...first, exdates: ["2026-11-24"] }],
    };
    expect(
      call(other, "POST", "/api/parent/import?mode=replace", bad).json,
    ).toMatchObject({
      error: "invalid_entry",
      issues: [{ path: "entries.0.exdates" }],
    });
    expect(other.entries().map((e) => e.id)).toEqual([doc.entries[0]?.id]);
  });

  it("fails the next matching request on demand and records writes", () => {
    const editor = fake();
    editor.failNext("POST", {
      status: 503,
      json: { error: "storage_unavailable", message: "" },
    });
    expect(call(editor, "POST", "/api/parent/entries", SWIM).status).toBe(503);
    expect(call(editor, "POST", "/api/parent/entries", SWIM).status).toBe(201);
    expect(editor.writes.map((w) => `${w.method} ${w.path}`)).toEqual([
      "POST /api/parent/entries",
      "POST /api/parent/entries",
    ]);
    expect(editor.writes[0]?.body).toMatchObject({ title: "Swimming" });
  });

  it("gives the app entries to the board agenda", () => {
    const editor = fake();
    editor.seed(SWIM);
    editor.seed({
      kind: "meal",
      icon: "🍕",
      title: "Pizza",
      allDay: true,
      date: TODAY,
      slot: "dinner",
    });
    const items = editor.agendaItems({ from: TODAY, to: "2026-11-30" });
    expect(items.events.map((e) => e.start)).toEqual([
      "2026-11-22T15:00:00+01:00",
      "2026-11-29T15:00:00+01:00",
    ]);
    expect(items.meals).toEqual([
      expect.objectContaining({ date: TODAY, slot: "dinner", title: "Pizza" }),
    ]);
  });
});

/** The `n`th Sunday after `TODAY` (SWIM's days), `YYYY-MM-DD`. */
function sunday(n: number): string {
  return new Date(Date.UTC(2026, 10, 22 + 7 * n)).toISOString().slice(0, 10);
}

/** An exported entry of the fake, as a backup document carries it. */
function exportedDoc(editor: FakeEditor): {
  format: string;
  version: number;
  exportedAt: string;
  entries: Record<string, unknown>[];
} {
  return JSON.parse(
    JSON.stringify(call(editor, "GET", "/api/parent/export").json),
  ) as ReturnType<typeof exportedDoc>;
}

describe("fake editor API mirrors the worker's EntryStore (T-61)", () => {
  describe("import keeps the document's createdAt, not its revision and updatedAt", () => {
    it("gives imported entries a revision above every old one (worker: entryStore.test.ts 'above every old one')", () => {
      const editor = fake();
      const { id } = editor.seed(SWIM);
      const doc = exportedDoc(editor); // the entry at revision 1
      expect(
        call(editor, "PATCH", `/api/parent/entries/${id}`, {
          revision: 1,
          entry: { ...SWIM, startTime: "11:00", endTime: "12:00" },
        }).status,
      ).toBe(200);
      expect(
        call(editor, "PATCH", `/api/parent/entries/${id}`, {
          revision: 2,
          entry: { ...SWIM, startTime: "12:00", endTime: "13:00" },
        }).status,
      ).toBe(200);

      expect(
        call(editor, "POST", "/api/parent/import?mode=replace", doc).status,
      ).toBe(200);
      const restored = editor.entries()[0];
      expect(restored?.data.startTime).toBe("15:00");
      // Highest stored revision was 3: 3 + 1, as the worker's test expects.
      expect(restored?.revision).toBe(4);
      // A client still holding revision 3 gets a conflict, not an overwrite.
      expect(
        call(editor, "PATCH", `/api/parent/entries/${id}`, {
          revision: 3,
          entry: SWIM,
        }).json,
      ).toMatchObject({ error: "conflict", revision: 4 });
    });

    it("keeps createdAt and sets updatedAt to the import time", () => {
      const editor = fake();
      editor.seed(SWIM);
      const doc = exportedDoc(editor);
      const [first] = doc.entries;
      const old = "2026-01-02T03:04:05.000Z";
      doc.entries = [{ ...first, createdAt: old, updatedAt: old, revision: 7 }];
      call(editor, "POST", "/api/parent/import?mode=replace", doc);
      expect(editor.entries()[0]).toMatchObject({
        createdAt: old,
        updatedAt: new Date(NOW).toISOString(),
        // Empty store before the import: base 0, so max(0, 7) + 1.
        revision: 8,
      });
    });

    it("clamps a huge revision at 2^30 and refuses one above 2^40", () => {
      const editor = fake();
      editor.seed(SWIM);
      const doc = exportedDoc(editor);
      const [first] = doc.entries;
      // Worker numbers (`MAX_IMPORT_REVISION`, `IMPORT_REVISION_CLAMP`).
      expect(
        call(editor, "POST", "/api/parent/import?mode=replace", {
          ...doc,
          entries: [{ ...first, revision: 2 ** 40 }],
        }).status,
      ).toBe(200);
      expect(editor.entries()[0]?.revision).toBe(2 ** 30 + 1);
      const refused = call(editor, "POST", "/api/parent/import?mode=replace", {
        ...doc,
        entries: [{ ...first, revision: 2 ** 40 + 1 }],
      });
      expect(refused.status).toBe(422);
      expect(editor.entries()[0]?.revision).toBe(2 ** 30 + 1);
    });

    it("takes the base revision before a replace clears the store", () => {
      const editor = fake();
      const high = editor.seed({ ...SWIM, title: "High" });
      call(editor, "PATCH", `/api/parent/entries/${high.id}`, {
        revision: 1,
        entry: { ...SWIM, title: "High" },
      });
      const other = fake();
      other.seed({ ...SWIM, title: "Other" });
      const doc = exportedDoc(other); // revision 1, other id
      call(editor, "POST", "/api/parent/import?mode=replace", doc);
      // The stored revision 2 of the replaced entry still lifts the new one to 3.
      expect(editor.entries().map((e) => e.revision)).toEqual([3]);
    });
  });

  describe("PATCH and DELETE validate the input before not_found and conflict", () => {
    const unknownId = "5b0e8f3c-3d1e-4a8e-9f0a-2b1c3d4e5f60";
    const badEntry = { ...SWIM, title: "" };

    it("PATCH: an invalid entry is 422 even for an unknown id or a stale revision", () => {
      const editor = fake();
      const { id } = editor.seed(SWIM);
      expect(
        call(editor, "PATCH", `/api/parent/entries/${unknownId}`, {
          revision: 1,
          entry: badEntry,
        }).status,
      ).toBe(422);
      const stale = call(editor, "PATCH", `/api/parent/entries/${id}`, {
        revision: 9,
        entry: badEntry,
      });
      expect(stale.status).toBe(422);
      expect(errorOf(stale)).toBe("invalid_entry");
      // Valid input: now the entry decides.
      expect(
        call(editor, "PATCH", `/api/parent/entries/${unknownId}`, {
          revision: 1,
          entry: SWIM,
        }).status,
      ).toBe(404);
      expect(
        call(editor, "PATCH", `/api/parent/entries/${id}`, {
          revision: 9,
          entry: SWIM,
        }).status,
      ).toBe(409);
    });

    it("PATCH scope=one: a repeating day is 422 before not_found and conflict", () => {
      const editor = fake();
      const { id } = editor.seed(SWIM);
      for (const target of [id, unknownId]) {
        const answer = call(
          editor,
          "PATCH",
          `/api/parent/entries/${target}?scope=one&date=${sunday(1)}`,
          { revision: 9, entry: SWIM },
        );
        expect(answer.status).toBe(422);
        expect(answer.json).toMatchObject({
          error: "invalid_entry",
          issues: [{ path: "repeat" }],
        });
      }
    });

    it("PATCH: a bad scope, date or body is 400 first, the body is strict", () => {
      const editor = fake();
      const { id } = editor.seed(SWIM);
      const patch = (query: string, body: unknown): number =>
        call(editor, "PATCH", `/api/parent/entries/${unknownId}${query}`, body)
          .status;
      const ok = { revision: 1, entry: badEntry };
      expect(patch("?scope=many", ok)).toBe(400);
      expect(patch("?scope=one", ok)).toBe(400);
      expect(patch("?scope=one&date=2026-02-30", ok)).toBe(400);
      // `date` must be a real day even for scope=series (worker `ScopeQuerySchema`).
      expect(patch("?date=2026-13-01", ok)).toBe(400);
      expect(patch("", { ...ok, extra: 1 })).toBe(400);
      expect(patch("", { revision: 0, entry: SWIM })).toBe(400);
      expect(patch("", { entry: SWIM })).toBe(400);
      expect(
        call(editor, "PATCH", `/api/parent/entries/${id}`, undefined).status,
      ).toBe(400);
    });

    it("DELETE: a bad scope, date or revision is 400 before not_found and conflict", () => {
      const editor = fake();
      const { id } = editor.seed(SWIM);
      const del = (target: string, query: string): number =>
        call(editor, "DELETE", `/api/parent/entries/${target}?${query}`).status;
      for (const target of [id, unknownId]) {
        expect(del(target, "")).toBe(400);
        expect(del(target, "revision=abc")).toBe(400);
        expect(del(target, "revision=0")).toBe(400);
        expect(del(target, "revision=1.0")).toBe(400);
        expect(del(target, "revision=01")).toBe(400);
        expect(del(target, "revision=1234567890123456")).toBe(400);
        expect(del(target, "revision=1&scope=one")).toBe(400);
        expect(del(target, "revision=1&scope=one&date=2026-02-30")).toBe(400);
        expect(del(target, "revision=1&date=nope")).toBe(400);
      }
      expect(del(unknownId, "revision=1")).toBe(404);
      expect(del(id, "revision=2")).toBe(409);
      expect(editor.entries()).toHaveLength(1);
      expect(del(id, "revision=1")).toBe(200);
      expect(editor.entries()).toHaveLength(0);
    });
  });

  describe("the 8 KB entry limit (ADR-0014)", () => {
    it("refuses a write that makes an entry larger than 8 KB: 422 limit_reached size", () => {
      const editor = fake();
      const { id } = editor.seed(SWIM);
      let revision = 1;
      let last: FakeResponse | undefined;
      // Every override adds roughly 200 bytes; 60 Sundays are far beyond 8 KB
      // (the worker's own test: entryStore.test.ts 'larger than 8 KB').
      for (let week = 1; week <= 60; week += 1) {
        last = call(
          editor,
          "PATCH",
          `/api/parent/entries/${id}?scope=one&date=${sunday(week)}`,
          {
            revision,
            entry: {
              ...SWIM,
              date: sunday(week),
              title: `Swimming with training week ${String(week)}`,
              repeat: "none",
            },
          },
        );
        if (last.status !== 200) break;
        revision += 1;
      }
      expect(last?.status).toBe(422);
      expect(last?.json).toMatchObject({
        error: "limit_reached",
        limit: "size",
      });
      // The refused write changed nothing: the stored entry is the last good one.
      const stored = editor.entries()[0];
      expect(stored?.revision).toBe(revision);
      const bytes = new TextEncoder().encode(
        JSON.stringify(stored?.data) +
          JSON.stringify(stored?.exdates) +
          JSON.stringify(stored?.overrides),
      ).byteLength;
      expect(bytes).toBeLessThanOrEqual(8192);
      expect(bytes).toBeGreaterThan(8192 - 300);
    });

    it("counts UTF-8 bytes, not characters", () => {
      const editor = fake();
      const { id } = editor.seed(SWIM);
      let status = 200;
      let revision = 1;
      // 60 characters of 3 bytes each (a title is at most 60 characters).
      const title = "\u4e00".repeat(60);
      for (let week = 1; week <= 40 && status === 200; week += 1) {
        status = call(
          editor,
          "PATCH",
          `/api/parent/entries/${id}?scope=one&date=${sunday(week)}`,
          {
            revision,
            entry: { ...SWIM, date: sunday(week), title, repeat: "none" },
          },
        ).status;
        revision += 1;
      }
      expect(status).toBe(422);
      const stored = editor.entries()[0];
      const json =
        JSON.stringify(stored?.data) +
        JSON.stringify(stored?.exdates) +
        JSON.stringify(stored?.overrides);
      // Fewer than 8192 characters, and yet the next override was one too many bytes.
      expect(json.length).toBeLessThan(8192);
      expect(new TextEncoder().encode(json).byteLength).toBeLessThanOrEqual(
        8192,
      );
    });

    it("refuses an import with an oversized entry and stores nothing", () => {
      const editor = fake();
      editor.seed({ ...SWIM, title: "Keep" });
      const doc = exportedDoc(editor);
      const [first] = doc.entries;
      const overrides = Object.fromEntries(
        Array.from({ length: 60 }, (_, week) => [
          sunday(week + 1),
          {
            ...SWIM,
            date: sunday(week + 1),
            title: "Swimming with training",
            repeat: "none",
          },
        ]),
      );
      const answer = call(editor, "POST", "/api/parent/import?mode=replace", {
        ...doc,
        entries: [{ ...first, id: "big", overrides }],
      });
      expect(answer.status).toBe(422);
      expect(answer.json).toMatchObject({
        error: "limit_reached",
        limit: "size",
      });
      expect(editor.entries().map((e) => e.data.title)).toEqual(["Keep"]);
    });

    it("checks the size after validation and before the entry count on create", () => {
      const editor = fake(1);
      editor.seed(SWIM);
      // A full store still answers the invalid entry first.
      expect(
        errorOf(
          call(editor, "POST", "/api/parent/entries", { ...SWIM, title: "" }),
        ),
      ).toBe("invalid_entry");
      expect(
        call(editor, "POST", "/api/parent/entries", SWIM).json,
      ).toMatchObject({ error: "limit_reached", limit: "entries" });
    });

    it("refuses a seed that is over the limit", () => {
      const editor = fake();
      const overrides = Object.fromEntries(
        Array.from({ length: 60 }, (_, week) => [
          sunday(week + 1),
          {
            ...SWIM,
            date: sunday(week + 1),
            title: "Swimming with training",
            repeat: "none",
          },
        ]),
      );
      expect(() => editor.seed(SWIM, { overrides })).toThrow(/size limit/);
      expect(editor.entries()).toHaveLength(0);
    });
  });

  describe("seed() goes through the shared entry rules", () => {
    it("keeps valid exceptions and overrides sorted, an override wins over an exception", () => {
      const editor = fake();
      const moved = {
        ...SWIM,
        date: sunday(1),
        repeat: "none",
        startTime: "16:00",
        endTime: "17:00",
      };
      const seeded = editor.seed(SWIM, {
        exdates: [sunday(3), sunday(2), sunday(3), sunday(1)],
        overrides: { [sunday(1)]: moved },
      });
      expect(seeded.exdates).toEqual([sunday(2), sunday(3)]);
      expect(Object.keys(seeded.overrides)).toEqual([sunday(1)]);
      expect(seeded.revision).toBe(1);
    });

    it.each([
      [
        "an exception that is no day of the series",
        { exdates: ["2026-11-24"] },
      ],
      [
        "an override that is no day of the series",
        { overrides: { "2026-11-24": {} } },
      ],
      ["an override that repeats", { overrides: { [sunday(1)]: SWIM } }],
      [
        "an override of another kind",
        {
          overrides: {
            [sunday(1)]: {
              kind: "meal",
              icon: "🍕",
              title: "Pizza",
              allDay: true,
              date: sunday(1),
              repeat: "none",
              slot: "dinner",
            },
          },
        },
      ],
      [
        "an override with an unknown child",
        {
          overrides: {
            [sunday(1)]: {
              ...SWIM,
              repeat: "none",
              date: sunday(1),
              childIds: ["nobody"],
            },
          },
        },
      ],
    ])("throws for %s instead of storing it", (_name, extra) => {
      const editor = fake();
      expect(() => editor.seed(SWIM, extra)).toThrow(/Invalid seed/);
      expect(editor.entries()).toHaveLength(0);
    });

    it("refuses exceptions and overrides on a single entry", () => {
      const editor = fake();
      const single = { ...SWIM, repeat: "none" };
      expect(() => editor.seed(single, { exdates: [TODAY] })).toThrow(
        /Invalid seed/,
      );
      expect(() =>
        editor.seed(single, { overrides: { [TODAY]: single } }),
      ).toThrow(/Invalid seed/);
    });
  });
});
