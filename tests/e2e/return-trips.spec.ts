import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { rideDay, rideDayAfter, weekdayOf, type Seed, type User } from "../integration/support/seed";
import { formatShortRideDate } from "@/lib/utils/dates";
import { choose, chooseTime, confirmDialog, openForm, toast } from "./support/ui";

// Return trips (docs/RETURN-TRIP-SPEC.md): the driver publishes a ride with
// its return, adds or links the other direction, removes both; the passenger
// sees the partner in search and books both legs at once.

// A place pair named for this test, as two groups: there and back.
async function groupsBothWays(seed: Seed) {
  const a = `E2E ${seed.tag} ${Math.random().toString(36).slice(2, 6)}, מרכז`;
  const b = "יעד, מרכז";
  const [there, back] = await Promise.all([seed.group({ origin: a, destination: b }), seed.group({ origin: b, destination: a })]);
  return { there, back, thereLabel: `${a} ← ${b}`, backLabel: `${b} ← ${a}`, origin: a };
}

const routeCard = (page: Page, label: string) => page.locator(".route-card").filter({ hasText: label });

// Two recurring routes of hers, linked: out at 07:00, back at 17:30.
async function linkedPair(seed: Seed, driver: User, groups: { there: string; back: string }) {
  const out = await seed.route(driver, { kind: "recurring", time: "07:00", groupId: groups.there, price: 15 });
  const ret = await seed.route(driver, { kind: "recurring", time: "17:30", groupId: groups.back, price: 12 });
  const { error } = await driver.db.rpc("link_routes", { p_route_id: out.id, p_other_route_id: ret.id });
  if (error) throw error;
  return { out, ret };
}

test.describe("the driver (spec §5)", () => {
  test("publishes a ride with its return, filled from the outbound", async ({ page, seed, signIn }) => {
    const groups = await groupsBothWays(seed);
    await signIn(page, await seed.user("Driver"));

    await openForm(page, "/routes/new", "שמירה");
    await choose(page, "קבוצת נסיעה", groups.thereLabel);
    await chooseTime(page, "שעת יציאה", "07:15");
    await page.getByLabel("מקומות פנויים").fill("4");
    await page.getByLabel("מחיר לכל נוסעת").fill("15");
    await page.getByRole("button", { name: "הוספת תחנת איסוף" }).click();
    await page.locator(".editor-stop-group:not(.dropoff-editor-group) input").last().fill("צומת הבית");
    await page.getByRole("button", { name: "הוספת תחנת הורדה" }).click();
    await page.locator(".dropoff-editor-group input").last().fill("תחנה מרכזית");

    await page.getByRole("switch", { name: "יש גם נסיעת חזור" }).check();
    const section = page.locator(".return-section");
    // The reverse group, the same days, the outbound's seats and price, the stops reversed.
    await expect(section.getByRole("combobox", { name: "קבוצת נסיעה — נסיעת חזור" })).toHaveValue(groups.backLabel);
    await expect(section.locator(".return-days")).toContainText("באותם ימים: א׳ ג׳ ה׳");
    await expect(section.getByLabel("מקומות פנויים — נסיעת חזור")).toHaveValue("4");
    await expect(section.getByLabel("מחיר לכל נוסעת — נסיעת חזור")).toHaveValue("15");
    await expect(section.locator(".editor-stop-group:not(.dropoff-editor-group) input")).toHaveValue("תחנה מרכזית");
    await expect(section.locator(".dropoff-editor-group input")).toHaveValue("צומת הבית");
    await expect(page.getByRole("group", { name: "התחנות שעל המפה" })).toBeVisible();

    // The return time starts empty, and must be later.
    await page.getByRole("button", { name: "שמירה" }).click();
    await expect(page.locator(".form-alert")).toContainText("בנסיעת החזור: יש לבחור שעה");
    await chooseTime(page, "שעת חזור", "06:00");
    await page.getByRole("button", { name: "שמירה" }).click();
    await expect(page.locator(".form-alert")).toContainText("שעת החזור צריכה להיות אחרי שעת היציאה");
    await chooseTime(page, "שעת חזור", "17:30");
    // Seats and price are open, in a section of their own like the outbound's.
    await expect(section.getByRole("heading", { name: "מקומות ומחיר — נסיעת חזור" })).toBeVisible();
    await section.getByLabel("מחיר לכל נוסעת — נסיעת חזור").fill("12");
    await page.getByRole("button", { name: "שמירה" }).click();

    await expect(page).toHaveURL(/\/routes\?saved=pair$/);
    await expect(toast(page, "הנסיעה ונסיעת החזור נשמרו ופורסמו")).toBeVisible();
    const out = routeCard(page, groups.thereLabel);
    const back = routeCard(page, groups.backLabel);
    await expect(out.locator(".trip-type.leg")).toHaveText("הלוך");
    await expect(out).toContainText("נסיעת חזור ב־17:30");
    await expect(back.locator(".trip-type.leg")).toHaveText("חזור");
    await expect(back).toContainText("נסיעת הלוך ב־07:15");
    await expect(back).toContainText("₪12 לנוסעת");
    // Outbound first, its return next to it.
    const cards = await page.locator(".route-card h2").allInnerTexts();
    expect(cards.indexOf(cards.find((c) => c.includes(groups.origin) && c.startsWith("E2E"))!)).toBeLessThan(
      cards.findIndex((c) => c.startsWith("יעד")),
    );
  });

  test("adds the other direction to a route, earlier than it", async ({ page, seed, signIn }) => {
    const groups = await groupsBothWays(seed);
    const driver = await seed.user("Driver");
    const evening = await seed.route(driver, { kind: "recurring", time: "18:00", groupId: groups.there });
    await signIn(page, driver);

    await page.goto("/routes");
    await routeCard(page, groups.thereLabel).getByRole("link", { name: "הוספת נסיעה בכיוון ההפוך" }).click();
    await expect(page).toHaveURL(new RegExp(`/routes/new\\?opposite=${evening.id}$`));
    await expect(page.getByRole("heading", { name: "הנסיעה בכיוון ההפוך", exact: true })).toBeVisible();
    await expect(page.locator(".return-section")).toContainText("נסיעה נפרדת, מוקדמת או מאוחרת מהנסיעה הקיימת");
    // The group going the other way is chosen for her.
    await expect(page.getByRole("combobox", { name: "קבוצת נסיעה — הנסיעה בכיוון ההפוך" })).toHaveValue(groups.backLabel);
    await chooseTime(page, "שעת יציאה — הנסיעה בכיוון ההפוך", "07:00");
    await page.getByRole("button", { name: "שמירה" }).click();

    await expect(toast(page, "הנסיעה בכיוון ההפוך נשמרה ופורסמה")).toBeVisible();
    await expect(routeCard(page, groups.backLabel).locator(".trip-type.leg")).toHaveText("הלוך");
    await expect(routeCard(page, groups.thereLabel)).toContainText("נסיעת הלוך ב־07:00");
  });

  test("says when no group goes the other way, and still lets her pick one", async ({ page, seed, signIn }) => {
    const a = `E2E ${seed.tag} ${Math.random().toString(36).slice(2, 6)}, מרכז`;
    const there = `${a} ← יעד, מרכז`;
    const other = `${a} ← אחר, מרכז`;
    await Promise.all([seed.group({ origin: a, destination: "יעד, מרכז" }), seed.group({ origin: a, destination: "אחר, מרכז" })]);
    await signIn(page, await seed.user("Driver"));

    await openForm(page, "/routes/new", "שמירה");
    await page.getByRole("button", { name: "נסיעה חד־פעמית" }).click();
    await choose(page, "קבוצת נסיעה", there);
    await page.getByRole("switch", { name: "יש גם נסיעת חזור" }).check();
    const section = page.locator(".return-section");
    const returnGroup = section.getByRole("combobox", { name: "קבוצת נסיעה — נסיעת חזור" });
    await expect(returnGroup).toHaveValue("בחרי קבוצת נסיעה");
    await expect(section.getByRole("status")).toHaveText("אין מסלול בכיוון ההפוך. יש לפנות למנהלת המערכת.");

    await choose(page, "קבוצת נסיעה — נסיעת חזור", other, section);
    await expect(returnGroup).toHaveValue(other);
    await expect(section.getByRole("status")).toHaveCount(0);
  });

  test("edits each leg on its own, with a switch between them", async ({ page, seed, signIn }) => {
    const groups = await groupsBothWays(seed);
    const driver = await seed.user("Driver");
    const { out, ret } = await linkedPair(seed, driver, groups);
    await signIn(page, driver);

    // The switch under the title: this leg, and a link to the other one's editor.
    await openForm(page, `/routes/${out.id}`, "שמירה");
    const legs = page.getByRole("navigation", { name: "הלוך וחזור" });
    await expect(legs.locator('[aria-current="page"]')).toHaveText("הלוך");
    await legs.getByRole("link", { name: "חזור" }).click();
    await expect(page).toHaveURL(new RegExp(`/routes/${ret.id}$`));
    await expect(page.getByRole("button", { name: /^שעת יציאה:/ })).toContainText("17:30");
    await expect(legs.locator('[aria-current="page"]')).toHaveText("חזור");
  });

  test("links two routes and unlinks them", async ({ page, seed, signIn }) => {
    const groups = await groupsBothWays(seed);
    const driver = await seed.user("Driver");
    await seed.route(driver, { kind: "recurring", time: "07:00", groupId: groups.there });
    await seed.route(driver, { kind: "recurring", time: "17:30", groupId: groups.back });
    await signIn(page, driver);

    await page.goto("/routes");
    const card = routeCard(page, groups.thereLabel);
    await card.getByRole("button", { name: "קישור לנסיעה קיימת" }).click();
    await expect(card).toContainText("בחרי נסיעה לקישור:");
    // The route going the other way is already chosen.
    await expect(card.getByRole("radio", { name: new RegExp(groups.backLabel.split(",")[0]) })).toHaveAttribute("aria-checked", "true");
    await card.getByRole("radio", { name: new RegExp(groups.backLabel.split(",")[0]) }).click();
    await card.getByRole("button", { name: "קישור", exact: true }).click();
    await expect(toast(page, "הנסיעות קושרו")).toBeVisible();
    await expect(routeCard(page, groups.thereLabel)).toContainText("נסיעת חזור ב־17:30");

    await routeCard(page, groups.backLabel).getByRole("button", { name: "ביטול הקישור" }).click();
    const unlink = confirmDialog(page, "לבטל את הקישור בין ההלוך לחזור?");
    await expect(unlink).toContainText("נסיעת ההלוך");
    await unlink.getByRole("button", { name: "כן, לבטל" }).click();
    await expect(toast(page, "הקישור בוטל")).toBeVisible();
    await expect(routeCard(page, groups.thereLabel).locator(".trip-type.leg")).toHaveCount(0);
  });

  test("removes both legs of a pair together", async ({ page, seed, signIn }) => {
    const groups = await groupsBothWays(seed);
    const driver = await seed.user("Driver");
    await linkedPair(seed, driver, groups);
    await signIn(page, driver);

    // Removing one leg offers its partner too, unchecked; she checks it.
    await page.goto("/routes");
    const out = routeCard(page, groups.thereLabel);
    await out.getByRole("button", { name: "הסרת המסלול" }).click();
    const dialog = confirmDialog(page, "להסיר את המסלול?");
    const alsoReturn = dialog.getByRole("checkbox", { name: "להסיר גם את נסיעת החזור" });
    await expect(alsoReturn).not.toBeChecked();
    await alsoReturn.check();
    await dialog.getByRole("button", { name: "כן, להסיר" }).click();
    await expect(toast(page, "המסלולים הוסרו")).toBeVisible();
    await expect(page.locator(".route-card").filter({ hasText: groups.origin })).toHaveCount(0);
  });

  // The other leg's checkbox starts unchecked; the warning to tell passengers
  // shows only for a ride that has some, here the return once she adds it.
  test("cancelling a date offers the other leg unchecked, and warns only for booked passengers", async ({ page, seed, signIn }) => {
    const groups = await groupsBothWays(seed);
    const driver = await seed.user("Driver");
    const { ret } = await linkedPair(seed, driver, groups);
    const date = rideDay(1);
    await seed.book(await seed.user("Passenger"), ret, date);
    await signIn(page, driver);

    await page.goto(`/dashboard?date=${date}`);
    // Both legs run every day, so the week opens on today: open the ride's day.
    const day = page.locator("details").filter({ has: page.locator("summary", { hasText: ` ${Number(date.slice(8))} ב` }) });
    await day.locator("summary").click();
    const outCard = day.locator(".today-card").filter({ hasText: groups.origin.split(",")[0] }).filter({ hasText: "07:00" });
    await outCard.getByRole("button", { name: "ביטול הנסיעה לתאריך זה בלבד" }).click();
    const dialog = confirmDialog(page, "לבטל את הנסיעה בתאריך זה?");
    const alsoReturn = dialog.getByRole("checkbox", { name: "לבטל גם את נסיעת החזור באותו יום" });
    await expect(alsoReturn).not.toBeChecked();
    await expect(dialog.locator(".confirm-warning")).toHaveCount(0);
    await alsoReturn.check();
    await expect(dialog.locator(".confirm-warning")).toHaveText("יש נוסעות רשומות. עדכני אותן על השינוי.");
    // Every pop-up in the same order: the item, the sentence, the warning, the checkbox, the buttons.
    const parts = await dialog.locator(":scope > :not(.modal-icon, h2)").evaluateAll((els) =>
      els.map((el) => (el.querySelector(".confirm-item") ? "item+note" : el.className.split(" ").find((c: string) => c.startsWith("confirm-") || c === "check-row"))),
    );
    expect(parts).toEqual(["item+note", "confirm-warning", "check-row", "confirm-dialog-buttons"]);
    await alsoReturn.uncheck();
    await expect(dialog.locator(".confirm-warning")).toHaveCount(0);
    await dialog.getByRole("button", { name: "חזרה" }).click();
  });
});

test.describe("the passenger (spec §6)", () => {
  test("sees the return in search and books both legs at once", async ({ page, seed, signIn }) => {
    const groups = await groupsBothWays(seed);
    const driver = await seed.user("Driver");
    const { out } = await linkedPair(seed, driver, groups);
    await signIn(page, await seed.user("Passenger"));

    await page.goto("/");
    const card = page.locator(".trip-card").filter({ hasText: groups.origin.split(",")[0] }).filter({ hasText: "יציאה ב־07:00" });
    await expect(card.locator(".trip-partner")).toHaveText("נסיעת חזור ב־17:30");

    const date = rideDay(1);
    await page.goto(`/ride/${out.id}?date=${date}`);
    // How the switch shows and when it can be used: the test below.
    const both = page.getByRole("switch", { name: /להירשם גם לנסיעת החזור/ });
    await both.check();
    await expect(page.getByRole("heading", { name: "בחרי תחנת איסוף בנסיעת החזור" })).toBeVisible();
    await expect(page.locator(".partner-summary")).toContainText("הלוך וחזור ביום אחד");
    await expect(page.locator(".booking-summary strong")).toHaveText("₪27");
    await page.getByRole("button", { name: "הרשמה להלוך וחזור" }).click();

    await expect(page).toHaveURL(/\/my-rides\?booked=many$/);
    await expect(toast(page, "הנסיעות נוספו לנסיעות שלי")).toBeVisible();
    const rows = page.locator(".booking-row");
    await expect(rows.locator(".trip-type.leg", { hasText: "הלוך" })).toHaveCount(1);
    await expect(rows.locator(".trip-type.leg", { hasText: "חזור" })).toHaveCount(1);

    // Cancelling one leg offers the other too, unchecked; she adds it.
    const outRow = rows.filter({ has: page.locator(".trip-type.leg", { hasText: "הלוך" }) });
    await outRow.getByRole("button", { name: "ביטול ההרשמה" }).click();
    const dialog = confirmDialog(page, "לבטל את ההרשמה?");
    const alsoReturn = dialog.getByRole("checkbox", { name: "לבטל גם את ההרשמה לנסיעת החזור באותו יום" });
    await expect(alsoReturn).not.toBeChecked();
    await alsoReturn.check();
    await dialog.getByRole("button", { name: "כן, לבטל" }).click();
    await expect(toast(page, "ההרשמה בוטלה")).toBeVisible();
    await expect(page.locator(".booking-row").filter({ hasText: groups.origin.split(",")[0] })).toHaveCount(0);
  });

  // Every date tile says how the return stands that day: "עם חזור", "החזור מלא"
  // or "בלי חזור", chosen or not. The switch to book it too shows while a chosen
  // date has it running, can be turned on only while one has room, and starts
  // off again whenever it can't.
  test("shows the return on every date, and offers it only for a chosen date it has room on", async ({ page, seed, signIn }) => {
    const groups = await groupsBothWays(seed);
    const driver = await seed.user("Driver");
    const withReturn = rideDay(1);
    const fullReturn = rideDayAfter(withReturn);
    const without = rideDayAfter(fullReturn);
    // The return runs on two weekdays, with one seat, taken on the second.
    const out = await seed.route(driver, { kind: "recurring", time: "07:00", groupId: groups.there, price: 15 });
    const ret = await seed.route(driver, {
      kind: "recurring",
      time: "17:30",
      groupId: groups.back,
      price: 12,
      seats: 1,
      weekdays: [weekdayOf(withReturn), weekdayOf(fullReturn)],
    });
    const { error } = await driver.db.rpc("link_routes", { p_route_id: out.id, p_other_route_id: ret.id });
    if (error) throw error;
    expect((await seed.book(await seed.user("Other"), ret, fullReturn)).error).toBeNull();
    await signIn(page, await seed.user("Passenger"));

    const tiles = page.locator(".trip-dates > *");
    const tile = (date: string) => tiles.filter({ hasText: formatShortRideDate(date) });
    const note = (date: string) => tile(date).locator(".partner-note");
    const both = page.getByRole("switch", { name: /להירשם גם לנסיעת החזור/ });

    // A date without the return: every tile still says how it stands, but nothing to switch on.
    await page.goto(`/ride/${out.id}?date=${without}`);
    await expect(tile(without)).toHaveAttribute("aria-pressed", "true");
    await expect(note(without)).toHaveText("בלי חזור");
    await expect(note(withReturn)).toHaveText("עם חזור");
    await expect(note(fullReturn)).toHaveText("החזור מלא");
    await expect(tiles.locator(".partner-note")).toHaveCount(await tiles.count());
    await expect(both).toHaveCount(0);

    // A date whose return is full: the switch shows, but can't be turned on.
    await tile(fullReturn).click();
    await expect(both).toBeDisabled();
    await expect(both).not.toBeChecked();

    // A date with room on the return: the switch can be turned on.
    await tile(withReturn).click();
    await expect(both).toBeEnabled();
    await expect(page.locator(".partner-booking")).toContainText("חזור ב־17:30 · ₪12");
    await both.check();
    await expect(page.getByRole("heading", { name: "בחרי תחנת איסוף בנסיעת החזור" })).toBeVisible();
    await expect(note(withReturn)).toHaveText("עם חזור");

    // Leaving only the full one: disabled again, and the choice is gone.
    await tile(withReturn).click();
    await expect(both).toBeDisabled();
    await expect(both).not.toBeChecked();
    await expect(page.getByRole("heading", { name: "בחרי תחנת איסוף בנסיעת החזור" })).toHaveCount(0);

    // Only dates without the return: no switch at all; back with room, it starts off.
    await tile(fullReturn).click();
    await expect(both).toHaveCount(0);
    await tile(withReturn).click();
    await expect(both).toBeEnabled();
    await expect(both).not.toBeChecked();
  });
});
