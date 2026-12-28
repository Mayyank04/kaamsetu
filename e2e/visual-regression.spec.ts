import { test, expect } from "@playwright/test";

test.describe("Visual Regression Baselines (Desktop & Mobile)", () => {
  test("Homepage hero visual baseline (Desktop 1440px & Mobile 360px)", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("kaamsetu-theme", "light"));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot("home-desktop-1440.png", {
      fullPage: false,
      animations: "disabled",
    });

    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(200);
    await expect(page).toHaveScreenshot("home-mobile-360.png", {
      fullPage: false,
      animations: "disabled",
    });
  });

  test("Find Professionals search hero visual baseline (Desktop 1440px)", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("kaamsetu-theme", "light"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/find-professionals", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot("find-professionals-desktop-1440.png", {
      fullPage: false,
      animations: "disabled",
    });
  });

  test("Login screen & Static Offline Shell visual baselines (Mobile 360px)", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("kaamsetu-theme", "light"));
    await page.setViewportSize({ width: 360, height: 800 });

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot("login-mobile-360.png", {
      fullPage: false,
      animations: "disabled",
    });

    await page.goto("/offline.html", { waitUntil: "networkidle" });
    await expect(page).toHaveScreenshot("offline-shell-mobile-360.png", {
      fullPage: false,
      animations: "disabled",
    });
  });
});
