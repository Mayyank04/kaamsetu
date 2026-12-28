import { test, expect } from "@playwright/test";

const PUBLIC_SMOKE_ROUTES = [
  "/",
  "/find-professionals",
  "/explore",
  "/how-it-works",
  "/about",
  "/privacy",
  "/terms",
  "/login",
  "/signup",
  "/translate",
  "/verify",
  "/offline",
];

test.describe("Production-Mode Smoke Suite", () => {
  test("Public routes render cleanly with HTTP 200, zero uncaught page errors, and zero horizontal overflow (Desktop & Mobile)", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    for (const route of PUBLIC_SMOKE_ROUTES) {
      await page.setViewportSize({ width: 1440, height: 900 });
      const res = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(res?.status(), `${route} must return HTTP 200`).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();

      const desktopOverflow = await page.evaluate(
        () => Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      );
      expect(desktopOverflow, `Desktop overflow on ${route}`).toBe(0);

      await page.setViewportSize({ width: 360, height: 800 });
      const mobileOverflow = await page.evaluate(
        () => Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      );
      expect(mobileOverflow, `Mobile 360px overflow on ${route}`).toBe(0);
    }

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
  });

  test("Protected routes redirect unauthenticated users to /login and auth endpoints enforce private no-store", async ({
    request,
  }) => {
    for (const protectedPath of ["/dashboard", "/admin/dashboard", "/account/privacy", "/contractor/dashboard"]) {
      const res = await request.get(protectedPath, { maxRedirects: 0 });
      expect([302, 307], `${protectedPath} must redirect unauthenticated traffic`).toContain(res.status());
      const loc = res.headers()["location"] || "";
      expect(loc, `${protectedPath} redirect must target /login`).toContain("/login");
    }

    const authMe = await request.get("/api/auth/me");
    expect(authMe.headers()["cache-control"]).toContain("private");
    expect(authMe.headers()["cache-control"]).toContain("no-store");

    const loginPage = await request.get("/login");
    expect(loginPage.status()).toBe(200);
    expect(loginPage.headers()["cache-control"]).toContain("private");
    expect(loginPage.headers()["cache-control"]).toContain("no-store");
  });

  test("Core public APIs, PWA manifest, PNG icons, Service Worker, and static offline.html serve valid responses", async ({
    request,
  }) => {
    const health = await request.get("/api/health");
    expect(health.status()).toBe(200);
    const healthJson = await health.json();
    expect(healthJson.success).toBe(true);
    expect(healthJson.data.governance.platformCommissionAmount).toBe("0.00");

    const cats = await request.get("/api/categories");
    expect(cats.status()).toBe(200);
    const catsJson = await cats.json();
    expect(catsJson.data.length).toBe(12);

    const sw = await request.get("/sw.js");
    expect(sw.status()).toBe(200);
    expect(sw.headers()["cache-control"]).toContain("no-store");

    const manifest = await request.get("/manifest.json");
    expect(manifest.status()).toBe(200);
    const mJson = await manifest.json();
    expect(mJson.icons.some((i: { src: string }) => i.src === "/icons/icon-192.png")).toBe(true);
    expect(mJson.icons.some((i: { src: string }) => i.src === "/icons/icon-maskable-512.png")).toBe(true);

    const icon192 = await request.get("/icons/icon-192.png");
    expect(icon192.status()).toBe(200);
    expect(icon192.headers()["content-type"]).toContain("image/png");

    const offlineHtml = await request.get("/offline.html");
    expect(offlineHtml.status()).toBe(200);
    expect(await offlineHtml.text()).toContain("You appear to be offline");
  });
});
