# KAAMSETU 2.0 — APPLICATION THREAT MODEL (PHASE 06)

- **System:** KAAMSETU (`Mayyank04/kaamsetu`, Next.js 15 App Router, React 19, TypeScript, Supabase/PostgreSQL)
- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban; nationwide non-dispatch skill profiles; permanent `platform_commission_amount = 0.00` on artisan wages)
- **Methodology:** STRIDE + Trust-Boundary & Multi-Tenant Analysis

---

## 1. System Assets & Trust Boundaries

### Critical Assets
1. **Worker Sovereign Identities & Credentials:** `public.profiles`, `worker_profiles`, `worker_skills`, `portfolio`, `institutional_credentials`, `worker_identity_access_grants`, Ed25519/HMAC signing keys.
2. **Authentication & Session Material:** `otp_challenges`, `verification_proofs`, `user_sessions`, `user_mfa_factors` (AES-256-GCM encrypted TOTP secrets), `user_mfa_recovery_codes`, `kaamsetu_session` HttpOnly HMAC cookies, Supabase Auth JWTs.
3. **Financial & Zero-Commission Integrity:** `bookings`, `payment_records`, `worker_payout_confirmations`, `subscription_orders`, `financial_gst_ledger`, `payment_webhook_events`.
4. **Multi-Tenant Organization Data:** `contractor_organizations`, `contractor_workforce`, `contractor_projects`, `institutions`, `institutional_cohorts`, `cohort_participants`, `vendors`.
5. **DPDP Protected PII:** Phone numbers (E.164), optional email addresses, masked Aadhaar/DigiLocker assertions, grievance/whistleblower reports, worker consent audit events.

### Trust Boundaries
- **TB-1 (Public Internet -> Edge Middleware):** Untrusted browsers, bots, and external webhooks entering `src/middleware.ts`. Enforces nonce CSP, COOP/CORP, CORS origin allowlist, and CSRF origin/Sec-Fetch-Site defense.
- **TB-2 (Edge Middleware -> Next.js Route Handlers & Server Components):** Authenticated/unauthenticated requests executing in Node runtime. Every route handler independently enforces `requireAuthenticatedUser` / role / `requireOwned*` guards and bounded Zod input validation.
- **TB-3 (Application Server -> Supabase PostgreSQL & Storage):** Authenticated SSR client subject to 261 RLS + 8 Storage policies across 124 tables; privileged `createAdminClient()` restricted strictly to server-only modules with compensating authorization checks.
- **TB-4 (Application Server -> External Providers):** Outbound HTTPS calls to Twilio, Gemini, Bhashini, Google Cloud Translate/TTS, Azure Speech/Translator, DigiLocker (NeGD), Razorpay, and ONDC. Guarded by `src/lib/security/ssrf.ts` allowlists and bounded timeouts.

---

## 2. STRIDE Threat Matrix

| Category | Concrete Threat Scenario | Affected Surface | Controls Implemented (Phases 03–06) | Residual Risk & Monitoring |
|---|---|---|---|---|
| **Spoofing** | Attacker forges SMS OTP, replays a verification proof across phones/intents, or steals a session cookie via fixation. | `/api/auth/otp/*`, `/api/auth/register`, `/api/auth/login`, `/api/auth/password/reset` | Server-side atomic OTP consumption (`verify_and_consume_otp`), single-use HMAC proofs bound to `(phone, intent, role)`, session rotation on login, HttpOnly/SameSite cookies, TOTP MFA + recovery codes, fail-closed prod sandbox prohibition. | Live carrier SMS (Twilio/TRAI DLT) and live remote Supabase remain external blockers; production fails closed until configured. |
| **Spoofing (External)** | Attacker forges Razorpay payment webhook or ONDC Beckn request to activate free subscriptions or inject transactions. | `/api/contractor/billing/webhook`, `/api/ecosystem/ondc` | Constant-time HMAC-SHA256 + 300s timestamp replay guard + DB `event_id` idempotency (Razorpay); Ed25519 signature verification against `ONDC_TRUSTED_PUBLIC_KEYS` + replay idempotency + production fail-closed (ONDC). | Live ONDC network registry key ceremony (`BLOCKER-02`) pending external onboarding. |
| **Tampering** | Attacker manipulates PostgREST `.or()` filters, injects `</script>` into JSON-LD, triggers cross-site CSRF mutations, skips booking states, or injects non-zero commission. | `profiles.ts`, JSON-LD layouts, all `/api/*` mutators, `bookings`, `reviews` | `sanitizePostgrestFilterValue()`, `serializeSafeJsonLd()`, middleware CSRF Origin/Referer/Sec-Fetch-Site validation, nonce CSP without production `'unsafe-inline'` scripts, canonical booking state machine + PostgreSQL triggers enforcing `platform_commission_amount = 0.00` and anti-self-booking. | Style attributes still permit `style-src 'unsafe-inline'` due to Tailwind/Framer Motion runtime transforms; monitored as accepted trade-off. |
| **Repudiation** | Institution disputes credential issuance/revocation or contractor disputes payout/consent modifications. | `institutional_credentials`, `worker_consent_audit_events`, `worker_payout_confirmations`, `institution_audit_logs` | Authenticated server-derived `actorId` (never client-supplied), immutable consent audit rows, finalized payout immutability (`409`), canonical hash + cryptographic signatures. | Centralized external SIEM/log aggregation is not yet connected (Phase 07/observability scope). |
| **Information Disclosure** | Cross-tenant IDOR dumps another institution's trainees, rival contractor's crew, another worker's payouts/appeals, raw SQL errors, or PII in logs. | All 132 API routes, `privacy-logger.ts`, `next.config.ts` | Authoritative `public.profiles.role` (zero `user_metadata` trust), strict `requireOwned*` guards, 124/124 tables RLS ON, redacted `logger` masking phones/emails/JWTs/OTPs/cookies, 45+ raw HTTP 500 `error.message` leaks removed, `productionBrowserSourceMaps: false`, `poweredByHeader: false`. | `sendOtp` distinguishes `ACCOUNT_NOT_FOUND`/`ACCOUNT_ALREADY_EXISTS` for worker UX & anti-toll-fraud; mitigated by 3-tier rate limiting (phone cooldown, phone/hr, IP/hr). |
| **Denial of Service** | Attacker floods OTP SMS (toll fraud), Gemini AI extraction, Translation/TTS APIs, booking creation, or sends oversized JSON payloads triggering Zod memory exhaustion. | `/api/auth/otp/send`, `/api/translate*`, `/api/voice/tts`, `/api/ai/extract-skill`, `/api/worker/onboarding/extract`, `/api/bookings` | Distributed PostgreSQL-backed HMAC rate limiters (`check_and_increment_rate_limit`) with fail-closed production semantics, bounded JSON body sizes (`16 KB`–`32 KB`), text length caps (`5,000` chars), `AbortSignal.timeout()` on all outbound fetches. | `zod@3.x` semver-major advisory (`GHSA-mrhx-c7xc-m3w5`) mitigated by strict payload byte caps; upgrade to `zod@4` scheduled as a separate planned migration. |
| **Elevation of Privilege** | Worker modifies `user_metadata` to gain `vendor`/`admin`, registers with `role: "admin"`, or bypasses MFA on admin routes. | `profiles`, `server.ts`, `login/route.ts`, `register/route.ts`, `middleware.ts` | PostgreSQL `prevent_profile_privilege_escalation()` trigger, zero `user_metadata` role trust, public registration blocked from `admin`, mandatory MFA enforcement in `requireAdmin()`, portal boundary enforcement in middleware & server pages. | Requires operational discipline when provisioning `admin` rows directly in SQL/Supabase Dashboard (must enable MFA immediately). |
| **SSRF / Path Traversal** | Crafted environment/region values redirect server-side `fetch()` to `169.254.169.254` or internal services; crafted IDs inject headers or traverse directories on downloads/uploads. | `digilocker.ts`, `tts-provider.ts`, `translation/provider.ts`, `auth/health`, export & upload routes | `assertAllowedExternalUrl()` blocking private/loopback/metadata/numeric IPs and non-allowlisted hosts; strict Azure region regex + XML SSML escaping; `sanitizeDownloadFilename()`; magic-byte + 5MB + folder-prefix upload checks. | DNS rebinding against external allowlisted domains relies on upstream provider DNS integrity; keep allowlists strictly pinned to official vendor domains. |

---

## 3. Security Posture Statement

This threat model reflects verified controls implemented in the repository through Phase 06. **No system can claim absolute security or zero vulnerabilities.** Security requires continuous dependency maintenance, external penetration testing against live staging infrastructure once Supabase/SMS/ONDC credentials are provisioned, and strict operational execution of the Incident Response Runbook.
