import type { CalendarEvent } from "@kidboard/shared";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { Emoji } from "../components/Emoji";
import { iconsThatFit } from "../components/iconsThatFit";
import { CheckIcon } from "../components/TimeOfDayIcon";
import { useContentWidth } from "./useContentWidth";

/** Hidden upcoming events the overview's "+N" row draws as small icons; the count covers all. */
export const MORE_ICONS_MAX = 4;
/** The same in the narrow week columns. */
export const WEEK_MORE_ICONS_MAX = 2;
/**
 * Past events the week's "done" strip draws as icons while its width is not measured yet
 * (once it is, the rows and the width decide); the rest is counted.
 */
export const WEEK_STRIP_UNMEASURED_ICONS = 2;
/** Rows the week's "done" strip grows to at most when its column has free height. */
export const WEEK_STRIP_ROWS_MAX = 3;
/**
 * Height in rem of every further row of the week's "done" strip (`h-8`); the first row
 * is a summary row of `SUMMARY_ROW_REM` (`h-9`). A strip of `rows` rows is
 * {@link stripHeightRem} high.
 */
export const STRIP_EXTRA_ROW_REM = 2;
/** Height in rem of the first row of every strip (`h-9`, the same as `SUMMARY_ROW_REM`). */
const STRIP_FIRST_ROW_REM = 2.25;
/**
 * Width in rem the week strip's check mark takes before its icon area: the start padding
 * (`ps-1`), the check (`size-5`) and the gap (`gap-1.5`). The column subtracts it from
 * its list's width to know the icon area before the strip is drawn.
 */
export const WEEK_STRIP_LEAD_REM = 1.875;

/**
 * `day`: overview columns (the word "done" next to 26px icons, one row, eight of them
 * with room to spare at 1280x800); `week`: the seven week columns (check mark only,
 * smaller icons, in as many rows as the column has height for). The first row (`h-9`,
 * `SUMMARY_ROW_REM`) is the same in both.
 */
export type SummaryVariant = "day" | "week";

const SIZES: Record<
  SummaryVariant,
  { row: string; icon: string; more: string; check: string; gap: string }
> = {
  day: {
    row: "gap-2.5 ps-2",
    icon: "text-[1.625rem]",
    more: "gap-2 ps-2",
    check: "size-4",
    gap: "gap-1.5",
  },
  week: {
    row: "gap-1.5 ps-1",
    icon: "text-[1.5rem]",
    more: "gap-1.5 ps-1",
    check: "size-5",
    gap: "gap-1.5",
  },
};

/** An emoji's slot in the strip, in em of its font size (a colour emoji is ~1.23em wide). */
const SLOT_EM = 1.25;
/** Strip icon font size and the gap between icons in rem (`SIZES[variant].icon` / `.gap`). */
const STRIP_METRICS: Record<
  SummaryVariant,
  { iconRem: number; gapRem: number }
> = {
  day: { iconRem: 1.625, gapRem: 0.375 },
  week: { iconRem: 1.5, gapRem: 0.375 },
};
/** Room in rem kept for the strip's "+N" when not every icon fits. */
export const STRIP_MORE_REM = 2;

/** Icons one row of `widthRem` holds (no "+N"); `null` (not measured): not known. */
export function stripPerRow(
  widthRem: number | null,
  variant: SummaryVariant,
): number | null {
  if (widthRem === null) return null;
  const { iconRem, gapRem } = STRIP_METRICS[variant];
  const slotRem = iconRem * SLOT_EM;
  return Math.max(
    0,
    Math.floor((widthRem + gapRem + 1e-6) / (slotRem + gapRem)),
  );
}

/** Icons a row of `widthRem` holds next to the "+N" (`STRIP_MORE_REM`). */
function stripBesideMore(widthRem: number, variant: SummaryVariant): number {
  const { iconRem, gapRem } = STRIP_METRICS[variant];
  return Math.max(
    0,
    Math.floor(
      (widthRem - STRIP_MORE_REM + 1e-6) / (iconRem * SLOT_EM + gapRem),
    ),
  );
}

/**
 * How many of `icons` the strip can draw in `widthRem` (its icon area; `null`: not
 * measured, then all of them) over at most `rows` rows, when `hidden` further folded
 * events have no icon anyway. Every icon is drawn whole: if they do not all fit (with the
 * "+N" when one is needed, which sits at the end of the last row), as many as fit next
 * to a "+N" that counts the rest. Never negative.
 */
export function stripIconsThatFit(
  icons: number,
  hidden: number,
  widthRem: number | null,
  variant: SummaryVariant,
  rows = 1,
): number {
  const { iconRem, gapRem } = STRIP_METRICS[variant];
  const metrics = {
    slotRem: iconRem * SLOT_EM,
    gapRem,
    moreRem: STRIP_MORE_REM,
  };
  const perRow = stripPerRow(widthRem, variant);
  // Rows before the last are full rows of icons; the last also holds the "+N".
  const before = perRow === null ? 0 : Math.max(0, rows - 1) * perRow;
  if (icons <= before) return Math.max(0, icons);
  return before + iconsThatFit(icons - before, hidden, widthRem, metrics);
}

/**
 * Rows the strip needs to draw all of `icons` (at most `maxRows`); one while the width is
 * not known. The "+N" of events beyond the last row sits in that row.
 */
export function stripRowsNeeded(
  icons: number,
  widthRem: number | null,
  variant: SummaryVariant,
  maxRows = WEEK_STRIP_ROWS_MAX,
): number {
  const perRow = stripPerRow(widthRem, variant);
  if (perRow === null || perRow <= 0) return 1;
  return Math.min(Math.max(1, maxRows), Math.max(1, Math.ceil(icons / perRow)));
}

/** Height in rem of a strip of `rows` rows (0: no strip). */
export function stripHeightRem(rows: number): number {
  if (rows <= 0) return 0;
  return STRIP_FIRST_ROW_REM + (rows - 1) * STRIP_EXTRA_ROW_REM;
}

/**
 * The strip's rows: `drawn` icons in rows of `perRow`, the "+N" (when `counted`) at the
 * end of the last row, or on a row of its own when that row has no room beside it.
 * Unmeasured (`perRow` null): one row. Never more than `rows` rows unless `drawn` itself
 * needs them (the callers draw only what {@link stripIconsThatFit} allows).
 */
function stripLines<T>(
  drawn: readonly T[],
  counted: boolean,
  perRow: number | null,
  besideMore: number,
): { icons: T[]; more: boolean }[] {
  if (perRow === null || perRow <= 0)
    return [{ icons: [...drawn], more: counted }];
  const lines: { icons: T[]; more: boolean }[] = [];
  for (let at = 0; at < drawn.length; at += perRow) {
    lines.push({ icons: drawn.slice(at, at + perRow), more: false });
  }
  const last = lines[lines.length - 1];
  if (!counted) return lines.length > 0 ? lines : [{ icons: [], more: false }];
  if (last === undefined) return [{ icons: [], more: true }];
  if (last.icons.length <= besideMore) last.more = true;
  else lines.push({ icons: [], more: true });
  return lines;
}

/**
 * "done" strip: past events folded into small grey emoji with a check mark (oldest
 * first). Its accessible name lists every folded title (merge rule 2), also those beyond
 * the drawn icons, which are counted as "+N". Icons are never clipped: the strip measures
 * its icon area (or is given it, `areaRem`) and draws only whole icons, counting the rest
 * in "+N" ({@link stripIconsThatFit}). The overview's strip is one row; the week's can
 * grow to `rows` rows (the first `h-9`, every further one `h-8`, see
 * {@link stripHeightRem}) when its column has free height, the icons in explicit rows of
 * `perRow` (not a browser wrap), so the height is known to the column's capacity.
 */
export function PastStrip({
  items,
  icons,
  hidden,
  variant = "day",
  rows = 1,
  areaRem,
}: {
  /** Every folded event (for the accessible name). */
  items: readonly CalendarEvent[];
  /** The ones to draw as icons at most (fewer when the width is short). */
  icons: readonly CalendarEvent[];
  /** Folded events without an icon. */
  hidden: number;
  variant?: SummaryVariant;
  /** Rows the strip may take (the week column decides by its free height); default one. */
  rows?: number;
  /**
   * Width of the icon area in rem, when the caller measured it (the week column does, to
   * decide `rows` with the same number); `null`: not measured yet. Omitted: the strip
   * measures its own area.
   */
  areaRem?: number | null;
}): React.JSX.Element {
  const { t } = useTranslation();
  const size = SIZES[variant];
  const areaRef = useRef<HTMLSpanElement>(null);
  const measured = useContentWidth(areaRef);
  const width = areaRem === undefined ? measured : areaRem;
  const drawn = icons.slice(
    0,
    stripIconsThatFit(icons.length, hidden, width, variant, rows),
  );
  const counted = hidden + icons.length - drawn.length;
  const perRow = stripPerRow(width, variant);
  const lines = stripLines(
    drawn,
    counted > 0,
    perRow,
    width === null ? 0 : stripBesideMore(width, variant),
  );
  return (
    <div
      role="group"
      aria-label={t("day.past.list", {
        titles: items.map((event) => event.title),
      })}
      data-testid="past-strip"
      data-count={items.length}
      data-drawn={drawn.length}
      data-rows={lines.length}
      className={`text-text-muted flex shrink-0 overflow-hidden ${size.row}`}
    >
      <span
        aria-hidden="true"
        className="text-meta flex h-9 shrink-0 items-center gap-1 font-black"
      >
        <CheckIcon className={size.check} />
        {variant === "day" && t("day.past.label")}
      </span>
      <span
        ref={areaRef}
        data-testid="past-strip-icons"
        className="flex min-w-0 flex-1 basis-0 flex-col"
      >
        {lines.map((line, index) => (
          <span
            key={index}
            data-testid="past-strip-row"
            className={`flex items-center ${size.gap} ${index === 0 ? "h-9" : "h-8"}`}
          >
            {line.icons.map((event) => (
              <span
                key={event.id}
                data-testid="past-strip-icon"
                className={`relative inline-flex w-[1.25em] shrink-0 justify-center ${size.icon}`}
              >
                <Emoji emoji={event.icon} className="grayscale" />
                <span className="bg-text-muted text-surface rounded-pill absolute end-0 -bottom-0.5 grid size-3.5 place-items-center">
                  <CheckIcon className="size-2.5" />
                </span>
              </span>
            ))}
            {line.more && (
              <span
                data-testid="past-strip-more"
                className="text-meta shrink-0 font-black"
              >
                <span aria-hidden="true">
                  {t("day.hidden.badge", { count: counted })}
                </span>
                <span className="sr-only">
                  {t("day.hidden.earlier", { count: counted })}
                </span>
              </span>
            )}
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * The upcoming events that do not fit: their emoji in small, then "+N" – plain text, no
 * border or fill, so it does not look like a button (it is not interactive). Names every
 * summed-up title for assistive tech. A list item: it ends the column's list of tiles.
 */
export function MoreLater({
  items,
  variant = "day",
}: {
  items: readonly CalendarEvent[];
  variant?: SummaryVariant;
}): React.JSX.Element {
  const { t } = useTranslation();
  const size = SIZES[variant];
  const max = variant === "day" ? MORE_ICONS_MAX : WEEK_MORE_ICONS_MAX;
  return (
    <li
      data-testid="column-more"
      data-count={items.length}
      className={`text-text-muted flex h-9 min-w-0 shrink-0 items-center overflow-hidden ${size.more}`}
    >
      {items.slice(0, max).map((event) => (
        <Emoji
          key={event.id}
          emoji={event.icon}
          className={`shrink-0 ${variant === "day" ? "text-[1.625rem]" : "text-[1.375rem]"}`}
        />
      ))}
      <span
        aria-hidden="true"
        data-testid="column-more-count"
        className="text-meta shrink-0 font-black"
      >
        {t("day.hidden.badge", { count: items.length })}
      </span>
      <span className="sr-only">
        {t(variant === "day" ? "day.hidden.later" : "week.more", {
          count: items.length,
          titles: items.map((event) => event.title),
        })}
      </span>
    </li>
  );
}
