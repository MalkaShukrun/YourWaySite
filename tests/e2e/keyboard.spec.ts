import type { Page } from "@playwright/test";
import { addDays, addMonths, format, parseISO } from "date-fns";
import { expect, test } from "./support/fixtures";
import { israelDate } from "./support/ui";

// What the accessibility statement promises the keyboard: every list, picker
// and choice works with the arrow keys alone (WCAG 2.1.1), and when one
// closes, focus goes back to the field that opened it (2.4.3).

const focusedText = (page: Page) => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");

test("a dropdown list works with the arrow keys, and focus comes back to its field", async ({ page, seed, signIn }) => {
  await signIn(page, await seed.user("Passenger"));
  await page.goto("/payments");
  const field = page.getByRole("button", { name: /^חודש:/ });
  const list = page.getByRole("listbox", { name: "חודש" });
  const options = list.getByRole("option");

  // ↓ opens the list on the chosen month (the first); the arrows, Home and End move.
  await field.focus();
  await page.keyboard.press("ArrowDown");
  await expect(options.first()).toBeFocused();
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(options.last()).toBeFocused();
  await page.keyboard.press("ArrowDown"); // goes round
  await expect(options.first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(options.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(options.first()).toBeFocused();

  // Escape closes it, back on the field.
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(field).toBeFocused();

  // Enter picks the month in focus, and focus is back on the field.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const month = await focusedText(page);
  await page.keyboard.press("Enter");
  await expect(list).toHaveCount(0);
  await expect(page).toHaveURL(/month=/);
  const picked = page.getByRole("button", { name: `חודש: ${month}` });
  await expect(picked).toBeFocused();
});

test("the date and time pickers work with the keyboard", async ({ page, seed, signIn }) => {
  await signIn(page, await seed.user("Driver"));
  await page.goto("/routes/new");

  // Date: opens on a day; ← is the next day (right to left), ↓ the next week.
  const dateField = page.getByRole("button", { name: /^תאריך (הנסיעה|התחלה):/ });
  const focusedDay = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.day ?? "");
  await dateField.focus();
  await page.keyboard.press("Enter");
  const calendar = page.getByRole("dialog", { name: /^תאריך/ });
  await expect(calendar).toBeVisible();
  await expect.poll(focusedDay).not.toBe("");
  const start = await focusedDay();
  const step = (days: number) => format(addDays(parseISO(start), days), "yyyy-MM-dd");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(focusedDay).toBe(step(1));
  await page.keyboard.press("ArrowDown");
  await expect.poll(focusedDay).toBe(step(8));
  await page.keyboard.press("PageDown"); // a month on: the calendar turns the page
  await expect.poll(focusedDay).toBe(format(addMonths(parseISO(step(8)), 1), "yyyy-MM-dd"));
  await page.keyboard.press("PageUp");
  await expect.poll(focusedDay).toBe(step(8));

  // Escape closes it, back on the field; Enter on a day picks it, back on the field.
  await page.keyboard.press("Escape");
  await expect(calendar).toHaveCount(0);
  await expect(dateField).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(focusedDay).toBe(start);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(calendar).toHaveCount(0);
  await expect(dateField).toBeFocused();
  await page.keyboard.press("Enter"); // opens again on the day she picked
  await expect.poll(focusedDay).toBe(step(1));
  await page.keyboard.press("Escape");

  // Time: opens on the hour; ↓ the next hour, → over to the minutes, Enter picks.
  const timeField = page.getByRole("button", { name: /^שעת יציאה:/ });
  const panel = page.getByRole("dialog", { name: "שעת יציאה" });
  const hours = panel.getByRole("listbox", { name: "שעה" });
  const minutes = panel.getByRole("listbox", { name: "דקות" });
  await timeField.focus();
  await page.keyboard.press("Enter");
  await expect(hours.locator(":focus")).toHaveCount(1);
  const hour = Number(await focusedText(page));
  await page.keyboard.press("ArrowDown");
  const nextHour = String(hour + 1).padStart(2, "0");
  await expect(hours.getByRole("option", { name: nextHour })).toBeFocused();
  await page.keyboard.press("Enter"); // picks the hour; the panel stays for the minutes
  await expect(hours.getByRole("option", { name: nextHour })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(minutes.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  const minute = await focusedText(page);
  await page.keyboard.press("Enter");
  await expect(panel).toHaveCount(0);
  await expect(timeField).toBeFocused();
  await expect(timeField).toHaveAccessibleName(`שעת יציאה: ${nextHour}:${minute}`);

  // Escape inside the panel closes it, back on the field.
  await page.keyboard.press("Enter");
  await expect(hours.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(timeField).toBeFocused();
});

test("the stop choice works with the arrow keys, like radio buttons", async ({ page, seed, signIn }) => {
  const driver = await seed.user("Driver");
  const date = israelDate(3);
  const route = await seed.route(driver, { date });
  await seed.service.from("stops").insert({ route_id: route.id, kind: "pickup", label: "Pickup C", position: 2 });
  await signIn(page, await seed.user("Passenger"));
  await page.goto(`/ride/${route.id}?date=${date}`);

  const first = page.getByRole("radio", { name: /Pickup A/ });
  const second = page.getByRole("radio", { name: /Pickup C/ });
  await expect(first).toHaveAttribute("aria-checked", "true");
  // Only the chosen stop is a Tab stop; the arrows move to the others.
  await expect(first).toHaveAttribute("tabindex", "0");
  await expect(second).toHaveAttribute("tabindex", "-1");
  await first.focus();
  await page.keyboard.press("ArrowLeft"); // next, right to left
  await expect(second).toBeFocused();
  await expect(second).toHaveAttribute("aria-checked", "true");
  await expect(first).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("ArrowDown"); // goes round
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ArrowRight");
  await expect(second).toHaveAttribute("aria-checked", "true");
});

test("a checkbox is ticked with Space or Enter", async ({ page }) => {
  await page.goto("/login");
  const consent = page.getByRole("checkbox", { name: /קראתי ואני מסכימה/ });
  await consent.focus();
  await page.keyboard.press("Space");
  await expect(consent).toBeChecked();
  await page.keyboard.press("Enter");
  await expect(consent).not.toBeChecked();
  await page.keyboard.press("Enter");
  await expect(consent).toBeChecked();
  await expect(consent).toBeFocused();
});

test("Enter on the return-trip switch turns it on, and doesn't send the route form", async ({ page, seed, signIn }) => {
  await signIn(page, await seed.user("Driver"));
  await page.goto("/routes/new");
  const returnSwitch = page.getByRole("switch", { name: "יש גם נסיעת חזור" });
  await returnSwitch.focus();
  await page.keyboard.press("Enter");
  await expect(returnSwitch).toBeChecked();
  // Not sent: no field errors and still on the editor.
  await expect(page.locator(".field-error")).toHaveCount(0);
  await expect(page).toHaveURL(/\/routes\/new$/);
  await page.keyboard.press("Space");
  await expect(returnSwitch).not.toBeChecked();
});

test("Escape closes the user menu and puts focus back on its button", async ({ page, seed, signIn }) => {
  await signIn(page, await seed.user("Menu"));
  await page.goto("/my-rides");
  const button = page.getByRole("banner").getByRole("button", { name: /Menu/ });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("banner").getByRole("button", { name: "התנתקות" })).toBeFocused();
  // The menu holds only "התנתקות"; the accessibility statement is in the footer.
  await expect(page.getByRole("banner").getByRole("link", { name: "הצהרת נגישות" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toBeFocused();
});
