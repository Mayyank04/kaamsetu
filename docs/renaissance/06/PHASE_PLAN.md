# KAAMSETU 2.0 — PHASE 06 IMPLEMENTATION & ACCEPTANCE PLAN
## Application Security Hardening

- **Branch:** `upgrade/06-application-security`
- **Base Commit SHA:** `b9b5128ac98b3a86b93904fed00ccd6f5847f120` (`upgrade/05-authorization-isolation`)
- **Governance Standard:** KAAMSETU 2.0 Project Renaissance Permanent Protocol. Report confirmed vulnerabilities separately from unverified/residual risks; never claim absolute security or zero vulnerabilities.

---

## 1. Confirmed Security Vulnerabilities & Gaps Identified

| ID | Severity | Area | Confirmed Finding | Planned Remediation |
|---|---|---|---|---|
| **SEC-P06-01** | P1 | SQL / PostgREST Injection | `src/lib/supabase/db/profiles.ts:283,304,376` interpolates raw user `search` and `skill` into PostgREST `.or(\`headline.ilike.${q},...\`)`, allowing comma/parenthesis filter syntax manipulation. | Add `sanitizePostgrestFilterValue()` in `src/lib/security/sanitize.ts` and apply to all `.or()` and `.ilike()` user filters. |
| **SEC-P06-02** | P1 | CSP & Security Headers | `next.config.ts` permits `script-src 'self' 'unsafe-inline'` in production and lacks `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy`. | Implement per-request cryptographic nonce CSP (`'nonce-...' 'strict-dynamic'`) via `src/lib/security/csp.ts` and `src/middleware.ts`, remove `'unsafe-inline'` from production `script-src` in `next.config.ts`, and add `COOP: same-origin` & `CORP: same-origin`. |
| **SEC-P06-03** | P1 | XSS & JSON-LD Serialization | `src/app/layout.tsx`, `src/app/find-professionals/layout.tsx`, and `src/app/how-it-works/layout.tsx` serialize JSON-LD with raw `JSON.stringify()` inside `dangerouslySetInnerHTML`, leaving `<`, `>`, `&`, `\u2028`, `\u2029` unescaped (`</script>` breakout risk). | Add `serializeSafeJsonLd()` in `src/lib/security/sanitize.ts` and apply across all 3 JSON-LD script blocks. |
| **SEC-P06-04** | P0 | CSRF & CORS | `src/middleware.ts` excludes `/api/*` completely; cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` mutations have zero `Origin`/`Referer`/`Sec-Fetch-Site` CSRF validation and no strict CORS preflight allowlist. | Implement `src/lib/security/csrf.ts` enforcing Same-Origin / allowlisted-Origin + `Sec-Fetch-Site` checks on `/api/*` mutations (with narrow exemptions only for HMAC/Ed25519 signed webhooks) and strict non-wildcard CORS in `src/middleware.ts`. |
| **SEC-P06-05** | P0 | Cryptographic Secrets & Key Rotation | Hardcoded fallback signing secrets in production across `src/lib/integrations/digilocker.ts` (OAuth state HMAC, non-constant-time `!==`, zero timestamp expiry), `src/lib/interop/identity-interop-v2.ts`, and `src/lib/interop/identity-interop-v2-2.ts`. `payment-service.ts` lacked previous-secret webhook rotation and returned mock webhook success when Supabase was unconfigured in production. | Fail closed in production when secrets are absent/weak (`assertCryptographicKeyQuality`), add timing-safe comparison & 10-min state TTL in DigiLocker, add previous-secret rotation in `payment-service.ts` & `digilocker.ts`, and fail closed on unconfigured DB in production billing functions. |
| **SEC-P06-06** | P1 | SSRF & External Integration Hardening | `digilocker.ts` fetches env-configurable `DIGILOCKER_TOKEN_URL` without host allowlist or timeout; `tts-provider.ts` interpolates `region` into `https://${region}.tts.speech.microsoft.com` and injects unescaped quotes in SSML; outbound fetches lack centralized SSRF validation. | Create `src/lib/security/ssrf.ts` (`assertAllowedExternalUrl`) blocking non-HTTPS, private/loopback/metadata IPs, and non-allowlisted hosts; enforce across DigiLocker, Translation, Azure/Google TTS, and Supabase health probe; harden Azure SSML escaping and region regex. |
| **SEC-P06-07** | P1 | Rate Limiting & Input Bounds | `/api/translate`, `/api/translate/detect`, `/api/voice/tts`, `/api/ai/extract-skill`, `/api/worker/onboarding/extract`, and `/api/bookings` lack distributed rate limits; several routes accept unbounded request bodies or unvalidated parameters. | Add `validatePublicUtilityRateLimit()` and `validateBookingCreationRateLimit()` in `src/lib/security/rate-limiter.ts`; enforce bounded body parsing (`parseJsonBody` with `maxBytes`) + distributed rate limits across these endpoints. |
| **SEC-P06-08** | P1 | Path Traversal & Header Injection | `Content-Disposition` headers in `/api/v2/identity/export` and `/api/institution/cohorts/[id]/export` interpolate dynamic IDs directly without filename sanitization. | Add `sanitizeDownloadFilename()` in `src/lib/security/sanitize.ts` and sanitize all export filenames. |
| **SEC-P06-09** | P1 | PII Logging & Internal Error Disclosure | Raw `console.error(..., err)` calls on OTP/interop/translate routes risk leaking tokens/PII; 28 API route files return raw `error.message` / `err.message` on HTTP 500, risking Postgres/schema leakage. | Expand `src/lib/security/privacy-logger.ts` (`redactSensitiveString`, broader secret/PII keys), replace raw `console.error` dumps on sensitive routes, and route API error responses through redacted error handling (`handleApiError` / safe generic 500 messages). |
| **SEC-P06-10** | P1 | Supply-Chain Dependencies | `npm audit` reports 10 vulnerabilities: 1 critical (`cross-spawn`), 2 high (`postcss` via `next`, `zod`), 7 moderate (`minimatch`/`@typescript-eslint/*`, `next`). | Apply non-breaking `npm audit fix` (resolving critical `cross-spawn` and moderate `minimatch`/`@typescript-eslint/*` without risky semver-major breakage) and document semver-major advisories (`next` 16, `zod` 4) with runtime mitigations and upgrade plan. |

---

## 2. Acceptance Criteria

1. Nonce-based CSP removes `'unsafe-inline'` from production `script-src`; `COOP` and `CORP` headers are active; `productionBrowserSourceMaps: false` and `poweredByHeader: false` verified.
2. Cookie-authenticated cross-site API mutations are blocked (`403 CSRF_ORIGIN_MISMATCH`) while same-origin requests and signed external webhooks continue to work.
3. PostgREST filter injection payloads, XSS `</script>` JSON-LD breakouts, SSRF internal/metadata IPs, path traversal filenames, hardcoded production secrets, and unredacted PII logs are neutralized and covered by automated regression tests.
4. `test/phase-06-application-security.test.ts` passes and is wired into `npm run test:core`.
5. `npm run typecheck`, `npm run lint`, `npm run check:boundaries`, `npm run check:migrations:live`, `npm run test:core`, and `npm run build` all pass with 0 regressions.
6. Complete deliverables authored under `docs/renaissance/06/`:
   - `PHASE_PLAN.md`
   - `SECURITY_AUDIT_REPORT.md` (separating Confirmed Vulnerabilities from Unverified/Residual Risks)
   - `THREAT_MODEL.md`
   - `INCIDENT_RESPONSE_RUNBOOK.md`
   - `PHASE_REPORT.md`
