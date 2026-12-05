import type { CalendarEvent, Child } from "@kidboard/shared";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { type FormatContext, formatTime } from "../i18n/format";
import type { DayBand } from "../time";
import { BringChips, type ChipSize } from "./BringChips";
import { ChildBadges } from "./ChildBadges";
import { CHILD_EDGE_AFTER } from "./childColor";
import {
  resolveTileTint,
  stripeStyle,
  type TileTint,
  tileTintStyle,
} from "./childTint";
import { Emoji } from "./Emoji";
import { BRING_TILE, tileClasses, type TileSize } from "./eventTileSizes";
import {
  AllDayIcon,
  ClockIcon,
  NextIcon,
  TimeOfDayIcon,
} from "./TimeOfDayIcon";

export type { SizeClasses, TileSize } from "./eventTileSizes";

export type EventStatus = "upcoming" | "current" | "past";

/** Tile heights in rem; `large` and `compact` are `--spacing-tile(-compact)`. */
export const TILE_HEIGHT_REM: Record<TileSize, number> = {
  large: 5,
  medium: 4.5,
  dense: 3.5,
  slim: 2.75,
  compact: 4.75,
  "compact-dense": 3.75,
  week: 7.5,
  "week-dense": 5.75,
  "week-small": 5,
  "week-slim": 3.125,
  "week-wide": 4.75,
  "week-wide-dense": 4.25,
  "week-wide-slim": 3,
};

/**
 * Extra height in rem of a prominent tile (the current event, else the next one, in
 * today's column): about 1.3× the normal tile, with a larger emoji. 0: no prominent look.
 */
export const PROMINENT_EXTRA_REM: Record<TileSize, number> = {
  large: 1.5,
  medium: 1,
  dense: 1,
  slim: 0,
  compact: 0,
  "compact-dense": 0,
  week: 0,
  "week-dense": 0,
  "week-small": 0,
  "week-slim": 0,
  "week-wide": 0,
  "week-wide-dense": 0,
  "week-wide-slim": 0,
};

/**
 * Extra height in rem of a tile that shows a bring list in a chip row of its own (ADR-0010):
 * the narrow tiles of the other overview days and every week tile, whose time row has no
 * room for chips. The row holds 28px chips (`large`, plus the badges at its end where the
 * picture sits beside the text) below the picture and the text, and the tile gets a
 * little vertical padding, so its title keeps clear of the edge: each value is the
 * measured content (disc, title lines, time row, chip row, gaps, padding) minus the plain
 * tile's height, rounded up. 0: the chips sit in the time row (today's overview column,
 * which is about twice as wide), and the tile keeps its height. Past tiles show no chips
 * and never grow.
 */
export const BRING_EXTRA_REM: Record<TileSize, number> = {
  large: 0,
  medium: 0,
  dense: 0,
  slim: 0,
  // 0.625 padding + two title lines 2.73 + time row 1.5 + 0.125 gap + chips 1.75.
  compact: 2,
  // 0.625 padding + one title line 1.37 + time row 1.5 + 0.125 gap + chips 1.75.
  "compact-dense": 1.625,
  // 0.5 padding + disc 2.75 + two title lines 2.5 + time row 1.5 + 3 gaps + chips 1.75.
  week: 1.875,
  // 0.5 padding + disc 2.25 + title 1.09 + time row 1.5 + 3 gaps + chips 1.75.
  "week-dense": 1.75,
  // 0.5 padding + disc 2 + title 1.09 + time row 1.125 + 3 gaps + chips 1.75.
  "week-small": 1.875,
  // 0.5 padding + disc row 1.625 + time row 1 + 0.125 gap + chips 1.5 (24px: the
  // narrow columns' last step before "+N", see TILE_CHIP_SIZE).
  "week-slim": 1.625,
  // Today's wider column: as `compact`.
  "week-wide": 2,
  // 0.625 padding + two title lines 2.5 + time row 1.125 + 0.125 gap + chips 1.75.
  "week-wide-dense": 1.875,
  // 0.625 padding + disc 2.25 (title 1.09 + time row 1.125 beside it) + 0.125 gap +
  // chips 1.75.
  "week-wide-slim": 1.75,
};

/**
 * Whether `event` with `status` shows bring chips (a non-empty list, not over yet). The
 * capacity steps count such a tile at its taller height ({@link BRING_EXTRA_REM}).
 */
export function showsBring(
  event: Pick<CalendarEvent, "bring">,
  status: EventStatus,
): boolean {
  return status !== "past" && (event.bring?.length ?? 0) > 0;
}

/**
 * Bring chip size per tile size: `regular` (24px) in today's overview time row, `large`
 * (28px) in the chip row of its own of the narrow tiles and of every tile in today's
 * wider week column.
 */
export const TILE_CHIP_SIZE: Record<TileSize, ChipSize> = {
  large: "regular",
  medium: "regular",
  dense: "regular",
  slim: "regular",
  compact: "large",
  "compact-dense": "large",
  week: "large",
  "week-dense": "large",
  "week-small": "large",
  // The narrow columns' last step before "+N", about 7.07rem wide at 1280: 28px chips
  // would cost a whole tile on a school day (5 tiles with chips) and leave room for only
  // two chips beside the badges, so it keeps 24px. Today's wider column has the room.
  "week-slim": "regular",
  "week-wide": "large",
  "week-wide-dense": "large",
  "week-wide-slim": "large",
};

/** Overlay that carries the tile edge on top of the tile's content. */
const EDGE_OVERLAY =
  "after:pointer-events-none after:absolute after:inset-0 after:rounded-tile";

/**
 * Status look. Past events recede through surface/text tokens, never opacity (merge
 * rule 4). "Now" and "next" read without words (merge rule 3) and in person-neutral
 * colours, never a child's: the current event has a thick solid ring in the "now" ink
 * (plus the filled clock cue on its emoji), the next upcoming one a dashed outline in the
 * same ink (plus an outlined ▶ cue), so it does not repeat the gold of today's column.
 */
function statusClasses(
  status: EventStatus,
  next: boolean,
  tint: TileTint,
): string {
  if (status === "past") return "bg-surface-sunken text-text-muted";
  // The edge is drawn by an overlay above the content (`after:`), so a large emoji glyph
  // can never paint over the child's edge.
  const edge =
    tint.edge !== null
      ? `${EDGE_OVERLAY} after:inset-ring-4 ${CHILD_EDGE_AFTER}`
      : `${EDGE_OVERLAY} after:inset-ring-2 after:inset-ring-border`;
  const emphasis =
    status === "current"
      ? "ring-now shadow-raised ring-4"
      : next
        ? "outline-now shadow-raised outline-3 outline-offset-2 outline-dashed"
        : "";
  return `text-text ${edge} ${emphasis}`;
}

/**
 * Start-edge stripes of a shared tile: one vertical band per child, side by side.
 * Decorative (the accessible name names the children); clipped by the tile's corners.
 */
export function TileStripes({
  tint,
}: {
  tint: TileTint;
}): React.JSX.Element | null {
  const style = stripeStyle(tint);
  if (style === undefined) return null;
  return (
    <span
      aria-hidden="true"
      data-testid="tile-stripes"
      style={style}
      // Dimmed a quarter at night like the edges and badges (decorative stripes).
      className="night:brightness-75 pointer-events-none absolute inset-y-0 start-0"
    />
  );
}

/**
 * Box of the emoji on its disc: one em square, the glyph centred in it (and allowed to
 * overhang it). Emoji fonts differ in advance width (Apple Color Emoji 1em, Noto Color
 * Emoji about 1.25em), so a box sized by the glyph would leave a fixed disc on one
 * system and fit on another; a font-independent box keeps every tile layout the same.
 */
const DISC_EMOJI_BOX =
  "flex size-[1em] shrink-0 items-center justify-center whitespace-nowrap";

/**
 * An emoji on a small light disc with a subtle ring, so pale glyphs (🦷, 🥛) stay
 * visible on light tints and dark ones at night. Decorative; `children` are drawn on top
 * (e.g. the "now" clock cue).
 */
export function EmojiDisc({
  emoji,
  disc,
  className,
  past = false,
  children,
}: {
  emoji: string;
  /** Disc size, e.g. `size-12`. */
  disc: string;
  /** Emoji size, e.g. `text-[2.5rem]`. */
  className: string;
  past?: boolean;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      data-testid="emoji-disc"
      className={`${disc} ${past ? "bg-surface" : "bg-surface-sunken shadow-card"} rounded-pill inset-ring-border relative inline-flex shrink-0 items-center justify-center inset-ring-1`}
    >
      <Emoji
        emoji={emoji}
        className={`${DISC_EMOJI_BOX} ${className} ${past ? "grayscale" : ""}`}
      />
      {children}
    </span>
  );
}

/** Configured children of an event, in the event's order (unknown ids skipped). */
export function childrenOf(
  event: CalendarEvent,
  childList: readonly Child[],
): Child[] {
  return event.childIds.flatMap((id) => {
    const child = childList.find((c) => c.id === id);
    return child === undefined ? [] : [child];
  });
}

/** Joins the parts of a tile's accessible name ("Ballett, 15:30, For Mia"), skipping gaps. */
export function tileName(parts: readonly (string | undefined)[]): string {
  return parts.filter((part) => part !== undefined).join(", ");
}

export interface EventTileProps {
  event: CalendarEvent;
  /** Configured children; `event.childIds` are looked up here (unknown ids skipped). */
  childList: readonly Child[];
  format: FormatContext;
  /** Relative to now; computed by the caller (the tile is presentational). */
  status?: EventStatus;
  /** Timed event that began on an earlier day: shows "continues" instead of the start. */
  continues?: boolean;
  /** Time of day for the icon next to the time; `null` for all-day events. */
  timeOfDay?: DayBand | null;
  size?: TileSize;
  /** The next event that has not started yet (today only). */
  next?: boolean;
  /** Larger tile for "now" (else "next") in today's column, when space allows. */
  prominent?: boolean;
}

/**
 * An event as a picture tile: emoji on a light disc, a title of up to two lines with the
 * children's badges beside it (inside the tile), and the time-of-day icon with the time.
 * The fill is the child's tint (one child, with an edge), or neutral with a colour stripe
 * per child on the start edge (two and more) or plain neutral (none). The accessible name
 * says title, time, children and state ("Ballett, 15:30, Für Mia"); emoji and badges are
 * decorative. A bring list (ADR-0010) shows as emoji chips: in today's overview column at
 * the end of the time row (slim: of the one row), elsewhere in a row of their own below
 * the time (the tile is {@link BRING_EXTRA_REM} taller, with a little vertical padding;
 * where the picture sits beside the text the row spans the tile and ends with the
 * badges, so the title keeps the whole width); only whole chips plus "+N". The chips are
 * decorative; the tile's accessible description lists every icon ("Bring along: 👟 🩱").
 * Past tiles show no chips. Not interactive.
 */
export function EventTile({
  event,
  childList,
  format,
  status = "upcoming",
  continues = false,
  timeOfDay = null,
  size = "large",
  next = false,
  prominent = false,
}: EventTileProps): React.JSX.Element {
  const { t } = useTranslation();
  const kids = childrenOf(event, childList);
  const tint = resolveTileTint(kids);
  const big = prominent && PROMINENT_EXTRA_REM[size] > 0;
  const sizes = tileClasses(size, big);
  // Shared tiles: a disc at the start edge moves off the stripes (the stacked week tiles
  // centre it, the slimmest week tile has its own room).
  const stripeRoom =
    tint.stripes.length === 0
      ? ""
      : sizes.weekRow
        ? "ms-2"
        : sizes.stacked
          ? ""
          : "ms-2.5";
  // Week tiles draw the disc inside their own layout (stacked head, slim first row).
  const discInMain = sizes.stacked || sizes.weekRow;
  const past = status === "past";
  const bring = showsBring(event, status) ? (event.bring ?? []) : [];
  const bringId = useId();
  // Narrow tiles give the chips a row of their own (and grow); today's sit in the time row.
  const bringRow = bring.length > 0 && BRING_EXTRA_REM[size] > 0;
  const bringTile = bringRow ? BRING_TILE[size] : undefined;
  // A tile whose picture sits beside its text moves the badges to the end of its chip
  // row: the title keeps the tile's whole width (stacked week tiles keep the badges
  // beside the emoji, off the title anyway).
  const rowBadges = bringRow && !sizes.stacked;
  const chips =
    bring.length > 0 ? (
      <BringChips
        bring={bring}
        size={TILE_CHIP_SIZE[size]}
        align={bringRow ? "start" : "end"}
        className={sizes.inline ? "max-w-[40%]" : ""}
      />
    ) : null;
  const tileStyle: React.CSSProperties | undefined = past
    ? undefined
    : {
        ...tileTintStyle(tint),
        // The taller height the capacity steps count for this tile.
        ...(bringRow
          ? {
              height: `${String(
                TILE_HEIGHT_REM[size] + BRING_EXTRA_REM[size],
              )}rem`,
            }
          : {}),
      };
  const time = event.allDay
    ? t("event.allDay")
    : continues
      ? t("event.continues")
      : formatTime(event.start, format);
  const name = tileName([
    event.title,
    time,
    kids.length === 0
      ? t("event.forEveryone")
      : t("event.forChildren", { names: kids.map((child) => child.name) }),
    status === "upcoming"
      ? next
        ? t("event.status.next")
        : undefined
      : t(`event.status.${status}`),
  ]);
  const badges = (
    <ChildBadges
      tint={tint}
      size={sizes.badge}
      text={sizes.badgeText}
      overlap={sizes.badgeOverlap}
    />
  );
  const chipRow = bringRow ? (
    <div
      data-testid="bring-row"
      className={`flex w-full min-w-0 items-center gap-1 ${sizes.stacked ? "justify-center" : tint.stripes.length > 0 ? "ps-2.5" : ""}`}
    >
      {chips}
      {rowBadges && tint.badges.length > 0 && (
        <span data-testid="row-badges" className="ms-auto flex shrink-0">
          {badges}
        </span>
      )}
    </div>
  ) : null;
  // The time-of-day icon always sits beside the time (in the slimmest week tile the row
  // spans the tile for it, so "10:30 PM" and "Ganztägig" fit there too).
  const meta = (
    <p
      data-testid="tile-meta"
      className={`${sizes.metaText} text-text-muted flex min-w-0 items-center ${sizes.weekRow ? "gap-1" : "gap-1.5"} ${sizes.stacked ? "justify-center" : ""} ${sizes.weekRow && tint.stripes.length > 0 ? "ps-2" : ""}`}
    >
      {event.allDay ? (
        <AllDayIcon className={sizes.allDayIcon} />
      ) : timeOfDay !== null ? (
        <TimeOfDayIcon timeOfDay={timeOfDay} className={sizes.timeIcon} />
      ) : null}
      <span data-testid="tile-time" className="min-w-0 truncate">
        {time}
      </span>
      {!sizes.inline && !bringRow && chips}
    </p>
  );
  const disc = (
    <EmojiDisc
      emoji={event.icon}
      disc={`${sizes.disc} ${stripeRoom}`}
      className={sizes.emoji}
      past={past}
    >
      {sizes.cues && status === "current" && (
        <span
          data-testid="now-cue"
          className={`bg-now text-surface rounded-pill absolute start-0 top-0 grid place-items-center ${sizes.cue}`}
        >
          <ClockIcon className="size-[75%]" />
        </span>
      )}
      {sizes.cues && status === "upcoming" && next && (
        <span
          data-testid="next-cue"
          className={`bg-surface text-now ring-now rounded-pill absolute start-0 top-0 grid place-items-center ring-2 ${sizes.cue}`}
        >
          <NextIcon className="size-[70%]" />
        </span>
      )}
    </EmojiDisc>
  );
  const main = sizes.stacked ? (
    <>
      {/* Week tiles are picture-first: the emoji on its light disc. The badges sit
         beside it in their own grid column (side by side, a gap to the disc, never on
         top of it); the disc stays centred while there is room, and the start column
         gives way first, so three badges still fit the narrow columns. */}
      <div
        data-testid="tile-head"
        className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(min-content,1fr)] items-start gap-0.5"
      >
        <span className="col-start-2 flex">{disc}</span>
        {tint.badges.length > 0 && (
          <span className="col-start-3 justify-self-end">{badges}</span>
        )}
      </div>
      {/* The title follows where the column is wide enough (`@container` on the
         week column's list), else it is only in the accessible name. */}
      <p
        className={`${sizes.title} ${tint.stripes.length > 0 ? "ps-2" : ""} hidden w-full min-w-0 text-center font-extrabold hyphens-manual @min-[5.5rem]:block`}
      >
        <span data-testid="tile-title" className={sizes.titleCut}>
          {event.title}
        </span>
      </p>
      {/* Full width, so a long word ("Ganztägig") is cut, not pushed out. */}
      <div className="w-full min-w-0">{meta}</div>
    </>
  ) : sizes.weekRow ? (
    // Slimmest week tile: the emoji on its disc beside the title (badges at its end),
    // then the time-of-day icon and the time in a row across the whole tile, so it has
    // the width for "10:30 PM".
    <div className="flex w-full min-w-0 flex-col">
      <div className="flex min-w-0 items-center gap-1.5">
        {disc}
        <p
          className={`${sizes.title} hidden min-w-0 flex-1 font-extrabold hyphens-manual @min-[6rem]:block`}
        >
          <span data-testid="tile-title" className={sizes.titleCut}>
            {event.title}
          </span>
        </p>
        {!rowBadges && <span className="ms-auto flex shrink-0">{badges}</span>}
      </div>
      {meta}
    </div>
  ) : sizes.inline ? (
    // Slim: one row (title cut with an ellipsis, badges, time), so a full day fits.
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <p className={`${sizes.title} min-w-0 flex-1 truncate`}>
        <span data-testid="tile-title">{event.title}</span>
      </p>
      {badges}
      <div className="shrink-0">{meta}</div>
      {chips}
    </div>
  ) : (
    <div className="flex min-w-0 flex-1 flex-col">
      {sizes.badgeFloat ? (
        // The badges float at the end of the first line only (one line high), so a
        // second line and the time run under them; a word that does not fit beside
        // them starts on the next line instead of being cut.
        <p
          className={`${sizes.title} max-h-[2lh] min-w-0 text-ellipsis hyphens-manual`}
        >
          {tint.badges.length > 0 && !rowBadges && (
            <span data-testid="badge-float" className="float-end ms-2 h-[1lh]">
              {badges}
            </span>
          )}
          <span data-testid="tile-title">{event.title}</span>
        </p>
      ) : (
        <div className="flex min-w-0 items-start gap-2">
          <p
            className={`${sizes.title} min-w-0 flex-1 text-ellipsis hyphens-manual`}
          >
            <span data-testid="tile-title">{event.title}</span>
          </p>
          {!rowBadges && badges}
        </div>
      )}
      {meta}
    </div>
  );
  return (
    <article
      aria-label={name}
      aria-describedby={bring.length > 0 ? bringId : undefined}
      data-testid="event-tile"
      data-status={status}
      data-next={next}
      data-prominent={big}
      data-all-day={event.allDay}
      data-size={size}
      data-tint={past ? "past" : tint.kind}
      data-bring={bring.length > 0 ? (bringRow ? "row" : "inline") : undefined}
      style={tileStyle}
      className={`${statusClasses(status, next, tint)} ${bringTile?.tile ?? sizes.tile} rounded-tile relative flex min-w-0 ${rowBadges ? "items-stretch" : "items-center"}`}
    >
      {/* The stripes are clipped to the tile's rounded start edge by their own wrapper. */}
      {!past && tint.stripes.length > 0 && (
        <span
          aria-hidden="true"
          className="rounded-tile pointer-events-none absolute inset-0 overflow-hidden"
        >
          <TileStripes tint={tint} />
        </span>
      )}
      {rowBadges ? (
        // A chip row of its own below the picture and the text, the badges at its end.
        <>
          <div
            data-testid="tile-main"
            className={`flex w-full min-w-0 flex-1 items-center ${bringTile?.row ?? ""}`}
          >
            {!discInMain && disc}
            {main}
          </div>
          {chipRow}
        </>
      ) : (
        <>
          {!discInMain && disc}
          {main}
          {chipRow}
        </>
      )}
      {bring.length > 0 && (
        <span id={bringId} hidden>
          {t("event.bring", { icons: bring.join(" ") })}
        </span>
      )}
    </article>
  );
}
