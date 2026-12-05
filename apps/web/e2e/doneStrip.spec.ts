import { expect, type Locator, type Page, test } from "@playwright/test";

import { columnAccount, expectNoOverflow } from "./layout";
import {
  agenda,
  at,
  CHILDREN,
  config,
  mockBoard,
  type MockEvent,
} from "./mockApi";

/*
 * The "done" strip (T-60b). Overview (item 2): with up to eight past events the strip draws
 * every icon with room to spare (no icon touching the edge of its area, nothing clipped),
 * beyond that it folds into a correct "+N". Week (item 1): in the evening, when the column
 * has free height, today's wider column draws more icons and wraps to more rows instead of
 * "two icons and +N", the accessible name still names every title, and the strip only ever
 * takes height the upcoming tiles do not need. Both tablet sizes run every test.
 */

/** "Now": early evening, after every past event below and before the night mode. */
const EVENING = at("17:30");
const ICONS = [
  "🏊",
  "🦷",
  "📅",
  "🎻",
  "⚽",
  "🎨",
  "🎠",
  "📚",
  "🧸",
  "🚲",
  "🎹",
];

/** `count` finished one-hour events, hourly from 06:00 (the last one is over by 16:00). */
function pastEvents(count: number): MockEvent[] {
  return Array.from({ length: count }, (_, i) => ({
    title: `Termin ${String(i + 1)}`,
    icon: ICONS[i % ICONS.length] ?? "📅",
    time: `${String(6 + i).padStart(2, "0")}:00`,
    childIds: i % 2 === 0 ? ["mia"] : ["ben"],
  }));
}

/** `count` events still to come after "now" (18:00, 18:10, ...), each its own title. */
function upcomingEvents(count: number): MockEvent[] {
  return Array.from({ length: count }, (_, i) => ({
    title: `Spaeter ${String(i + 1)}`,
    icon: "🛁",
    time: `18:${String(i * 5).padStart(2, "0")}`,
  }));
}

interface StripReport {
  /** Drawn icon count and the strip's own counters. */
  drawn: number;
  count: number;
  rows: number;
  /** The "+N" text, `null` when there is none. */
  more: string | null;
  /** Height of the strip in rem. */
  heightRem: number;
  /** Strip clips its content (scroll size beyond the box), icons or "+N" outside it. */
  problems: string[];
  /** Room in rem between the right edge of the last item and its icon area's edge. */
  gapRem: number;
  /** Icon area width in rem. */
  areaRem: number;
}

/** Measures the strip of `column` in the browser. */
async function stripReport(column: Locator): Promise<StripReport> {
  const strip = column.getByTestId("past-strip");
  await expect(strip).toBeVisible();
  await strip.page().evaluate(() => document.fonts.ready);
  return strip.evaluate((el: HTMLElement) => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const box = el.getBoundingClientRect();
    const area = el.querySelector<HTMLElement>(
      "[data-testid=past-strip-icons]",
    );
    if (area === null) throw new Error("no icon area");
    const areaBox = area.getBoundingClientRect();
    const problems: string[] = [];
    if (el.scrollHeight > el.clientHeight + 1) problems.push("strip h");
    if (el.scrollWidth > el.clientWidth + 1) problems.push("strip w");
    const items = [
      ...el.querySelectorAll(
        "[data-testid=past-strip-icon], [data-testid=past-strip-more]",
      ),
    ];
    let rightmost = areaBox.left;
    for (const item of items) {
      const rect = item.getBoundingClientRect();
      rightmost = Math.max(rightmost, rect.right);
      if (
        rect.left < areaBox.left - 0.5 ||
        rect.right > areaBox.right + 0.5 ||
        rect.top < box.top - 0.5 ||
        rect.bottom > box.bottom + 0.5
      ) {
        problems.push(`outside: ${item.textContent}`);
      }
    }
    const more = el.querySelector("[data-testid=past-strip-more]");
    return {
      drawn: Number(el.dataset["drawn"]),
      count: Number(el.dataset["count"]),
      rows: Number(el.dataset["rows"]),
      more:
        more === null
          ? null
          : (more.querySelector("[aria-hidden=true]")?.textContent ?? null),
      heightRem: box.height / rem,
      problems,
      gapRem: (areaBox.right - rightmost) / rem,
      areaRem: areaBox.width / rem,
    };
  });
}

/** Today's column, in the view the board is showing. */
function todayColumn(page: Page): Locator {
  return page.locator("[data-testid=day-column][data-today=true]");
}

async function loadBoard(
  page: Page,
  locale: "de" | "en",
  events: MockEvent[],
): Promise<void> {
  await mockBoard(page, {
    config: config({ locale, children: CHILDREN }),
    agenda: agenda(events, []),
    now: EVENING,
  });
  await page.goto("/?burnin=0");
  await expect(page.getByTestId("board-ready")).toBeVisible();
}

test.describe("overview done strip", () => {
  for (const locale of ["de", "en"] as const) {
    for (let past = 6; past <= 10; past += 1) {
      test(`${String(past)} past events (${locale}): up to eight icons with room to spare, then a correct +N`, async ({
        page,
      }) => {
        const events = [...pastEvents(past), ...upcomingEvents(4)];
        await loadBoard(page, locale, events);
        const today = todayColumn(page);
        const report = await stripReport(today);
        // Nothing is clipped; every icon and the "+N" lie inside the icon area.
        expect(report.problems).toEqual([]);
        expect(report.count).toBe(past);
        const counted = report.more === null ? 0 : Number(report.more.slice(1));
        expect(report.drawn + counted).toBe(past);
        // Slack at the end of the icon area in every case, with a "+N" as well.
        expect(report.gapRem).toBeGreaterThanOrEqual(0.5);
        if (past <= 8) {
          // Room for the eighth past event: every icon, no "+N".
          expect(report.drawn).toBe(past);
          expect(report.more).toBeNull();
        } else {
          expect(report.more).toBe(`+${String(counted)}`);
          expect(counted).toBeGreaterThan(0);
        }
        // The name still lists every folded title (no loss).
        const account = await columnAccount(today);
        expect(account.folded).toBe(past);
        for (const event of events.slice(0, past)) {
          expect(account.stripName).toContain(event.title);
        }
        expect(account.shown.length + account.folded + account.hidden).toBe(
          events.length,
        );
        await expectNoOverflow(page);
      });
    }
  }
});

test.describe("week done strip", () => {
  for (const locale of ["de", "en"] as const) {
    test(`evening with free height (${locale}): more icons and rows instead of two and +N, nothing lost`, async ({
      page,
    }) => {
      const events = [...pastEvents(9), ...upcomingEvents(1)];
      await loadBoard(page, locale, events);
      await page
        .getByRole("button", { name: locale === "de" ? "Woche" : "Week" })
        .click();
      await expect(page.getByTestId("day-column")).toHaveCount(7);
      const today = todayColumn(page);
      const report = await stripReport(today);
      expect(report.problems).toEqual([]);
      // Every finished event has its icon, spread over several rows, none counted.
      expect(report.count).toBe(9);
      expect(report.drawn).toBe(9);
      expect(report.more).toBeNull();
      expect(report.rows).toBeGreaterThan(1);
      // The strip's height is explicit: 2.25rem for the first row, 2rem for every other.
      expect(report.heightRem).toBeCloseTo(2.25 + (report.rows - 1) * 2, 1);
      // Nothing lost: the accessible name lists every title, the upcoming tile is there.
      const account = await columnAccount(today);
      expect(account.folded).toBe(9);
      for (const event of events.slice(0, 9)) {
        expect(account.stripName).toContain(event.title);
      }
      expect(account.shown).toHaveLength(1);
      expect(account.shown.length + account.folded + account.hidden).toBe(10);
      await expect(today.getByRole("article")).toBeInViewport({ ratio: 1 });
      await expectNoOverflow(page);
    });
  }

  test("a busy evening: the strip takes only leftover height, a +N is never caused by its extra rows", async ({
    page,
  }) => {
    // Twelve upcoming events cannot all be tiles (today's smallest step is 3rem), so the
    // list ends in a "+N"; five finished ones fold into the strip.
    const events = [...pastEvents(5), ...upcomingEvents(12)];
    await loadBoard(page, "en", events);
    await page.getByRole("button", { name: "Week" }).click();
    await expect(page.getByTestId("day-column")).toHaveCount(7);
    const today = todayColumn(page);
    const account = await columnAccount(today);
    expect(account.folded).toBe(5);
    expect(account.hidden).toBeGreaterThan(0);
    expect(account.shown.length + account.folded + account.hidden).toBe(17);
    const report = await stripReport(today);
    expect(report.problems).toEqual([]);
    const counted = report.more === null ? 0 : Number(report.more.slice(1));
    expect(report.drawn + counted).toBe(5);
    // The height below the last row plus every extra strip row (2rem each) is still less
    // than one more tile of today's smallest step (3rem, 0.5rem gap; with a single "+N"
    // the tile replaces its row): giving the strip's extra rows back would not have
    // shown another tile.
    const free = await today.getByTestId("column-events").evaluate((el) => {
      const rem = parseFloat(
        getComputedStyle(document.documentElement).fontSize,
      );
      const bottom =
        el.getBoundingClientRect().bottom -
        parseFloat(getComputedStyle(el).paddingBottom);
      const last = el.lastElementChild?.getBoundingClientRect().bottom;
      return (bottom - (last ?? bottom)) / rem;
    });
    const needed = account.hidden === 1 ? 3 - 2.25 : 3 + 0.5;
    expect(free + (report.rows - 1) * 2).toBeLessThan(needed);
    await expectNoOverflow(page);
  });
});
