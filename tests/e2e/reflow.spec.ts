import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";

// Reflow (IS 5568 / WCAG 1.4.10), which axe doesn't check: zooming a 1280px
// window in to 400% leaves 320 CSS pixels, and 200% leaves 640. At both, no
// page may scroll sideways, and everything in the footer stays on screen.
const WIDTHS = [
  { zoom: "400%", width: 320 },
  { zoom: "200%", width: 640 },
];

async function expectReflows(page: Page, path: string, label: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 }).or(page.getByText("הדף לא נמצא")).first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${label} ${path} scrolls sideways`).toBeLessThanOrEqual(0);

  const viewport = page.viewportSize()!;
  const controls = page.getByRole("contentinfo").locator("a, button");
  expect(await controls.count(), `${label} ${path}`).toBeGreaterThan(0);
  for (const control of await controls.all()) {
    await control.scrollIntoViewIfNeeded();
    const box = (await control.boundingBox())!;
    const name = (await control.innerText()).trim();
    expect(box.x, `${label} ${path}: "${name}"`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${label} ${path}: "${name}"`).toBeLessThanOrEqual(viewport.width);
  }
}

for (const { zoom, width } of WIDTHS) {
  test(`public pages reflow at ${width}px (a 1280px window at ${zoom})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    for (const path of ["/login", "/privacy", "/terms", "/accessibility", "/site-map", "/no-such-page"]) {
      await expectReflows(page, path, zoom);
    }
  });

  test(`signed-in pages reflow at ${width}px (a 1280px window at ${zoom})`, async ({ page, seed, signIn }) => {
    await page.setViewportSize({ width, height: 640 });
    await signIn(page, await seed.user("Reflow"));
    for (const path of ["/", "/my-rides", "/payments", "/alerts", "/profile", "/dashboard", "/routes"]) {
      await expectReflows(page, path, zoom);
    }
  });
}
