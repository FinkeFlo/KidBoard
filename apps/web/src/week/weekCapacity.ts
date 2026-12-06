import { type EventStatus, type TileSize } from "../components/EventTile";
import { bringAreaRem } from "../day/BringArea";
import type { BringWhen } from "../day/buildBringReminder";
import {
  COLUMN_GAP_REM,
  SUMMARY_ROW_REM,
  tileHeightRem,
} from "../day/columnCapacity";
import { DENSE_FROM } from "../day/columnLayout";
import { STRIP_EXTRA_ROW_REM, stripRowsNeeded } from "../day/ColumnSummaries";

/** Tile sizes of a narrow week column, largest first: the steps it shrinks through. */
export const WEEK_SIZES: readonly TileSize[] = [
  "week",
  "week-dense",
  "week-small",
  "week-slim",
];

/**
 * Tile sizes of today's wider week column, largest first: the emoji beside the text, so
 * a title keeps two lines in the first two steps.
 */
export const WEEK_WIDE_SIZES: readonly TileSize[] = [
  "week-wide",
  "week-wide-dense",
  "week-wide-slim",
];

export interface WeekFit<T> {
  size: TileSize;
  /** Items that get a tile, in the order given (the most important first). */
  visible: T[];
  /**
   * Past events folded into the "done" strip (only today has them), in the order given.
   * Empty while every event of the column gets a tile.
   */
  past: T[];
  /** Upcoming items without a tile: they are summed up in a "+N" row. */
  hidden: T[];
  /**
   * Rows of the "done" strip: 0 without one, else one plus as many extra rows
   * ({@link STRIP_EXTRA_ROW_REM} each) as the height left over by the tiles allows,
   * up to what its icons need. Never takes height a tile or the "+N" row needs.
   */
  stripRows: number;
}

/**
 * Height in rem of a week column showing `tiles` at `size` plus `summaries` summary rows
 * ("done" strip, "+N"), with the gaps between the rows; tiles in `bring` (those showing
 * a bring list) are counted with their chip row. A "done" strip of more than one row
 * counts `stripExtraRows` further rows of {@link STRIP_EXTRA_ROW_REM} (it is one list
 * item, so no further gaps); only meaningful with the strip among the `summaries`.
 */
export function weekRowsRem<T>(
  tiles: readonly T[],
  size: TileSize,
  summaries: number,
  bring: readonly T[] = [],
  stripExtraRows = 0,
): number {
  const rows = tiles.length + summaries;
  if (rows === 0) return 0;
  const tileRem = tiles.reduce(
    (sum, item) => sum + tileHeightRem(size, false, bring.includes(item)),
    0,
  );
  return (
    tileRem +
    summaries * SUMMARY_ROW_REM +
    Math.max(0, stripExtraRows) * STRIP_EXTRA_ROW_REM +
    (rows - 1) * COLUMN_GAP_REM
  );
}

/**
 * How many tiles a week column can show, decided by its measured height (`heightRem`,
 * `null` until measured: show everything). `items` come most important first; `bring`
 * are the ones whose tile shows a bring list (taller by its chip row); `sizes` is the
 * column's ladder ({@link WEEK_SIZES}, or {@link WEEK_WIDE_SIZES} for today's wider
 * column); `stripAreaRem` is the width of the "done" strip's icon area (`null`: not
 * measured, then the strip stays one row). The same steps as the overview's columns
 * (`fitColumn`), taking the first that fits:
 *
 * 1. every event as a tile at the normal size (past ones receded);
 * 2. otherwise *all* past events fold into the "done" strip (so a finished event never
 *    takes a slot an upcoming one needs), and the upcoming tiles shrink step by step
 *    (`sizes`; narrow: stacked with a two-line title, stacked with a one-line title, the
 *    same smaller, then a small emoji beside the title above the time; wide: the emoji
 *    beside a two-line title, the same smaller, then beside a one-line title; every step
 *    keeps the title where the column is wide enough);
 * 3. only then the least important upcoming events are summed up in "+N", at the
 *    smallest size, with the largest number of tiles that still leaves room for it.
 *
 * Tiles and "+N" are decided with a one-row strip. Only then the height still left over
 * grows the strip: one more row ({@link STRIP_EXTRA_ROW_REM}) at a time, up to the rows
 * its icons need (`stripRowsNeeded`), so a mostly empty evening column shows its finished
 * events as icons instead of "two and +N", and the strip never costs a tile its slot
 * (`stripRows` of the result, counted by {@link weekRowsRem}).
 *
 * A "+N" appears only when one more tile at the smallest size would not fit, never
 * because of a fixed count. Nothing
 * is lost: `visible + past + hidden` are the items. A column too short for even one tile
 * shows only the summaries.
 */
export function fitWeekColumn<T extends { status: EventStatus }>(
  items: readonly T[],
  heightRem: number | null,
  bring: readonly T[] = [],
  sizes: readonly TileSize[] = WEEK_SIZES,
  stripAreaRem: number | null = null,
): WeekFit<T> {
  const largest = sizes[0] ?? "week";
  const smallest = sizes[sizes.length - 1] ?? "week-slim";
  const count = items.length;
  if (heightRem === null) {
    return {
      // Unmeasured: a busy day starts dense (with titles), never at the last step.
      size: count >= DENSE_FROM ? (sizes[1] ?? largest) : largest,
      visible: [...items],
      past: [],
      hidden: [],
      stripRows: 0,
    };
  }
  const available = heightRem + 1e-6;
  // 1. Everything as tiles at the normal size.
  if (weekRowsRem(items, largest, 0, bring) <= available) {
    return {
      size: largest,
      visible: [...items],
      past: [],
      hidden: [],
      stripRows: 0,
    };
  }
  // 2. All past events fold into the strip; the upcoming ones shrink step by step.
  const past = items.filter((item) => item.status === "past");
  const upcoming = items.filter((item) => item.status !== "past");
  const strip = past.length > 0 ? 1 : 0;
  // The strip grows into what the tiles of `size` leave over, up to what its icons need.
  const stripRows = (
    tiles: readonly T[],
    size: TileSize,
    summaries: number,
  ): number => {
    if (strip === 0) return 0;
    const spare = available - weekRowsRem(tiles, size, summaries, bring);
    const extra = Math.floor(Math.max(0, spare) / STRIP_EXTRA_ROW_REM);
    const wanted = stripRowsNeeded(past.length, stripAreaRem, "week") - 1;
    return 1 + Math.min(extra, wanted);
  };
  for (const size of sizes) {
    if (weekRowsRem(upcoming, size, strip, bring) <= available) {
      return {
        size,
        visible: upcoming,
        past,
        hidden: [],
        stripRows: stripRows(upcoming, size, strip),
      };
    }
  }
  // 3. Sum up the least important upcoming events, keeping room for the "+N" row.
  let tiles = Math.max(0, upcoming.length - 1);
  while (
    tiles > 0 &&
    weekRowsRem(upcoming.slice(0, tiles), smallest, strip + 1, bring) >
      available
  )
    tiles -= 1;
  const shown = upcoming.slice(0, tiles);
  return {
    size: smallest,
    visible: shown,
    past,
    hidden: upcoming.slice(tiles),
    stripRows: stripRows(shown, smallest, strip + 1),
  };
}

/** The list's vertical padding in a week column (`pt-2 pb-1.5`). */
export const WEEK_LIST_PAD_REM = 0.5 + 0.375;

/**
 * Content height in rem of a week column's list when its body (list and 🎒 area together,
 * `bodyRem`) holds an area of `rows` rows: the body less the gap to the area (`gap-2`),
 * the area and the list's padding.
 */
export function weekListRem(
  bodyRem: number,
  rows: number,
  when: BringWhen,
): number {
  return (
    bodyRem -
    COLUMN_GAP_REM -
    bringAreaRem(rows, when, "week") -
    WEEK_LIST_PAD_REM
  );
}

/**
 * How many rows today's compact 🎒 area (T-60c) draws in a week column whose body (list
 * and area) is `bodyRem` high (`null`: not measured, then one row per group). The tiles
 * come first, as with the "done" strip's rows (T-60b): the column is fitted with a
 * one-row area, and the area grows one row at a time only while the fit keeps the same
 * tile size and the same tiles, past events and "+N" (it takes the height the tiles
 * leave over; the strip's extra rows get what is left after it), and only while the
 * list's content still fits beside it. So the area gives way to one row before a tile
 * would shrink or fold, and never costs a tile its slot beyond that one row. `items`, `bring`, `sizes` and `stripAreaRem` as for {@link fitWeekColumn}.
 */
export function weekBringRows<T extends { status: EventStatus }>(
  groups: number,
  when: BringWhen,
  bodyRem: number | null,
  items: readonly T[],
  bring: readonly T[] = [],
  sizes: readonly TileSize[] = WEEK_WIDE_SIZES,
  stripAreaRem: number | null = null,
): number {
  if (groups <= 0) return 0;
  if (bodyRem === null) return groups;
  const fit = (rows: number): WeekFit<T> =>
    fitWeekColumn(
      items,
      weekListRem(bodyRem, rows, when),
      bring,
      sizes,
      stripAreaRem,
    );
  const base = fit(1);
  let rows = 1;
  while (rows < groups) {
    const next = fit(rows + 1);
    const summaries =
      (next.past.length > 0 ? 1 : 0) + (next.hidden.length > 0 ? 1 : 0);
    if (
      next.size !== base.size ||
      next.visible.length !== base.visible.length ||
      next.past.length !== base.past.length ||
      next.hidden.length !== base.hidden.length ||
      // A column too short for even its summaries shows the same fit at any height:
      // the area then keeps one row rather than grow past the column.
      weekRowsRem(next.visible, next.size, summaries, bring) >
        weekListRem(bodyRem, rows + 1, when) + 1e-6
    ) {
      break;
    }
    rows += 1;
  }
  return rows;
}
