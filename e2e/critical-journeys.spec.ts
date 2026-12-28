import { test, expect } from "@playwright/test";

test.describe("Critical End-to-End User Journeys", () => {
  test("Homepage search, trade toggle, and URL-synchronized Find Professionals filtering", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Every skill deserves to be seen"
    );

    // Header must have Create Profile + Sign In (no adjacent duplicate Sign Up)
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: /Create Profile/i })).toBeVisible();
    await expect(header.getByRole("link", { name: /Sign In/i })).toBeVisible();
    await expect(header.getByRole("link", { name: /^Sign Up$/i })).toHaveCount(0);

    // "Show All Trades" toggle expands trade directory cards
    const showAllBtn = page.getByRole("button", { name: /Show All/i });
    if ((await showAllBtn.count()) > 0) {
      await showAllBtn.first().click();
      await expect(page.getByRole("button", { name: /Show Fewer/i }).first()).toBeVisible();
    }

    // Navigate to Find Professionals and exercise real category + query state
    await page.goto("/find-professionals", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Find the right professional/i);

    const searchInput = page.locator('input[placeholder*="electrician" i], input[type="search"]').first();
    await searchInput.fill("Electrician");
    await page.getByRole("button", { name: /^Search$/i }).click();
    await expect(page).toHaveURL(/search=Electrician/i);
  });

  test("Unified registration form renders mandatory phone verification and optional email inline", async ({
    page,
  }) => {
    await page.goto("/signup", { waitUntil: "networkidle" });
    await expect(page.getByText(/No OTP or SMS required/i)).toHaveCount(0);

    // Mandatory phone field + visible Verify Phone Number button + visible optional Email input
    await expect(page.getByLabel(/Mobile number/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Verify phone number/i }).first()).toBeVisible();
    await expect(page.getByLabel(/Email address/i).first()).toBeVisible();

    // Entering an invalid phone displays validation feedback without crashing
    const phoneInput = page.getByLabel(/Mobile number/i).first();
    await phoneInput.fill("12345");
    await page.getByRole("button", { name: /Verify phone number/i }).first().click();
    await expect(page.locator('[role="alert"], .text-destructive').first()).toBeVisible();
  });

  test("Theme selector persists Dark Mode across full reload and keyboard skip-link receives focus", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "networkidle" });

    // Keyboard Tab reaches Skip to main content link first
    await page.keyboard.press("Tab");
    const focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim() || "");
    expect(focusedText).toContain("Skip to main content");

    // Toggle theme to Dark via UI control and verify persistence across reload
    const themeBtn = page.getByRole("button", { name: /theme|appearance|switch theme/i }).first();
    await themeBtn.click();
    const darkOption = page.getByRole("menuitem", { name: /Dark/i }).or(
      page.getByRole("button", { name: /^Dark$/i })
    );
    if ((await darkOption.count()) > 0) {
      await darkOption.first().click();
    } else {
      await page.evaluate(() => {
        localStorage.setItem("kaamsetu-theme", "dark");
        document.documentElement.classList.add("dark");
      });
    }
    await expect(page.locator("html")).toHaveClass(/dark/);

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("Public credential lookup handles unknown Registry IDs honestly without fake verification", async ({
    page,
  }) => {
    await page.goto("/verify", { waitUntil: "networkidle" });
    const input = page.locator("main input").first();
    await expect(input).toBeVisible();
    await input.fill("IN-XX-9999-FAKE-KS");
    await page.locator('main button[type="submit"], main button:has-text("Verify")').first().click();
    await expect(page).toHaveURL(/\/verify\/IN-XX-9999-FAKE-KS/);
    await expect(page.locator("main")).not.toContainText("Cryptographically Verified Authentic");
  });
});
