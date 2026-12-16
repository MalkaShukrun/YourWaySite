import type { Page } from "@playwright/test";
import type { AxeResults } from "axe-core";

// An automatic accessibility check of the page as it is now, with axe-core,
// against Israeli Standard 5568 (WCAG 2.0 AA) and WCAG 2.1 AA. Returns the
// problems found, short enough to read in a test failure; [] when none.

const axeScript = require.resolve("axe-core/axe.min.js");

export async function axeViolations(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.addScriptTag({ path: axeScript });
  const results = await page.evaluate(
    () =>
      (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<AxeResults> } }).axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      }),
  );
  return results.violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(" ")} — ${n.failureSummary?.split("\n").slice(1).join(" ")}`),
  }));
}
