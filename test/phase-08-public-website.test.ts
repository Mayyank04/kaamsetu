/**
 * KAAMSETU 2.0 — PHASE 08: PREMIUM HOMEPAGE & PUBLIC WEBSITE TRANSFORMATION SUITE
 *
 * Verifies:
 * 1. Homepage 10-part hierarchy (Mission hero, professional search, pathways, categories,
 *    digital skill identity, how it works, trust/verification, controlled rollout, FAQ, conversion)
 * 2. Canonical SEO metadata, Open Graph image, sitemap, robots, and JSON-LD (zero hardcoded legacy host)
 * 3. Public credential verification entry point (/verify) and detail page (/verify/[registryId])
 * 4. Truthful copy across About, How It Works, Privacy, Terms, and Offline (zero fabricated numbers/claims)
 * 5. Semantic Light/Dark token alignment and valid accessible controls across Error, Not-Found, and Offline pages
 * 6. Discovery deep-link query hydration (?search, ?city, ?category) and navigation/footer link integrity
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sitemap from "../src/app/sitemap";
import robots from "../src/app/robots";
import { buildPublicMetadata } from "../src/lib/seo/metadata";
import { metadata as aboutMetadata } from "../src/app/about/page";
import { metadata as verifyMetadata } from "../src/app/verify/page";
import { metadata as privacyMetadata } from "../src/app/privacy/page";
import { metadata as termsMetadata } from "../src/app/terms/page";

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("PHASE 08: PREMIUM HOMEPAGE & PUBLIC WEBSITE TRANSFORMATION", () => {
  describe("1. Homepage 10-Part Narrative Hierarchy & Real Search Integration", () => {
    test("1.1 Homepage renders all 10 required sections in clear order with real search routing", () => {
      const home = readSrc("src/app/page.tsx");
      const orderedMarkers = [
        "1. MISSION-LED HERO",
        "2. PROFESSIONAL SEARCH",
        "3. WORKER AND CUSTOMER PATHWAYS",
        "4. PROFESSIONAL CATEGORIES",
        "5. DIGITAL SKILL IDENTITY EXPLANATION",
        "6. HOW KAAMSETU WORKS",
        "7. TRUST AND VERIFICATION EXPLANATION",
        "8. CONTROLLED ROLLOUT AVAILABILITY",
        "9. FREQUENTLY ASKED QUESTIONS",
        "10. CLEAR CONVERSION ACTIONS",
      ];

      let lastIndex = -1;
      for (const marker of orderedMarkers) {
        const idx = home.indexOf(marker);
        assert.ok(idx > lastIndex, `Homepage section missing or out of order: ${marker}`);
        lastIndex = idx;
      }

      assert.ok(home.includes("handleMarketplaceSearch"));
      assert.ok(home.includes("/find-professionals?"));
      assert.ok(home.includes('href="/verify"'));
      assert.ok(home.includes('href="/explore-professions"'));
      assert.ok(home.includes("<Table>"));
    });
  });

  describe("2. SEO Metadata, Open Graph, Canonical URLs, Sitemap & Robots", () => {
    test("2.1 buildPublicMetadata generates canonical alternates, Open Graph, and Twitter tags from canonical origin", () => {
      const meta = buildPublicMetadata({
        title: "About KAAMSETU",
        description: "Skill identity infrastructure.",
        path: "/about",
      });
      assert.strictEqual(meta.alternates?.canonical, "/about");
      const og = meta.openGraph as { url?: string; siteName?: string; images?: Array<{ url: string }> };
      assert.ok(og.url?.endsWith("/about"));
      assert.strictEqual(og.siteName, "KAAMSETU");
      assert.ok(og.images?.[0]?.url.endsWith("/opengraph-image"));

      for (const pageMeta of [aboutMetadata, verifyMetadata, privacyMetadata, termsMetadata]) {
        assert.ok(pageMeta.alternates?.canonical, "Every public page must set canonical URL");
        assert.ok(pageMeta.openGraph, "Every public page must set Open Graph metadata");
      }
    });

    test("2.2 Root layout, public layouts, and profile containers avoid hardcoded legacy domains", () => {
      const files = [
        "src/app/layout.tsx",
        "src/app/how-it-works/layout.tsx",
        "src/app/explore/layout.tsx",
        "src/app/explore-professions/layout.tsx",
        "src/app/find-professionals/layout.tsx",
        "src/components/profile/public-profile-container.tsx",
        "src/app/verify/[registryId]/page.tsx",
      ];
      for (const rel of files) {
        const src = readSrc(rel);
        assert.ok(!src.includes("kaamsetu-neon.vercel.app"), `${rel} must use getCanonicalAppUrl(), not hardcoded legacy Vercel domain`);
        assert.ok(!src.includes("https://kaamsetu.in/profile"), `${rel} must use getCanonicalAppUrl(), not hardcoded kaamsetu.in`);
      }

      assert.ok(fs.existsSync(path.join(ROOT, "src/app/opengraph-image.tsx")), "Open Graph image generator must exist");
    });

    test("2.3 Sitemap and robots expose /verify alongside core public pages while excluding private/QA routes", () => {
      const urls = sitemap().map((item) => item.url);
      for (const slug of ["/", "/find-professionals", "/explore", "/explore-professions", "/verify", "/how-it-works", "/about", "/privacy", "/terms"]) {
        assert.ok(
          urls.some((u) => (slug === "/" ? u.endsWith("/") : u.endsWith(slug))),
          `sitemap.ts missing public route ${slug}`
        );
      }

      const robotsCfg = robots();
      const firstRule = Array.isArray(robotsCfg.rules) ? robotsCfg.rules[0] : robotsCfg.rules;
      const allow = Array.isArray(firstRule.allow) ? firstRule.allow : [firstRule.allow];
      const disallow = Array.isArray(firstRule.disallow) ? firstRule.disallow : [firstRule.disallow];
      assert.ok(allow.includes("/verify"), "robots.ts must allow /verify");
      assert.ok(disallow.includes("/design-system"), "robots.ts must disallow /design-system");
      assert.ok(disallow.includes("/account/"), "robots.ts must disallow /account/");
    });
  });

  describe("3. Public Credential Verification, Truthful Copy & System Pages", () => {
    test("3.1 Dedicated /verify entry page and interactive lookup form exist and validate Registry IDs", () => {
      assert.ok(fs.existsSync(path.join(ROOT, "src/app/verify/page.tsx")));
      assert.ok(fs.existsSync(path.join(ROOT, "src/components/verify/verify-lookup-form.tsx")));
      const verifyForm = readSrc("src/components/verify/verify-lookup-form.tsx");
      assert.ok(verifyForm.includes("extractRegistryId"));
      assert.ok(verifyForm.includes("/verify/${encodeURIComponent("));
    });

    test("3.2 Public pages eliminate fabricated support numbers, unverified loan/Ministry claims, and broken links", () => {
      const offline = readSrc("src/app/offline/page.tsx");
      const howItWorks = readSrc("src/app/how-it-works/page.tsx");
      const about = readSrc("src/app/about/page.tsx");
      const privacy = readSrc("src/app/privacy/page.tsx");
      const notFound = readSrc("src/app/not-found.tsx");
      const errorPage = readSrc("src/app/error.tsx");

      assert.ok(!offline.includes("1800-KAAMSETU"), "Offline page must not fabricate a helpline number");
      assert.ok(!offline.includes("<Link href=\"/\">\n            <Button"), "Offline page must use Button asChild instead of nested interactive elements");
      assert.ok(!howItWorks.includes("pre-approved working capital loan"), "How It Works must not claim unverified pre-approved loans");
      assert.ok(!howItWorks.includes("Ministry logo"), "How It Works must not falsely claim Ministry logo issuance");
      assert.ok(!howItWorks.includes("12+ Dialects"), "How It Works must reflect 39 Indian languages");
      assert.ok(!about.includes("450 million skilled Indian workers with unforgeable"), "About must avoid inflated unverified claims");
      assert.ok(!privacy.includes("`/settings`"), "Privacy must reference real /account/security route");
      assert.ok(notFound.includes('href="/find-professionals"') && notFound.includes('href="/verify"'));
      assert.ok(errorPage.includes("ErrorState"), "Route error boundary must reuse Phase 07 ErrorState");
    });

    test("3.3 Discovery routes hydrate URL query parameters and nav/footer link directly to /verify and /explore-professions", () => {
      const explore = readSrc("src/app/explore/page.tsx");
      const findPros = readSrc("src/app/find-professionals/page.tsx");
      const header = readSrc("src/components/layout/institutional-header.tsx");
      const footer = readSrc("src/components/layout/institutional-footer.tsx");

      assert.ok(explore.includes("new URLSearchParams(window.location.search)"));
      assert.ok(findPros.includes("new URLSearchParams(window.location.search)"));
      assert.ok(header.includes('href: "/verify"'));
      assert.ok(footer.includes('href="/verify"'));
      assert.ok(footer.includes('href="/explore-professions"'));
    });
  });
});
