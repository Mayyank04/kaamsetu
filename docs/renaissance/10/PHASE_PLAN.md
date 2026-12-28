# KAAMSETU 2.0 — PROJECT RENAISSANCE
## Phase 10 Implementation & Acceptance Plan — Worker Dashboard & Digital Skill Identity

**Branch:** `upgrade/10-worker-identity`  
**Base Commit SHA:** `a9f312335679e9910ad463bee13f1b9e4b0c00b4` (Phase 09 approved head)  
**Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban)  
**Permanent Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan wages.

---

## 1. Forensic Audit Findings to Remediate in Phase 10

| Defect ID | Severity | Area / Files | Confirmed Root Cause | Target Phase 10 Remediation |
|---|---|---|---|---|
| `DEF-10-01` | P0 | `src/lib/supabase/db/dashboard.ts`, `src/components/dashboard/analytics-overview.tsx`, `identity-widget.tsx`, `dashboard-header.tsx`, `src/components/profile/profile-hero.tsx`, `src/app/verify/[registryId]/page.tsx` | Newly onboarded local/demo workers inherit Rameshwar Sharma's sample `workRecords`, `reviews`, and fake analytics (`48` views, `46` scans, `12` inquiries, `88%` completion). Dashboard hardcodes `"WORKER IDENTITY METRICS (DEMO SIMULATION BASELINE)"`, `"+28% vs last week"`, `"VERIFIED TIER"`, `"Institution Verified"`, `"ACTIVE VERIFIED"`, and `"NSQF Level 3/4"` on self-declared profiles. | Derive every metric, completion milestone, booking count, earnings ledger, work record, review, and KAAMSCORE tier strictly from real worker data. Never represent self-declared skills or sandbox accounts as institution-verified, DigiLocker-verified, or NSQF-certified. |
| `DEF-10-02` | P0 | `src/lib/crypto/credential-signer.ts`, `src/app/verify/[registryId]/page.tsx`, `src/server/services/onboarding.service.ts` | Verification fails open (`verificationStatus = "active"`) when `credential_registry` row is absent; no public JSON verification endpoint (`GET /api/verify/[registryId]`); no worker credential inspection/key-rotation re-signing endpoint (`GET/POST /api/worker/credential`); Ed25519 keys are ephemeral random keys without env-backed rotation support; local/demo worker credentials are not cryptographically signed & persisted in `localDemoStore`. | Implement unified `CredentialService` (`src/server/services/credential.service.ts`), persistent multi-version Ed25519 + HMAC-SHA256 key rotation (`CREDENTIAL_SIGNING_KEY_V*`, `CREDENTIAL_ED25519_PRIVATE_KEY_V*`, `ACTIVE_SIGNING_KEY_VERSION`, `REVOKED_SIGNING_KEY_VERSIONS`), fail-closed verification across all states (`active`, `demo`, `tampered`, `expired`, `suspended`, `revoked`, `private`, `missing`), `GET /api/verify/[registryId]` (`Cache-Control: no-store`), and `GET/POST /api/worker/credential`. |
| `DEF-10-03` | P1 | `src/app/api/worker/profile/route.ts`, `skills/route.ts`, `portfolio/route.ts`, `portfolio/upload/route.ts`, `payouts/route.ts`, `src/lib/demo/local-demo-store.ts`, `src/lib/supabase/db/portfolio.ts` | Profile edits drop `occupation`, `service_radius_km`, and `avatar_url`; skill add/remove and portfolio add/delete do not persist across refresh in isolated local/demo mode; `portfolio/upload` fails with 503 under `next start` demo mode (`NODE_ENV=production` + `KAAMSETU_DEPLOYMENT_ENV=demo`) and lacks profile avatar upload support; `GET /api/worker/payouts` returns fabricated `₹1,850` mock payout when Supabase is unconfigured. | Persist `occupation`, `service_radius_km`, `avatar_url`, `skill_records`, `portfolio_items`, and signed `credentials` in both Supabase and isolated `localDemoStore`; enforce `verification_type = "self_declared"` unconditionally on worker-added skills; support magic-byte validated `portfolio` and `avatar` image uploads (`<= 5MB`, JPG/PNG/WEBP, ownership-enforced); derive payouts/earnings strictly from real completed bookings (`platform_commission_amount = 0.00`). |
| `DEF-10-04` | P1 | `src/lib/supabase/db/profiles.ts`, `src/server/services/marketplace.service.ts`, `src/components/profile/profile-hero.tsx`, `qr-dialog.tsx`, `identity-widget.tsx` | Public `/api/workers` includes `user_id`; legacy `https://kaamsetu.in` URLs remain hardcoded in `identity-widget.tsx`, `profile-hero.tsx`, and `qr-dialog.tsx`; `IdentityWidget` lacks a real scannable QR code and downloadable/shareable card export (SVG/PNG + Print). | Strip `user_id` and all private fields (`phone`, `email`, `password_hash`, `aadhaar_hash`, `mfa_*`) from public `/api/workers` and `/api/verify/[registryId]`; enforce unpublished invisibility across `/api/workers`, `/profile/[slug]`, `/worker/[slug]`, `/verify/[registryId]`, and `/api/verify/[registryId]`; add scannable QR (`qrcode`), downloadable Skill Card SVG/PNG, shareable canonical `/verify/[registryId]` link, and print card support. |
| `DEF-10-05` | P2 | `src/components/dashboard/*`, `src/components/profile/*` | Hardcoded light-only classes (`text-forest`, `text-charcoal`, `bg-forest/5`, `bg-ivory`) reduce Dark Mode contrast; hardcoded static notifications (`"Nationwide Discovery Enabled"`) contradict private profile status; Earnings tab hardcodes `₹0.00` instead of computing from real completed bookings; missing `<44px` touch targets on several dashboard controls. | Harmonize all worker dashboard and public profile surfaces with Phase 07 Light/Dark semantic tokens (`DESIGN.md` v3.0), wire real earnings & dynamic notifications from live worker data, add profile avatar upload & account security link (`/account/security`), preserve multilingual `useTranslation()` accessibility, and enforce `>= 44px` touch targets and zero `rounded-xl`/`2xl`/`3xl`. |

---

## 2. Cryptographic Credential Lifecycle & Key Rotation Architecture

1. **Algorithms & Key Resolution (`src/lib/crypto/credential-signer.ts`):**
   - Preserve 100% compatibility with all 16 existing scenarios in `test/credential-signature.test.ts` (RFC 8785 JCS + HMAC-SHA256 + Ed25519).
   - Add persistent env-backed Ed25519 private key support (`CREDENTIAL_ED25519_PRIVATE_KEY_V1`, `CREDENTIAL_ED25519_PRIVATE_KEY_V2`, etc.) and check `REVOKED_SIGNING_KEY_VERSIONS` across both HMAC-SHA256 and Ed25519 verification paths.
   - Add helper utilities `isSigningKeyVersionRevoked(version)` and `listConfiguredSigningKeyVersions()`.
2. **Unified Credential Service (`src/server/services/credential.service.ts`):**
   - `issueWorkerCredential(...)`: signs canonical RFC 8785 payload with `getActiveKeyVersion()` and persists into Supabase `credential_registry` and/or isolated `localDemoStore.credentials` (tagging `is_demo` honestly when in sandbox/demo mode or non-SMS phone verification).
   - `verifyPublicCredential(registryId)`:
     - Returns `status: "missing"` (HTTP 404) when no worker/credential exists.
     - Returns `status: "private"` (HTTP 403 / privacy guard, zero PII) when `is_published === false`.
     - Returns `status: "unverified"` (fail-closed!) if a worker exists without a signed `credential_registry` record.
     - Executes real cryptographic verification against stored payload + signature + `keyVersion` + `REVOKED_SIGNING_KEY_VERSIONS` + expiration + status (`active`, `demo`, `tampered`, `expired`, `suspended`, `revoked`).
   - `rotateWorkerCredential(user)`: re-signs an active (non-revoked, non-suspended) worker credential using the current `getActiveKeyVersion()` without changing `registryId`, preserving audit trail (`previousKeyVersion -> newKeyVersion`).
   - `transitionCredentialStatus(registryId, status, reason)`: supports `active` / `suspended` / `revoked` lifecycle updates cleanly for administrative/institutional controls and regression verification.

---

## 3. Acceptance & Verification Matrix

- **Automated Verification:**
  - `npm run typecheck` (zero errors)
  - `npm run check:boundaries` (zero boundary violations)
  - `npm run lint` (zero errors)
  - `npx tsx test/credential-signature.test.ts` (16/16 pass)
  - `npm run test:core` (all prior 211 tests + new `test/phase-10-worker-identity.test.ts` covering tampered, expired, suspended, revoked, missing, private, rotated-key, and demo credentials, unpublished worker invisibility, self-declared vs verified honesty, upload security, bookings/earnings math, and zero private PII exposure)
  - `npm run check:migrations:live` (PostgreSQL empty-DB + upgrade-DB verification)
  - `npm run build` (clean production build)
- **Real Browser E2E Verification (`next start` + headless Chrome CDP):**
  - Register & onboard worker -> verify `/dashboard` shows real `0` metrics, honest self-declared tier, zero fake Rameshwar data.
  - Edit profile (occupation, headline, daily rates, radius) & upload valid PNG profile photo -> reload -> verify persistence.
  - Add & delete self-declared skill -> verify `SELF-DECLARED` badge (never institution-verified) & reload persistence.
  - Upload valid PNG portfolio sample -> reload -> verify persistence.
  - Inspect Digital Skill Card -> verify scannable QR, downloadable skill card, credential lifecycle metadata (`keyVersion`, `issuedAt`, `expiresAt`), and re-sign action.
  - Toggle `Private` -> verify `/profile/[slug]` shows private mode, `/verify/[registryId]` shows privacy guard, `/api/workers` excludes worker.
  - Toggle `Public` -> verify `/profile/[slug]` & `/verify/[registryId]` display honest sandbox/self-declared status with zero phone/email leak.
  - Customer creates booking -> Worker accepts & completes booking -> Earnings tab displays real gross booking value & permanent `₹0.00` platform commission.
  - Visual screenshot audit at `360px` & `1440px` in Light & Dark modes confirming `0` console/CSP errors and `0` horizontal overflow.
