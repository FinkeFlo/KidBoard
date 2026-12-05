import { type ApiClient, EditorApiError } from "../data";

/** The worker's answer for a session it does not accept (expired, other PIN or database). */
function isRejection(error: unknown): boolean {
  return error instanceof EditorApiError && error.code === "parent_locked";
}

/**
 * `api` whose session-bound editor calls report a 403 `parent_locked` for their token
 * to `onRejected` before the error reaches the editor (ADR-0017): the gate then never
 * keeps that dead session for re-entry, wherever in the editor the rejection showed up.
 * The error itself is passed on unchanged, so the editor's own handling (the "locked"
 * notice and its PIN pad) stays as it is.
 */
export function reportSessionRejections(
  api: ApiClient,
  onRejected: (token: string) => void,
): ApiClient {
  const watch = async <T>(token: string, call: Promise<T>): Promise<T> => {
    try {
      return await call;
    } catch (error) {
      if (isRejection(error)) onRejected(token);
      throw error;
    }
  };
  return {
    ...api,
    listEntries: (token, range, signal) =>
      watch(token, api.listEntries(token, range, signal)),
    getTemplates: (token, signal) =>
      watch(token, api.getTemplates(token, signal)),
    createEntry: (token, entry, signal) =>
      watch(token, api.createEntry(token, entry, signal)),
    updateEntry: (token, id, revision, entry, scope, signal) =>
      watch(token, api.updateEntry(token, id, revision, entry, scope, signal)),
    deleteEntry: (token, id, revision, scope, signal) =>
      watch(token, api.deleteEntry(token, id, revision, scope, signal)),
    exportEntries: (token, signal) =>
      watch(token, api.exportEntries(token, signal)),
    importEntries: (token, mode, document, signal) =>
      watch(token, api.importEntries(token, mode, document, signal)),
    getParentFeed: (token, signal) =>
      watch(token, api.getParentFeed(token, signal)),
    getParentWeather: (token, signal) =>
      watch(token, api.getParentWeather(token, signal)),
    saveParentWeather: (token, setting, signal) =>
      watch(token, api.saveParentWeather(token, setting, signal)),
    resetParentWeather: (token, signal) =>
      watch(token, api.resetParentWeather(token, signal)),
    getParentSession: async (token, signal) => {
      const info = await api.getParentSession(token, signal);
      if (info === null) onRejected(token);
      return info;
    },
  };
}
