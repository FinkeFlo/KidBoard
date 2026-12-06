import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { CHIP_DISC } from "../components/BringChips";
import { ChildAvatar } from "../components/ChildAvatar";
import { CHILD_EDGE, childColorStyle } from "../components/childColor";
import { resolveChildTint } from "../components/childTint";
import { Emoji, EMOJI_EM_BOX } from "../components/Emoji";
import { type FormatContext, formatWeekdayShort } from "../i18n/format";
import {
  BRING_BAG,
  type BringGroup,
  type BringReminder,
  type BringWhen,
} from "./buildBringReminder";
import { useContentWidth } from "./useContentWidth";

/**
 * Sizes of the 🎒 area in rem; the classes below use exactly these values (full class
 * names so Tailwind can see them).
 */
export const BRING_AREA_LAYOUT = {
  /** Padding around the content (`p-1.5`). */
  padRem: 0.375,
  /** One row of groups (`h-9`). */
  rowRem: 2.25,
  /** Gap between two rows (`gap-1`). */
  rowGapRem: 0.25,
  /** The head beside the rows (`w-18`), and the gap to the rows (`gap-1.5`). */
  headWidthRem: 4.5,
  headGapRem: 0.375,
  /**
   * The head's stack in the evening: 🎒 with the day cue (`h-7`), the weekday pill
   * (`h-6`), the label (`h-5`).
   */
  headTomorrowRem: 1.75 + 1.5 + 1.25,
  /** … and in the morning: 🎒 with the day cue, and the label. */
  headTodayRem: 1.75 + 1.25,
} as const;

/**
 * Sizes of the compact 🎒 area in today's week column (T-60c) in rem: the head is one line
 * above the rows (the column is too narrow for a head beside them), the rows as in the
 * overview. The classes below use exactly these values.
 */
export const BRING_WEEK_LAYOUT = {
  /** Padding around the content (`p-1`). */
  padRem: 0.25,
  /**
   * The head line (`h-6`): 🎒 (1.25rem, one-em box), the day cue (2.25rem), the weekday
   * pill and the label, 0.125rem apart (`gap-0.5`); "Mon" and "Tomorrow" fit the 3fr
   * column at 1280x800 (e2e `weekAreaProblems`).
   */
  headRem: 1.5,
  /** Gap between the head and the rows, and between two rows (`gap-1`). */
  gapRem: 0.25,
  /** One row of groups (`h-9`), as in the overview. */
  rowRem: BRING_AREA_LAYOUT.rowRem,
} as const;

/** Where the area is drawn: beside today's overview list, or in today's week column. */
export type BringAreaVariant = "overview" | "week";

/**
 * Height in rem of the 🎒 area with `rows` rows of groups. Overview: the padding plus the
 * taller of the rows and the head beside them (which is taller in the evening, `when`).
 * Week: the padding, the head line above the rows and the rows (the same for both `when`).
 */
export function bringAreaRem(
  rows: number,
  when: BringWhen,
  variant: BringAreaVariant = "overview",
): number {
  const count = Math.max(1, rows);
  if (variant === "week") {
    const w = BRING_WEEK_LAYOUT;
    return 2 * w.padRem + w.headRem + count * (w.gapRem + w.rowRem);
  }
  const l = BRING_AREA_LAYOUT;
  const stack = count * l.rowRem + (count - 1) * l.rowGapRem;
  const head = when === "tomorrow" ? l.headTomorrowRem : l.headTodayRem;
  return 2 * l.padRem + Math.max(stack, head);
}

/**
 * How many rows the area draws for `groups` groups when it may be `budgetRem` high
 * (`null`: not measured, then one row per group). Every group gets a row of its own while
 * they fit; with fewer rows, the last one holds the remaining groups side by side (see
 * {@link bringRowsOf}). Always at least one row (a too short budget still gets the
 * one-row area).
 */
export function bringAreaRows(
  groups: number,
  budgetRem: number | null,
  when: BringWhen,
  variant: BringAreaVariant = "overview",
): number {
  if (groups <= 0) return 0;
  if (budgetRem === null) return groups;
  let rows = groups;
  while (rows > 1 && bringAreaRem(rows, when, variant) > budgetRem + 1e-6) {
    rows -= 1;
  }
  return rows;
}

/**
 * Splits `groups` groups into `rows` rows: one group per row, and when there are fewer
 * rows than groups, the last row holds all remaining groups. Group indexes, in order.
 */
export function bringRowsOf(groups: number, rows: number): number[][] {
  const count = Math.max(0, Math.min(rows, groups));
  return Array.from({ length: count }, (_, row) => {
    const last = row === count - 1;
    const end = last ? groups : row + 1;
    return Array.from({ length: end - row }, (_, offset) => row + offset);
  });
}

/**
 * Room of one row of groups in rem; the classes below use exactly these values (full
 * class names so Tailwind can see them).
 */
export const BRING_AREA_METRICS = {
  /** One chip disc (`size-7`). */
  chipRem: 1.75,
  /** Gap between the items of a group: badge, chips, "+N" (`gap-1`). */
  itemGapRem: 0.25,
  /** The child's avatar badge (`size-8`). */
  badgeRem: 2,
  /** Room kept for a "+N" (`min-w-8`): two digits ("+12") are 1.8rem wide. */
  moreRem: 2,
  /** Inline padding of a group with a badge (`ps-0.5 pe-2`) … */
  badgePadRem: 0.125 + 0.5,
  /** … and of the neutral group, which has none (`px-2`). */
  plainPadRem: 0.5 + 0.5,
  /** Gap between two groups and before the trailing "+N" (`gap-1.5`). */
  groupGapRem: 0.375,
} as const;

/** What the fit needs to know of a group: its icon count and whether it has a badge. */
export interface BringGroupSize {
  icons: number;
  badge: boolean;
}

export interface BringGroupFit {
  /** Groups drawn (the first `shown`), each with its drawn icon count. */
  drawn: number[];
  /** Icons of the groups that did not fit at all, counted in a trailing "+N". */
  hiddenIcons: number;
}

function groupRem(drawn: number, icons: number, badge: boolean): number {
  const m = BRING_AREA_METRICS;
  const more = drawn < icons ? 1 : 0;
  const items = (badge ? 1 : 0) + drawn + more;
  const pad = badge ? m.badgePadRem : m.plainPadRem;
  if (items === 0) return pad;
  return (
    pad +
    (badge ? m.badgeRem : 0) +
    drawn * m.chipRem +
    more * m.moreRem +
    (items - 1) * m.itemGapRem
  );
}

/**
 * Width in rem of the groups row when group `i` draws `drawn[i]` chips (plus its "+N"
 * when that is fewer than its icons), with a trailing "+N" when `hidden`.
 */
export function bringRowRem(
  groups: readonly BringGroupSize[],
  drawn: readonly number[],
  hidden: boolean,
): number {
  const m = BRING_AREA_METRICS;
  const widths = drawn.map((count, index) => {
    const group = groups[index];
    return group === undefined ? 0 : groupRem(count, group.icons, group.badge);
  });
  const parts = widths.length + (hidden ? 1 : 0);
  return (
    widths.reduce((sum, width) => sum + width, 0) +
    (hidden ? m.moreRem : 0) +
    Math.max(0, parts - 1) * m.groupGapRem
  );
}

/**
 * Which icons of the groups of one row of the 🎒 area fit it `widthRem` wide (`null`:
 * not measured, then all of them). A row usually holds one group (its icons in event
 * order, so a cut row keeps the earliest event's icons); the last row may hold several. Whole icons only, as `stripIconsThatFit`: every group keeps its badge
 * and shows as many whole chips as fit, its other icons in a plain-text "+N". Groups are
 * kept in order (neutral first, then config order); room is shared out one chip at a time
 * across them, so every child gets a fair share. Only when not even every group's badge
 * and "+N" fit, the last groups are left out and their icons counted in a trailing "+N".
 * `shown + counted` always covers every icon (the area's accessible name lists them all).
 */
export function bringGroupsThatFit(
  groups: readonly BringGroupSize[],
  widthRem: number | null,
): BringGroupFit {
  const all = groups.map((group) => Math.max(0, group.icons));
  if (widthRem === null) return { drawn: all, hiddenIcons: 0 };
  const available = widthRem + 1e-6;
  const iconsFrom = (start: number): number =>
    all.slice(start).reduce((sum, icons) => sum + icons, 0);

  // The most groups whose badge and "+N" fit (with a trailing "+N" for the rest).
  let shown = groups.length;
  while (
    shown > 0 &&
    bringRowRem(
      groups,
      new Array<number>(shown).fill(0),
      shown < groups.length,
    ) > available
  ) {
    shown -= 1;
  }
  const hidden = shown < groups.length;
  const drawn = new Array<number>(shown).fill(0);
  // One more chip per group in turn, while the row still fits.
  let grew = true;
  while (grew) {
    grew = false;
    for (let index = 0; index < shown; index += 1) {
      const current = drawn[index] ?? 0;
      if (current >= (all[index] ?? 0)) continue;
      drawn[index] = current + 1;
      if (bringRowRem(groups, drawn, hidden) <= available) {
        grew = true;
        continue;
      }
      // One more chip does not fit with the group's "+N" kept; all of its remaining
      // chips may still, as the "+N" then falls away (it is wider than a chip).
      drawn[index] = all[index] ?? current;
      if (bringRowRem(groups, drawn, hidden) <= available) {
        grew = true;
      } else {
        drawn[index] = current;
      }
    }
  }
  return { drawn, hiddenIcons: iconsFrom(shown) };
}

function groupName(group: BringGroup, everyone: string): string {
  return `${group.child?.name ?? everyone} ${group.icons.join(" ")}`;
}

/**
 * The "→" that leads tomorrow's weather in the evening clothing row (`ClothingRow`, T-49),
 * its only user since T-60c: the 🎒 area's head no longer draws it (its arrow is part of
 * {@link DayCue}). Decorative (`aria-hidden`), muted `currentColor`, mirrored for
 * right-to-left scripts; `testId` is the caller's test hook.
 */
export function TowardsArrow({
  testId,
}: {
  testId: string;
}): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      data-testid={testId}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-text-muted size-4 shrink-0 rtl:-scale-x-100"
    >
      <path d="M4 12h15M13 6l6 6-6 6" />
    </svg>
  );
}

/**
 * Size of the day cue: as tall as the 🎒 beside it (overview 1.5rem, so 🎒, the gap and
 * the cue are 4.325rem in the 4.5rem head; week 1.25rem, so the head line keeps room for
 * "Mon" and "Tomorrow"), the viewBox's 9:5 ratio.
 */
const DAY_CUE_SIZE: Record<BringAreaVariant, string> = {
  overview: "h-6 w-[2.7rem]",
  week: "h-5 w-9",
};

/**
 * The 🎒 area's day cue for children who cannot read yet (T-60c), drawn here (original
 * artwork, no emoji): two day cards side by side, like the board's columns with today
 * first. The first card always wears the today ring (`--color-today-ring`, as today's
 * column); the solid card (`--color-text`) is the day the bag is for. Evening: a ringed
 * empty card, an arrow, then the solid card (tomorrow, "the next one"); morning: the
 * ringed card is the solid one and the next card is only a dashed outline, no arrow
 * ("this one, now"). Never a moon (🌙 counts sleeps, merge rule 1), no sun (🌅 🌞 ☀️ are the
 * time of day and the "Today" button). Decorative: the weekday pill, the word and the
 * region's name say the same. Mirrored for right-to-left scripts. Its ink is UI ink on the
 * area's `surface-sunken` (>= 3:1 in both themes, `tokens.test.ts`), never dimmed like an
 * emoji.
 */
function DayCue({
  when,
  variant,
}: {
  when: BringWhen;
  variant: BringAreaVariant;
}): React.JSX.Element {
  const tomorrow = when === "tomorrow";
  return (
    <svg
      aria-hidden="true"
      data-testid="bring-day-cue"
      data-when={when}
      viewBox="0 0 36 20"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${DAY_CUE_SIZE[variant]} shrink-0 rtl:-scale-x-100`}
    >
      <rect
        data-part="today"
        x="1.75"
        y="2.75"
        width="11"
        height="14.5"
        rx="3"
        strokeWidth="2.5"
        className={`stroke-today-ring ${tomorrow ? "fill-none" : "fill-text"}`}
      />
      {tomorrow ? (
        <>
          <path
            data-part="arrow"
            d="M16 10h5.5M19 7l3 3-3 3"
            fill="none"
            strokeWidth="2"
            className="stroke-text-muted"
          />
          <rect
            data-part="target"
            x="23.25"
            y="2.75"
            width="11"
            height="14.5"
            rx="3"
            className="fill-text"
          />
        </>
      ) : (
        <rect
          data-part="next"
          x="24"
          y="3.5"
          width="9.5"
          height="13"
          rx="2.5"
          fill="none"
          strokeWidth="2.25"
          strokeDasharray="3 2.5"
          className="stroke-text-muted"
        />
      )}
    </svg>
  );
}

/** The short weekday pill of the 🎒 area's day cue (overview, and the week's smaller one). */
const DAY_PILL =
  "rounded-pill bg-surface-raised inset-ring-border text-text leading-tight font-black inset-ring-1";
const DAY_PILL_SIZE: Record<BringAreaVariant, string> = {
  overview: "text-meta px-1.5",
  week: "text-caption px-1",
};

/** One group: a pill with the child's badge (none for everyone) and whole chips. */
function GroupPill({
  group,
  drawn,
}: {
  group: BringGroup;
  drawn: number;
}): React.JSX.Element {
  const { t } = useTranslation();
  const counted = group.icons.length - drawn;
  const child = group.child;
  return (
    <span
      data-testid="bring-group"
      data-child={child?.id ?? ""}
      data-count={group.icons.length}
      data-drawn={drawn}
      style={
        child === null
          ? undefined
          : {
              background: resolveChildTint(child),
              ...childColorStyle(child.color),
            }
      }
      className={`rounded-pill flex h-9 shrink-0 items-center gap-1 ${
        child === null
          ? "bg-surface-raised inset-ring-border px-2 inset-ring-1"
          : `${CHILD_EDGE} ps-0.5 pe-2 inset-ring-2`
      }`}
    >
      {child !== null && (
        <ChildAvatar decorative child={child} className="text-body size-8" />
      )}
      {group.icons.slice(0, drawn).map((icon, position) => (
        <span
          key={`${String(position)}-${icon}`}
          data-testid="bring-area-chip"
          className={`size-7 ${CHIP_DISC}`}
        >
          <Emoji emoji={icon} className="text-[1.125rem]" />
        </span>
      ))}
      {counted > 0 && (
        <span
          data-testid="bring-group-more"
          className="text-meta text-text-muted min-w-8 shrink-0 text-center font-black"
        >
          {t("day.hidden.badge", { count: counted })}
        </span>
      )}
    </span>
  );
}

/** The rows of groups: one {@link GroupPill} per group, whole chips, "+N" for the rest. */
function GroupRows({
  groups,
  rows,
  width,
}: {
  groups: readonly BringGroup[];
  rows: readonly (readonly number[])[];
  width: number | null;
}): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <>
      {rows.map((indexes) => {
        const rowGroups = indexes.flatMap((index) => {
          const group = groups[index];
          return group === undefined ? [] : [group];
        });
        const fit = bringGroupsThatFit(
          rowGroups.map((group) => ({
            icons: group.icons.length,
            badge: group.child !== null,
          })),
          width,
        );
        return (
          <div
            key={rowGroups.map((group) => group.child?.id ?? "").join(",")}
            data-testid="bring-area-row"
            className="flex h-9 min-w-0 shrink-0 items-center gap-1.5 overflow-hidden"
          >
            {fit.drawn.map((drawn, position) => {
              const group = rowGroups[position];
              if (group === undefined) return null;
              return (
                <GroupPill
                  key={group.child?.id ?? "everyone"}
                  group={group}
                  drawn={drawn}
                />
              );
            })}
            {fit.hiddenIcons > 0 && (
              <span
                data-testid="bring-area-more"
                className="text-meta text-text-muted min-w-8 shrink-0 text-center font-black"
              >
                {t("day.hidden.badge", { count: fit.hiddenIcons })}
              </span>
            )}
          </div>
        );
      })}
    </>
  );
}

/**
 * The evening-before 🎒 area (T-36) in today's column: a head with 🎒 and the day it is
 * for, then one row per group (the neutral group for everyone first, then one per child
 * in config order: avatar badge, the child's tint and edge, the icons as chips), so every
 * child's icons show side by side, not behind a "+N".
 *
 * The head (decorative; the region's name says it in words): 🎒 with the {@link DayCue}
 * pictogram for non-readers (T-60c), then in the evening tomorrow's short weekday and
 * "Tomorrow", in the morning "Today". `variant` `overview` (today's overview column) puts
 * the head beside the rows as a stack; `week` (today's week column, narrower) puts it on
 * one line above them. Its height is fixed by its row count and variant
 * ({@link bringAreaRem}); `maxRows` (from the column's space, `null`: one row per group)
 * caps it, and with fewer rows than groups the last row holds the rest side by side. Each
 * row measures its width and draws whole chips only (in event order), the rest of a group
 * as a plain-text "+N" ({@link bringGroupsThatFit}): a last resort for a very long list.
 * A labelled region (not a live region) whose name lists every child and icon; nothing
 * in it is interactive. Rendered only when there is something to pack. Emoji are React
 * text only (through `<Emoji>`, dimmed at night, 🎒 in a font-independent one-em box); the
 * chips use the shared {@link CHIP_DISC} (`--color-chip`, lighter at night).
 */
export function BringArea({
  reminder,
  format,
  maxRows = null,
  variant = "overview",
}: {
  reminder: BringReminder;
  format: FormatContext;
  maxRows?: number | null;
  variant?: BringAreaVariant;
}): React.JSX.Element | null {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const width = useContentWidth(ref);
  const { groups } = reminder;
  if (groups.length === 0) return null;
  const rows = bringRowsOf(
    groups.length,
    Math.max(1, Math.min(groups.length, maxRows ?? groups.length)),
  );
  const everyone = t("bring.everyone");
  const tomorrow = reminder.when === "tomorrow";
  const label = t(tomorrow ? "bring.tomorrow" : "bring.today", {
    groups: groups.map((group) => groupName(group, everyone)),
  });
  const week = variant === "week";
  const day = tomorrow && (
    <span
      data-testid="bring-day"
      className={`shrink-0 ${DAY_PILL} ${DAY_PILL_SIZE[variant]}`}
    >
      {formatWeekdayShort(reminder.date, format)}
    </span>
  );
  const cue = (
    <span
      data-testid="bring-cue"
      className={`text-caption text-text-muted max-w-full truncate font-extrabold ${
        week ? "min-w-0" : "h-5"
      }`}
    >
      {t(tomorrow ? "bring.cueTomorrow" : "bring.cueToday")}
    </span>
  );
  return (
    <section
      aria-label={label}
      data-testid="bring-area"
      data-variant={variant}
      data-when={reminder.when}
      data-rows={rows.length}
      style={{
        height: `${String(bringAreaRem(rows.length, reminder.when, variant))}rem`,
      }}
      className={`bg-surface-sunken rounded-tile inset-ring-border flex shrink-0 overflow-hidden inset-ring-1 ${
        week ? "flex-col gap-1 p-1" : "items-center gap-1.5 p-1.5"
      }`}
    >
      {/* Who reads can tell the day; the region's name says it for assistive tech. */}
      {week ? (
        <div
          aria-hidden="true"
          data-testid="bring-head"
          className="flex h-6 min-w-0 shrink-0 items-center gap-0.5"
        >
          <Emoji
            emoji={BRING_BAG}
            className={`${EMOJI_EM_BOX} text-[1.25rem]`}
          />
          <DayCue when={reminder.when} variant={variant} />
          {day}
          {cue}
        </div>
      ) : (
        <div
          aria-hidden="true"
          data-testid="bring-head"
          className="flex w-18 shrink-0 flex-col items-center justify-center"
        >
          <span className="flex h-7 items-center gap-0.5">
            <Emoji
              emoji={BRING_BAG}
              className={`${EMOJI_EM_BOX} text-[1.5rem]`}
            />
            <DayCue when={reminder.when} variant={variant} />
          </span>
          {day !== false && (
            <span className="flex h-6 items-center">{day}</span>
          )}
          {cue}
        </div>
      )}
      <div
        ref={ref}
        aria-hidden="true"
        data-testid="bring-groups"
        className={`flex min-w-0 flex-col gap-1 ${
          week ? "shrink-0" : "flex-1 basis-0 justify-center"
        }`}
      >
        <GroupRows groups={groups} rows={rows} width={width} />
      </div>
    </section>
  );
}
