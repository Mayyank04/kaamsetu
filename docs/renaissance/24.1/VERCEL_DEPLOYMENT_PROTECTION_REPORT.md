# KAAMSETU 2.0 — Phase 24.1 Vercel Deployment Protection Report

**Phase:** Phase 24.1
**Vercel Project:** `maya-0a99/kaamsetu` (`prj_s1mMgSNhAqRXHnKQCHHovwMQwb8V`, region `bom1` Mumbai, Hobby Plan)
**Production Domains:** `https://www.kaamsetu.cv`, `https://kaamsetu-neon.vercel.app`, `https://kaamsetu.cv`
**Live Deployment Audited:** `dpl_2NKHmgntHW4LDcqRk2QX64FCPhrw` (`commit 7e1217d`, Merge PR #49)
**Preview Deployment Audited:** `dpl_8Lzvpx84LggRJLDSEhzKAEAmMwzB` (`https://kaamsetu-fn4vt5n4s-maya-0a99.vercel.app`, branch `hotfix/24-1-release-gate-remediation`, `commit 55a75de`)
**Enforcement Status:** `BLOCKED` (Live infrastructure changes require explicit owner approval; Hobby tier lacks Vercel Deployment Checks)

---

## 1. Root Cause: Why Vercel Deployed Production Despite 4 Failed GitHub Actions Checks

1. **Unprotected `main` Branch:** `gh api repos/Mayyank04/kaamsetu/branches/main/protection` returned `HTTP 404: Branch not protected` (`rulesets: []`, `environments: 0`). Pull Request #49 merged `7e1217d` into `main` while 4 of 6 GitHub Actions checks were failing.
2. **Automatic Vercel Production Builds on `main`:** Vercel's GitHub integration automatically triggered a production build (`dpl_2NKHmgntHW4LDcqRk2QX64FCPhrw`) on push to `main` and aliased `https://www.kaamsetu.cv` and `https://kaamsetu-neon.vercel.app` because `npm run build` succeeded independently of GitHub Actions QA gates.
3. **Live Readiness Proof (`2026-12-30T10:53:21Z`):** Querying `https://kaamsetu-neon.vercel.app/api/ready` on `7e1217d` confirmed `HTTP 503 NOT_READY` (`checks.runtimeEnv: degraded (4 violations)`, `checks.database: degraded (unreachable)`, `smsTwilio: false`, `indiaDltConfigured: false`) — demonstrating that Vercel "Ready" status proves compilation only, never production readiness.
4. **Preview Protection Active:** Vercel Preview deployments (e.g., `kaamsetu-fn4vt5n4s-maya-0a99.vercel.app`) enforce Vercel Authentication (`HTTP 302` to unauthenticated visitors) and report `profile: demo`, `runtimeEnv: ok`, `database: unconfigured` (`HTTP 503 NOT_READY`) via authenticated `vercel curl`.

---

## 2. Fail-Closed Release Promotion Architecture (Required Owner Actions)

Per Phase 24.1 governance, live Vercel and GitHub settings were **NOT** modified without explicit owner approval. To enforce fail-closed promotion:

1. **Primary Gate (Free on Public GitHub Repo — Immediate):** Enable GitHub Branch Protection on `main` requiring status check `KAAMSETU Release Gate` + PR review + up-to-date branch before merge (see `./BRANCH_PROTECTION_REPORT.md`). This blocks unverified commits from ever entering `main` and triggering Vercel Production auto-deploys.
2. **Secondary Gate (Vercel Production Promotion Control):**
   - **Option A (Vercel Hobby/Pro Compatible):** In Vercel Dashboard → Project Settings → Git → **Ignored Build Step** / disable auto-production deployments (`"git": { "deploymentEnabled": { "main": false } }` when ready), and promote production exclusively via a manual-approval GitHub Actions `production` environment workflow (`vercel deploy --prod`) after `KAAMSETU Release Gate` passes.
   - **Option B (Vercel Pro Plan):** Upgrade `maya-0a99/kaamsetu` to Vercel Pro and enable **Deployment Checks** + **Standard Protection** + manual production promotion.
3. **Pre-Promotion Environment Remediation (`BLK-P0-01`–`03`):** Provision reachable Mumbai (`ap-south-1`) Staging & Production Supabase instances, remove `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` from Production, separate Preview vs Production secrets/DB URLs, configure Twilio + India TRAI DLT, and confirm `https://www.kaamsetu.cv/api/ready` returns `HTTP 200 READY`.
