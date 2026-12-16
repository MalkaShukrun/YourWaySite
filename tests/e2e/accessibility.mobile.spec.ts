import { expect, test } from "./support/fixtures";
import { israelDate } from "./support/ui";
import { axeViolations } from "./support/axe";

// The phone layout passes the automatic accessibility check too: it has its
// own tab bar, menus and sizes (see accessibility.spec.ts for the desktop).

test("sign-in passes axe on a phone", async ({ page }) => {
  await page.goto("/login");
  expect(await axeViolations(page)).toEqual([]);
});

test("passenger and driver pages pass axe on a phone", async ({ page, seed, signIn }) => {
  test.slow(); // several pages, each compiled on its first visit
  const driver = await seed.user("Driver");
  const date = israelDate(1);
  const route = await seed.route(driver, { date });
  await signIn(page, driver);

  for (const path of ["/", `/ride/${route.id}?date=${date}`, "/my-rides", `/dashboard?date=${date}`, "/routes"]) {
    await page.goto(path);
    expect.soft(await axeViolations(page), path).toEqual([]);
  }
});
