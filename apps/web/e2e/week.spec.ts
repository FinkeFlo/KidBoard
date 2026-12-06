import { expect, test } from "@playwright/test";

import { demoWeather } from "../demo/demoData";
import { columnAccount, expectNoOverflow, weekTileProblems } from "./layout";
import {
  agenda,
  CHILDREN,
  config,
  dateOf,
  mockBoard,
  type MockEvent,
  NOW,
} from "./mockApi";

const SHOT_DIR = process.env["E2E_SCREENSHOT_DIR"];

/** A busy week: 6 events on every day (one countdown), 4 meals on every day. */
const EVENTS: MockEvent[] = Array.from({ length: 7 }, (_, day) => [
  { title: `Swimming ${String(day)}`, icon: "🏊", time: "07:30", day },
  { title: `Dentist ${String(day)}`, icon: "🦷", time: "08:30", day },
  { title: `Music ${String(day)}`, icon: "🎻", time: "10:00", day },
  { title: `Football ${String(day)}`, icon: "⚽", time: "15:00", day },
  { title: `Bath ${String(day)}`, icon: "🛁", time: "18:00", day },
  { title: `Trip ${String(day)}`, icon: "🦁", time: null, day },
]).flat();
EVENTS.push({
  title: "Birthday party",
  icon: "🎂",
  time: "16:00",
  day: 3,
  childIds: ["mia"],
  countdown: true,
});
const MEALS = Array.from({ length: 7 }, (_, day) => [
  { slot: "breakfast", title: "Oatmeal with berries", icon: "🥣", day },
  { slot: "lunch", title: "Spaghetti with tomato sauce", icon: "🍝", day },
  { slot: "dinner", title: "Vegetable soup and bread", icon: "🍲", day },
  { slot: "unspecified", title: "Apple slices", icon: "🍎", day },
]).flat();

test.describe("week view", () => {
  test("toggles to a seven-day week without scrolling or overflow and back", async ({
    page,
  }, testInfo) => {
    await mockBoard(page, { agenda: agenda(EVENTS, MEALS) });
    await page.goto("/");

    const toWeek = page.getByRole("button", { name: "Week" });
    const toDay = page.getByRole("button", { name: "Today" });
    await expect(toDay).toHaveAttribute("aria-pressed", "true");
    // Picture plus a short word, big: at least 64 x 64 px (CSS px).
    for (const button of [toWeek, toDay]) {
      const box = await button.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(64);
      expect(box?.height).toBeGreaterThanOrEqual(64);
    }
    await expect(toWeek.getByTestId("week-bars")).toBeVisible();
    await expect(toWeek).toHaveText("Week");
    await expect(toDay).toHaveText("☀️Today");

    await toWeek.click();
    await expect(toWeek).toHaveAttribute("aria-pressed", "true");
    const columns = page.getByTestId("day-column");
    await expect(columns).toHaveCount(7);
    // Today first (Sunday 22nd); weekdays follow; Sun and Sat are weekend columns.
    await expect(columns.first().getByRole("heading")).toHaveText("Sunday");
    await expect(columns.last().getByRole("heading")).toHaveText("Saturday");
    await expect(columns.first()).toHaveAttribute("aria-current", "date");
    await expect(
      columns.evaluateAll((all) =>
        all.map((column) => column.getAttribute("data-weekend")),
      ),
    ).resolves.toEqual([
      "true",
      "false",
      "false",
      "false",
      "false",
      "false",
      "true",
    ]);
    const surfaces = await columns.evaluateAll((all) =>
      all.map((column) => getComputedStyle(column).backgroundColor),
    );
    expect(surfaces[0]).toBe(surfaces[6]);
    expect(surfaces[1]).not.toBe(surfaces[0]);
    // Weekdays share one surface, except the countdown day (Wednesday), which wears the
    // child's tint.
    expect(
      new Set([...surfaces.slice(1, 3), ...surfaces.slice(4, 6)]).size,
    ).toBe(1);
    expect(surfaces[3]).not.toBe(surfaces[1]);

    // Tiles in the overview's language; "+N" only for what does not fit (space, not a
    // fixed count), and nothing is lost: shown + summed up === events of the day.
    const wednesday = columns.nth(3);
    const account = await columnAccount(wednesday);
    expect(account.shown.length).toBeGreaterThanOrEqual(3);
    expect(account.shown.length + account.hidden).toBe(7);
    expect(account.hidden).toBeGreaterThan(0);
    expect(account.hiddenText).toContain(`${String(account.hidden)} more`);
    // The countdown event wins a slot despite being late in the day (T-24 ranking).
    expect(
      account.shown.some((name) => name.startsWith("Birthday party")),
    ).toBe(true);
    // The countdown day: a person-neutral ring in the countdown colour (the moons',
    // #5a3c99), Mia's tint (the party is hers) and her badge next to the goal's icon.
    await expect(wednesday).toHaveAttribute("data-countdown-day", "true");
    const ring = await wednesday.evaluate(
      (el) => getComputedStyle(el).boxShadow,
    );
    expect(ring).toContain("rgb(90, 60, 153)");
    expect(ring).not.toContain("rgb(194, 65, 12)");
    const goal = wednesday.getByTestId("column-target");
    await expect(goal).toContainText("🎂");
    await expect(goal).toContainText("🦊");
    // A busy day shrinks to the last step (small emoji beside the title, the time below)
    // before it sums up, and keeps its titles.
    await expect(wednesday).toHaveAttribute("data-size", "week-slim");
    await expect(wednesday.getByTestId("tile-title").first()).toBeVisible();
    expect(await weekTileProblems(page)).toEqual([]);
    // One moon per night still to sleep: in each header before the target day.
    await expect(
      columns.evaluateAll((all) =>
        all.map(
          (column) =>
            column.querySelectorAll("[data-testid=column-moon]").length,
        ),
      ),
    ).resolves.toEqual([1, 1, 1, 0, 0, 0, 0]);
    // Meals: breakfast, lunch, dinner rows plus the unspecified one.
    const meals = wednesday.getByTestId("meal-rows");
    await expect(meals.getByRole("img")).toHaveCount(4);
    await expect(
      meals.getByRole("img", { name: "Lunch: Spaghetti with tomato sauce" }),
    ).toBeVisible();
    await expectNoOverflow(page);

    if (SHOT_DIR !== undefined) {
      await page.screenshot({
        path: `${SHOT_DIR}/week-${testInfo.project.name}.png`,
      });
    }

    await toDay.click();
    await expect(
      page.locator('[data-testid=day-column][data-today="true"]'),
    ).toHaveCount(1);
    // Back on the four-day overview.
    await expect(page.getByTestId("day-column")).toHaveCount(4);
    await expect(page.getByTestId("week-board")).toHaveCount(0);
  });

  for (const locale of ["en", "de"] as const) {
    test(`weekday headers stay on one line (${locale})`, async ({ page }) => {
      await mockBoard(page, {
        config: {
          locale,
          timeZone: "Europe/Berlin",
          calendars: [{ id: "family", kind: "events" }],
        },
        agenda: agenda(EVENTS, MEALS),
      });
      await page.goto("/");
      await page
        .getByRole("button", {
          name: locale === "en" ? "Week" : "Woche",
        })
        .click();
      await expect(page.getByTestId("day-column")).toHaveCount(7);
      const wrapped = await page.evaluate(() =>
        [...document.querySelectorAll("[data-testid=day-column] h2")]
          .filter((h) => {
            const size = parseFloat(getComputedStyle(h).fontSize);
            return (
              h.getBoundingClientRect().height > size * 1.6 ||
              h.scrollWidth > h.clientWidth
            );
          })
          .map((h) => h.textContent),
      );
      expect(wrapped).toEqual([]);
    });
  }

  test("shows an empty week without errors", async ({ page }) => {
    await mockBoard(page, {
      agenda: agenda([{ title: "Swimming", icon: "🏊", time: "10:00" }], []),
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Week" }).click();
    await expect(page.getByTestId("day-column")).toHaveCount(7);
    await expect(
      page
        .getByTestId("day-column")
        .first()
        .getByRole("article", { name: /^Swimming, 10:00 AM/ }),
    ).toBeVisible();
    await expectNoOverflow(page);
  });

  test("tinted tiles with child badges; finished events of today give way first", async ({
    page,
  }) => {
    await mockBoard(page, {
      config: config(),
      agenda: agenda(
        [
          // Now is 12:00 Berlin: the first two are over, so they must not take the slots.
          { title: "Swimming", icon: "🏊", time: "07:30", childIds: ["mia"] },
          { title: "Dentist", icon: "🦷", time: "08:30", childIds: ["ben"] },
          { title: "Lunch", icon: "🍝", time: "12:30" },
          { title: "Football", icon: "⚽", time: "15:00", childIds: ["ben"] },
          {
            title: "Music",
            icon: "🎻",
            time: "16:00",
            childIds: ["mia", "ben"],
          },
          { title: "Bath", icon: "🛁", time: "18:00" },
          { title: "Story", icon: "📖", time: "19:00" },
          { title: "Sleep song", icon: "🎶", time: "19:30" },
          // Tomorrow the same early events are not over.
          { title: "Swimming", icon: "🏊", time: "07:30", day: 1 },
        ],
        [],
      ),
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Week" }).click();
    const columns = page.getByTestId("day-column");
    const today = columns.first();
    const account = await columnAccount(today);
    // 8 events in a column that cannot show them all as tiles: the two finished ones fold
    // into the "done" strip first; nothing is lost (shown + folded + summed up === 8).
    expect(account.folded).toBe(2);
    expect(account.stripName).toContain("Swimming");
    expect(account.stripName).toContain("Dentist");
    expect(account.shown.length + account.folded + account.hidden).toBe(8);
    const statuses = await today
      .getByTestId("event-tile")
      .evaluateAll((all) =>
        all.map((tile) => tile.getAttribute("data-status")),
      );
    expect(statuses).not.toContain("past");
    // A "+N", if any, holds only upcoming events and looks like no button.
    expect(account.hiddenText).not.toContain("Swimming");
    if (account.hidden > 0) {
      const more = today.getByTestId("column-more");
      const look = await more.evaluate((el) => {
        const css = getComputedStyle(el);
        return { bg: css.backgroundColor, shadow: css.boxShadow };
      });
      expect(look).toEqual({ bg: "rgba(0, 0, 0, 0)", shadow: "none" });
    }

    // Child cue: tint kind, badges (avatar emoji) and the name for assistive tech.
    const tiles = today.getByTestId("event-tile");
    const lunch = tiles.filter({ hasText: "12:30" });
    await expect(lunch).toHaveAttribute("data-tint", "none");
    const football = today.getByRole("article", { name: /^Football/ });
    await expect(football).toHaveAttribute("data-tint", "single");
    await expect(football).toHaveAccessibleName("Football, 3:00 PM, For Ben");
    const music = today.getByRole("article", { name: /^Music/ });
    await expect(music).toHaveAttribute("data-tint", "split");
    const badges = music.locator("xpath=..").getByTestId("child-badges");
    await expect(badges).toContainText("🦊");
    await expect(badges).toContainText("🐻");
    // The single child's edge is drawn in the child's colour (Ben is child-2, #0072b2).
    expect(
      await football.evaluate(
        // The edge is an overlay above the content (`::after`).
        (el) => getComputedStyle(el, "::after").boxShadow,
      ),
    ).toContain("rgb(0, 114, 178)");
    // Time-of-day symbols on the tiles; the evening is a dusk skyline, never a moon.
    await expect(football).toContainText("🌞");
    expect(await today.getByText("🌙").count()).toBe(0);

    // Tomorrow nothing is over: the early event keeps its place.
    const tomorrow = columns.nth(1).getByRole("article", {
      name: /^Swimming, 7:30 AM/,
    });
    await expect(tomorrow).toBeVisible();
    // With room, a week tile carries a one-line title (at both tablet sizes).
    const title = tomorrow.getByTestId("tile-title");
    await expect(title).toBeVisible();
    await expect(title).toHaveText("Swimming");
    const fits = await title.evaluate((el) => {
      const line = el.parentElement as HTMLElement;
      return (
        line.scrollWidth <= line.clientWidth + 1 &&
        line.getBoundingClientRect().right <=
          (line.closest("article") as HTMLElement).getBoundingClientRect().right
      );
    });
    expect(fits).toBe(true);
    await expectNoOverflow(page);
  });

  for (const locale of ["en", "de"] as const) {
    test(`today's wider column gives a normal day two-line titles (${locale})`, async ({
      page,
    }) => {
      const long =
        "Kinderturnen in der Sporthalle am Marktplatz mit Elternabend";
      await mockBoard(page, {
        config: config({ locale }),
        agenda: agenda(
          [
            { title: "Lunch with grandma", icon: "🍝", time: "12:30" },
            {
              title: "Football practice",
              icon: "⚽",
              time: "15:00",
              childIds: ["ben"],
            },
            // Pale emoji on Ben's light blue and on a neutral tile.
            {
              title: "Dentist",
              icon: "🦷",
              time: "16:00",
              childIds: ["ben"],
              bring: ["🪥", "🧸"],
            },
            { title: long, icon: "🥛", time: "22:30", childIds: ["mia"] },
            // Tomorrow, a narrow column: three tiles step down to the dense size.
            {
              title: "Dentist",
              icon: "🦷",
              time: "08:00",
              day: 1,
              childIds: ["ben"],
            },
            { title: "Milk", icon: "🥛", time: "12:00", day: 1 },
            {
              title: "Stargazing",
              icon: "🔭",
              time: "22:30",
              day: 1,
              childIds: ["mia", "ben"],
            },
          ],
          MEALS,
        ),
      });
      await page.goto("/");
      await page
        .getByRole("button", { name: locale === "en" ? "Week" : "Woche" })
        .click();
      const today = page.locator("[data-testid=day-column][data-today=true]");
      await expect(today.getByTestId("event-tile")).toHaveCount(4);
      // The dentist's bring list is for today: the week has no 🎒 area in the morning
      // (only in the evening, for tomorrow, T-60c), so the tiles keep the whole column.
      await expect(page.getByTestId("bring-area")).toHaveCount(0);
      // The picture beside the text, a title of up to two lines.
      await expect(today).toHaveAttribute("data-size", /^week-wide(-dense)?$/u);
      const titles = await today.getByTestId("tile-title").evaluateAll((all) =>
        all.map((title) => {
          const line = title.parentElement as HTMLElement;
          const css = getComputedStyle(line);
          const lineHeight = parseFloat(css.lineHeight);
          // Lines the text needs, counted from its line boxes (a range over the text
          // ignores glyph ink below the last line, which `scrollHeight` would count).
          const range = document.createRange();
          range.selectNodeContents(title);
          const tops = [...range.getClientRects()]
            .filter((rect) => rect.width > 0)
            .map((rect) => rect.top)
            .sort((a, b) => a - b);
          const needed = tops.filter(
            (top, i) => i === 0 || top - (tops[i - 1] ?? top) > lineHeight / 2,
          ).length;
          const shown = Math.round(
            line.getBoundingClientRect().height / lineHeight,
          );
          return {
            text: title.textContent,
            lines: shown,
            // Cut: the text needs more lines than are shown (the clamp hides the rest).
            cut:
              line.scrollHeight - line.clientHeight > lineHeight / 2 ||
              needed > shown,
            clamp: css.webkitLineClamp,
            ellipsis: css.textOverflow,
          };
        }),
      );
      // "Lunch with grandma" wraps to a second line instead of "Lunch wi…".
      expect(titles[0]).toMatchObject({
        text: "Lunch with grandma",
        lines: 2,
        cut: false,
      });
      expect(titles[1]).toMatchObject({
        text: "Football practice",
        cut: false,
      });
      // A title longer than two lines is cut and ends in an ellipsis.
      expect(titles[3]).toMatchObject({
        lines: 2,
        cut: true,
        clamp: "2",
        ellipsis: "ellipsis",
      });
      const tomorrow = page.getByTestId("day-column").nth(1);
      await expect(tomorrow).toHaveAttribute("data-size", "week-dense");
      // Pale emoji sit on the light disc, clear of the tile's top edge, in today's wide
      // column and in a narrow one.
      for (const column of [today, tomorrow]) {
        for (const icon of ["🦷", "🥛"]) {
          const disc = column
            .getByTestId("emoji-disc")
            .filter({ hasText: icon });
          await expect(disc).toHaveCount(1);
          const background = await disc.evaluate(
            (el) => getComputedStyle(el).backgroundColor,
          );
          expect(background).not.toBe("rgba(0, 0, 0, 0)");
        }
      }
      expect(await weekTileProblems(page)).toEqual([]);
      await expectNoOverflow(page);
    });
  }

  /**
   * Narrow columns at each step, every tile drawn, with the weather line (a list of about
   * 20rem at 1280x800): a three-child all-day event (with and without a bring list) and
   * a 22:30 event, so "10:30 PM" / "22:30" and "All day" / "Ganztägig" are measured
   * whole, and the three badges fit their row. `chips` timed tiles (22:30 first) carry a
   * bring list too, which steps the columns down to `week-small`.
   */
  const NARROW: {
    day: number;
    size: string;
    extra: number;
    bring: boolean;
    chips: number;
  }[] = [
    { day: 1, size: "week", extra: 0, bring: false, chips: 0 },
    { day: 2, size: "week-dense", extra: 1, bring: false, chips: 0 },
    { day: 3, size: "week-small", extra: 1, bring: false, chips: 2 },
    { day: 4, size: "week-slim", extra: 3, bring: false, chips: 0 },
    { day: 5, size: "week-slim", extra: 3, bring: true, chips: 0 },
    { day: 6, size: "week-small", extra: 1, bring: true, chips: 1 },
  ];
  for (const locale of ["en", "de"] as const) {
    test(`narrow columns keep "10:30 PM" and the all-day word whole at every size (${locale})`, async ({
      page,
    }) => {
      const chip = (on: boolean): { bring?: string[] } =>
        on ? { bring: ["🧢", "🥪"] } : {};
      const events: MockEvent[] = NARROW.flatMap(
        ({ day, extra, bring, chips }) => [
          {
            title: "Zoo trip",
            icon: "🦁",
            time: null,
            day,
            childIds: ["mia", "ben", "leo"],
            ...chip(bring),
          },
          {
            title: "Stargazing",
            icon: "🔭",
            time: "22:30",
            day,
            childIds: ["mia", "ben", "leo"],
            ...chip(chips > 0),
          },
          ...Array.from({ length: extra }, (_, i) => ({
            title: `Errand ${String(i)}`,
            icon: "🛒",
            time: `${String(8 + i).padStart(2, "0")}:00`,
            day,
            childIds: ["ben"],
            ...chip(i + 1 < chips),
          })),
        ],
      );
      await mockBoard(page, {
        config: config({
          locale,
          children: [
            ...CHILDREN,
            { id: "leo", name: "Leo", color: "child-3", avatar: "🦁" },
          ],
          weather: true,
        }),
        agenda: agenda(events, MEALS),
        weather: demoWeather(dateOf(0), NOW),
      });
      await page.goto("/");
      await page
        .getByRole("button", { name: locale === "en" ? "Week" : "Woche" })
        .click();
      const columns = page.getByTestId("day-column");
      await expect(columns).toHaveCount(7);
      // The weather line makes the header taller: measure after it arrived.
      await expect(page.getByTestId("weather-chip")).toHaveCount(7);
      const late = locale === "en" ? "10:30 PM" : "22:30";
      const allDay = locale === "en" ? "All day" : "Ganztägig";
      for (const { day, size, extra } of NARROW) {
        const column = columns.nth(day);
        await expect(column).toHaveAttribute("data-size", size);
        // Every tile drawn, nothing summed up.
        await expect(column.getByTestId("event-tile")).toHaveCount(2 + extra);
        await expect(column.getByTestId("column-more")).toHaveCount(0);
        const times = await column.getByTestId("tile-time").evaluateAll((all) =>
          all.map((el) => ({
            text: el.textContent,
            cut: el.scrollWidth > el.clientWidth + 1,
          })),
        );
        expect(times).toContainEqual({ text: late, cut: false });
        expect(times).toContainEqual({ text: allDay, cut: false });
      }
      expect(await weekTileProblems(page)).toEqual([]);
      await expectNoOverflow(page);
    });
  }

  for (const count of [3, 4]) {
    test(`four children on a tile in today's column: the cut title keeps its ellipsis (${String(count)} tiles)`, async ({
      page,
    }) => {
      const four = ["mia", "ben", "leo", "ida"];
      await mockBoard(page, {
        config: config({
          children: [
            ...CHILDREN,
            { id: "leo", name: "Leo", color: "child-3", avatar: "🦁" },
            { id: "ida", name: "Ida", color: "child-4", avatar: "🐸" },
          ],
        }),
        agenda: agenda(
          Array.from({ length: count }, (_, i) => ({
            title: "Zoo trip all day long with everyone",
            icon: "🦁",
            time: `${String(13 + i)}:00`,
            childIds: four,
            // One bring list: four tiles no longer fit the first step.
            ...(i === 0 && count === 4 ? { bring: ["🧢", "🥪"] } : {}),
          })),
          MEALS,
        ),
      });
      await page.goto("/");
      await page.getByRole("button", { name: "Week" }).click();
      const today = page.locator("[data-testid=day-column][data-today=true]");
      await expect(today.getByTestId("event-tile")).toHaveCount(count);
      // Today's bring list: no 🎒 area in the week before the evening (T-60c).
      await expect(page.getByTestId("bring-area")).toHaveCount(0);
      // Three tiles keep the first step, four the second (both two-line titles).
      await expect(today).toHaveAttribute(
        "data-size",
        count === 3 ? "week-wide" : "week-wide-dense",
      );
      // Three badges and "+1", none of them over the title; the title starts on its
      // first line, so the clamp draws its ellipsis.
      await expect(today.getByTestId("child-badges-more").first()).toHaveText(
        "+1",
      );
      expect(await weekTileProblems(page)).toEqual([]);
      await expect(today.getByTestId("badge-float")).toHaveCount(0);
      await expectNoOverflow(page);
    });
  }
});
