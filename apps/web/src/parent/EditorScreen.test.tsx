import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { applyLocale } from "../i18n";
import de from "../i18n/locales/de.json";
import en from "../i18n/locales/en.json";
import { EditorScreen } from "./EditorScreen";
import { fakeGate, renderWithGate } from "./gate.test-utils";

afterEach(() => {
  applyLocale("en");
});

describe("EditorScreen", () => {
  it("is a labelled modal surface with the placeholder and focus inside", () => {
    renderWithGate(<EditorScreen />, fakeGate({ stage: "editor" }));
    const dialog = screen.getByRole("dialog", { name: en.parent.editor.title });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveFocus();
    expect(screen.getByTestId("editor-content")).toHaveTextContent(
      en.parent.editor.placeholder,
    );
  });

  it("renders the editor content instead of the placeholder", () => {
    renderWithGate(
      <EditorScreen>
        <p>{"content"}</p>
      </EditorScreen>,
      fakeGate({ stage: "editor" }),
    );
    expect(screen.getByTestId("editor-content")).toHaveTextContent("content");
    expect(
      screen.queryByText(en.parent.editor.placeholder),
    ).not.toBeInTheDocument();
  });

  it("shows no PIN hint with a strong PIN", () => {
    renderWithGate(
      <EditorScreen />,
      fakeGate({
        stage: "editor",
        session: {
          token: "t",
          lockAt: Number.MAX_SAFE_INTEGER,
          weakPin: false,
        },
      }),
    );
    expect(screen.queryByTestId("weak-pin-hint")).toBeNull();
  });

  it("with a weak PIN, says calmly that it is easy to guess and how to change it, in both locales (ADR-0017)", () => {
    renderWithGate(
      <EditorScreen />,
      fakeGate({
        stage: "editor",
        session: { token: "t", lockAt: Number.MAX_SAFE_INTEGER, weakPin: true },
      }),
    );
    const hint = screen.getByTestId("weak-pin-hint");
    const name = "KIDBOARD_PARENT_PIN";
    expect(hint).toHaveTextContent(
      en.parent.editor.weakPin.replace("{{name}}", name),
    );
    expect(hint).toHaveTextContent(/easy to guess/);
    // Calm: the notice tokens, not an alert or the danger colour.
    expect(hint).toHaveClass("bg-notice", "text-on-notice");
    expect(hint).not.toHaveAttribute("role");
    act(() => {
      applyLocale("de");
    });
    expect(hint).toHaveTextContent(
      de.parent.editor.weakPin.replace("{{name}}", name),
    );
    expect(hint).toHaveTextContent(/leicht zu erraten/);
  });

  it("locks on Done with a 64 px button, in both locales", () => {
    const gate = fakeGate({ stage: "editor" });
    renderWithGate(<EditorScreen />, gate);
    act(() => {
      applyLocale("de");
    });
    const done = screen.getByRole("button", { name: de.parent.editor.done });
    expect(done).toHaveClass("min-h-touch");
    fireEvent.click(done);
    expect(gate.close).toHaveBeenCalledTimes(1);
  });
});
