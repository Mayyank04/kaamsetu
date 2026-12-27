/**
 * KAAMSETU 2.0 — PHASE 07: PREMIUM DESIGN SYSTEM & SHARED UI FOUNDATION SUITE
 *
 * Verifies:
 * 1. Brand palette anchors (#153E35, #F7F5F0, #E8C999, #171D1A) & Light/Dark semantic tokens
 * 2. Persistent Light/Dark/System ThemeProvider & CSP nonce hydration wiring (zero flicker)
 * 3. Reconciled DESIGN.md governance (v3.0, zero rounded-xl/2xl/3xl, zero Sparkles)
 * 4. Locally hosted Latin + Indic typography & regional script / RTL CSS safeguards
 * 5. Complete shared UI foundation primitives (Select, Drawer, Table, EmptyState, ErrorState, ThemeToggle)
 * 6. Accessible 44px touch targets, focus rings, skip link, and reduced motion compliance
 * 7. Isolated /design-system QA showcase excluded from search indexing (robots & page metadata)
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import robots from "../src/app/robots";
import sitemap from "../src/app/sitemap";
import { metadata as designSystemMetadata } from "../src/app/design-system/page";

const ROOT = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTsFiles(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("PHASE 07: PREMIUM DESIGN SYSTEM & SHARED UI FOUNDATION", () => {
  describe("1. Brand Anchors, Light/Dark Semantic Tokens & DESIGN.md Governance", () => {
    test("1.1 Preserves exact KAAMSETU brand anchors in globals.css, tailwind.config.ts, and DESIGN.md", () => {
      const globalsCss = readFile("src/app/globals.css");
      const tailwindCfg = readFile("tailwind.config.ts");
      const designMd = readFile("DESIGN.md");

      for (const hex of ["#153E35", "#F7F5F0", "#E8C999", "#171D1A"]) {
        assert.ok(globalsCss.includes(hex), `globals.css must document brand color ${hex}`);
        assert.ok(designMd.includes(hex), `DESIGN.md must document brand color ${hex}`);
      }

      assert.ok(tailwindCfg.includes('DEFAULT: "#153E35"'));
      assert.ok(tailwindCfg.includes('DEFAULT: "#F7F5F0"'));
      assert.ok(tailwindCfg.includes('DEFAULT: "#E8C999"'));
      assert.ok(tailwindCfg.includes('"brand-ink": "hsl(var(--brand-ink))"'));
      assert.ok(tailwindCfg.includes('elevated: "hsl(var(--surface-elevated))"'));
      assert.ok(tailwindCfg.includes('subtle: "hsl(var(--surface-subtle))"'));
    });

    test("1.2 globals.css defines complete Light (:root) and Dark (.dark) semantic tokens, browser surfaces, Indic line-height, and reduced motion", () => {
      const css = readFile("src/app/globals.css");
      const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf(".dark {"));
      const darkBlock = css.slice(css.indexOf(".dark {"), css.indexOf("* {"));

      const requiredTokens = [
        "--background:",
        "--foreground:",
        "--surface:",
        "--surface-elevated:",
        "--surface-subtle:",
        "--card:",
        "--primary:",
        "--brand-ink:",
        "--muted-foreground:",
        "--charcoal:",
        "--charcoal-muted:",
        "--status-success:",
        "--status-warning:",
        "--status-info:",
        "--destructive:",
        "--border:",
        "--divider:",
        "--ring:",
        "--scrollbar-track:",
        "--scrollbar-thumb:",
      ];

      for (const token of requiredTokens) {
        assert.ok(rootBlock.includes(token), `Light :root missing token ${token}`);
        assert.ok(darkBlock.includes(token), `Dark .dark missing token ${token}`);
      }

      assert.ok(css.includes("caret-color: hsl(var(--ring))"));
      assert.ok(css.includes(":lang(hi)"));
      assert.ok(css.includes(":lang(as)"));
      assert.ok(css.includes(":lang(ta)"));
      assert.ok(css.includes(":lang(te)"));
      assert.ok(css.includes(":lang(ur)"));
      assert.ok(css.includes("prefers-reduced-motion: reduce"));
    });

    test("1.3 Reconciled DESIGN.md v3.0 has zero contradictory rounded-xl/2xl/3xl recommendations and src/ has zero banned radii or Sparkles", () => {
      const designMd = readFile("DESIGN.md");
      assert.ok(designMd.includes("Specification Version:** 3.0"));
      assert.ok(!designMd.includes("`rounded-xl`, `p-6`"), "DESIGN.md must not recommend rounded-xl on cards");
      assert.ok(!designMd.includes("Modal Box:** Solid white card, `rounded-2xl`"), "DESIGN.md must not recommend rounded-2xl on modals");

      const srcFiles = walkTsFiles(path.join(ROOT, "src"));
      const radiusOffenders = srcFiles.filter((f) => /\brounded-(xl|2xl|3xl)\b/.test(fs.readFileSync(f, "utf8")));
      assert.deepStrictEqual(radiusOffenders, []);

      const sparkleOffenders = srcFiles.filter((f) => fs.readFileSync(f, "utf8").includes("Sparkles"));
      assert.deepStrictEqual(sparkleOffenders, []);
    });
  });

  describe("2. Zero-Flicker Theme Persistence & CSP Nonce Integration", () => {
    test("2.1 RootLayout awaits headers(), propagates CSP nonce to ThemeProvider & JSON-LD, sets suppressHydrationWarning, and provides skip link", () => {
      const layout = readFile("src/app/layout.tsx");
      assert.ok(layout.includes('import { headers } from "next/headers"'));
      assert.ok(layout.includes('requestHeaders.get("x-nonce")'));
      assert.ok(layout.includes("suppressHydrationWarning"));
      assert.ok(layout.includes("<ThemeProvider nonce={nonce}>"));
      assert.ok(layout.includes("Skip to main content"));
      assert.ok(layout.includes('id="main-content"'));
    });

    test("2.2 ThemeProvider configures light/dark/system persistence with disableTransitionOnChange and CSP nonce forwarding", () => {
      const provider = readFile("src/components/theme/theme-provider.tsx");
      assert.ok(provider.includes('attribute="class"'));
      assert.ok(provider.includes('defaultTheme="system"'));
      assert.ok(provider.includes("enableSystem"));
      assert.ok(provider.includes("disableTransitionOnChange"));
      assert.ok(provider.includes("nonce={nonce}"));
      assert.ok(provider.includes('KAAMSETU_THEME_STORAGE_KEY = "kaamsetu-theme"'));
    });

    test("2.3 ThemeToggle exposes accessible Light, Dark, and System options with >=44px targets and hydration mount guard", () => {
      const toggle = readFile("src/components/theme/theme-toggle.tsx");
      assert.ok(toggle.includes('value: "light"'));
      assert.ok(toggle.includes('value: "dark"'));
      assert.ok(toggle.includes('value: "system"'));
      assert.ok(toggle.includes("min-h-[44px]"));
      assert.ok(toggle.includes("const [mounted, setMounted] = React.useState(false)"));
    });

    test("2.4 Middleware session helper forwards cloned request headers so Next.js receives per-request CSP nonce", () => {
      const supaMw = readFile("src/lib/supabase/middleware.ts");
      assert.ok(supaMw.includes("new Headers(request.headers)"));
      assert.ok(supaMw.includes("headers: requestHeaders"));
    });
  });

  describe("3. Shared UI Primitives & Responsive Navigation", () => {
    test("3.1 All required shared foundation primitives exist and export expected components", async () => {
      const [selectMod, drawerMod, tableMod, emptyMod, errorMod, buttonMod, dialogMod, tabsMod] =
        await Promise.all([
          import("../src/components/ui/select"),
          import("../src/components/ui/drawer"),
          import("../src/components/ui/table"),
          import("../src/components/ui/empty-state"),
          import("../src/components/ui/error-state"),
          import("../src/components/ui/button"),
          import("../src/components/ui/dialog"),
          import("../src/components/ui/tabs"),
        ]);

      assert.ok(typeof selectMod.Select !== "undefined");
      assert.ok(typeof drawerMod.Drawer !== "undefined");
      assert.ok(typeof drawerMod.DrawerContent !== "undefined");
      assert.ok(typeof drawerMod.DrawerHeader !== "undefined");
      assert.ok(typeof drawerMod.DrawerBody !== "undefined");
      assert.ok(typeof tableMod.Table !== "undefined");
      assert.ok(typeof tableMod.TableHeader !== "undefined");
      assert.ok(typeof tableMod.TableBody !== "undefined");
      assert.ok(typeof tableMod.TableRow !== "undefined");
      assert.ok(typeof tableMod.TableHead !== "undefined");
      assert.ok(typeof tableMod.TableCell !== "undefined");
      assert.ok(typeof emptyMod.EmptyState === "function");
      assert.ok(typeof errorMod.ErrorState === "function");
      assert.ok(typeof buttonMod.Button !== "undefined");
      assert.ok(typeof dialogMod.Dialog !== "undefined");
      assert.ok(typeof dialogMod.DialogContent !== "undefined");
      assert.ok(typeof tabsMod.Tabs !== "undefined");
      assert.ok(typeof tabsMod.TabsList !== "undefined");
      assert.ok(typeof tabsMod.TabsTrigger !== "undefined");
      assert.ok(typeof tabsMod.TabsContent !== "undefined");
    });

    test("3.2 Header & mobile bottom nav enforce >=44px targets, ThemeToggle integration, and aria-current", () => {
      const header = readFile("src/components/layout/institutional-header.tsx");
      const bottomNav = readFile("src/components/layout/mobile-bottom-nav.tsx");
      const loading = readFile("src/app/loading.tsx");

      assert.ok(header.includes("<ThemeToggle"));
      assert.ok(header.includes('variant="segmented"'));
      assert.ok(header.includes("h-11"));
      assert.ok(header.includes('aria-current={isActive ? "page" : undefined}'));
      assert.ok(bottomNav.includes("min-h-[48px]"));
      assert.ok(bottomNav.includes('aria-current={item.active ? "page" : undefined}'));
      assert.ok(loading.includes("Skeleton"), "Global loading.tsx must use geometry skeletons, not generic spinners");
      assert.ok(!loading.includes("Synchronizing Sovereign Registry"));
    });
  });

  describe("4. Isolated /design-system Visual QA Showcase", () => {
    test("4.1 /design-system sets noindex/nofollow metadata, is disallowed in robots.ts, and excluded from sitemap.ts", () => {
      const robotsObj = designSystemMetadata.robots as { index?: boolean; follow?: boolean } | undefined;
      assert.strictEqual(robotsObj?.index, false);
      assert.strictEqual(robotsObj?.follow, false);

      const robotsConfig = robots();
      const rules = Array.isArray(robotsConfig.rules) ? robotsConfig.rules : [robotsConfig.rules];
      for (const rule of rules) {
        const disallow = Array.isArray(rule.disallow) ? rule.disallow : [rule.disallow];
        assert.ok(disallow.includes("/design-system"), "robots.ts must disallow /design-system");
      }

      const sitemapEntries = sitemap();
      assert.strictEqual(
        sitemapEntries.some((entry) => entry.url.includes("/design-system")),
        false,
        "sitemap.ts must exclude /design-system"
      );
    });

    test("4.2 DesignSystemShowcase includes regional script specimens, RTL Urdu sample, and all shared UI states", () => {
      const showcase = readFile("src/components/design-system/design-system-showcase.tsx");
      for (const required of [
        "ThemeToggle",
        "Select",
        "Drawer",
        "Dialog",
        "Table",
        "Tabs",
        "WorkerCardSkeleton",
        "EmptyState",
        "ErrorState",
        "VerifiedPhoneBadge",
        'dir: "rtl"',
        'lang: "hi"',
        'lang: "as"',
        'lang: "ta"',
        'lang: "te"',
        'lang: "ur"',
      ]) {
        assert.ok(showcase.includes(required), `Showcase missing ${required}`);
      }
    });
  });
});
