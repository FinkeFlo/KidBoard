import { describe, expect, it, vi } from "vitest";

import { type ApiClient, ApiError, EditorApiError } from "../data";
import { reportSessionRejections } from "./sessionRejection";

const TOKEN = "v1.0.TESTONLY-not-a-signature";
const ENTRY = {
  kind: "event" as const,
  title: "Swimming",
  icon: "🏊",
  allDay: false,
  date: "2026-11-22",
};

function locked(path: string): EditorApiError {
  return new EditorApiError(path, 403, {
    error: "parent_locked",
    message: "Parent session locked",
  });
}

/** An ApiClient whose every method rejects with `error` (or answers `value`). */
function clientThat(outcome: { error: Error } | { value: unknown }): ApiClient {
  const answer = (): Promise<never> =>
    "error" in outcome
      ? Promise.reject(outcome.error)
      : // The tests only check that the value is passed through unchanged.
        (Promise.resolve(outcome.value) as Promise<never>);
  return new Proxy({} as ApiClient, {
    get: () => answer,
  });
}

const SESSION_CALLS: [string, (api: ApiClient) => Promise<unknown>][] = [
  [
    "listEntries",
    (api) => api.listEntries(TOKEN, { from: "2026-11-22", days: 14 }),
  ],
  ["getTemplates", (api) => api.getTemplates(TOKEN)],
  ["createEntry", (api) => api.createEntry(TOKEN, ENTRY)],
  [
    "updateEntry",
    (api) => api.updateEntry(TOKEN, "id", 1, ENTRY, { scope: "series" }),
  ],
  [
    "deleteEntry",
    (api) => api.deleteEntry(TOKEN, "id", 1, { scope: "series" }),
  ],
  ["exportEntries", (api) => api.exportEntries(TOKEN)],
  ["importEntries", (api) => api.importEntries(TOKEN, "merge", "{}")],
  ["getParentFeed", (api) => api.getParentFeed(TOKEN)],
  ["getParentWeather", (api) => api.getParentWeather(TOKEN)],
  ["saveParentWeather", (api) => api.saveParentWeather(TOKEN, { off: true })],
  ["resetParentWeather", (api) => api.resetParentWeather(TOKEN)],
];

describe("reportSessionRejections", () => {
  it.each(SESSION_CALLS)(
    "%s: a 403 parent_locked reports the token and is passed on unchanged",
    async (name, call) => {
      const error = locked(`/api/parent/${name}`);
      const onRejected = vi.fn();
      const api = reportSessionRejections(clientThat({ error }), onRejected);
      await expect(call(api)).rejects.toBe(error);
      expect(onRejected).toHaveBeenCalledExactlyOnceWith(TOKEN);
    },
  );

  it.each([
    [
      "a conflict",
      new EditorApiError("/api/parent/entries", 409, {
        error: "conflict",
        message: "Conflict",
      }),
    ],
    ["a lost connection", new ApiError("network", "/api/parent/entries")],
    [
      "a 401 of the access token",
      new ApiError("unauthorized", "/api/parent/entries", 401),
    ],
  ])("does not report %s", async (_, error) => {
    const onRejected = vi.fn();
    const api = reportSessionRejections(clientThat({ error }), onRejected);
    await expect(
      api.listEntries(TOKEN, { from: "2026-11-22", days: 14 }),
    ).rejects.toBe(error);
    expect(onRejected).not.toHaveBeenCalled();
  });

  it("passes answers through and reports a session check that came back locked", async () => {
    const onRejected = vi.fn();
    const ok = reportSessionRejections(
      clientThat({ value: { items: [] } }),
      onRejected,
    );
    await expect(ok.getTemplates(TOKEN)).resolves.toEqual({ items: [] });
    await expect(ok.getParentSession(TOKEN)).resolves.toEqual({ items: [] });
    expect(onRejected).not.toHaveBeenCalled();
    const dead = reportSessionRejections(
      clientThat({ value: null }),
      onRejected,
    );
    await expect(dead.getParentSession(TOKEN)).resolves.toBeNull();
    expect(onRejected).toHaveBeenCalledExactlyOnceWith(TOKEN);
  });
});
