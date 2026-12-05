import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { eventFixture } from "../components/fixtures.test-utils";
import {
  PastStrip,
  STRIP_EXTRA_ROW_REM,
  STRIP_MORE_REM,
  stripHeightRem,
  stripIconsThatFit,
  stripPerRow,
  stripRowsNeeded,
  WEEK_STRIP_ROWS_MAX,
} from "./ColumnSummaries";

/** `n` finished events with distinct titles and icons. */
const past = (n: number): ReturnType<typeof eventFixture>[] =>
  Array.from({ length: n }, (_, i) =>
    eventFixture({
      id: `p${String(i)}`,
      title: `Past ${String(i)}`,
      icon: ["🏊", "🏫", "👵", "⚽", "🎹", "🛁", "📖", "🦷", "🥛"][i] ?? "📌",
    }),
  );

/** Makes the strip's icon area report `widthRem` (at a 16px root). */
function stubWidth(widthRem: number): void {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(
        private readonly callback: (
          entries: { contentRect: { width: number } }[],
        ) => void,
      ) {}
      observe(): void {
        this.callback([{ contentRect: { width: widthRem * 16 } }]);
      }
      disconnect(): void {}
    },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("stripIconsThatFit", () => {
  // Day: 1.625rem icons in 1.25em slots (2.03125rem) with 0.375rem gaps.
  const DAY_SLOT = 1.625 * 1.25;
  const DAY_GAP = 0.375;
  // Week: 1.5rem icons in 1.25em slots (1.875rem) with 0.375rem gaps.
  const WEEK_SLOT = 1.5 * 1.25;
  const WEEK_GAP = 0.375;

  it("draws every icon while they fit, without room for a +N", () => {
    const width = 7 * DAY_SLOT + 6 * DAY_GAP;
    expect(stripIconsThatFit(7, 0, width, "day")).toBe(7);
    expect(stripIconsThatFit(0, 0, 0, "day")).toBe(0);
  });

  it("keeps room for +N when not all fit, drawing only whole icons", () => {
    // One rem short of seven: as many as fit beside a +N.
    const width = 7 * DAY_SLOT + 6 * DAY_GAP - 1;
    const fit = stripIconsThatFit(7, 0, width, "day");
    expect(fit).toBe(
      Math.floor((width - STRIP_MORE_REM) / (DAY_SLOT + DAY_GAP)),
    );
    expect(fit * (DAY_SLOT + DAY_GAP) + STRIP_MORE_REM).toBeLessThanOrEqual(
      width,
    );
  });

  it("needs room for the +N of events that have no icon anyway", () => {
    const width = 2 * DAY_SLOT + DAY_GAP;
    expect(stripIconsThatFit(2, 0, width, "day")).toBe(2);
    expect(stripIconsThatFit(2, 3, width, "day")).toBeLessThan(2);
  });

  it("never draws a partial icon or a negative count, at any width", () => {
    for (let width = 0; width <= 30; width += 0.25) {
      for (const variant of ["day", "week"] as const) {
        const fit = stripIconsThatFit(8, 0, width, variant);
        expect(fit).toBeGreaterThanOrEqual(0);
        expect(fit).toBeLessThanOrEqual(8);
      }
    }
  });

  it("draws all icons until measured", () => {
    expect(stripIconsThatFit(8, 2, null, "week")).toBe(8);
    expect(stripIconsThatFit(8, 2, null, "week", 3)).toBe(8);
  });

  it("overview slack (T-60b): eight past events fit the 1280x800 strip with room to spare", () => {
    // The icon area measured at 1280x800 is 19.85rem (German label, the narrower one).
    const area = 19.85;
    expect(stripIconsThatFit(8, 0, area, "day")).toBe(8);
    const needed = 8 * DAY_SLOT + 7 * DAY_GAP;
    expect(area - needed).toBeGreaterThanOrEqual(0.5);
    // A ninth folds into "+N" without clipping: the drawn icons plus the "+N" fit.
    const nine = stripIconsThatFit(9, 0, area, "day");
    expect(nine).toBeLessThan(9);
    expect(nine * (DAY_SLOT + DAY_GAP) + STRIP_MORE_REM).toBeLessThanOrEqual(
      area,
    );
  });

  describe("over several rows (the week's strip)", () => {
    // 4 icons per row: 4 * 1.875 + 3 * 0.375 = 8.625 rem; 2 beside a "+N" (2rem).
    const AREA = 4 * WEEK_SLOT + 3 * WEEK_GAP;

    it("knows how many icons a row holds", () => {
      expect(stripPerRow(AREA, "week")).toBe(4);
      expect(stripPerRow(AREA - 0.01, "week")).toBe(3);
      expect(stripPerRow(0.5, "week")).toBe(0);
      expect(stripPerRow(null, "week")).toBeNull();
    });

    it("draws every icon in as many rows as given, the +N only in the last row", () => {
      expect(stripIconsThatFit(9, 0, AREA, "week", 3)).toBe(9);
      // Two rows: eight icons would fill them, so the ninth and a +N do not fit; the
      // last row keeps room beside the +N (two icons), so 4 + 2 are drawn.
      expect(stripIconsThatFit(9, 0, AREA, "week", 2)).toBe(6);
      // One row is the strip as before.
      expect(stripIconsThatFit(9, 0, AREA, "week", 1)).toBe(
        stripIconsThatFit(9, 0, AREA, "week"),
      );
      // Events without an icon need the +N room, too.
      expect(stripIconsThatFit(8, 2, AREA, "week", 2)).toBe(6);
    });

    it("never draws more than icons given, nor a negative count, at any width and rows", () => {
      for (let width = 0; width <= 20; width += 0.25) {
        for (let rows = 1; rows <= WEEK_STRIP_ROWS_MAX; rows += 1) {
          for (const hidden of [0, 3]) {
            const fit = stripIconsThatFit(11, hidden, width, "week", rows);
            expect(fit).toBeGreaterThanOrEqual(0);
            expect(fit).toBeLessThanOrEqual(11);
            const perRow = stripPerRow(width, "week") ?? 0;
            // Rows hold whole icons: never more than the rows' capacity.
            expect(fit).toBeLessThanOrEqual(rows * perRow);
          }
        }
      }
    });

    it("needs as many rows as the icons take, at most the maximum, one until measured", () => {
      expect(stripRowsNeeded(4, AREA, "week")).toBe(1);
      expect(stripRowsNeeded(5, AREA, "week")).toBe(2);
      expect(stripRowsNeeded(9, AREA, "week")).toBe(3);
      expect(stripRowsNeeded(40, AREA, "week")).toBe(WEEK_STRIP_ROWS_MAX);
      expect(stripRowsNeeded(40, null, "week")).toBe(1);
      expect(stripRowsNeeded(40, 0.5, "week")).toBe(1);
    });

    it("counts the strip's height: the first row is a summary row, every other 2rem", () => {
      expect(stripHeightRem(0)).toBe(0);
      expect(stripHeightRem(1)).toBe(2.25);
      expect(stripHeightRem(3)).toBe(2.25 + 2 * STRIP_EXTRA_ROW_REM);
    });
  });
});

describe("PastStrip", () => {
  it("never clips an icon: a narrow strip draws fewer and counts the rest, naming every title", () => {
    // Room for three day icons and the +N (3 * 2.97 + 2 = 10.9 rem).
    stubWidth(11);
    const items = past(7);
    render(<PastStrip items={items} icons={items} hidden={0} />);
    const strip = screen.getByTestId("past-strip");
    expect(within(strip).getAllByTestId("past-strip-icon")).toHaveLength(3);
    expect(strip).toHaveAttribute("data-drawn", "3");
    const more = within(strip).getByTestId("past-strip-more");
    expect(within(more).getByText("+4")).toHaveAttribute("aria-hidden", "true");
    expect(within(more).getByText("4 more already over")).toHaveClass(
      "sr-only",
    );
    // drawn + counted === folded (nothing hidden silently).
    expect(strip).toHaveAttribute("data-count", String(3 + 4));
    expect(strip).toHaveAccessibleName(
      `Already over: ${new Intl.ListFormat("en", { type: "conjunction" }).format(items.map((event) => event.title))}`,
    );
  });

  it("draws every icon (no +N) when the strip is wide enough", () => {
    stubWidth(40);
    const items = past(7);
    render(<PastStrip items={items} icons={items} hidden={0} />);
    const strip = screen.getByTestId("past-strip");
    expect(within(strip).getAllByTestId("past-strip-icon")).toHaveLength(7);
    expect(within(strip).queryByTestId("past-strip-more")).toBeNull();
  });

  it("adds icons cut for width to those already without one", () => {
    stubWidth(6);
    const items = past(5);
    render(
      <PastStrip
        variant="week"
        items={items}
        icons={items.slice(0, 2)}
        hidden={3}
      />,
    );
    const strip = screen.getByTestId("past-strip");
    const drawn = within(strip).queryAllByTestId("past-strip-icon").length;
    expect(drawn).toBeLessThan(2);
    expect(
      within(strip).getByText(`+${String(5 - drawn)}`),
    ).toBeInTheDocument();
  });

  it("draws the icons in explicit rows and puts the +N at the end of the last one", () => {
    // Four icons per row, two beside the +N: nine icons over two rows is 4 + 2 and +3.
    stubWidth(4 * 1.875 + 3 * 0.375);
    const items = past(9);
    render(
      <PastStrip
        variant="week"
        items={items}
        icons={items}
        hidden={0}
        rows={2}
      />,
    );
    const strip = screen.getByTestId("past-strip");
    expect(strip).toHaveAttribute("data-rows", "2");
    expect(strip).toHaveAttribute("data-drawn", "6");
    const rows = within(strip).getAllByTestId("past-strip-row");
    expect(rows).toHaveLength(2);
    expect(
      within(rows[0] as HTMLElement).getAllByTestId("past-strip-icon"),
    ).toHaveLength(4);
    const last = rows[1] as HTMLElement;
    expect(within(last).getAllByTestId("past-strip-icon")).toHaveLength(2);
    expect(within(last).getByTestId("past-strip-more")).toHaveTextContent("+3");
    // The first row is h-9 (2.25rem), every further one h-8 (2rem).
    expect(rows[0]).toHaveClass("h-9");
    expect(rows[1]).toHaveClass("h-8");
    // drawn + counted === folded, and the name lists every title.
    expect(strip).toHaveAttribute("data-count", "9");
    expect(strip).toHaveAccessibleName(
      `Already over: ${new Intl.ListFormat("en", { type: "conjunction" }).format(items.map((event) => event.title))}`,
    );
  });

  it("takes the width the caller measured, not its own", () => {
    // Own area says 40rem (room for all), the caller's says 4.5rem (two icons beside +N).
    stubWidth(40);
    const items = past(5);
    render(
      <PastStrip
        variant="week"
        items={items}
        icons={items}
        hidden={0}
        areaRem={4.5}
      />,
    );
    const strip = screen.getByTestId("past-strip");
    expect(strip).toHaveAttribute("data-drawn", "1");
    expect(within(strip).getByTestId("past-strip-more")).toHaveTextContent(
      "+4",
    );
  });

  it("puts a +N on a row of its own when the last icon row has no room beside it", () => {
    // Area for two icons per row (4.125rem) but one beside +N: two icons fill row one,
    // the +N would not fit next to them, so it takes the second row.
    stubWidth(2 * 1.875 + 0.375);
    const items = past(2);
    render(
      <PastStrip
        variant="week"
        items={items}
        icons={items}
        hidden={3}
        rows={2}
      />,
    );
    const strip = screen.getByTestId("past-strip");
    expect(strip).toHaveAttribute("data-rows", "2");
    const rows = within(strip).getAllByTestId("past-strip-row");
    expect(
      within(rows[0] as HTMLElement).getAllByTestId("past-strip-icon"),
    ).toHaveLength(2);
    expect(
      within(rows[1] as HTMLElement).getByTestId("past-strip-more"),
    ).toHaveTextContent("+3");
  });
});
