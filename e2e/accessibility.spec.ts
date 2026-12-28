import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const A11Y_ROUTES = [
  "/",
  "/find-professionals",
  "/how-it-works",
  "/login",
  "/signup",
  "/privacy",
  "/offline",
];

test.describe("WCAG 2.2 AA Automated Accessibility Audit (Light & Dark Themes)", () => {
  for (const theme of ["light", "dark"] as const) {
    for (const route of A11Y_ROUTES) {
      test(`${route} passes WCAG 2.2 AA axe-core scan in ${theme} mode with zero critical/serious violations`, async ({
        page,
      }) => {
        await page.addInitScript((selectedTheme) => {
          localStorage.setItem("kaamsetu-theme", selectedTheme);
        }, theme);

        await page.goto(route, { waitUntil: "networkidle" });
        await page.evaluate((selectedTheme) => {
          document.documentElement.classList.toggle("dark", selectedTheme === "dark");
          document.documentElement.style.colorScheme = selectedTheme;
        }, theme);
        await page.waitForTimeout(250);

        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();

        const blocking = results.violations.filter(
          (v) => v.impact === "critical" || v.impact === "serious"
        );

        expect(
          blocking.map((v) => ({
            id: v.id,
            impact: v.impact,
            help: v.help,
            nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
          })),
          `Blocking WCAG 2.2 AA violations on ${route} (${theme})`
        ).toEqual([]);
      });
    }
  }
});
