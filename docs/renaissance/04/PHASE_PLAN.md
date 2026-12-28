# KAAMSETU 2.0 — Phase 04 Implementation & Acceptance Plan

**Phase:** Phase 04 — Complete Authentication, OTP, MFA & Account Security  
**Branch:** `upgrade/04-authentication-security`  
**Base Commit SHA:** `e0ce8650ee3cd8c6f37b00bb0f2a720805b27fde` (approved Phase 03 commit)  
**Date:** 2026-12-27

---

## 1. Confirmed Defects Remediated in Phase 04

1. **`DEF-P0-01` (P0 — Privilege Escalation on Login & OTP Verify):**
   - `src/app/api/auth/login/route.ts` allowed client-supplied `role` to override the authoritative database/account role.
   - `src/lib/auth/otp-service.ts` and `src/schemas/auth.schema.ts` permitted `"admin"` in OTP registration role enums.
2. **`DEF-P0-05` Session Half (P0 — Missing Server Session Registry, Revocation & Suspension Enforcement):**
   - `kaamsetu_session` was stateless with no `sid`, no revocation on logout/password-reset/suspension/deletion, no cross-device sign-out, and no `account_status === "active"` check in `getAuthenticatedSession()`.
3. **Proof Context Binding & Concurrency (P0):**
   - `consumePhoneVerificationProof()` validated `phone` only, without enforcing `intent`/`purpose` (`registration` vs `password_reset` vs `reauth`) or bound `authorizedRole`.
4. **Missing MFA, Recovery Codes, Reauthentication, Password Reset & Verified Email Change (P1):**
   - No TOTP MFA or single-use recovery codes existed; `/auth/forgot-password` linked from `onboarding-wizard.tsx` returned 404; no verified email-change, reauthentication, session management, or suspension/deletion flows existed.
5. **Client OTP Logic Duplication & Accessibility (P2):**
   - Duplicated phone-OTP verification fetch/cooldown state machines between `/auth/register` and `onboarding-wizard.tsx`; missing `role="alert"` / `aria-live` announcements for error and rate-limit states.

---

## 2. Implementation Scope

1. **Migration #50 (`20261227000002_phase04_auth_sessions_mfa_and_account_security.sql`):**
   - `public.user_sessions`, `public.user_mfa_factors`, `public.user_mfa_recovery_codes`, `public.email_change_requests`, `profiles` lifecycle columns (`mfa_enabled`, `suspended_at`, `deleted_at`, `password_changed_at`), updated anti-escalation trigger, atomic `revoke_user_sessions` RPC, 100% RLS, and `SECURITY DEFINER` lockdown.
2. **Canonical Server Auth Modules (`src/server/auth/` + `src/server/services/auth.service.ts`):**
   - `cookie.ts` (HttpOnly/SameSite/Secure + device metadata), `session-store.ts` (tracked `sid` sessions, anti-fixation, device management, revocation), `mfa.ts` (zero-dependency RFC 6238 TOTP, AES-256-GCM secret encryption, salted-hashed recovery codes, MFA challenge & reauth tokens), hardened `otp-service.ts` (purpose/role-bound proofs, concurrency lock, no admin self-signup).
3. **API Routes (`src/app/api/auth/*`):**
   - Hardened `login`, `register`, `logout` (`allDevices`), `otp/send`, `otp/verify`, `me`, `health`.
   - New `mfa/enroll`, `mfa/enable`, `mfa/verify`, `mfa/disable`, `mfa/recovery-codes`, `reauthenticate`, `password/reset`, `password/change`, `email/change/request`, `email/change/confirm`, `sessions`, `sessions/[id]`, `account/status`.
4. **Consolidated UI (strictly `DESIGN.md` tokens):**
   - Shared `usePhoneVerification` hook used across `/signup` (`/auth/register`), `onboarding-wizard.tsx`, and `/auth/forgot-password`.
   - Updated `/login` (`/auth/login`) with MFA step-up, recovery-code fallback, forgot-password link, and accessible rate-limit alerts.
   - New `/auth/forgot-password` and `/account/security` pages + dashboard navigation links.

---

## 3. Acceptance Criteria

- All 50 SQL migrations pass cleanly on empty & upgrade live PostgreSQL 14.20 with 100% RLS (`124/124` tables) and 100% hardened `SECURITY DEFINER` functions (`16/16`).
- All 5 public personas (`worker`, `customer`, `contractor`, `institution`, `vendor`) + `admin` pass complete account lifecycle, privilege-escalation rejection, OTP replay/purpose-binding, concurrent duplicate registration, TOTP MFA + recovery codes, reauthentication, verified email change, password reset + global session invalidation, multi-device session revocation, open-redirect blocking, and suspension/deletion tests.
- Real browser verification across `360px`, `768px`, and `1440px` viewports on `/login`, `/signup`, `/auth/forgot-password`, and `/account/security` with keyboard navigation and zero console/overflow errors.
- Live carrier SMS (Twilio/TRAI DLT) and live SMTP email delivery truthfully reported as `BLOCKED` (credentials unconfigured in environment) — never claimed verified without real delivery.
