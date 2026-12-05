/*
 * Tile sizes and the Tailwind classes of each (class names are written out in full so
 * Tailwind can see them). Used by `EventTile.tsx`.
 */

/**
 * Tile sizes: `large` → `medium` → `dense` → `slim` in today's column (it shrinks step by
 * step when space is short; `slim` puts title and time in one row), `compact` /
 * `compact-dense` on the other days. The week: `week` → `week-dense` → `week-small` →
 * `week-slim` for the six narrow columns (the first three stacked: emoji on its disc, a
 * title of two lines / one line where the column is wide enough, then the time;
 * `week-slim` two rows: a small emoji on its disc beside the title, then the time row
 * across the tile), and `week-wide` → `week-wide-dense` → `week-wide-slim` for today's
 * wider column (the emoji on its disc beside the text, as on the other overview days: a
 * two-line title in the first two steps, a one-line title in the last). Heights are
 * fixed, so a column can derive how many tiles fit from its height
 * ({@link TILE_HEIGHT_REM}, plus {@link PROMINENT_EXTRA_REM} for a prominent tile).
 */
export type TileSize =
  | "large"
  | "medium"
  | "dense"
  | "slim"
  | "compact"
  | "compact-dense"
  | "week"
  | "week-dense"
  | "week-small"
  | "week-slim"
  | "week-wide"
  | "week-wide-dense"
  | "week-wide-slim";

export interface SizeClasses {
  tile: string;
  /** Light disc behind the emoji (keeps pale glyphs such as 🦷 and 🥛 visible). */
  disc: string;
  emoji: string;
  /** Title size and how many lines it may wrap to. */
  title: string;
  /**
   * Week tiles: how the title text itself is cut (two lines, or one line with an ellipsis).
   * Empty for the other sizes (their `title` says it).
   */
  titleCut: string;
  /** Size of the time row's text ("12:30", "Ganztägig"). */
  metaText: string;
  /** Size of the all-day icon in the time row. */
  allDayIcon: string;
  /** Time-of-day icon next to the time (>= 1.5rem in the overview). */
  timeIcon: string;
  badge: string;
  badgeText: string;
  /** A quarter of `badge`, as a negative start margin. */
  badgeOverlap: string;
  /**
   * Two-line titles: the badges float at the end of the first line (one line high, so a
   * second line runs under them); one-line titles keep the badges in a row beside them.
   */
  badgeFloat: boolean;
  /** Emoji above the time (week columns) instead of beside the title. */
  stacked: boolean;
  /** Title, badges and time in one row (the slimmest today tile). */
  inline: boolean;
  /**
   * The slimmest week tile: a small emoji beside two rows, the title with the badges at its
   * end, then the time.
   */
  weekRow: boolean;
  /** Size of the "now" / "next" cue on the emoji disc. */
  cue: string;
  /**
   * Whether the disc carries the "now" / "next" cue (today's overview column); week tiles
   * show "now" by their ring only, so the small disc keeps its picture.
   */
  cues: boolean;
}

/** Per size, the fields that always differ, plus whatever differs from {@link BASE}. */
type SizeOverrides = Pick<SizeClasses, "tile" | "disc" | "emoji" | "title"> &
  Partial<SizeClasses>;

/** Values shared by most sizes; each size overrides only what it changes. */
const BASE: Omit<SizeClasses, "tile" | "disc" | "emoji" | "title"> = {
  titleCut: "",
  metaText: "text-meta",
  allDayIcon: "size-6",
  timeIcon: "text-[1.5rem]",
  badge: "size-6",
  badgeText: "text-caption",
  badgeOverlap: "-ms-1.5",
  badgeFloat: false,
  stacked: false,
  inline: false,
  weekRow: false,
  cue: "size-6",
  cues: true,
};

/** A size's classes: {@link BASE} with `overrides` applied. */
function withBase(overrides: SizeOverrides): SizeClasses {
  return { ...BASE, ...overrides };
}

// Full class names so Tailwind can see them. Today's large emoji stay >= 3.5rem, medium
// ones are 3rem and dense ones 2.75rem; slim tiles (the last step before "+N", so a whole
// day still fits) put the title and time in one row next to a 2rem emoji (as on week tiles). The disc
// leaves a thin light ring around the glyph.
const SIZES: Record<TileSize, SizeClasses> = {
  large: withBase({
    tile: "h-tile gap-3 ps-3 pe-3",
    disc: "size-[4.25rem]",
    emoji: "text-[3.5rem]",
    title: "text-tile line-clamp-2",
    badge: "size-6.5",
    badgeText: "text-meta",
    badgeFloat: true,
  }),
  medium: withBase({
    tile: "h-18 gap-3 ps-3 pe-3",
    disc: "size-[3.75rem]",
    emoji: "text-[3rem]",
    title: "text-tile-compact line-clamp-2",
    badgeFloat: true,
  }),
  dense: withBase({
    tile: "h-14 gap-2.5 ps-2.5 pe-3",
    disc: "size-[3.125rem]",
    emoji: "text-[2.75rem]",
    title: "text-tile-compact line-clamp-1",
    badge: "size-7",
    badgeText: "text-body",
    badgeOverlap: "-ms-1.75",
  }),
  slim: withBase({
    tile: "h-11 gap-2.5 ps-2 pe-3",
    disc: "size-9",
    emoji: "text-[2rem]",
    title: "text-tile-compact",
    inline: true,
    cue: "size-4",
  }),
  compact: withBase({
    tile: "h-tile-compact gap-1.5 ps-1.5 pe-1.5",
    disc: "size-12",
    emoji: "text-[2.5rem]",
    title: "text-tile-compact line-clamp-2",
    badgeFloat: true,
  }),
  "compact-dense": withBase({
    tile: "h-15 gap-1.5 ps-1.5 pe-1.5",
    disc: "size-11",
    emoji: "text-[2.25rem]",
    title: "text-tile-compact line-clamp-1",
  }),
  // Narrow week tiles stack the emoji on its disc, the title and the time; the title
  // shows where the column is wide enough (container query on the column's list), else
  // only the name has it. The normal size gives it two lines (broken at spaces, never
  // hyphenated), dense and small one. The time row is caption-sized with a 1.25rem
  // all-day icon, so "10:30 PM" and "Ganztägig" fit the six narrow columns (about
  // 7.07rem at 1280x800), and the badges are 1.25rem, so three fit beside the disc.
  // Each height is the content (disc, title, time row, gaps) plus at least 0.25rem above
  // and below, so the disc keeps clear of the tile's top edge (a child's 4px edge is
  // drawn over the content).
  // 2.75 disc + 0.125 + two lines 2.5 + 0.125 + time row 1.5 = 7 in 7.5.
  week: withBase({
    tile: "h-30 flex-col justify-center gap-0.5 px-1.5",
    disc: "size-11",
    emoji: "text-[2.25rem]",
    title: "text-meta leading-tight",
    titleCut: "line-clamp-2 break-words",
    metaText: "text-caption",
    allDayIcon: "size-5",
    badge: "size-5",
    badgeText: "text-[0.75rem]",
    badgeOverlap: "-ms-1.25",
    stacked: true,
    cues: false,
  }),
  // 2.25 disc + 0.125 + one line 1.09 + 0.125 + time row 1.5 = 5.09 in 5.75.
  "week-dense": withBase({
    tile: "h-23 flex-col justify-center gap-0.5 px-1.5",
    disc: "size-9",
    emoji: "text-[1.75rem]",
    title: "text-caption",
    titleCut: "block truncate",
    metaText: "text-caption",
    allDayIcon: "size-5",
    badge: "size-5",
    badgeText: "text-[0.75rem]",
    badgeOverlap: "-ms-1.25",
    stacked: true,
    cues: false,
  }),
  // Smaller disc and time row, so one more stacked tile fits before the slim row. The
  // time row is 1.125rem with either icon (the all-day icon as tall as the time-of-day
  // one): 2 disc + 0.125 + one line 1.09 + 0.125 + time row 1.125 = 4.47 in 5.
  "week-small": withBase({
    tile: "h-20 flex-col justify-center gap-0.5 px-1.5",
    disc: "size-8",
    emoji: "text-[1.5rem]",
    title: "text-caption",
    titleCut: "block truncate",
    metaText: "text-caption",
    allDayIcon: "size-4.5",
    timeIcon: "text-[1.125rem]",
    badge: "size-5",
    badgeText: "text-[0.75rem]",
    badgeOverlap: "-ms-1.25",
    stacked: true,
    cue: "size-4",
    cues: false,
  }),
  // Last step before "+N" in a narrow week column: a small emoji on its disc beside the
  // title (with the badges at its end), then the time-of-day icon and the time in a row
  // across the whole tile (beside the disc there is no room for "10:30 PM" and the icon),
  // so a busy day keeps its titles and no event is summed up while one more of these
  // still fits. Disc row 1.625 + time row 1 (one line of 1rem, so six of these fit a
  // busy narrow day at 1280x800) = 2.625 in 3.125.
  "week-slim": withBase({
    tile: "h-12.5 flex-col justify-center ps-1.5 pe-1",
    disc: "size-6.5",
    emoji: "text-[1.25rem]",
    title: "text-caption",
    titleCut: "block truncate",
    metaText: "text-caption leading-4",
    allDayIcon: "size-4",
    timeIcon: "text-[1rem]",
    badge: "size-4.5",
    badgeText: "text-[0.6875rem]",
    badgeOverlap: "-ms-1",
    weekRow: true,
    cue: "size-4",
    cues: false,
  }),
  // Today's wider week column (T-60): the emoji on its disc beside the text, as on the
  // other overview days, so a title gets two lines without a taller tile. The first step
  // is the overview's `compact` tile, but its badges (1.25rem) sit beside the clamped
  // title instead of floating into its first line: a float that leaves no room for the
  // first word empties that line, and the clamp then cuts without an ellipsis.
  "week-wide": withBase({
    tile: "h-tile-compact gap-1.5 ps-1.5 pe-1.5",
    disc: "size-12",
    emoji: "text-[2.5rem]",
    title: "text-tile-compact line-clamp-2",
    badge: "size-5",
    badgeText: "text-[0.75rem]",
    badgeOverlap: "-ms-1.25",
    cues: false,
  }),
  // Two smaller title lines (badges beside them, as above) and a caption time row: two
  // lines 2.5 + time row 1.125 = 3.625 in 4.25 (an emoji's text box reaches about 0.3em
  // past its line, so the time-of-day icon at the bottom needs that room inside the tile).
  "week-wide-dense": withBase({
    tile: "h-17 gap-1.5 ps-1.5 pe-1.5",
    disc: "size-11",
    emoji: "text-[2.25rem]",
    title: "text-meta leading-tight line-clamp-2",
    metaText: "text-caption",
    allDayIcon: "size-5",
    timeIcon: "text-[1.125rem]",
    badge: "size-5",
    badgeText: "text-[0.75rem]",
    badgeOverlap: "-ms-1.25",
    cue: "size-4",
    cues: false,
  }),
  // Today's last step before "+N": one title line (badges beside it, 1.25) + time row
  // 1.125 = 2.375 in 3 (room for the time-of-day icon's text box, as above).
  "week-wide-slim": withBase({
    tile: "h-12 gap-1.5 ps-1.5 pe-1.5",
    disc: "size-9",
    emoji: "text-[1.75rem]",
    title: "text-caption line-clamp-1",
    metaText: "text-caption",
    allDayIcon: "size-5",
    timeIcon: "text-[1.125rem]",
    badge: "size-5",
    badgeText: "text-[0.75rem]",
    badgeOverlap: "-ms-1.25",
    cue: "size-4",
    cues: false,
  }),
};

/** Prominent (now / next) variants of today's sizes: taller, larger emoji and title. */
const PROMINENT: Partial<Record<TileSize, Partial<SizeClasses>>> = {
  large: {
    tile: "h-[6.5rem] gap-4 ps-3 pe-3",
    disc: "size-[5.5rem]",
    emoji: "text-[4.5rem]",
    title: "text-heading line-clamp-2",
    timeIcon: "text-[1.75rem]",
    badge: "size-9",
    badgeText: "text-body",
    badgeOverlap: "-ms-2.25",
  },
  medium: {
    tile: "h-[5.5rem] gap-3 ps-3 pe-3",
    disc: "size-[4.5rem]",
    emoji: "text-[3.75rem]",
    title: "text-tile line-clamp-2",
    badge: "size-6.5",
    badgeText: "text-meta",
  },
  dense: {
    tile: "h-[4.5rem] gap-3 ps-2.5 pe-3",
    disc: "size-[4rem]",
    emoji: "text-[3.25rem]",
    title: "text-tile-compact line-clamp-2",
    badge: "size-6",
    badgeText: "text-caption",
    badgeOverlap: "-ms-1.5",
    badgeFloat: true,
  },
};

/**
 * Tile classes of the narrow sizes when they show a chip row of their own (replacing
 * `tile`; the height comes from the style): a column with vertical padding, so the title
 * keeps clear of the tile's edge. `row` is the gap of the picture-and-text row above the
 * chips (sizes whose picture sits beside the text).
 */
export const BRING_TILE: Partial<
  Record<TileSize, { tile: string; row: string }>
> = {
  compact: {
    tile: "flex-col justify-center gap-0.5 px-1.5 pt-1.5 pb-1",
    row: "gap-1.5",
  },
  "compact-dense": {
    tile: "flex-col justify-center gap-0.5 px-1.5 pt-1.5 pb-1",
    row: "gap-1.5",
  },
  week: { tile: "flex-col justify-center gap-0.5 px-1.5 py-1", row: "" },
  "week-dense": {
    tile: "flex-col justify-center gap-0.5 px-1.5 py-1",
    row: "",
  },
  "week-small": {
    tile: "flex-col justify-center gap-0.5 px-1.5 py-1",
    row: "",
  },
  "week-slim": {
    tile: "flex-col justify-center gap-0.5 ps-1.5 pe-1.25 py-1",
    row: "",
  },
  "week-wide": {
    tile: "flex-col justify-center gap-0.5 px-1.5 pt-1.5 pb-1",
    row: "gap-1.5",
  },
  "week-wide-dense": {
    tile: "flex-col justify-center gap-0.5 px-1.5 pt-1.5 pb-1",
    row: "gap-1.5",
  },
  "week-wide-slim": {
    tile: "flex-col justify-center gap-0.5 px-1.5 pt-1.5 pb-1",
    row: "gap-1.5",
  },
};

/** Classes of `size`, with the prominent variant applied when asked for and defined. */
export function tileClasses(size: TileSize, prominent: boolean): SizeClasses {
  const base = SIZES[size];
  const extra = prominent ? PROMINENT[size] : undefined;
  return extra === undefined ? base : { ...base, ...extra };
}
