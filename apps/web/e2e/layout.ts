import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";

import { agenda, type MockEvent } from "./mockApi";

/** A busy board: 6 events on each of the next 7 days, 4 meals a day. */
export const BUSY: MockEvent[] = Array.from({ length: 7 }, (_, day) => [
  { title: `Swimming ${String(day)}`, icon: "🏊", time: "07:30", day },
  { title: `Dentist ${String(day)}`, icon: "🦷", time: "08:30", day },
  { title: `Music ${String(day)}`, icon: "🎻", time: "11:30", day },
  { title: `Football ${String(day)}`, icon: "⚽", time: "15:00", day },
  { title: `Bath ${String(day)}`, icon: "🛁", time: "18:00", day },
  { title: `Trip ${String(day)}`, icon: "🦁", time: null, day },
]).flat();
export const MEALS = Array.from({ length: 7 }, (_, day) => [
  { slot: "breakfast", title: "Oatmeal with berries", icon: "🥣", day },
  { slot: "lunch", title: "Spaghetti with tomato sauce", icon: "🍝", day },
  { slot: "dinner", title: "Vegetable soup and bread", icon: "🍲", day },
  { slot: "unspecified", title: "Apple slices", icon: "🍎", day },
]).flat();

export function withCountdown(day: number, extra: MockEvent[] = []): unknown {
  return agenda(
    [
      ...BUSY,
      {
        title: "Christmas party",
        icon: "🎄",
        time: null,
        day,
        countdown: true,
      },
      ...extra,
    ],
    MEALS,
  );
}

/** Nothing scrolls, is clipped or leaves the viewport; the countdown stays in the header. */
export async function expectNoOverflow(page: Page): Promise<void> {
  const report = await page.evaluate(() => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const root = document.documentElement;
    const problems: string[] = [];
    const inside = (rect: DOMRect, box: DOMRect): boolean =>
      rect.left >= box.left - 0.5 &&
      rect.top >= box.top - 0.5 &&
      rect.right <= box.right + 0.5 &&
      rect.bottom <= box.bottom + 0.5;
    const screen = new DOMRect(0, 0, viewport.width, viewport.height);
    // `column-events` clips (overflow hidden), so its own scroll size reveals a cut tile.
    for (const el of document.querySelectorAll<HTMLElement>(
      "main, header, [data-testid=countdown], [data-testid=day-column], [data-testid=column-events], [data-testid=nav-rail], article",
    )) {
      const name = `${el.tagName}[${el.dataset["testid"] ?? ""}] ${el.textContent.slice(0, 24)}`;
      if (el.scrollHeight > el.clientHeight + 1) problems.push(`${name} h`);
      if (el.scrollWidth > el.clientWidth + 1) problems.push(`${name} w`);
      if (!inside(el.getBoundingClientRect(), screen)) {
        problems.push(`${name} off-screen`);
      }
    }
    // Every part of the countdown lies inside it, and it lies inside the header.
    const countdown = document.querySelector("[data-testid=countdown]");
    const header = document.querySelector("header");
    if (countdown !== null && header !== null) {
      const box = countdown.getBoundingClientRect();
      if (!inside(box, header.getBoundingClientRect())) {
        problems.push("countdown outside header");
      }
      for (const part of countdown.querySelectorAll("span")) {
        if (!inside(part.getBoundingClientRect(), box)) {
          problems.push(`countdown part ${part.textContent}`);
        }
      }
    }
    // Every list item, tile, badge, strip and now line lies inside its day column.
    for (const column of document.querySelectorAll(
      "[data-testid=day-column]",
    )) {
      const box = column.getBoundingClientRect();
      for (const item of column.querySelectorAll(
        "li, article, [data-testid=child-badges], [data-testid=past-strip], [data-testid=now-line]",
      )) {
        if (!inside(item.getBoundingClientRect(), box)) {
          problems.push(`escaping ${item.textContent.slice(0, 24)}`);
        }
      }
    }
    return {
      docScroll: [root.scrollWidth, root.scrollHeight],
      viewport: [viewport.width, viewport.height],
      problems,
    };
  });
  expect(report.docScroll[0]).toBeLessThanOrEqual(report.viewport[0] ?? 0);
  expect(report.docScroll[1]).toBeLessThanOrEqual(report.viewport[1] ?? 0);
  expect(report.problems).toEqual([]);
}

/**
 * Smallest emoji size (rem) of today's tile sizes: large 3.5rem, medium 3rem, dense
 * 2.75rem, slim 2rem (the last step before "+N"); prominent tiles are larger still.
 */
export function minEmojiRem(size: string): number {
  if (size === "large") return 3.5;
  if (size === "medium") return 3;
  // Today's last step before "+N": title and time in one row, emoji as on week tiles.
  if (size === "slim") return 2;
  return 2.75;
}

/** Moon symbols drawn in the countdown. */
export async function moons(page: Page): Promise<number> {
  return page
    .getByTestId("countdown")
    .locator(".font-emoji")
    .filter({ hasText: /^🌙$/u })
    .count();
}

export interface ColumnAccount {
  /** Accessible names of the timed tiles shown. */
  shown: string[];
  /** Events folded into the "vorbei" strip, and the strip's accessible name. */
  folded: number;
  stripName: string;
  /** Events summed up in the trailing "+N", and its screen-reader text. */
  hidden: number;
  hiddenText: string;
}

/** What a day column does with its timed events: shown, folded, summed up. */
export async function columnAccount(column: Locator): Promise<ColumnAccount> {
  const list = column.getByTestId("column-events");
  const shown = await list
    .getByTestId("event-tile")
    .evaluateAll((tiles) =>
      tiles.map((tile) => tile.getAttribute("aria-label") ?? ""),
    );
  const strip = list.getByTestId("past-strip");
  const more = list.getByTestId("column-more");
  const folded =
    (await strip.count()) > 0
      ? Number(await strip.getAttribute("data-count"))
      : 0;
  const hidden =
    (await more.count()) > 0
      ? Number(await more.getAttribute("data-count"))
      : 0;
  return {
    shown,
    folded,
    stripName:
      folded > 0 ? ((await strip.getAttribute("aria-label")) ?? "") : "",
    hidden,
    hiddenText:
      hidden > 0 ? ((await more.locator(".sr-only").textContent()) ?? "") : "",
  };
}

export interface ClothingPlacement {
  /** Icon size (rem) the row picked to stay on one line. */
  iconRem: number;
  /** Overlaps, cut icons, parts outside today's column, icons below 1.5rem. */
  problems: string[];
  /** The clothing pill sits on the heading row (beside the chip), not wrapped below it. */
  sameLine: boolean;
}

/**
 * Where today's clothing pill (T-49) sits: in the heading row before the weather chip (it
 * must never wrap below it); never over the heading, the chip or the event list, whole
 * icons only, each at least 1.5rem. `iconRem` is the size the row picked.
 */
export async function clothingPlacement(
  page: Page,
): Promise<ClothingPlacement> {
  // The fit is checked again once the web fonts are in: measure after them.
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  return page
    .locator("[data-testid=day-column][data-today=true]")
    .evaluate((column) => {
      const problems: string[] = [];
      const row = column.querySelector("[data-testid=clothing-row]");
      const chip = column.querySelector(
        "[data-testid=weather-head] [data-testid=weather-chip]",
      );
      const heading = column.querySelector("h2");
      const list = column.querySelector("[data-testid=column-events]");
      if (row === null || heading === null || list === null) {
        return { problems: ["missing part"], sameLine: false, iconRem: 0 };
      }
      const inside = (rect: DOMRect, outer: DOMRect): boolean =>
        rect.left >= outer.left - 0.5 &&
        rect.right <= outer.right + 0.5 &&
        rect.top >= outer.top - 0.5 &&
        rect.bottom <= outer.bottom + 0.5;
      const overlap = (a: DOMRect, b: DOMRect): boolean =>
        a.left < b.right - 0.5 &&
        b.left < a.right - 0.5 &&
        a.top < b.bottom - 0.5 &&
        b.top < a.bottom - 0.5;
      const box = row.getBoundingClientRect();
      // The chip may have given way (evening fallback): the pill's own line then counts.
      const chipBox = chip?.getBoundingClientRect() ?? box;
      const headingBox = heading.getBoundingClientRect();
      const columnBox = column.getBoundingClientRect();
      if (!inside(box, columnBox)) problems.push("row out");
      if (!inside(chipBox, columnBox)) problems.push("chip out");
      if (chip !== null && overlap(box, chipBox)) {
        problems.push("row over the chip");
      }
      if (overlap(box, headingBox)) problems.push("row over the heading");
      if (chip !== null && overlap(chipBox, headingBox)) {
        problems.push("chip over the heading");
      }
      // The pill is never clipped by the weather head (nothing hides on its left).
      const head = column.querySelector("[data-testid=weather-head]");
      if (head !== null && !inside(box, head.getBoundingClientRect())) {
        problems.push("row clipped");
      }
      if (box.bottom > list.getBoundingClientRect().top + 0.5)
        problems.push("row over the events");
      for (const item of row.querySelectorAll("[data-testid=clothing-item]")) {
        if (!inside(item.getBoundingClientRect(), box)) {
          problems.push(`cut item ${item.textContent}`);
        }
      }
      const rem = parseFloat(
        getComputedStyle(document.documentElement).fontSize,
      );
      for (const icon of row.querySelectorAll(
        "[data-testid=clothing-item] .font-emoji, [data-testid=clothing-pictogram]",
      )) {
        const size = parseFloat(getComputedStyle(icon).fontSize) / rem;
        if (size < 1.5 - 0.01) problems.push(`small icon ${String(size)}`);
      }
      // The heading keeps its whole text ("Today" is never cut by the weather).
      if (heading.scrollWidth > heading.clientWidth + 1) {
        problems.push("heading cut");
      }
      const middle = (box.top + box.bottom) / 2;
      return {
        problems,
        sameLine: middle > chipBox.top && middle < chipBox.bottom,
        iconRem: Number(row.getAttribute("data-icon-rem")),
      };
    });
}

/** Tolerance for sub-pixel layout in CSS px. */
const SUBPIXEL = 0.5;

/**
 * Every week tile, measured in the browser (T-60): nothing inside a tile leaves its row or
 * the tile (an element inside an `overflow: hidden` box is that box's business, e.g. a
 * truncated title); the emoji sits centred on its light disc in a one-em box (whatever the
 * emoji font), clear of the tile's top edge (`discClearRem`); the time-of-day icon shares
 * the row with the time; the title is shown (cut with an ellipsis at most); in the six
 * narrow columns the time label ("10:30 PM", "Ganztägig") is never cut. Returns the
 * problems found, an empty list when all is well.
 */
export async function weekTileProblems(
  page: Page,
  discClearRem = 0.25,
): Promise<string[]> {
  await page.evaluate(() => document.fonts.ready);
  return page.getByTestId("week-board").evaluate(
    (board, { clear, subpixel }) => {
      const rem = parseFloat(
        getComputedStyle(document.documentElement).fontSize,
      );
      const problems: string[] = [];
      const inside = (rect: DOMRect, box: DOMRect): boolean =>
        rect.left >= box.left - subpixel &&
        rect.top >= box.top - subpixel &&
        rect.right <= box.right + subpixel &&
        rect.bottom <= box.bottom + subpixel;
      const clips = (el: Element): boolean =>
        getComputedStyle(el).overflow !== "visible";
      for (const column of board.querySelectorAll<HTMLElement>(
        "[data-testid=day-column]",
      )) {
        const today = column.dataset["today"] === "true";
        for (const tile of column.querySelectorAll<HTMLElement>("article")) {
          const name = `${column.dataset["date"] ?? ""} ${tile.dataset["size"] ?? ""} ${(tile.getAttribute("aria-label") ?? "").slice(0, 30)}`;
          const box = tile.getBoundingClientRect();
          // Rows (flex/grid boxes that do not clip) hold their children; the tile holds all.
          const walk = (parent: Element): void => {
            const parentBox = parent.getBoundingClientRect();
            const display = getComputedStyle(parent).display;
            const row =
              parent !== tile &&
              (display.includes("flex") || display.includes("grid"));
            for (const child of parent.children) {
              const style = getComputedStyle(child);
              if (style.display === "none" || style.position === "absolute") {
                continue;
              }
              const rect = child.getBoundingClientRect();
              if (!inside(rect, box)) problems.push(`${name}: leaves the tile`);
              if (row && !inside(rect, parentBox)) {
                problems.push(
                  `${name}: leaves its row (${child.tagName} ${child.textContent.slice(0, 12)})`,
                );
              }
              if (!clips(child)) walk(child);
            }
          };
          walk(tile);
          const disc = tile.querySelector("[data-testid=emoji-disc]");
          if (disc === null) {
            problems.push(`${name}: no disc`);
          } else if (
            (disc.getBoundingClientRect().top - box.top) / rem <
            clear - 0.01
          ) {
            problems.push(`${name}: disc at the top edge`);
          }
          // The emoji's box is one em square whatever the emoji font's advance width
          // (Noto Color Emoji is about 1.25em wide), and the glyph is centred on the disc.
          const glyph = disc?.querySelector(".font-emoji");
          if (disc !== null && glyph !== null && glyph !== undefined) {
            const glyphBox = glyph.getBoundingClientRect();
            const em = parseFloat(getComputedStyle(glyph).fontSize);
            if (
              Math.abs(glyphBox.width - em) > subpixel ||
              Math.abs(glyphBox.height - em) > subpixel
            ) {
              problems.push(`${name}: emoji box not one em square`);
            }
            const range = document.createRange();
            range.selectNodeContents(glyph);
            const ink = range.getBoundingClientRect();
            const discBox = disc.getBoundingClientRect();
            if (
              Math.abs(
                ink.left + ink.width / 2 - (discBox.left + discBox.width / 2),
              ) > subpixel
            ) {
              problems.push(`${name}: emoji off the disc's centre`);
            }
          }
          const title = tile.querySelector("[data-testid=tile-title]");
          const line = title?.parentElement;
          if (
            line === null ||
            line === undefined ||
            getComputedStyle(line).display === "none"
          ) {
            problems.push(`${name}: no title`);
          } else {
            const cut =
              line.scrollWidth > line.clientWidth + 1 ||
              line.scrollHeight > line.clientHeight + 1 ||
              (title !== null &&
                title instanceof HTMLElement &&
                (title.scrollWidth > title.clientWidth + 1 ||
                  title.scrollHeight > title.clientHeight + 1));
            // `line-clamp` draws its own ellipsis; `truncate` sets `text-overflow`.
            const ellipsis = [line, title].some((el) => {
              if (!(el instanceof HTMLElement)) return false;
              const css = getComputedStyle(el);
              return (
                css.textOverflow === "ellipsis" ||
                css.webkitLineClamp !== "none"
              );
            });
            if (cut && !ellipsis) problems.push(`${name}: title cut bare`);
            // A clamp draws its ellipsis only when the text fills its first line: a
            // title pushed below an empty first line (e.g. by floated badges) is cut by
            // a whole line with no ellipsis.
            if (cut && title !== null) {
              const range = document.createRange();
              range.selectNodeContents(title);
              const tops = [...range.getClientRects()]
                .filter((rect) => rect.width > 0)
                .map((rect) => rect.top);
              const lineHeight = parseFloat(getComputedStyle(line).lineHeight);
              if (
                tops.length > 0 &&
                Math.min(...tops) - line.getBoundingClientRect().top >
                  lineHeight / 2
              ) {
                problems.push(`${name}: title starts below an empty line`);
              }
            }
          }
          const meta = tile.querySelector("[data-testid=tile-meta]");
          const time = tile.querySelector<HTMLElement>(
            "[data-testid=tile-time]",
          );
          const timeOfDay = meta?.querySelector(".font-emoji");
          if (
            tile.dataset["allDay"] !== "true" &&
            time !== null &&
            timeOfDay !== undefined &&
            timeOfDay !== null &&
            timeOfDay.parentElement !== time.parentElement
          ) {
            problems.push(`${name}: time-of-day icon away from the time`);
          }
          if (
            !today &&
            time !== null &&
            time.scrollWidth > time.clientWidth + 1
          ) {
            problems.push(`${name}: time label cut (${time.textContent})`);
          }
        }
      }
      return problems;
    },
    { clear: discClearRem, subpixel: SUBPIXEL },
  );
}

/** Bring chip sizes (rem) per column: today's wider column and the narrow ones. */
export async function weekChipSizes(
  page: Page,
): Promise<{ today: number[]; narrow: { size: string; rem: number }[] }> {
  return page.getByTestId("week-board").evaluate((board) => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const today: number[] = [];
    const narrow: { size: string; rem: number }[] = [];
    for (const chip of board.querySelectorAll("[data-testid=bring-chip]")) {
      const width = chip.getBoundingClientRect().width / rem;
      const column = chip.closest<HTMLElement>("[data-testid=day-column]");
      const tile = chip.closest<HTMLElement>("article");
      if (column?.dataset["today"] === "true") today.push(width);
      else narrow.push({ size: tile?.dataset["size"] ?? "", rem: width });
    }
    return { today, narrow };
  });
}

/**
 * Today's compact 🎒 area in the week view (T-60c), measured in the browser: it lies in
 * today's column below the event list (never over a tile) and above the meals; its head
 * (🎒, the day cue, the weekday pill, the label) and every row lie inside it, the label is
 * not cut, the cue is the drawn pictogram (never 🌙, no emoji); every chip is whole and
 * inside its row; each group's "+N" counts exactly the icons it does not draw, and drawn
 * plus counted covers every icon (`expectedIcons`). No other column has an area. Returns
 * the problems found, an empty list when all is well.
 */
export async function weekAreaProblems(
  page: Page,
  expectedIcons: number,
): Promise<string[]> {
  await page.evaluate(() => document.fonts.ready);
  return page.getByTestId("week-board").evaluate(
    (board, { expected, subpixel }) => {
      const problems: string[] = [];
      const inside = (rect: DOMRect, outer: DOMRect): boolean =>
        rect.left >= outer.left - subpixel &&
        rect.right <= outer.right + subpixel &&
        rect.top >= outer.top - subpixel &&
        rect.bottom <= outer.bottom + subpixel;
      const areas = board.querySelectorAll<HTMLElement>(
        "[data-testid=bring-area]",
      );
      if (areas.length !== 1) problems.push(`${String(areas.length)} areas`);
      const area = areas[0];
      if (area === undefined) return problems;
      const column = area.closest<HTMLElement>("[data-testid=day-column]");
      if (column?.dataset["today"] !== "true") problems.push("not today");
      if (area.dataset["variant"] !== "week") problems.push("not the week one");
      const head = area.querySelector<HTMLElement>("[data-testid=bring-head]");
      const cue = area.querySelector("[data-testid=bring-day-cue]");
      if (column === null || head === null || cue === null) {
        return [...problems, "missing part"];
      }
      const list = column.querySelector("[data-testid=column-events]");
      const meals = column.querySelector("[data-testid=meal-rows]");
      if (list === null) return [...problems, "no list"];
      const box = area.getBoundingClientRect();
      if (!inside(box, column.getBoundingClientRect())) problems.push("out");
      if (box.top < list.getBoundingClientRect().bottom - subpixel) {
        problems.push("area over the list");
      }
      for (const tile of list.querySelectorAll("article, li")) {
        if (tile.getBoundingClientRect().bottom > box.top + subpixel) {
          problems.push(`over a tile ${tile.textContent.slice(0, 16)}`);
        }
      }
      if (
        meals !== null &&
        box.bottom > meals.getBoundingClientRect().top + subpixel
      ) {
        problems.push("area over the meals");
      }
      const headBox = head.getBoundingClientRect();
      if (!inside(headBox, box)) problems.push("head out of the area");
      for (const part of head.children) {
        if (!inside(part.getBoundingClientRect(), headBox)) {
          problems.push(`head part out: ${part.textContent}`);
        }
      }
      const label = head.querySelector<HTMLElement>("[data-testid=bring-cue]");
      if (label === null || label.scrollWidth > label.clientWidth + 1) {
        problems.push(`label cut: ${label?.textContent ?? ""}`);
      }
      if (cue.tagName.toLowerCase() !== "svg") problems.push("cue not drawn");
      if (/🌙/u.test(area.textContent)) problems.push("moon");
      let counted = 0;
      for (const row of area.querySelectorAll("[data-testid=bring-area-row]")) {
        const rowBox = row.getBoundingClientRect();
        if (!inside(rowBox, box)) problems.push("row out of the area");
        for (const chip of row.querySelectorAll(
          "[data-testid=bring-area-chip]",
        )) {
          if (!inside(chip.getBoundingClientRect(), rowBox)) {
            problems.push(`cut chip ${chip.textContent}`);
          }
        }
        for (const group of row.querySelectorAll<HTMLElement>(
          "[data-testid=bring-group]",
        )) {
          if (!inside(group.getBoundingClientRect(), rowBox)) {
            problems.push(`cut group ${group.dataset["child"] ?? ""}`);
          }
          const count = Number(group.dataset["count"]);
          const drawn = Number(group.dataset["drawn"]);
          const chips = group.querySelectorAll("[data-testid=bring-area-chip]");
          if (chips.length !== drawn) problems.push("drawn count");
          const more = group.querySelector("[data-testid=bring-group-more]");
          const left = count - drawn;
          if (
            (more?.textContent ?? "") !== (left > 0 ? `+${String(left)}` : "")
          ) {
            problems.push(`+N ${more?.textContent ?? ""} for ${String(left)}`);
          }
          counted += count;
        }
        const trailing = row.querySelector("[data-testid=bring-area-more]");
        if (trailing !== null) {
          if (!inside(trailing.getBoundingClientRect(), rowBox)) {
            problems.push("cut trailing +N");
          }
          counted += Number(trailing.textContent.slice(1));
        }
      }
      if (counted !== expected) {
        problems.push(`${String(counted)} icons for ${String(expected)}`);
      }
      if (area.scrollHeight > area.clientHeight + 1) problems.push("area h");
      if (area.scrollWidth > area.clientWidth + 1) problems.push("area w");
      return problems;
    },
    { expected: expectedIcons, subpixel: SUBPIXEL },
  );
}
