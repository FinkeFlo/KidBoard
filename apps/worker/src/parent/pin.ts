import type { Env } from "../env";
import { secretTokenStatus } from "../http/secretToken";
import { logWarn } from "../log";

/** ADR-0013 as amended by ADR-0017: the parent PIN is 4 to 12 ASCII digits. */
const PIN_RE = /^[0-9]{4,12}$/;

/** ADR-0017: PINs shorter than this are weak (allowed, with a warning). */
const STRONG_PIN_MIN_LENGTH = 6;

/**
 * `weak`: allowed, but easy to guess (ADR-0017): the editor stays on with a warning in
 * the log and in the editor.
 */
export type ParentPinStatus = "unset" | "invalid" | "weak" | "valid";

/**
 * A PIN made of one repeated digit (`0000`) or a run that rises or falls by one per digit
 * (`1234`, `987654`) is guessed first by anyone.
 */
function isRepeatOrRun(pin: string): boolean {
  const step = pin.charCodeAt(1) - pin.charCodeAt(0);
  if (Math.abs(step) > 1) {
    return false;
  }
  for (let i = 2; i < pin.length; i += 1) {
    if (pin.charCodeAt(i) - pin.charCodeAt(i - 1) !== step) {
      return false;
    }
  }
  return true;
}

/**
 * Classifies `KIDBOARD_PARENT_PIN` (ADR-0013, ADR-0017). Unset or empty → `unset`;
 * anything other than 4-12 ASCII digits (so also the `.dev.vars.example` template value)
 * → `invalid` (fail closed); fewer than 6 digits, one repeated digit or a rising/falling
 * run → `weak` (allowed, with a warning). The value is taken as is (no trimming), exactly
 * as it will be compared.
 */
export function parentPinStatus(raw: string | undefined): ParentPinStatus {
  if (raw === undefined || raw === "") {
    return "unset";
  }
  if (!PIN_RE.test(raw)) {
    return "invalid";
  }
  return raw.length < STRONG_PIN_MIN_LENGTH || isRepeatOrRun(raw)
    ? "weak"
    : "valid";
}

/** Misconfigurations already logged in this isolate: each one is logged once. */
const warned = new Set<string>();

function warnOnce(key: string, message: string): void {
  if (!warned.has(key)) {
    warned.add(key);
    logWarn(message);
  }
}

/**
 * Whether the parent editor (and with it the app sources on the board and the phone
 * feed) is available (ADR-0013, ADR-0014, ADR-0017): only with the D1 binding
 * `KIDBOARD_DATA`, a usable `KIDBOARD_PARENT_PIN` (valid or weak) and a valid access
 * token `KIDBOARD_ACCESS_TOKEN` (fail closed: without the token anyone who finds the URL
 * could try PINs and the lockout would lock the parents out). A set but unusable PIN, a
 * weak PIN, or a PIN without the binding or the token logs a configuration warning once
 * per isolate (never the PIN, the token or an example that could be the PIN). The
 * read-only board does not depend on this.
 */
export function editorEnabled(
  env: Pick<
    Env,
    "KIDBOARD_DATA" | "KIDBOARD_PARENT_PIN" | "KIDBOARD_ACCESS_TOKEN"
  >,
): boolean {
  const status = parentPinStatus(env.KIDBOARD_PARENT_PIN);
  if (status === "invalid") {
    warnOnce(
      "invalid-pin",
      "KIDBOARD_PARENT_PIN must be 4 to 12 digits (not the template value); the editor stays off",
    );
    return false;
  }
  if (status === "unset") {
    return false;
  }
  if (env.KIDBOARD_DATA === undefined) {
    warnOnce(
      "missing-d1",
      "KIDBOARD_PARENT_PIN is set but the D1 binding KIDBOARD_DATA is missing; the editor stays off",
    );
    return false;
  }
  if (secretTokenStatus(env.KIDBOARD_ACCESS_TOKEN) !== "valid") {
    warnOnce(
      "missing-access-token",
      "KIDBOARD_PARENT_PIN is set but KIDBOARD_ACCESS_TOKEN is not a valid token (32 to 256 characters of A-Z, a-z, 0-9, _ or -); the editor and the phone feed stay off",
    );
    return false;
  }
  if (status === "weak") {
    // Only once the editor is really on, so the log never contradicts itself.
    warnOnce(
      "weak-pin",
      "KIDBOARD_PARENT_PIN is easy to guess (fewer than six digits, one repeated digit or a rising or falling run); the editor is on, but a longer random PIN is safer",
    );
  }
  return true;
}
