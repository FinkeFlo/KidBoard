// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  BRING_EXTRA_REM,
  type EventStatus,
  TILE_HEIGHT_REM,
} from "../components/EventTile";
import { bringAreaRem } from "../day/BringArea";
import { COLUMN_GAP_REM, SUMMARY_ROW_REM } from "../day/columnCapacity";
import {
  STRIP_EXTRA_ROW_REM,
  stripHeightRem,
  stripRowsNeeded,
  WEEK_STRIP_ROWS_MAX,
} from "../day/ColumnSummaries";
import {
  fitWeekColumn,
  WEEK_LIST_PAD_REM,
  WEEK_SIZES,
  WEEK_WIDE_SIZES,
  weekBringRows,
  type WeekFit,
  weekListRem,
  weekRowsRem,
} from "./weekCapacity";

const WEEK = TILE_HEIGHT_REM.week;
const DENSE = TILE_HEIGHT_REM["week-dense"];
const SMALL = TILE_HEIGHT_REM["week-small"];
const SLIM = TILE_HEIGHT_REM["week-slim"];
const WIDE = TILE_HEIGHT_REM["week-wide"];
const WIDE_SLIM = TILE_HEIGHT_REM["week-wide-slim"];
/** Both ladders: the six narrow columns and today's wider one. */
const LADDERS = [WEEK_SIZES, WEEK_WIDE_SIZES] as const;

interface Item {
  id: number;
  status: EventStatus;
}

/** `n` upcoming items, most important first. */
const list = (n: number, status: EventStatus = "upcoming"): Item[] =>
  Array.from({ length: n }, (_, id) => ({ id, status }));
const ids = (items: readonly Item[]): number[] => items.map((item) => item.id);
/** Height of `tiles` tiles plus `summaries` summary rows, with the gaps between. */
const rows = (tiles: number, tile: number, summaries = 0): number => {
  const count = tiles + summaries;
  return count === 0
    ? 0
    : tiles * tile + summaries * SUMMARY_ROW_REM + (count - 1) * COLUMN_GAP_REM;
};
/**
 * A day like today's week column: upcoming ones first, then `past` finished ones (the
 * ranking puts finished events last).
 */
const today = (upcoming: number, past: number): Item[] => [
  ...list(upcoming),
  ...Array.from({ length: past }, (_, i) => ({
    id: upcoming + i,
    status: "past" as const,
  })),
];

describe("fitWeekColumn", () => {
  it("steps from the normal to the dense, the small and the slim week size", () => {
    expect(WEEK_SIZES).toEqual([
      "week",
      "week-dense",
      "week-small",
      "week-slim",
    ]);
    expect(DENSE).toBeLessThan(WEEK);
    expect(SMALL).toBeLessThan(DENSE);
    expect(SLIM).toBeLessThan(SMALL);
  });

  it("steps today's wider column from two-line to one-line wide tiles", () => {
    expect(WEEK_WIDE_SIZES).toEqual([
      "week-wide",
      "week-wide-dense",
      "week-wide-slim",
    ]);
    const heights = WEEK_WIDE_SIZES.map((size) => TILE_HEIGHT_REM[size]);
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
    expect(new Set(heights).size).toBe(heights.length);
    // The picture beside the text: every wide step is lower than the narrow normal tile.
    expect(WIDE).toBeLessThan(WEEK);
  });

  it("shows everything until the column is measured", () => {
    expect(fitWeekColumn(list(3), null)).toEqual({
      size: "week",
      visible: list(3),
      past: [],
      hidden: [],
      stripRows: 0,
    });
    expect(fitWeekColumn(list(7), null).size).toBe("week-dense");
    expect(fitWeekColumn(list(7), null).hidden).toEqual([]);
    // Today's ladder: its own first and second step.
    expect(fitWeekColumn(list(3), null, [], WEEK_WIDE_SIZES).size).toBe(
      "week-wide",
    );
    expect(fitWeekColumn(list(7), null, [], WEEK_WIDE_SIZES).size).toBe(
      "week-wide-dense",
    );
  });

  it("has no +N when all tiles fit, however many (no fixed count)", () => {
    const fit = fitWeekColumn(list(5), rows(5, DENSE));
    expect(fit.visible).toHaveLength(5);
    expect(fit.hidden).toEqual([]);
    // Exactly full at the normal size: still no +N.
    expect(fitWeekColumn(list(4), rows(4, WEEK))).toMatchObject({
      size: "week",
      hidden: [],
    });
  });

  it("decides by space alone: six or more events stay normal while they fit", () => {
    expect(fitWeekColumn(list(7), rows(7, WEEK)).size).toBe("week");
  });

  it("goes dense before it hides: five events that do not fit at the normal size", () => {
    const height = rows(5, DENSE);
    expect(rows(5, WEEK)).toBeGreaterThan(height);
    expect(fitWeekColumn(list(5), height)).toMatchObject({
      size: "week-dense",
      hidden: [],
    });
  });

  it("keeps finished events as receded tiles while everything fits", () => {
    const items = today(2, 2);
    const fit = fitWeekColumn(items, rows(4, WEEK));
    expect(fit).toMatchObject({ size: "week", past: [], hidden: [] });
    expect(ids(fit.visible)).toEqual([0, 1, 2, 3]);
  });

  it("folds every finished event into the strip before an upcoming one is hidden", () => {
    // Room for 3 normal tiles plus the strip, not for all 6 tiles.
    const items = today(3, 3);
    const fit = fitWeekColumn(items, rows(3, WEEK, 1));
    expect(fit.size).toBe("week");
    expect(ids(fit.visible)).toEqual([0, 1, 2]);
    expect(ids(fit.past)).toEqual([3, 4, 5]);
    expect(fit.hidden).toEqual([]);
  });

  it("folds the finished events first, then shrinks, then hides the least important", () => {
    const items = today(5, 4);
    // Dense tiles for all five upcoming ones plus the strip.
    const shrunk = fitWeekColumn(items, rows(5, DENSE, 1));
    expect(shrunk.size).toBe("week-dense");
    expect(ids(shrunk.visible)).toEqual([0, 1, 2, 3, 4]);
    expect(shrunk.past).toHaveLength(4);
    expect(shrunk.hidden).toEqual([]);
    // Small, then slim tiles before anything is hidden.
    expect(fitWeekColumn(items, rows(5, SMALL, 1))).toMatchObject({
      size: "week-small",
      hidden: [],
    });
    expect(fitWeekColumn(items, rows(5, SLIM, 1))).toMatchObject({
      size: "week-slim",
      hidden: [],
    });
    // Room for three slim tiles, the strip and "+N": the last two upcoming are summed up.
    const hidden = fitWeekColumn(items, rows(3, SLIM, 2));
    expect(hidden.size).toBe("week-slim");
    expect(ids(hidden.visible)).toEqual([0, 1, 2]);
    expect(ids(hidden.hidden)).toEqual([3, 4]);
    expect(hidden.past).toHaveLength(4);
    // A finished event never takes a slot while an upcoming one is hidden.
    expect(hidden.visible.every((item) => item.status !== "past")).toBe(true);
  });

  it("sums up the least important events, keeping room for the +N row", () => {
    const height = rows(3, SLIM, 1);
    const fit = fitWeekColumn(list(8), height);
    expect(fit.size).toBe("week-slim");
    expect(ids(fit.visible)).toEqual([0, 1, 2]);
    expect(ids(fit.hidden)).toEqual([3, 4, 5, 6, 7]);
    expect(fit.past).toEqual([]);
  });

  it("never loses an event and never exceeds the height, for every height and mix", () => {
    for (const sizes of LADDERS)
      for (let count = 0; count <= 12; count += 1) {
        for (let pastCount = 0; pastCount <= count; pastCount += 3) {
          const items = today(count - pastCount, pastCount);
          for (let height = 0; height <= 40; height += 0.25) {
            const fit = fitWeekColumn(items, height, [], sizes);
            expect(sizes).toContain(fit.size);
            expect(
              ids([...fit.visible, ...fit.past, ...fit.hidden]).sort(
                (a, b) => a - b,
              ),
            ).toEqual(ids(items));
            // Past events are either all tiles (nothing folded or hidden) or all folded.
            if (fit.past.length > 0) {
              expect(fit.past).toHaveLength(pastCount);
            }
            if (fit.hidden.length > 0) {
              expect(fit.visible.some((item) => item.status === "past")).toBe(
                false,
              );
            }
            const summaries =
              (fit.past.length > 0 ? 1 : 0) + (fit.hidden.length > 0 ? 1 : 0);
            const used = rows(
              fit.visible.length,
              TILE_HEIGHT_REM[fit.size],
              summaries,
            );
            // A column too short even for one tile shows only the summaries (they may
            // not fit below ~5 rem; nothing smaller exists).
            if (height >= 2 * SUMMARY_ROW_REM + COLUMN_GAP_REM) {
              expect(used).toBeLessThanOrEqual(height + 1e-6);
            }
          }
        }
      }
  });

  it("sums up only when one more slim tile would not fit (no +N above free space)", () => {
    for (let tiles = 1; tiles <= 7; tiles += 1) {
      // Just too short for one more tile next to the "+N" row: exactly `tiles` stay.
      const short = rows(tiles + 1, SLIM, 1) - 0.01;
      const fit = fitWeekColumn(list(tiles + 3), short);
      expect(fit.visible).toHaveLength(tiles);
      // The space left below is less than one more tile with its gap.
      expect(short - rows(tiles, SLIM, 1)).toBeLessThan(SLIM + COLUMN_GAP_REM);
      // With room for that tile, it is shown.
      expect(
        fitWeekColumn(list(tiles + 3), rows(tiles + 1, SLIM, 1)).visible,
      ).toHaveLength(tiles + 1);
    }
  });

  it("keeps a busy today whole in its wider column when the strip and six slim tiles fit", () => {
    // Two finished, six upcoming (one all-day) in a 23.8 rem list: 2.25 + 6 * 3 + 6 * 0.5.
    const fit = fitWeekColumn(today(6, 2), 23.8, [], WEEK_WIDE_SIZES);
    expect(fit.size).toBe("week-wide-slim");
    expect(fit.visible).toHaveLength(6);
    expect(fit.past).toHaveLength(2);
    expect(fit.hidden).toEqual([]);
    // Four finished, four upcoming keep the two-line tiles.
    expect(fitWeekColumn(today(4, 4), 23.8, [], WEEK_WIDE_SIZES)).toMatchObject(
      { size: "week-wide", hidden: [] },
    );
    // The same day in a narrow column of that height needs one "+N" more.
    expect(fitWeekColumn(today(6, 2), 23.8).hidden).toHaveLength(1);
  });

  it("sums up in today's column only when one more wide slim tile would not fit", () => {
    for (let tiles = 1; tiles <= 7; tiles += 1) {
      const short = rows(tiles + 1, WIDE_SLIM, 1) - 0.01;
      const fit = fitWeekColumn(list(tiles + 3), short, [], WEEK_WIDE_SIZES);
      expect(fit).toMatchObject({ size: "week-wide-slim" });
      expect(fit.visible).toHaveLength(tiles);
      expect(
        fitWeekColumn(
          list(tiles + 3),
          rows(tiles + 1, WIDE_SLIM, 1),
          [],
          WEEK_WIDE_SIZES,
        ).visible,
      ).toHaveLength(tiles + 1);
    }
  });

  it("shows only +N in a column too short for one tile", () => {
    const fit = fitWeekColumn(list(3), SUMMARY_ROW_REM + 0.5);
    expect(fit.visible).toEqual([]);
    expect(ids(fit.hidden)).toEqual([0, 1, 2]);
  });

  it("handles a day of only finished events that does not fit", () => {
    const fit = fitWeekColumn(list(4, "past"), SUMMARY_ROW_REM + 0.5);
    expect(fit).toMatchObject({ visible: [], hidden: [] });
    expect(fit.past).toHaveLength(4);
  });
});

describe("fitWeekColumn with bring lists", () => {
  it.for(LADDERS)(
    "every week size grows by a chip row for a tile with a bring list, and keeps its order (ladder %#)",
    (sizes) => {
      const withChips = sizes.map(
        (size) => TILE_HEIGHT_REM[size] + BRING_EXTRA_REM[size],
      );
      for (const size of sizes) {
        expect(BRING_EXTRA_REM[size]).toBeGreaterThan(0);
      }
      expect(withChips).toEqual([...withChips].sort((a, b) => b - a));
    },
  );

  it("counts the chip row of exactly the tiles that show one", () => {
    const items = list(3);
    const plain = weekRowsRem(items, "week", 0);
    expect(plain).toBe(rows(3, WEEK));
    expect(weekRowsRem(items, "week", 0, items.slice(0, 1)) - plain).toBe(
      BRING_EXTRA_REM.week,
    );
    expect(weekRowsRem([], "week", 2)).toBe(rows(0, WEEK, 2));
  });

  it("steps down sooner when tiles carry chips, without a +N while they fit", () => {
    const items = list(3);
    // Three dense tiles with chip rows fit; three plain normal ones would too.
    const height = rows(3, DENSE + BRING_EXTRA_REM["week-dense"]);
    expect(rows(3, WEEK + BRING_EXTRA_REM.week)).toBeGreaterThan(height);
    expect(fitWeekColumn(items, height).size).toBe("week");
    const fit = fitWeekColumn(items, height, items);
    expect(fit.size).toBe("week-dense");
    expect(fit.hidden).toEqual([]);
  });

  it("sweep with bring lists: never loses an event, never exceeds the height, +N only when one more tile would not fit", () => {
    const masks: ((index: number) => boolean)[] = [
      () => true,
      (index) => index % 2 === 1,
      (index) => index === 0,
    ];
    for (const sizes of LADDERS)
      for (let count = 0; count <= 12; count += 1) {
        const smallest = sizes[sizes.length - 1] ?? "week-slim";
        for (let pastCount = 0; pastCount <= count; pastCount += 3) {
          const items = today(count - pastCount, pastCount);
          for (const mask of masks) {
            const bring = items.filter(
              (item, index) => mask(index) && item.status !== "past",
            );
            for (let height = 0; height <= 40; height += 0.25) {
              const fit = fitWeekColumn(items, height, bring, sizes);
              expect(
                ids([...fit.visible, ...fit.past, ...fit.hidden]).sort(
                  (a, b) => a - b,
                ),
              ).toEqual(ids(items));
              const summaries =
                (fit.past.length > 0 ? 1 : 0) + (fit.hidden.length > 0 ? 1 : 0);
              const used = weekRowsRem(fit.visible, fit.size, summaries, bring);
              const slimWithChips =
                TILE_HEIGHT_REM[smallest] + BRING_EXTRA_REM[smallest];
              if (
                height >=
                slimWithChips + 2 * SUMMARY_ROW_REM + 2 * COLUMN_GAP_REM
              ) {
                expect(used).toBeLessThanOrEqual(height + 1e-6);
              }
              if (fit.hidden.length > 0) {
                expect(fit.size).toBe(smallest);
                // One more tile (the next hidden one) would not have fitted.
                const more = [...fit.visible, fit.hidden[0]].flatMap((item) =>
                  item === undefined ? [] : [item],
                );
                const rest = fit.hidden.length > 1 ? 1 : 0;
                expect(
                  weekRowsRem(
                    more,
                    smallest,
                    (fit.past.length > 0 ? 1 : 0) + rest,
                    bring,
                  ),
                ).toBeGreaterThan(height + 1e-6);
              }
            }
          }
        }
      }
  });
});

describe("fitWeekColumn: the done strip grows into free height (T-60b)", () => {
  // Four icons per row (4 * 1.875 + 3 * 0.375 = 8.625 rem of icon area).
  const AREA = 8.625;

  it("counts a taller strip in the column's height", () => {
    const tiles = list(2);
    const base = weekRowsRem(tiles, "week-wide", 1);
    expect(weekRowsRem(tiles, "week-wide", 1, [], 2)).toBeCloseTo(
      base + 2 * STRIP_EXTRA_ROW_REM,
      6,
    );
    // The strip is one list item: the extra rows add no gaps.
    expect(stripHeightRem(3)).toBe(SUMMARY_ROW_REM + 2 * STRIP_EXTRA_ROW_REM);
  });

  it("an evening with one upcoming tile and nine finished events gets three rows", () => {
    const items = today(1, 9);
    // 21.75 rem: plenty above the strip and one wide tile (2.25 + 0.5 + 4.75 = 7.5 rem).
    const fit = fitWeekColumn(items, 21.75, [], WEEK_WIDE_SIZES, AREA);
    expect(fit.size).toBe("week-wide");
    expect(fit.past).toHaveLength(9);
    expect(fit.stripRows).toBe(3);
    expect(stripRowsNeeded(9, AREA, "week")).toBe(3);
  });

  it("grows only by what the tiles leave over, one whole row at a time", () => {
    const items = today(2, 9);
    const base = rows(2, WIDE, 1);
    // Not all eleven fit as tiles (57.25 rem), so the strip takes the finished nine.
    expect(rows(11, WIDE)).toBeGreaterThan(base + 3 * STRIP_EXTRA_ROW_REM);
    const stripRows = (height: number): number =>
      fitWeekColumn(items, height, [], WEEK_WIDE_SIZES, AREA).stripRows;
    // No room for an extra row (one 2rem row needs 2rem above the base).
    expect(stripRows(base + STRIP_EXTRA_ROW_REM - 0.01)).toBe(1);
    expect(stripRows(base + STRIP_EXTRA_ROW_REM)).toBe(2);
    expect(stripRows(base + 2 * STRIP_EXTRA_ROW_REM - 0.01)).toBe(2);
    expect(stripRows(base + 2 * STRIP_EXTRA_ROW_REM)).toBe(3);
    // Never more than the maximum, however much height is free.
    expect(stripRows(rows(11, WIDE) - 0.01)).toBe(WEEK_STRIP_ROWS_MAX);
  });

  it("takes no more rows than its icons need", () => {
    // Four finished events fit one row of four icons: no second row, however high.
    expect(
      fitWeekColumn(today(3, 4), 30, [], WEEK_WIDE_SIZES, AREA).stripRows,
    ).toBe(1);
    expect(
      fitWeekColumn(today(3, 5), 30, [], WEEK_WIDE_SIZES, AREA).stripRows,
    ).toBe(2);
  });

  it("stays one row until the width is measured, and has none without a strip", () => {
    expect(
      fitWeekColumn(today(3, 9), 30, [], WEEK_WIDE_SIZES, null).stripRows,
    ).toBe(1);
    expect(
      fitWeekColumn(list(3), 100, [], WEEK_WIDE_SIZES, AREA).stripRows,
    ).toBe(0);
    // Every event fits as a tile: finished ones stay tiles, no strip at all.
    expect(
      fitWeekColumn(today(2, 2), 100, [], WEEK_WIDE_SIZES, AREA),
    ).toMatchObject({ past: [], stripRows: 0 });
  });

  it("never costs a tile or the +N its slot: the same fit as with a one-row strip, for every height and mix", () => {
    let grown = 0;
    for (const sizes of LADDERS)
      for (let count = 1; count <= 12; count += 1) {
        for (let pastCount = 1; pastCount <= count; pastCount += 2) {
          const items = today(count - pastCount, pastCount);
          const bring = items.filter((_, index) => index % 2 === 0);
          for (let height = 0; height <= 40; height += 0.25) {
            const tall = fitWeekColumn(items, height, bring, sizes, AREA);
            const flat = fitWeekColumn(items, height, bring, sizes, null);
            // Tiles, folded events and "+N" are decided as before.
            expect(tall.size).toBe(flat.size);
            expect(ids(tall.visible)).toEqual(ids(flat.visible));
            expect(ids(tall.past)).toEqual(ids(flat.past));
            expect(ids(tall.hidden)).toEqual(ids(flat.hidden));
            // Nothing lost.
            expect(
              ids([...tall.visible, ...tall.past, ...tall.hidden]).sort(
                (a, b) => a - b,
              ),
            ).toEqual(ids(items));
            if (tall.past.length === 0) {
              expect(tall.stripRows).toBe(0);
              continue;
            }
            expect(tall.stripRows).toBeGreaterThanOrEqual(1);
            if (tall.stripRows > 1) grown += 1;
            expect(tall.stripRows).toBeLessThanOrEqual(
              stripRowsNeeded(tall.past.length, AREA, "week"),
            );
            // The taller strip fits wherever the one-row column fit.
            const summaries = 1 + (tall.hidden.length > 0 ? 1 : 0);
            const flatUsed = weekRowsRem(
              tall.visible,
              tall.size,
              summaries,
              bring,
            );
            const used = weekRowsRem(
              tall.visible,
              tall.size,
              summaries,
              bring,
              tall.stripRows - 1,
            );
            if (flatUsed <= height + 1e-6) {
              expect(used).toBeLessThanOrEqual(height + 1e-6);
            } else {
              // A column too short even for its tiles: no extra rows on top.
              expect(tall.stripRows).toBe(1);
            }
            // And it takes every row it may: one more would not fit (or is not needed).
            if (
              tall.stripRows < stripRowsNeeded(tall.past.length, AREA, "week")
            ) {
              expect(used + STRIP_EXTRA_ROW_REM).toBeGreaterThan(height + 1e-6);
            }
          }
        }
      }
    // The sweep is not vacuous: strips did grow at some heights.
    expect(grown).toBeGreaterThan(50);
  });
});

describe("weekBringRows: today's 🎒 area takes only what the tiles leave over (T-60c)", () => {
  const same = (a: WeekFit<Item>, b: WeekFit<Item>): boolean =>
    a.size === b.size &&
    a.visible.length === b.visible.length &&
    a.past.length === b.past.length &&
    a.hidden.length === b.hidden.length;

  it("the list is the body less the gap, the area and the list's padding", () => {
    expect(weekListRem(30, 1, "tomorrow")).toBeCloseTo(
      30 -
        COLUMN_GAP_REM -
        bringAreaRem(1, "tomorrow", "week") -
        WEEK_LIST_PAD_REM,
    );
    expect(
      weekListRem(30, 1, "tomorrow") - weekListRem(30, 2, "tomorrow"),
    ).toBe(
      bringAreaRem(2, "tomorrow", "week") - bringAreaRem(1, "tomorrow", "week"),
    );
  });

  it("no area without groups; one row per group until measured", () => {
    expect(weekBringRows(0, "tomorrow", 30, list(2))).toBe(0);
    expect(weekBringRows(3, "tomorrow", null, list(2))).toBe(3);
  });

  it("an empty evening gives every group a row; a column too short keeps one", () => {
    // Two upcoming tiles and room to spare: three rows.
    expect(weekBringRows(3, "tomorrow", 30, list(2))).toBe(3);
    // Not even one tile beside a one-row area: still one row, never none.
    expect(weekBringRows(3, "tomorrow", 2, list(4))).toBe(1);
  });

  it("grows a row only when the fit keeps the same size and tiles (not a slim tile less)", () => {
    // Three wide tiles fit exactly with a one-row area (body = tiles + one-row area); a
    // second row would push them down a step, so the area keeps one row.
    const tiles = rows(3, WIDE);
    const body =
      tiles +
      COLUMN_GAP_REM +
      bringAreaRem(1, "today", "week") +
      WEEK_LIST_PAD_REM;
    expect(
      fitWeekColumn(list(3), weekListRem(body, 1, "today"), [], WEEK_WIDE_SIZES)
        .size,
    ).toBe("week-wide");
    expect(weekBringRows(2, "today", body, list(3))).toBe(1);
    // With the height of one more row on top, the second row fits beside the same tiles.
    const extra =
      bringAreaRem(2, "today", "week") - bringAreaRem(1, "today", "week");
    expect(weekBringRows(2, "today", body + extra, list(3))).toBe(2);
    expect(weekBringRows(2, "today", body + extra - 0.01, list(3))).toBe(1);
  });

  it("in an evening column with free height, the area's rows come before the done strip's extra rows", () => {
    // One upcoming tile and nine finished events in a narrow strip area: the strip would
    // like three rows.
    const items = today(1, 9);
    const stripArea = 4;
    expect(stripRowsNeeded(9, stripArea, "week")).toBe(3);
    const fit = (areaRows: number, body: number): WeekFit<Item> =>
      fitWeekColumn(
        items,
        weekListRem(body, areaRows, "tomorrow"),
        [],
        WEEK_WIDE_SIZES,
        stripArea,
      );
    // A body where a one-row area leaves the strip all three rows.
    const body =
      WIDE +
      COLUMN_GAP_REM +
      stripHeightRem(3) +
      COLUMN_GAP_REM +
      bringAreaRem(1, "tomorrow", "week") +
      WEEK_LIST_PAD_REM;
    expect(fit(1, body).stripRows).toBe(3);
    // Three groups: the area takes the second row although the strip then shrinks …
    const granted = weekBringRows(
      3,
      "tomorrow",
      body,
      items,
      [],
      WEEK_WIDE_SIZES,
      stripArea,
    );
    expect(granted).toBe(2);
    // … the strip rows fall as the area grows, the tiles and the folded events stay.
    const one = fit(1, body);
    const two = fit(2, body);
    expect(two.stripRows).toBeLessThan(one.stripRows);
    expect(two.stripRows).toBe(1);
    expect(two.size).toBe(one.size);
    expect(ids(two.visible)).toEqual(ids(one.visible));
    expect(two.past).toHaveLength(9);
    expect(two.hidden).toEqual(one.hidden);
    // A third row would cost the tile its step: not granted.
    expect(fit(3, body).size).not.toBe(one.size);
    // With one group the strip keeps its three rows.
    expect(
      weekBringRows(1, "tomorrow", body, items, [], WEEK_WIDE_SIZES, stripArea),
    ).toBe(1);
  });

  it("for every height and mix: at least one row, the same fit as with one row, and no row more possible", () => {
    for (const sizes of LADDERS) {
      for (const total of [0, 1, 3, 5, 8, 12]) {
        for (const past of [0, 2, 4]) {
          const items = today(total, past);
          const bring = items.filter((item) => item.id % 3 === 0);
          for (const groups of [1, 2, 4]) {
            for (let tenths = 0; tenths <= 400; tenths += 5) {
              const body = tenths / 10;
              const label = `${String(total)}/${String(past)} ${String(groups)} groups ${String(body)}rem`;
              const count = weekBringRows(
                groups,
                "tomorrow",
                body,
                items,
                bring,
                sizes,
                12,
              );
              expect(count, label).toBeGreaterThanOrEqual(1);
              expect(count, label).toBeLessThanOrEqual(groups);
              const fit = (rowsUsed: number): WeekFit<Item> =>
                fitWeekColumn(
                  items,
                  weekListRem(body, rowsUsed, "tomorrow"),
                  bring,
                  sizes,
                  12,
                );
              const shown = fit(count);
              expect(same(shown, fit(1)), label).toBe(true);
              // Beyond one row the list's content (with a one-row strip) still fits.
              if (count > 1) {
                const summaries =
                  (shown.past.length > 0 ? 1 : 0) +
                  (shown.hidden.length > 0 ? 1 : 0);
                expect(
                  weekRowsRem(shown.visible, shown.size, summaries, bring),
                  label,
                ).toBeLessThanOrEqual(
                  weekListRem(body, count, "tomorrow") + 1e-6,
                );
              }
              if (count < groups) {
                const more = fit(count + 1);
                const summaries =
                  (more.past.length > 0 ? 1 : 0) +
                  (more.hidden.length > 0 ? 1 : 0);
                expect(
                  !same(more, fit(1)) ||
                    weekRowsRem(more.visible, more.size, summaries, bring) >
                      weekListRem(body, count + 1, "tomorrow") + 1e-6,
                  label,
                ).toBe(true);
              }
            }
          }
        }
      }
    }
  });
});
