# ADR-0017: Shorter parent PIN and a one-minute re-entry

- Status: accepted
- Date: 2026-11-27
- Amends: [ADR-0013](0013-parent-lock.md) (PIN rules, "locks on Done")

## Context
ADR-0013 asks for a parent PIN of 6 to 12 digits and turns the editor off for a trivial
PIN (one repeated digit, a rising or falling run). It locks the editor on "Done", so a
parent who closes the editor and remembers one more entry a few seconds later has to
type the PIN again. The maintainer reports both as annoying in daily use: a family wants
a 4-digit PIN (also an easy one such as `1234`), and a parent who has just typed the PIN
should not be asked again a moment later.

The online guessing limit of ADR-0013 stays unchanged: wrong PINs count since the last
right PIN and never age out; every 5th one locks the unlock route, for 15 minutes, then
30, 60 and from then on 2 hours per lockout; a right PIN resets the count and the level.
At the cap that is 5 tries per 2 hours, about 60 tries a day. Only someone who has the
board's access token can try PINs at all.

## Options
1. Keep ADR-0013 (6 to 12 digits, trivial PINs refused, lock on every close).
2. Allow 4 to 12 digits; treat short PINs, one repeated digit and runs as *weak*: allowed,
   but with a warning; keep the session in memory for a short re-entry after the parent's
   own close.
3. Allow any PIN without a warning; keep the session until the idle lock.
4. Replace the re-entry with a longer idle lock (e.g. 10 minutes).

## Decision
Option 2.

* **PIN rules** (`apps/worker/src/parent/pin.ts`): `KIDBOARD_PARENT_PIN` is 4 to 12 ASCII
  digits. Unset, non-digits, other lengths and the template value keep the editor off as
  before (fail closed). A PIN with fewer than 6 digits, one repeated digit (`1111`) or a
  rising/falling run (`1234`, `987654`) is **weak**: the editor stays on, and the worker
  logs a configuration warning once per isolate. The warning names the rule, never the
  PIN and no digit example (an example could be the family's PIN).
* **The weak flag only behind the right PIN:** the 200 body of `POST /api/parent/unlock`
  carries `weakPin: true` for a weak PIN and nothing otherwise. It is never in
  `/api/config` or in any answer without a session (403 `wrong_pin`, 429, 403
  `parent_locked`): there it would tell a holder of the access token to try `1234` first.
  The web schema treats the field as optional.
* **Warning in the editor:** with `weakPin` the editor screen shows a calm note for
  parents (DE + EN, notice tokens, no alert) that the PIN is easy to guess and that it is
  changed as `KIDBOARD_PARENT_PIN`.
* **Re-entry** (`apps/web/src/parent/ParentGateProvider.tsx`): for 60 seconds counted from
  the successful unlock (not from closing, so re-entering does not extend it), the
  parent's own close ("Done", Cancel, Escape) keeps the session in React state (memory
  only, never storage). Holding the entry again (the 2-second hold stays) within that
  time and before the session's end opens the editor directly with the same session and
  a fresh idle time. A one-shot timer drops the kept session at the end of the window
  (or of the session), so a wall-clock step back after "Done" cannot extend it; a
  hidden tab drops it at once, in case timers sleep. Everything else forgets the session at once, so the next hold shows
  the PIN pad: the idle lock, a hidden tab (also while the session is only kept), the
  editor turned off or the access token wiped (`useLockWhenEditorOff`), the session's end,
  and a session the worker rejected: every 403 `parent_locked` of an editor request
  reports its token to the gate (`gate.forget`, `apps/web/src/editor/sessionRejection.ts`),
  which never keeps that token again, also not through the in-editor PIN pad's Cancel.
  The worker side is unchanged: the session token is valid 15 minutes as before.

## Consequences
* **Guessing time for a random 4-digit PIN** (10,000 values, expected 5,000 tries, all
  10,000 in the worst case), for someone with the access token: the first lockouts take
  15 + 30 + 60 minutes, then every further 5 tries cost 2 hours. 5,000 tries need 999
  lockouts: 105 + 996 × 120 minutes ≈ 119,600 minutes ≈ **83 days (about 12 weeks)** on
  average; 10,000 tries ≈ 239,600 minutes ≈ **166 days (about 5.5 months)** at most. A
  random 5-digit PIN takes about 2.3 years on average, a random 6-digit one about 23
  years (ADR-0013). Spreading the tries over time gains nothing (wrong PINs do not age
  out), and a right PIN by the parents resets the count, which only helps someone who
  already knows the PIN. Rotating `KIDBOARD_ACCESS_TOKEN` ends such an attempt.
* **Weak-class PINs fall at once.** The 4-digit repeated digits and runs are 24 values
  (10 repeated, 7 rising, 7 falling); an attacker tries them first, all 24 within four
  lockouts (15 + 30 + 60 + 120 minutes ≈ 4 hours), and `1234` is usually the very first
  try. A 4-digit date (`DDMM`/`MMDD`, about 366 values) falls in about 3 days on average.
  Families who pick such a PIN accept this; the log and the editor say so, and the docs
  recommend 6 or more random digits.
* **Re-entry on a tablet children use:** within a minute of the unlock, after "Done", a
  child who holds the pencil for 2 seconds gets into the editor without the PIN. Accepted
  as residual risk: the window is short, counted from the unlock, needs the 2-second hold
  (short taps do nothing) and ends with every other lock. A parent who leaves the editor
  open without "Done" already exposed it for up to 3 minutes (idle lock, ADR-0013); a
  parent who wants it closed at once can wait a minute or let the tab go hidden (screen
  off).
* The re-entry is client memory only: it gives a holder of the access token nothing, and
  a reload, another device or another tab always asks for the PIN.
* `/api/config` keeps reporting only `editor: true`; whether the PIN is weak is visible
  only after a right PIN and in the worker log.
