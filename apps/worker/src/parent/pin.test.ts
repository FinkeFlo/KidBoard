import { env as testEnv } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { editorEnabled, parentPinStatus } from "./pin";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("parentPinStatus", () => {
  it.each([
    [undefined, "unset"],
    ["", "unset"],
    ["246813", "valid"],
    ["2468", "weak"], // 4 digits: allowed, but short
    ["97531", "weak"], // 5 digits
    ["0000", "weak"], // one repeated digit
    ["1234", "weak"], // rising run
    ["4321", "weak"], // falling run
    ["000000000000", "weak"],
    ["111111", "weak"],
    ["123456", "weak"],
    ["23456789", "weak"],
    ["987654", "weak"],
    ["543210", "weak"],
    ["123457", "valid"],
    ["121212", "valid"],
    ["135791357913", "valid"], // 12 digits
    ["123", "invalid"], // too short
    ["1", "invalid"],
    ["1234567890123", "invalid"], // too long
    ["12345a", "invalid"],
    ["12a4", "invalid"],
    [" 1234", "invalid"], // no trimming
    ["123456\n", "invalid"],
    ["١٢٣٤", "invalid"], // non-ASCII digits
    ["١٢٣٤٥٦", "invalid"],
    ["REPLACE_ME", "invalid"], // template value
    ["replace_me", "invalid"],
  ] as const)("%j → %s", (raw, expected) => {
    expect(parentPinStatus(raw)).toBe(expected);
  });
});

const ACCESS = "TESTONLY-access-token-not-a-secret-0123456789";

describe("editorEnabled", () => {
  it("needs the D1 binding, a valid PIN and an access token", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const db = testEnv.KIDBOARD_DATA;
    const on = {
      KIDBOARD_DATA: db,
      KIDBOARD_PARENT_PIN: "246813",
      KIDBOARD_ACCESS_TOKEN: ACCESS,
    };
    expect(editorEnabled(on)).toBe(true);
    expect(
      editorEnabled({ KIDBOARD_DATA: db, KIDBOARD_ACCESS_TOKEN: ACCESS }),
    ).toBe(false);
    expect(editorEnabled({ ...on, KIDBOARD_PARENT_PIN: "REPLACE_ME" })).toBe(
      false,
    );
    expect(editorEnabled({ ...on, KIDBOARD_PARENT_PIN: "123" })).toBe(false);
    expect(editorEnabled({ ...on, KIDBOARD_PARENT_PIN: "12a4" })).toBe(false);
    // Weak PINs keep the editor on (ADR-0017).
    expect(editorEnabled({ ...on, KIDBOARD_PARENT_PIN: "1234" })).toBe(true);
    expect(editorEnabled({ ...on, KIDBOARD_PARENT_PIN: "8642" })).toBe(true);
    expect(editorEnabled({ ...on, KIDBOARD_PARENT_PIN: "123456" })).toBe(true);
    expect(
      editorEnabled({
        KIDBOARD_DATA: db,
        KIDBOARD_PARENT_PIN: "1234",
      }),
    ).toBe(false);
    expect(
      editorEnabled({
        KIDBOARD_PARENT_PIN: "246813",
        KIDBOARD_ACCESS_TOKEN: ACCESS,
      }),
    ).toBe(false);
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["the template value", "REPLACE_ME-with-a-long-random-token"],
    ["too short", "TESTONLY-short"],
  ])("stays off (fail closed) with the access token %s", (_, token) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const env = {
      KIDBOARD_DATA: testEnv.KIDBOARD_DATA,
      KIDBOARD_PARENT_PIN: "246813",
      ...(token === undefined ? {} : { KIDBOARD_ACCESS_TOKEN: token }),
    };
    expect(editorEnabled(env)).toBe(false);
  });

  it("warns about each misconfiguration once per isolate without logging the PIN", async () => {
    // A fresh module = a fresh isolate (the warnings are remembered per isolate).
    vi.resetModules();
    const fresh = await import("./pin");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    fresh.editorEnabled({ KIDBOARD_PARENT_PIN: "987" });
    fresh.editorEnabled({ KIDBOARD_PARENT_PIN: "987" });
    fresh.editorEnabled({ KIDBOARD_PARENT_PIN: "1234567890123" });
    // Weak, but the editor is off (no binding, then no token): only the reason it is
    // off, once each; never "the editor is on".
    for (let i = 0; i < 3; i += 1) {
      fresh.editorEnabled({ KIDBOARD_PARENT_PIN: "8642" });
      fresh.editorEnabled({
        KIDBOARD_PARENT_PIN: "8642",
        KIDBOARD_DATA: testEnv.KIDBOARD_DATA,
      });
    }
    // Weak and on: the weak warning, once.
    for (let i = 0; i < 3; i += 1) {
      expect(
        fresh.editorEnabled({
          KIDBOARD_PARENT_PIN: "8642",
          KIDBOARD_DATA: testEnv.KIDBOARD_DATA,
          KIDBOARD_ACCESS_TOKEN: ACCESS,
        }),
      ).toBe(true);
    }
    // A strong PIN, on: nothing more.
    fresh.editorEnabled({
      KIDBOARD_PARENT_PIN: "975318642",
      KIDBOARD_DATA: testEnv.KIDBOARD_DATA,
      KIDBOARD_ACCESS_TOKEN: ACCESS,
    });
    const lines = warn.mock.calls.map((args) => args.join(" "));
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain("KIDBOARD_PARENT_PIN must be 4 to 12 digits");
    expect(lines[1]).toContain("KIDBOARD_DATA is missing");
    expect(lines[2]).toContain(
      "KIDBOARD_ACCESS_TOKEN is not a valid token (32 to 256 characters",
    );
    expect(lines[3]).toContain("KIDBOARD_PARENT_PIN is easy to guess");
    expect(lines[3]).toContain("the editor is on");
    expect(lines.slice(0, 3).join("\n")).not.toContain("the editor is on");
    // Neither the PIN nor any digit (an example in the message could be the PIN).
    expect(lines.join("\n")).not.toMatch(/\d{4}/);
    expect(lines[3]).not.toMatch(/\d/);
  });
});
