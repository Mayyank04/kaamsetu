import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getKaamScoreTier } from "@/lib/utils";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import { PROFESSIONS_DATA } from "@/lib/data/professions";

describe("UX & Landing Page Regression Coverage", () => {
  const root = process.cwd();
  const headerPath = path.join(root, "src/components/layout/institutional-header.tsx");
  const homePath = path.join(root, "src/app/page.tsx");
  const findProsPath = path.join(root, "src/app/find-professionals/page.tsx");

  const headerSource = fs.readFileSync(headerPath, "utf-8");
  const homeSource = fs.readFileSync(homePath, "utf-8");
  const findProsSource = fs.readFileSync(findProsPath, "utf-8");

  it("1. Header top announcement strip has no Sign In link and desktop nav omits Sign Up", () => {
    const topBarStart = headerSource.indexOf("bg-forest text-ivory text-xs");
    const mainNavStart = headerSource.indexOf("<nav aria-label=\"Primary Navigation\"");
    assert.ok(topBarStart !== -1 && mainNavStart !== -1, "Header sections must exist");

    const topBarSlice = headerSource.slice(topBarStart, mainNavStart);
    assert.equal(
      topBarSlice.includes('href="/login"'),
      false,
      "Top announcement strip must not contain a Sign In link"
    );

    const desktopActionsStart = headerSource.indexOf("Right Actions & User Menu");
    const mobileHamburgerStart = headerSource.indexOf("Mobile / Tablet Hamburger Button");
    assert.ok(
      desktopActionsStart !== -1 && mobileHamburgerStart !== -1,
      "Desktop actions block must exist"
    );
    const desktopActionsSlice = headerSource.slice(desktopActionsStart, mobileHamburgerStart);

    assert.equal(
      desktopActionsSlice.includes('href="/signup"'),
      false,
      "Desktop navigation bar must not contain an adjacent Sign Up button"
    );
    assert.ok(
      desktopActionsSlice.includes('href="/onboarding"'),
      "Desktop navigation bar must retain Create Profile (/onboarding)"
    );
    assert.ok(
      desktopActionsSlice.includes('href="/login"'),
      "Desktop navigation bar must retain Sign In (/login)"
    );
  });

  it("2. Landing page trades grid defaults to 12 cards and has Show All Trades toggle", () => {
    assert.ok(
      homeSource.includes("DEFAULT_VISIBLE_TRADES = 12"),
      "Landing page must cap initial visible trades at 12"
    );
    assert.ok(
      homeSource.includes("Show All Trades") && homeSource.includes("Show Fewer Trades"),
      "Landing page must provide Show All Trades / Show Fewer Trades toggle"
    );
    assert.ok(
      homeSource.includes("aria-expanded={showAllTrades}"),
      "Trades toggle button must expose aria-expanded state"
    );
  });

  it("3. Landing page Aadhaar privacy copy uses plain language without cryptographic hashes", () => {
    assert.ok(
      homeSource.includes(
        "KAAMSETU charges zero commission on worker wages and keeps your Aadhaar details private with secure digital verification."
      ),
      "Landing page must display plain-language Aadhaar privacy copy"
    );
    assert.equal(
      homeSource.includes("cryptographic hashes"),
      false,
      "Landing page must not reference cryptographic hashes in body copy"
    );
  });

  it("4. Trust tier uses 'Institution Verified' rather than 'Institutional Verified'", () => {
    assert.equal(
      getKaamScoreTier(750).tier,
      "Institution Verified",
      "getKaamScoreTier(750) must return 'Institution Verified'"
    );
    assert.equal(
      FEATURED_PROFESSIONALS.some((p) => (p.kaamScore.tier as string) === "Institutional Verified"),
      false,
      "FEATURED_PROFESSIONALS must not use 'Institutional Verified'"
    );
    assert.ok(
      FEATURED_PROFESSIONALS.some((p) => p.kaamScore.tier === "Institution Verified"),
      "FEATURED_PROFESSIONALS must include 'Institution Verified'"
    );
    assert.equal(
      findProsSource.includes("Institutional Verified"),
      false,
      "find-professionals page must not use 'Institutional Verified'"
    );
  });

  it("5. Professions taxonomy uses 'Residential Housekeeping & Deep Cleaning'", () => {
    const cleaningTrade = PROFESSIONS_DATA.find((p) => p.slug === "housekeeping-deep-cleaning");
    assert.ok(cleaningTrade, "housekeeping-deep-cleaning trade must exist");
    assert.equal(
      cleaningTrade.title,
      "Residential Housekeeping & Deep Cleaning",
      "Trade title must be 'Residential Housekeeping & Deep Cleaning'"
    );
  });
});
