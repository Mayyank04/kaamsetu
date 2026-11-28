# KAAMSETU BASELINE REPOSITORY & INFRASTRUCTURE AUDIT

**Audit Date:** 2026-11-28  
**Audit Phase:** Phase 0 — Repository Safety & Baseline  
**Active Branch:** `phase-54-find-professionals-and-verified-identity`  
**Active Commit:** `b9c578a` (`feat(phase-54): verified worker phone identity, optional email and category-based professional discovery marketplace`)  
**Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban)  
**Permanent Economic Invariant:** `platform_commission_amount = 0.00`  

---

## 1. Repository Safety & Environment Configuration

### 1.1 Git Status & Remote Alignment
- **Working Tree:** Clean (`nothing to commit, working tree clean`).
- **Active Branch:** `phase-54-find-professionals-and-verified-identity` tracking `origin/phase-54-find-professionals-and-verified-identity`.
- **Remote URL:** `https://github.com/Mayyank04/kaamsetu.git` (authenticated push/fetch).
- **Latest Main Branch Commit:** `2f6b0d8` (`docs(ci): record verified green GitHub Actions CI run on main`).

### 1.2 Runtime & Engines Specification
- **Node.js Environment:** `v24.15.0` (Development system).
- **Engine Requirement (`package.json`):** `"engines": { "node": "22.x" }`.
- **NVM Pin (`.nvmrc`):** `22`.
- **Package Manager:** npm `11.12.1`.
- **Lockfile Integrity:** `package-lock.json` present and synchronized (`lockfileVersion: 3`, 315 KB).

### 1.3 Hosting & CI Architecture
- **Vercel Configuration (`vercel.json`):**
  - Framework: `nextjs`
  - Install Command: `npm ci`
  - Build Command: `npm run build`
  - Target Edge Region: `["bom1"]` (Mumbai, India)
  - Custom Headers: No-cache headers for `/sw.js` and `/api/(health|auth/health)`.
- **GitHub Actions Workflow (`.github/workflows/ci.yml`):**
  - Triggers on push (`main`, `phase-*`) and pull request (`main`).
  - Runner: `ubuntu-latest`.
  - Node version: `22 LTS`.
  - Steps: `npm ci` -> `npm run lint` -> `npm run build` (with synthetic build envs).

### 1.4 Secret Exposure & Configuration Integrity Check
- **Accidental Secrets Scan:** No unencrypted production credentials, service role keys, or live API tokens tracked in git history.
- **Environment Template Files:**
  - `.env.example` (4,676 bytes): Fully populated documentation template with zero hardcoded private keys.
  - `.env.local` (1,204 bytes): Gitignored, containing local development keys.
- **Conflicting Config Files:** Cleared legacy cache files (`.next`, `.DS_Store`, `kaamsetu-phase-35-1-certified.zip`).

---

## 2. Baseline Command Execution Results

### 2.1 TypeScript Compilation Check
- **Command:** `npx tsc --noEmit`
- **Exit Code:** `0`
- **Result:** **PASS — 0 type errors across entire codebase.**

### 2.2 ESLint Static Analysis
- **Command:** `npm run lint` (`next lint`)
- **Exit Code:** `0`
- **Result:** **PASS — No ESLint warnings or errors.**

### 2.3 Next.js Production Build
- **Command:** `npm run build` (`next build`)
- **Version:** Next.js `15.5.29`
- **Execution Time:** `7.4 seconds`
- **Exit Code:** `0`
- **Output:** 127 total routes successfully generated (10 static pages, 117 dynamic server routes/APIs).
- **Shared First Load JS:** 102 kB.

### 2.4 Supabase Backend Verification Suite
- **Command:** `npm run verify:db` (`tsx src/lib/supabase/db/verify-backend.ts`)
- **Exit Code:** `0`
- **Output:** **282 / 282 tests passed (0 failed).**
- **Verified Areas:** Migrations 1-31, booking triggers, payout immutable triggers, rate limiter tables, AI non-invention invariants, QR verification, and storage magic bytes.

### 2.5 Production Deployment Preflight Checker
- **Command:** `npm run check:deploy` (`tsx --env-file=.env.local src/bin/check-deployment.ts`)
- **Exit Code:** `1`
- **Detailed Findings:**
  - `[PASS]` `NEXT_PUBLIC_SUPABASE_URL`: Configured
  - `[PASS]` `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Configured
  - `[PASS]` `SUPABASE_SERVICE_ROLE_KEY`: Configured
  - `[PASS]` `RATE_LIMIT_HMAC_SECRET`: 48 bytes high entropy
  - `[PASS]` `CREDENTIAL_SIGNING_KEY`: 48 bytes high entropy
  - `[PASS]` `AUTH_VERIFICATION_MODE`: `sandbox`
  - `[OPTIONAL]` `Google Gemini AI`: Configured and responsive (HTTP 200)
  - `[NOT CONFIGURED]` `Twilio Live SMS OTP`: Unconfigured (External Blocker REM-002)
  - `[PASS]` `Supabase:Connectivity`: PostgREST HTTP 200 (2130ms)
  - `[FAIL]` `Supabase:Tables`: 5 tables missing in schema cache (`credential_registry`, `bookings`, `reviews`, `contractor_jobs`, `custom_localities`) due to unapplied newer migrations on remote Supabase instance (External Blocker REM-001).
  - `[FAIL]` `Supabase:WorkerColumns`: 10 columns missing in `worker_profiles` schema cache.

---

## 3. Canonical Production Deployment Inspection

Live probes executed against canonical production endpoint `https://kaamsetu-neon.vercel.app`:

```json
// Probe 1: GET https://kaamsetu-neon.vercel.app/api/health
{
  "status": "healthy",
  "platform": "KAAMSETU Sovereign Workforce Identity Platform",
  "version": "0.1.0",
  "commit": "f60ad6a454899aafd162a7f15180278a255b2dfb",
  "environment": "production",
  "hosting": {
    "provider": "vercel",
    "vercelEnv": "production",
    "region": "bom1",
    "deploymentId": "dpl_D3zKrEfFjMQwUxjwJbG3L3MvsGxn",
    "productionUrl": "https://kaamsetu-neon.vercel.app",
    "gitBranch": "main",
    "gitRepository": "Mayyank04/kaamsetu",
    "nodeVersion": "v22.23.5"
  },
  "governance": {
    "classification": "CLASS_B_CONTROLLED_ROLLOUT",
    "platformCommissionAmount": "0.00"
  },
  "services": {
    "supabase": { "configured": true, "url": "anwppwjlismjyovbyfmb.supabase.co" },
    "auth": { "verificationMode": "sandbox" },
    "gemini": { "configured": true, "model": "gemini-2.0-flash" }
  }
}
```

```json
// Probe 2: GET https://kaamsetu-neon.vercel.app/api/auth/health
{
  "status": "OPERATIONAL",
  "operational": true,
  "mode": "sandbox",
  "checks": [
    { "name": "supabase_url", "type": "config", "status": "OK" },
    { "name": "profiles", "type": "table", "status": "OK" },
    { "name": "worker_profiles", "type": "table", "status": "OK" },
    { "name": "occupations", "type": "table", "status": "OK" },
    { "name": "skills", "type": "table", "status": "OK" },
    { "name": "worker_skills", "type": "table", "status": "OK" },
    { "name": "auth_rate_limits", "type": "table", "status": "OK" },
    { "name": "get_rate_limit_status", "type": "rpc", "status": "OK" }
  ],
  "missingTables": [],
  "missingColumns": []
}
```

---

## 4. Baseline Audit Summary & Next Action

- **Codebase Health:** Clean, zero TypeScript errors, zero linter errors, production build compiles all 127 routes.
- **Database Status:** PostgREST is online. Baseline schema from initial phases is active; extended schemas require owner migration execution on remote Supabase instance.
- **Remediation Plan:** Advance to Phase 1 requirement reconciliation and verify Phase 2-4 authentication and registration guarantees.
