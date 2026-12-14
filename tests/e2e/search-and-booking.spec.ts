import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { rideDay, rideDayAfter, type Seed } from "../integration/support/seed";
import { choose, hebrewName, israelDate, shortDate, toast } from "./support/ui";

// Finding and booking a ride (spec C1–C7, B6, H2).

// A group named for this test, so its cards are easy to find.
async function namedGroup(seed: Seed, options: { active?: boolean } = {}) {
  const city = `E2E ${seed.tag} ${Math.random().toString(36).slice(2, 6)}`;
  const origin = `${city}, מרכז`;
  const id = await seed.group({ origin, destination: "יעד, מרכז", ...options });
  return { id, city, origin, label: `${origin} ← יעד, מרכז` };
}

const card = (page: Page, label: string) => page.locator(".trip-card").filter({ hasText: label.split(" ← ")[0] });
const bookButton = (page: Page) => page.getByRole("button", { name: /^הרשמה/ });

async function openRide(page: Page, routeId: string, date: string) {
  await page.goto(`/ride/${routeId}?date=${date}`);
  await expect(page.getByRole("heading", { name: "בחרי תחנת איסוף" })).toBeVisible();
}

test.describe("search (spec C1)", () => {
  test("filters by where from and where to, keeps the filters in the address, and shows one card per route", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver", { fullName: "דנה נהגת" });
    const group = await namedGroup(seed);
    await seed.route(driver, { groupId: group.id, kind: "recurring", weekdays: [0, 1, 2, 3, 4, 5], date: null, time: "23:59", price: 15, notes: "מחכה 5 דקות" });
    await signIn(page, await seed.user("Passenger"));

    await page.goto("/");
    await choose(page, "מאיפה", group.origin);
    await choose(page, "לאן", "יעד, מרכז");
    await page.getByRole("button", { name: "חיפוש", exact: true }).click();
    await expect(page).toHaveURL(/\?origin=[0-9a-f-]{36}&destination=[0-9a-f-]{36}$/);

    const result = card(page, group.label);
    await expect(result).toHaveCount(1); // every date of the route on one card
    await expect(result).toContainText("דנה נהגת");
    await expect(result).toContainText("קבועה");
    await expect(result).toContainText("יציאה ב־23:59");
    await expect(result).toContainText("₪15");
    await expect(result).toContainText("מחכה 5 דקות");
    expect(await result.locator(".trip-dates a").count()).toBeGreaterThanOrEqual(5); // a chip per date in the week
    // The card shows each place's city, with its neighborhood under it.
    await expect(result.locator(".route-names .place-city").first()).toHaveText(group.city);
    await expect(result.locator(".route-names .place-area").first()).toHaveText("מרכז");
  });

  test("a whole city covers its places, and the swap button turns the search around", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const group = await namedGroup(seed);
    await seed.route(driver, { groupId: group.id, date: israelDate(2) });
    await signIn(page, await seed.user("Passenger"));

    await page.goto("/");
    await choose(page, "מאיפה", `${group.city} (כל העיר)`);
    await page.getByRole("button", { name: "חיפוש", exact: true }).click();
    await expect(page).toHaveURL(/\?origin=city%3A/);
    await expect(card(page, group.label)).toHaveCount(1);

    // Now to that city: the ride goes the other way, so it isn't found.
    await page.getByRole("button", { name: "החלפת כיוון" }).click();
    await page.getByRole("button", { name: "חיפוש", exact: true }).click();
    await expect(page).toHaveURL(/\?destination=city%3A/);
    await expect(card(page, group.label)).toHaveCount(0);
  });

  test("lists a city's places under it by neighborhood, and in full while typing", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const group = await namedGroup(seed);
    await seed.route(driver, { groupId: group.id, date: israelDate(2) });
    await signIn(page, await seed.user("Passenger"));

    await page.goto("/");
    const field = page.getByRole("combobox", { name: "מאיפה", exact: true });
    await field.click();
    // Named in full for screen readers either way.
    const place = page.getByRole("listbox", { name: "מאיפה" }).getByRole("option", { name: group.origin, exact: true });
    await expect(place).toHaveText("מרכז");
    await expect(place).toHaveClass(/nested/);
    await field.fill(group.city);
    await expect(place).toHaveText(group.origin);
    await expect(place).not.toHaveClass(/nested/);
  });

  test("with a date, shows that day only, even beyond the week", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const group = await namedGroup(seed);
    const later = israelDate(20);
    await seed.route(driver, { groupId: group.id, date: later });
    await seed.route(driver, { groupId: group.id, date: israelDate(2), time: "10:00" });
    await signIn(page, await seed.user("Passenger"));

    await page.goto(`/?group=${group.id}`);
    await expect(card(page, group.label)).toHaveCount(1);
    await page.goto(`/?group=${group.id}&date=${later}`);
    await expect(card(page, group.label).locator(".trip-dates")).toContainText(shortDate(later));
  });

  test("filters by ride type and departure time", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const group = await namedGroup(seed);
    const date = israelDate(3);
    await seed.route(driver, { groupId: group.id, date, time: "06:00" });
    await seed.route(driver, { groupId: group.id, date, time: "08:00" });
    await seed.route(driver, { groupId: group.id, kind: "recurring", weekdays: [0, 1, 2, 3, 4, 5], date: null, time: "08:30" });
    await signIn(page, await seed.user("Passenger"));

    await page.goto(`/?group=${group.id}&date=${date}&kind=one_time&from=07%3A00&to=09%3A00`);
    await expect(page.getByRole("button", { name: "יציאה משעה: 07:00" })).toBeVisible();
    const cards = page.locator(".trip-card");
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("יציאה ב־08:00");
    await expect(cards.first()).toContainText("חד־פעמית");
  });

  test("departure times and ride type wait behind the more-filters button", async ({ page, seed, signIn }) => {
    await signIn(page, await seed.user("Passenger"));
    await page.goto("/");
    const more = page.getByRole("button", { name: /^עוד סינונים/ });
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("button", { name: /^יציאה משעה/ })).toHaveCount(0);

    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("button", { name: /^יציאה משעה/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^עד שעה/ })).toBeVisible();
  });

  test("a reversed time range is swapped, and a past date is ignored", async ({ page, seed, signIn }) => {
    await signIn(page, await seed.user("Passenger"));
    await page.goto("/?from=09:00&to=07:00");
    await expect(page.getByRole("button", { name: "יציאה משעה: 07:00" })).toBeVisible();
    await expect(page.getByRole("button", { name: "עד שעה: 09:00" })).toBeVisible();
    await page.goto("/?date=2020-01-01");
    await expect(page.getByRole("button", { name: /^תאריך: כל השבוע/ })).toBeVisible();
  });

  test("says so when nothing matches", async ({ page, seed, signIn }) => {
    const group = await namedGroup(seed);
    await signIn(page, await seed.user("Passenger"));
    await page.goto(`/?group=${group.id}`);
    await expect(page.getByText("לא נמצאו נסיעות מתאימות")).toBeVisible();
  });

  test("never lists departed rides, cancelled dates, removed routes or hidden groups", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const group = await namedGroup(seed);
    const hidden = await namedGroup(seed, { active: false });
    const date = israelDate(2);
    await seed.route(driver, { groupId: group.id, date: israelDate(0), time: "00:00" }); // departed
    await seed.route(driver, { groupId: group.id, date, isActive: false }); // removed
    const cancelled = await seed.route(driver, { groupId: group.id, date });
    await seed.service.from("ride_exceptions").insert({ route_id: cancelled.id, ride_date: date, cancelled: true });
    await seed.route(driver, { groupId: hidden.id, date });
    await signIn(page, await seed.user("Passenger"));

    await page.goto(`/?group=${group.id}`);
    await expect(page.getByText("לא נמצאו נסיעות מתאימות")).toBeVisible();
    // The hidden group's places aren't even in the filter.
    await page.getByRole("combobox", { name: "מאיפה", exact: true }).click();
    await expect(page.getByRole("listbox", { name: "מאיפה" }).getByRole("option", { name: hidden.origin })).toHaveCount(0);
  });

  test("a full date shows 'מלאה', and a card with every date full can't be opened", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const group = await namedGroup(seed);
    const date = israelDate(3);
    const route = await seed.route(driver, { groupId: group.id, date, seats: 1 });
    await seed.book(await seed.user("Other"), route, date);
    await signIn(page, await seed.user("Passenger"));

    await page.goto(`/?group=${group.id}`);
    const result = card(page, group.label);
    await expect(result.locator(".trip-dates .is-full")).toContainText("מלאה");
    await expect(result.getByRole("link", { name: /לפרטים והרשמה/ })).toHaveCount(0);
  });

  test("lists full cards first and empty ones last, and narrows by the driver's name", async ({ page, seed, signIn }) => {
    const group = await namedGroup(seed);
    const date = israelDate(3);
    const [empty, partly, full] = [
      await seed.user("Driver", { fullName: "אביגיל ראשונה" }),
      await seed.user("Driver", { fullName: "בתיה שנייה" }),
      await seed.user("Driver", { fullName: "גילה שלישית" }),
    ];
    await seed.route(empty, { groupId: group.id, date, seats: 2 });
    await seed.book(await seed.user("Other"), await seed.route(partly, { groupId: group.id, date, seats: 2 }), date);
    await seed.book(await seed.user("Other"), await seed.route(full, { groupId: group.id, date, seats: 1 }), date);
    await signIn(page, await seed.user("Passenger"));

    await page.goto(`/?group=${group.id}`);
    const cards = card(page, group.label);
    await expect(cards).toHaveCount(3);
    await expect(cards.locator(".driver strong")).toHaveText(["גילה שלישית", "בתיה שנייה", "אביגיל ראשונה"]);

    await page.getByRole("button", { name: "עוד סינונים" }).click();
    await page.getByLabel("שם הנהגת").fill("  בתיה  ");
    await page.getByRole("button", { name: "חיפוש", exact: true }).click();
    await expect(page).toHaveURL(/[?&]driver=%D7%91%D7%AA%D7%99%D7%94$/);
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("בתיה שנייה");
    // The filters button counts it, and "ניקוי" empties it and closes the filters button.
    await expect(page.getByRole("button", { name: "עוד סינונים" })).toContainText("1");
    await page.getByRole("button", { name: "ניקוי", exact: true }).click();
    await expect(page.getByLabel("שם הנהגת")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "עוד סינונים" })).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "עוד סינונים" }).click();
    await expect(page.getByLabel("שם הנהגת")).toHaveValue("");
  });
});

// The results load only when she runs the search: changing a filter fills it, no more.
test("the filters change nothing until she presses search", async ({ page, seed, signIn }) => {
  const driver = await seed.user("Driver");
  const [a, b] = [await namedGroup(seed), await namedGroup(seed)];
  await seed.route(driver, { groupId: a.id, kind: "recurring", weekdays: [0, 1, 2, 3, 4, 5], date: null, time: "23:59" });
  await seed.route(driver, { groupId: b.id, kind: "recurring", weekdays: [0, 1, 2, 3, 4, 5], date: null, time: "23:59" });
  await signIn(page, await seed.user("Passenger"));
  await page.goto("/");
  await expect(card(page, a.label)).toHaveCount(1);
  await expect(card(page, b.label)).toHaveCount(1);

  const clear = page.getByRole("button", { name: "ניקוי", exact: true });
  const more = page.getByRole("button", { name: "עוד סינונים" });
  // "ניקוי" is always there, beside the filters button, in the filters' row.
  await expect(clear).toBeVisible();
  const [clearBox, moreBox] = [await clear.boundingBox(), await more.boundingBox()];
  expect(Math.abs(clearBox!.y - moreBox!.y)).toBeLessThan(2);
  // The filters button is an icon, named for screen readers.
  await expect(more).not.toContainText("עוד סינונים");

  await choose(page, "מאיפה", a.origin);
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveURL(/\/$/);
  await expect(card(page, b.label)).toHaveCount(1);

  await page.getByRole("button", { name: "חיפוש", exact: true }).click();
  await expect(page).toHaveURL(/\?origin=[0-9a-f-]{36}$/);
  await expect(card(page, b.label)).toHaveCount(0);
  await expect(card(page, a.label)).toHaveCount(1);

  // "ניקוי" puts the search back as it first was: no filters, every ride.
  await clear.click();
  await expect(page.getByRole("combobox", { name: "מאיפה", exact: true })).toHaveValue("מכל מקום");
  await expect(page).toHaveURL(/\/$/);
  await expect(card(page, a.label)).toHaveCount(1);
  await expect(card(page, b.label)).toHaveCount(1);
});

// Enter in a filter runs the search, unless its list is open: then it only picks.
test("Enter in a filter runs the search; in an open list it only picks", async ({ page, seed, signIn }) => {
  const driver = await seed.user("Driver");
  const [a, b] = [await namedGroup(seed), await namedGroup(seed)];
  await seed.route(driver, { groupId: a.id, kind: "recurring", weekdays: [0, 1, 2, 3, 4, 5], date: null, time: "23:59" });
  await seed.route(driver, { groupId: b.id, kind: "recurring", weekdays: [0, 1, 2, 3, 4, 5], date: null, time: "23:59" });
  await signIn(page, await seed.user("Passenger"));
  await page.goto("/");
  await expect(card(page, b.label)).toHaveCount(1);

  // A place list: focus leaves it closed; ↓ or Space opens it, typing filters it.
  const from = page.getByRole("combobox", { name: "מאיפה", exact: true });
  const list = page.getByRole("listbox", { name: "מאיפה" });
  await from.focus();
  await expect(list).toBeHidden();
  await from.press("ArrowDown");
  await expect(list).toBeVisible();
  await from.press("Escape");
  await expect(list).toBeHidden();
  await from.press(" ");
  await expect(list).toBeVisible();
  await from.pressSequentially(a.origin);

  // Enter in the open list picks, closes it, and runs nothing.
  await from.press("Enter");
  await expect(list).toBeHidden();
  await expect(from).toHaveValue(a.origin);
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveURL(/\/$/);
  await expect(card(page, b.label)).toHaveCount(1);

  // Enter again, the list closed: the search runs.
  await from.press("Enter");
  await expect(page).toHaveURL(/\?origin=[0-9a-f-]{36}$/);
  await expect(card(page, b.label)).toHaveCount(0);

  // The date field: Space or ↓ opens the calendar; Enter on the closed field runs the search.
  const date = page.getByRole("button", { name: /^תאריך:/ });
  const calendar = page.getByRole("dialog", { name: "תאריך" });
  await date.focus();
  await date.press(" ");
  await expect(calendar).toBeVisible();
  await date.press("Escape");
  await expect(calendar).toBeHidden();
  await date.press("ArrowDown");
  await expect(calendar).toBeVisible();
  await date.press("Escape");

  await page.getByRole("button", { name: "החלפת כיוון" }).click(); // origin → destination, not yet searched
  await expect(page).toHaveURL(/\?origin=[0-9a-f-]{36}$/);
  await date.focus();
  await date.press("Enter");
  await expect(calendar).toBeHidden();
  await expect(page).toHaveURL(/\?destination=[0-9a-f-]{36}$/);
});

const smartBox = (page: Page) => page.getByRole("combobox", { name: /חיפוש חכם/ });
const smartArrow = (page: Page) => page.getByRole("button", { name: "חיפוש לפי מה שכתבת" });
const recentMenu = (page: Page) => page.getByRole("listbox", { name: "חיפושים אחרונים" });
// The next server action's reply (saving or clearing recent searches), to wait for before leaving the page.
const serverAction = (page: Page) => page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]));

// Kept in the database: the 3 latest are offered (of the 4 kept), none with a
// past date, none whose places are no longer offered.
test("recent searches: the three latest are offered, none whose date has passed", async ({ page, signIn, seed }) => {
  const me = await seed.user("Passenger");
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const { error } = await seed.service.from("search_history").insert([
    { user_id: me.id, depart_from: "00:00", ride_date: israelDate(-1), searched_at: minutesAgo(0) }, // past date
    { user_id: me.id, origins: ["city:אין כזאת"], searched_at: minutesAgo(1) }, // a place no longer offered
    { user_id: me.id, depart_from: "01:00", kind: "recurring", searched_at: minutesAgo(2) },
    { user_id: me.id, depart_from: "02:00", searched_at: minutesAgo(3) },
    { user_id: me.id, depart_from: "03:00", searched_at: minutesAgo(4) },
    { user_id: me.id, depart_from: "04:00", searched_at: minutesAgo(5) }, // the 5th latest of those left
  ], { defaultToNull: false }); // a column a row leaves out takes its default, not null
  expect(error).toBeNull();
  await signIn(page, me);
  await page.goto("/");
  await smartBox(page).click();
  await expect(page.getByText("חיפושים אחרונים")).toBeVisible();
  await expect(recentMenu(page).locator(".recent-option-details")).toHaveText([/יציאה מ־01:00\s*נסיעות קבועות/, "יציאה מ־02:00", "יציאה מ־03:00"]);
});

test("recent searches: kept when she presses search or smart search's arrow, offered when she focuses the box", async ({ page, seed, signIn }) => {
  // About ten page loads and searches: ~45 seconds even on its own, too close to the 60-second limit.
  test.slow();
  const city = hebrewName();
  const group = await namedGroup(seed);
  await seed.group({ origin: `${city}, מרכז`, destination: "יעד, מרכז" });
  const date = israelDate(2);
  await signIn(page, await seed.user("Passenger"));
  const box = smartBox(page);
  const options = recentMenu(page).getByRole("option");

  // Opening a search's address keeps nothing: there's nothing to offer.
  await page.goto(`/?date=${date}`);
  await box.click();
  await expect(recentMenu(page)).toHaveCount(0);

  // "חיפוש" keeps the search.
  await choose(page, "מאיפה", group.origin);
  let saved = serverAction(page); // the save is sent alongside the search
  await page.getByRole("button", { name: "חיפוש", exact: true }).click();
  await expect(page).toHaveURL(/\?origin=[0-9a-f-]{36}&date=/);
  const searched = page.url();
  await saved;
  // It shows at once, though it's the search on screen.
  await box.click();
  await expect(options).toHaveCount(1);
  await expect(options.first().locator(".recent-option-route")).toHaveText(`${group.city} (מרכז) ← לכל מקום`);

  // In the database: there after a reload, hidden until she focuses the box.
  await page.goto("/");
  await expect(recentMenu(page)).toHaveCount(0);
  await box.click();
  await expect(box).toHaveAttribute("aria-expanded", "true");
  await expect(options).toHaveCount(1);
  await expect(options.first().locator(".recent-option-route")).toHaveText(`${group.city} (מרכז) ← לכל מקום`);
  await expect(options.first().locator(".recent-detail.date")).toContainText(`, ${Number(date.slice(8))} ב`);

  // Leaving the box hides it.
  await page.getByRole("heading", { name: "בואי נמצא לך טרמפ" }).click();
  await expect(recentMenu(page)).toHaveCount(0);

  // A pick fills the filters, like smart search, and closes the list — no search yet.
  await box.click();
  await options.first().click();
  await expect(page.locator(".field.smart-filled").filter({ hasText: "מאיפה" })).toHaveCount(1);
  await expect(recentMenu(page)).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("button", { name: "חיפוש", exact: true }).click();
  await expect(page).toHaveURL(searched);

  // Smart search's arrow keeps what it read from the sentence, not the sentence.
  await expect(smartArrow(page)).toBeDisabled();
  await box.fill(`מ${city}`);
  await expect(page.getByRole("combobox", { name: "מאיפה", exact: true })).toHaveValue(`${city} (כל העיר)`);
  saved = serverAction(page);
  await smartArrow(page).click();
  await expect(page).toHaveURL(/\?origin=city%3A/);
  await saved;

  // Both kept, the latest first. By keyboard: ↓ opens it on the first, Esc closes it.
  await page.goto("/");
  await box.focus();
  await expect(options).toHaveCount(2);
  await expect(options.locator(".recent-option-route")).toHaveText([`${city} ← לכל מקום`, `${group.city} (מרכז) ← לכל מקום`]);
  await box.press("Escape");
  await expect(recentMenu(page)).toHaveCount(0);
  await box.press("ArrowDown");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");

  // Writing puts it away; it's back on the next focus, with the sentence still in the box.
  await box.fill("שלום");
  await expect(recentMenu(page)).toHaveCount(0);
  await page.getByRole("heading", { name: "בואי נמצא לך טרמפ" }).click();
  await box.click();
  await expect(box).toHaveValue("שלום");
  await expect(recentMenu(page)).toBeVisible();

  // The ✕ beside a search deletes that one only, at once and with no pop-up,
  // and never picks it. Focus stays in the box, and the list stays open.
  await expect(recentMenu(page).getByRole("button", { name: /^מחיקת החיפוש:/ })).toHaveCount(2);
  let forgotten = serverAction(page);
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await recentMenu(page).getByRole("button", { name: new RegExp(`^מחיקת החיפוש: ${escape(`${group.city} (מרכז) עד לכל מקום`)}`) }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(options).toHaveCount(1);
  await expect(options.locator(".recent-option-route")).toHaveText(`${city} ← לכל מקום`);
  await expect(box).toBeFocused();
  await expect(page.locator(".field.smart-filled")).toHaveCount(0);
  await forgotten;

  // By keyboard: Delete on the marked search deletes it, not the text; with
  // none left, the list closes.
  await box.press("ArrowDown");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  forgotten = serverAction(page);
  await box.press("Delete");
  await expect(recentMenu(page)).toHaveCount(0);
  await expect(box).toHaveValue("שלום");
  await forgotten;

  // Deleted in the database too.
  await page.reload();
  await box.click();
  await expect(recentMenu(page)).toHaveCount(0);
});

test.describe("the ride page (spec C2)", () => {
  test("shows the ride and driver, hides her contact details, and pre-selects the first stops", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver", { fullName: "דנה נהגת" });
    await seed.service.from("profiles").update({ vehicle_model: "יונדאי", vehicle_color: "לבן", vehicle_seats: 4 }).eq("id", driver.id);
    const date = israelDate(3);
    const route = await seed.route(driver, { date, price: 25, notes: "מחכה 5 דקות" });
    await signIn(page, await seed.user("Passenger"));

    await openRide(page, route.id, date);
    const driverCard = page.locator(".driver-info-card");
    await expect(driverCard).toContainText("דנה נהגת");
    await expect(driverCard).toContainText("פרטי הקשר יוצגו אחרי ההרשמה.");
    await expect(driverCard).not.toContainText(driver.phone!);
    await expect(page.locator(".vehicle-chip")).toContainText("יונדאי לבן");
    await expect(page.locator(".detail-notes")).toContainText("מחכה 5 דקות");
    await expect(page.locator(".pickup-options [role=radio]").first()).toHaveAttribute("aria-checked", "true");
    await expect(page.locator(".dropoff-options [role=radio]").first()).toHaveAttribute("aria-checked", "true");
    await expect(page.locator(".booking-summary strong")).toHaveText("₪25");
  });

  // The map shows only stops with pins, and only when there is one (spec B3).
  test("shows the map only when the driver marked a stop on it", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const date = israelDate(3);
    const plain = await seed.route(driver, { date });
    const mapped = await seed.route(driver, { date });
    await seed.service.from("stops").update({ lat: 31.75, lng: 35.0 }).eq("id", mapped.pickup);
    await signIn(page, await seed.user("Passenger"));

    await openRide(page, plain.id, date);
    await expect(page.locator(".map-panel")).toHaveCount(0);
    await openRide(page, mapped.id, date);
    await expect(page.locator(".map-panel .leaflet-container")).toBeVisible();
  });

  test("an unknown ride or a bad date shows not-found (spec C7)", async ({ page, seed, signIn }) => {
    const route = await seed.route(await seed.user("Driver"));
    await signIn(page, await seed.user("Passenger"));
    await page.goto(`/ride/${route.id}?date=not-a-date`);
    await expect(page.getByText("הדף לא נמצא").first()).toBeVisible();
  });
});

test.describe("booking (spec C3, C4)", () => {
  test("books a date: my rides confirms it and the driver's contact details appear", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const group = await namedGroup(seed);
    const date = israelDate(3);
    const route = await seed.route(driver, { groupId: group.id, date, price: 18 });
    await signIn(page, await seed.user("Passenger"));

    await page.goto(`/?group=${group.id}`);
    await card(page, group.label).getByRole("link", { name: /לפרטים והרשמה/ }).click();
    await expect(page).toHaveURL(new RegExp(`/ride/${route.id}\\?date=${date}$`));
    await bookButton(page).click();

    await expect(page).toHaveURL(/\/my-rides\?booked=1$/);
    await expect(toast(page, "הנסיעה נוספה לנסיעות שלי")).toBeVisible();
    const row = page.locator(".activity-row").filter({ hasText: group.label });
    await expect(row).toContainText("₪18");
    await expect(row).toContainText("איסוף: Pickup A");
    await expect(row).toContainText("הורדה: Dropoff B");
    await expect(row).toContainText(driver.phone!);

    // The ride page now says she's booked, with her driver's details.
    await openRide(page, route.id, date);
    await expect(page.locator(".booked-link")).toContainText("את רשומה לנסיעה");
    await expect(page.locator(".driver-contact-links")).toContainText(driver.phone!);
    await expect(page.locator(".driver-contact-links")).toContainText(driver.email);
    await expect(bookButton(page)).toHaveCount(0);
  });

  test("books several dates of a recurring route together", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const [d1, d2] = [rideDay(1), rideDayAfter(rideDay(1))];
    const route = await seed.route(driver, { kind: "recurring", weekdays: [0, 1, 2, 3, 4, 5], date: null, price: 10 });
    await signIn(page, await seed.user("Passenger"));

    await openRide(page, route.id, d1);
    await expect(page.getByRole("heading", { name: "בחרי ימים" })).toBeVisible();
    await page.locator(".trip-dates button").filter({ hasText: shortDate(d2) }).click();
    await expect(page.locator(".booking-summary strong")).toHaveText("₪20");
    await page.getByRole("button", { name: "הרשמה ל־2 ימים" }).click();

    await expect(page).toHaveURL(/\/my-rides\?booked=many$/);
    await expect(page.locator(".activity-row")).toHaveCount(2);

    // Booked dates show "רשומה" and can't be picked again.
    await openRide(page, route.id, d1);
    await expect(page.locator(".trip-dates .is-full").filter({ hasText: "רשומה" })).toHaveCount(2);
  });

  test("when some dates can't be booked, keeps the others and says which failed and why", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const [d1, d2] = [rideDay(1), rideDayAfter(rideDay(1))];
    const route = await seed.route(driver, { kind: "recurring", weekdays: [0, 1, 2, 3, 4, 5], date: null, seats: 1 });
    await signIn(page, await seed.user("Passenger"));

    await openRide(page, route.id, d1);
    await page.locator(".trip-dates button").filter({ hasText: shortDate(d2) }).click();
    // Someone takes d2's only seat while the page is open.
    await seed.book(await seed.user("Faster"), route, d2);
    await page.getByRole("button", { name: "הרשמה ל־2 ימים" }).click();

    await expect(page.locator(".auth-error")).toHaveText(
      `נרשמת ל־1 מתוך 2 הימים. לא נרשמת ל: ${shortDate(d2)} — הנסיעה התמלאה — אין יותר מקומות פנויים.`,
    );
    await page.goto("/my-rides");
    await expect(page.locator(".activity-row")).toHaveCount(1);
  });
});

test.describe("when booking isn't possible (spec C6, B6, H2)", () => {
  test("a full ride says so on the button", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const date = israelDate(3);
    const route = await seed.route(driver, { date, seats: 1 });
    await seed.book(await seed.user("Other"), route, date);
    await signIn(page, await seed.user("Passenger"));
    await openRide(page, route.id, date);
    await expect(page.getByRole("button", { name: "הנסיעה מלאה" })).toBeDisabled();
  });

  test("a ride cancelled while the page was open can't be booked", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const date = israelDate(3);
    const route = await seed.route(driver, { date });
    await signIn(page, await seed.user("Passenger"));
    await openRide(page, route.id, date);
    await seed.service.from("ride_exceptions").insert({ route_id: route.id, ride_date: date, cancelled: true });
    await bookButton(page).click();
    await expect(page.locator(".auth-error")).toHaveText("הנסיעה אינה זמינה יותר (בוטלה או שכבר יצאה).");

    await page.reload();
    await expect(page.getByRole("button", { name: "הנסיעה אינה זמינה" })).toBeDisabled();
  });

  test("a ride in a hidden group, opened from a saved link, isn't available", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const date = israelDate(3);
    const group = await namedGroup(seed, { active: false });
    const route = await seed.route(driver, { groupId: group.id, date });
    await signIn(page, await seed.user("Passenger"));
    await openRide(page, route.id, date);
    await expect(page.getByRole("button", { name: "הנסיעה אינה זמינה" })).toBeDisabled();
  });

  test("a departed ride isn't available", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const yesterday = israelDate(-1);
    const route = await seed.route(driver, { date: yesterday });
    await signIn(page, await seed.user("Passenger"));
    await openRide(page, route.id, yesterday);
    await expect(page.getByRole("button", { name: "הנסיעה אינה זמינה" })).toBeDisabled();
  });

  // B6: the driver sees her own ride as passengers do, but can't book it.
  test("the driver finds her own ride marked as hers, and can only view it", async ({ page, seed, signIn }) => {
    const driver = await seed.user("Driver");
    const group = await namedGroup(seed);
    const date = israelDate(3);
    await seed.route(driver, { groupId: group.id, date });
    await signIn(page, driver);

    await page.goto(`/?group=${group.id}`);
    const own = card(page, group.label);
    await expect(own).toContainText("הנסיעה שלך");
    await own.getByRole("link", { name: /צפייה בנסיעה/ }).click();
    await expect(page.getByText("זו הנסיעה שלך · כך רואות אותה הנוסעות")).toBeVisible();
    await expect(bookButton(page)).toHaveCount(0);
    await page.getByRole("link", { name: "למסלולים שלי" }).click();
    await expect(page).toHaveURL(/\/routes$/);
  });
});
