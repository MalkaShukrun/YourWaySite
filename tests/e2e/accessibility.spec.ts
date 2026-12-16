import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { israelDate } from "./support/ui";
import { axeViolations as violations } from "./support/axe";
import { SUPPORT_EMAIL } from "@/lib/site/support";

// Accessibility (Israeli Standard 5568 = WCAG 2.0 AA): every page passes an
// automatic axe-core check. The check can't catch everything — keyboard order,
// clear wording and the like are tested by hand — but it catches missing
// names, labels, contrast and broken ARIA.

async function expectAccessible(page: Page, path: string) {
  await page.goto(path);
  expect.soft(await violations(page), path).toEqual([]);
}

test.describe("signed-out pages", () => {
  for (const path of ["/login", "/privacy", "/terms", "/accessibility", "/site-map", "/no-such-page"]) {
    test(`${path} passes axe`, async ({ page }) => {
      await expectAccessible(page, path);
    });
  }
});

test("passenger pages pass axe", async ({ page, seed, signIn }) => {
  test.slow(); // several pages, each compiled on its first visit
  const driver = await seed.user("Driver");
  const date = israelDate(3);
  const route = await seed.route(driver, { date });
  const passenger = await seed.user("Passenger");
  await seed.book(passenger, route, date);
  await signIn(page, passenger);

  for (const path of ["/", `/ride/${route.id}?date=${date}`, "/my-rides", "/my-rides?tab=history", "/payments", "/alerts", "/profile"]) {
    await expectAccessible(page, path);
  }

  // Pop-ups, open: the cancel question and the contact form.
  await page.goto("/my-rides");
  await page.getByRole("button", { name: "ביטול ההרשמה" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  expect.soft(await violations(page), "cancel pop-up").toEqual([]);
  await page.getByRole("button", { name: "חזרה" }).click();
  await page.getByRole("banner").getByRole("button", { name: "צרי קשר" }).click();
  await expect(page.getByRole("dialog", { name: "צרי קשר" })).toBeVisible();
  expect.soft(await violations(page), "contact form").toEqual([]);
});

test("driver pages pass axe", async ({ page, seed, signIn }) => {
  test.slow();
  const driver = await seed.user("Driver");
  const date = israelDate(1);
  const route = await seed.route(driver, { date });
  const passenger = await seed.user("Passenger");
  await seed.book(passenger, route, date);
  await signIn(page, driver);

  for (const path of [`/dashboard?date=${date}`, "/routes", "/routes/new", `/routes/${route.id}`]) {
    await expectAccessible(page, path);
  }

  // Open, too: the add-passenger form, the return trip's section, and the link panel.
  await page.goto(`/dashboard?date=${date}`);
  await page.getByRole("button", { name: "הוספת נוסעת" }).first().click();
  expect.soft(await violations(page), "add-passenger form").toEqual([]);
  await page.goto("/routes/new");
  await page.getByRole("switch", { name: "יש גם נסיעת חזור" }).check();
  expect.soft(await violations(page), "return trip section").toEqual([]);
  await page.goto("/routes");
  await page.getByRole("button", { name: "קישור לנסיעה קיימת" }).first().click();
  expect.soft(await violations(page), "link panel").toEqual([]);
});

test("the ride alert form passes axe", async ({ page, seed, signIn }) => {
  // A new group has no rides, so its search is empty and offers the alert.
  const groupId = await seed.group();
  const { data } = await seed.service.from("ride_groups").select("origin_place_id, destination_place_id").eq("id", groupId).single();
  await signIn(page, await seed.user("Passenger"));
  await page.goto(`/?origin=${data!.origin_place_id}&destination=${data!.destination_place_id}&date=${israelDate(3)}`);
  await page.getByRole("button", { name: "עדכנו אותי", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect.soft(await violations(page), "ride alert form").toEqual([]);
});

test("admin page passes axe", async ({ page, seed, signIn }) => {
  await signIn(page, await seed.user("Admin", { admin: true }));
  await expectAccessible(page, "/admin/groups");

  // Open, too: the group and place forms.
  for (const [button, name] of [["קבוצה חדשה", "יצירת קבוצת נסיעה"], ["מקום חדש", "הוספת מקום"]]) {
    await page.getByRole("button", { name: button }).click();
    const dialog = page.getByRole("dialog", { name });
    await expect(dialog).toBeVisible();
    // Focus is inside the window even without a field that takes it, so Escape reaches it.
    await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    expect.soft(await violations(page), name).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});

// The two windows that can't be dismissed with Escape: the new user's details
// and the idle warning. Focus starts inside, and Tab can't leave.
test("the onboarding window keeps focus inside it", async ({ page, seed, signIn }) => {
  await signIn(page, await seed.user("Newbie", { phone: null }));
  await page.goto("/login");
  const dialog = page.getByRole("dialog", { name: "עוד רגע ואת בדרך" });
  await expect(dialog.getByLabel("שם מלא")).toBeFocused();
  expect.soft(await violations(page), "onboarding window").toEqual([]);
  // Shift+Tab from the first field goes round to the window's last control, not the page behind.
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await expect(dialog.getByLabel("שם מלא")).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByLabel("שם מלא")).toBeFocused();
});

test("the idle warning keeps focus inside it", async ({ page, seed, signIn }) => {
  await signIn(page, await seed.user("Idle"));
  await page.clock.install();
  await page.goto("/my-rides");
  await page.waitForFunction(() => localStorage.getItem("yw-last-activity") !== null, null, { polling: 100 });
  await page.clock.fastForward("09:01");
  const dialog = page.getByRole("alertdialog", { name: "עדיין כאן?" });
  const stay = dialog.getByRole("button", { name: "כן, להישאר מחוברת" });
  const leave = dialog.getByRole("button", { name: "להתנתק עכשיו" });
  await expect(stay).toBeFocused();
  expect.soft(await violations(page), "idle warning").toEqual([]);
  await page.keyboard.press("Tab");
  await expect(leave).toBeFocused();
  await page.keyboard.press("Tab"); // goes round, not out to the page
  await expect(stay).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(leave).toBeFocused();
});

// The keyboard way past the header and menus, to the page's own content (WCAG
// 2.4.1): on the signed-in pages and on the public ones.
test("a skip link leads to the main content", async ({ page, seed, signIn }) => {
  const expectSkipLink = async (path: string) => {
    await page.goto(path);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "דילוג לתוכן הראשי" });
    await expect(skip, path).toBeFocused();
    await expect(skip, path).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content"), path).toBeFocused();
  };
  for (const path of ["/login", "/accessibility", "/no-such-page"]) await expectSkipLink(path);
  await signIn(page, await seed.user("Passenger"));
  await expectSkipLink("/my-rides");
});

test("the accessibility statement is linked from the footer of public and signed-in pages", async ({ page, seed, signIn }) => {
  await page.goto("/login");
  const footer = page.getByRole("contentinfo");
  await footer.getByRole("link", { name: "הצהרת נגישות" }).click();
  await expect(page).toHaveURL(/\/accessibility$/);
  await expect(page.getByRole("heading", { level: 1, name: "הצהרת נגישות" })).toBeVisible();
  await expect(footer.getByRole("link", { name: "הצהרת נגישות" })).toHaveAttribute("aria-current", "page");
  await page.goto("/privacy");
  await expect(footer.getByRole("link", { name: "הצהרת נגישות" })).toBeVisible();

  await signIn(page, await seed.user("Passenger"));
  await page.goto("/my-rides");
  for (const name of ["הצהרת נגישות", "מדיניות פרטיות", "תנאי שימוש", "מדיניות ביטולים"]) {
    await expect(footer.getByRole("link", { name })).toBeVisible();
  }
  // Signed in, the footer's "צרי קשר" opens the contact form.
  await footer.getByRole("button", { name: "צרי קשר" }).click();
  await expect(page.getByRole("dialog", { name: "צרי קשר" })).toBeVisible();
});

// A link inside running text is told apart by its underline, not by color alone
// (WCAG 1.4.1): the legal pages and the accessibility statement.
test("links within text are underlined", async ({ page }) => {
  for (const [path, name] of [["/accessibility", SUPPORT_EMAIL], ["/login", "תנאי השימוש"]]) {
    await page.goto(path);
    const link = page.getByRole("main").getByRole("link", { name, exact: true }).first();
    await expect(link, path).toHaveCSS("text-decoration-line", "underline");
  }
});

// Tab walks the footer in reading order (right to left), and the contact form
// it opens can be closed with Escape, putting focus back on its button.
test("the footer works by keyboard alone", async ({ page, seed, signIn }) => {
  const footer = page.getByRole("contentinfo");
  const links = ["הצהרת נגישות", "מדיניות פרטיות", "תנאי שימוש", "מדיניות ביטולים", "מפת אתר"];
  const walk = async (path: string) => {
    await page.goto(path);
    await footer.getByRole("link", { name: links[0] }).focus();
    for (const name of links.slice(1)) {
      await page.keyboard.press("Tab");
      await expect(footer.getByRole("link", { name }), path).toBeFocused();
    }
    await page.keyboard.press("Tab");
  };

  await walk("/login");
  await expect(footer.getByRole("link", { name: "צרי קשר" })).toBeFocused();
  // The footer shows no email address and no other link: "צרי קשר" is the way to write.
  await expect(footer.getByRole("link")).toHaveCount(links.length + 1);
  await expect(footer.getByRole("link", { name: SUPPORT_EMAIL })).toHaveCount(0);
  await expect(footer).toContainText("כל הזכויות שמורות © ");
  await expect(footer).toContainText(" DeveLogic");

  await signIn(page, await seed.user("Keyboard"));
  await walk("/my-rides");
  const contact = footer.getByRole("button", { name: "צרי קשר" });
  await expect(contact).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "צרי קשר" });
  await expect(dialog.getByLabel("שם")).toBeFocused();
  // Tab stays inside the form: from its last control back to its first.
  await dialog.getByRole("button", { name: "שליחה" }).focus();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "סגירה" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(contact).toBeFocused();
});
