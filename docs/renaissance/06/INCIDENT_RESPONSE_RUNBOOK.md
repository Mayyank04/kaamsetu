# KAAMSETU 2.0 — SECURITY INCIDENT RESPONSE RUNBOOK (PHASE 06)

- **Scope:** Production & Staging Incident Response, Credential Rotation, Session/Account Containment, and Breach Notification
- **Compliance Context:** Indian Digital Personal Data Protection (DPDP) Act 2023 & CERT-In 6-hour cybersecurity incident reporting obligations where applicable

---

## 1. Severity Classification & Response SLAs

| Severity | Definition | Target Initial Containment | Escalation |
|---|---|---|---|
| **SEV-1 (Critical)** | Active authentication bypass, `SUPABASE_SERVICE_ROLE_KEY` or signing key leak, cross-tenant data exfiltration, active SMS toll-fraud storm, or production outage. | **< 15 minutes** | Incident Commander + Security Owner + Infrastructure Lead immediately. |
| **SEV-2 (High)** | Single-tenant IDOR, confirmed CSRF/XSS exploit without confirmed mass exfiltration, payment webhook signature mismatch anomaly, or repeated brute-force lockout spikes. | **< 1 hour** | Security Owner + Engineering Lead. |
| **SEV-3 (Medium)** | Newly disclosed high/critical dependency CVE with runtime mitigation, misconfigured header on non-sensitive route, or rate-limit tuning issue. | **< 24 hours** | Engineering Lead during next patch window. |
| **SEV-4 (Low)** | Scanner noise, blocked probe attempts, or non-exploitable hardening suggestions. | **Next sprint** | Tracked in remediation ledger. |

---

## 2. Standard 6-Phase Incident Lifecycle

1. **Detect & Triage:** Correlate alerts (`[AUTH_FAIL_CLOSED]`, `CSRF_ORIGIN_MISMATCH`, `SSRF_BLOCKED`, `RateLimiter` fatal logs, HTTP 5xx/429 spikes, webhook signature failures). Assign an Incident Commander and open an incident log with UTC timestamps.
2. **Preserve Evidence:** Export structured application logs, Vercel request IDs (`x-request-id`), PostgreSQL audit rows (`institution_audit_logs`, `worker_consent_audit_events`, `payment_webhook_events`, `external_ecosystem_transactions`, `user_sessions`), and the deployed commit SHA **before** mutating state.
3. **Contain:** Execute the specific playbook in Section 3 below (revoke compromised sessions, rotate compromised secrets, disable affected integration flags, or suspend compromised accounts).
4. **Eradicate:** Identify root cause in source code or configuration, ship minimal targeted patch with a regression test, and verify via `npm run typecheck && npm run test:core && npm run build`.
5. **Recover:** Deploy verified fix, verify `/api/health` and `/api/auth/health`, confirm normal authentication and booking flows, and monitor error/429/403 rates for 24–72 hours.
6. **Post-Incident Review:** Publish a blameless postmortem within 72 hours updating `THREAT_MODEL.md` and automated regression suites.

---

## 3. Specific Containment & Zero-Downtime Key Rotation Playbooks

### Playbook A — Suspected `SUPABASE_SERVICE_ROLE_KEY` Compromise (SEV-1)
1. Rotate the Service Role Key immediately inside the Supabase Dashboard -> Project Settings -> API.
2. Update `SUPABASE_SERVICE_ROLE_KEY` in Vercel Production & Preview Environment Variables and trigger immediate redeployment.
3. Audit recent database changes across `public.profiles` (check for unexpected `role = 'admin'` promotions), `institutional_credentials`, `worker_payout_confirmations`, and `subscription_orders`.
4. Run global session invalidation for all admin accounts via `SELECT public.revoke_user_sessions(id, NULL, 'security_incident_key_rotation') FROM public.profiles WHERE role = 'admin';`.

### Playbook B — Compromised Session / HMAC / MFA / Webhook / DigiLocker Secrets (SEV-1)
KAAMSETU supports dual-key rotation windows for critical symmetric secrets:

| Secret Variable | Rotation Secondary Variable | Rotation Steps |
|---|---|---|
| `RATE_LIMIT_HMAC_SECRET` / `JWT_SECRET` | `RATE_LIMIT_HMAC_SECRET_PREVIOUS` | 1. Generate new 256-bit secret: `openssl rand -base64 32`.<br>2. Move current value to `RATE_LIMIT_HMAC_SECRET_PREVIOUS` (omit previous if immediate forced logout of all sessions is required!).<br>3. Set new value in `RATE_LIMIT_HMAC_SECRET` and redeploy.<br>4. Remove `*_PREVIOUS` after max session TTL (7 days for standard users, 12h for admins). |
| `PAYMENT_GATEWAY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | `PAYMENT_GATEWAY_SECRET_PREVIOUS` / `RAZORPAY_WEBHOOK_SECRET_PREVIOUS` | 1. Copy current secret to `PAYMENT_GATEWAY_SECRET_PREVIOUS`.<br>2. Rotate secret in Razorpay Dashboard and set new `PAYMENT_GATEWAY_SECRET`.<br>3. Redeploy and verify webhook `200 ok`; remove `*_PREVIOUS` after 24 hours. |
| `DIGILOCKER_STATE_SECRET` | `DIGILOCKER_STATE_SECRET_PREVIOUS` | 1. Copy current value to `DIGILOCKER_STATE_SECRET_PREVIOUS`.<br>2. Set new 256-bit `DIGILOCKER_STATE_SECRET`.<br>3. Remove `*_PREVIOUS` after 15 minutes (state TTL is 10 minutes). |
| `CREDENTIAL_SIGNING_KEY` | Versioned keys (`CREDENTIAL_SIGNING_KEY_V2`, Ed25519 key registry) | 1. Register new key version (`v2`) and make it active for issuance.<br>2. If compromised, revoke the compromised key version via `revokeEd25519Key()` and re-issue affected institutional credentials. |
| `MFA_ENCRYPTION_KEY` | Re-encrypt `user_mfa_factors` before removing old key | 1. If compromised, force MFA re-enrollment for all privileged accounts and revoke all active admin sessions immediately. |

### Playbook C — Compromised User or Admin Account (SEV-1 / SEV-2)
1. Immediately suspend the account via `POST /api/auth/account/status` (as admin) or SQL:
   ```sql
   UPDATE public.profiles SET account_status = 'suspended' WHERE id = '<target-uuid>';
   SELECT public.revoke_user_sessions('<target-uuid>', NULL, 'incident_account_suspension');
   ```
2. Verify both `src/lib/auth/server.ts` and `src/lib/supabase/middleware.ts` immediately reject subsequent requests (`account_status !== 'active'`).
3. Audit `worker_identity_access_grants`, `institutional_credentials`, and `bookings` modified during the suspected compromise window; revoke unauthorized grants/credentials.

### Playbook D — SMS OTP Toll-Fraud or AI/Translation Quota Flood (SEV-2)
1. Confirm `auth_rate_limits` RPCs (`check_and_increment_rate_limit`) are active and healthy via `/api/auth/health`.
2. Inspect top offending hashed IPs/prefixes in `auth_rate_limits` and block abusive source ASNs/IPs at Vercel WAF / Cloudflare edge.
3. If Twilio toll-fraud persists across rotating IPs, restrict Twilio Geo-Permissions to India (`+91`) and temporarily pause `TWILIO_ACCOUNT_SID` / rotate `TWILIO_AUTH_TOKEN` so production fails closed (`503`) rather than incurring runaway SMS spend.

### Playbook E — Suspected Forged Payment Webhook or ONDC Gateway Abuse (SEV-2)
1. Confirm `/api/contractor/billing/webhook` rejects invalid signatures (`400`) and stale timestamps (`> 300s`).
2. Confirm `/api/ecosystem/ondc` has valid `ONDC_TRUSTED_PUBLIC_KEYS` and `ONDC_ALLOW_SANDBOX_SIGNATURE` is **unset** in production.
3. Reconcile `payment_webhook_events` against `subscription_orders` and Razorpay settlement statements; downgrade any unauthorized tier elevation cleanly without affecting workers' individual skill profiles.

---

## 4. Communication & Regulatory Checklist

- **Never disclose secrets, raw tokens, or unmasked PII** in incident tickets, commit messages, or user notifications.
- **DPDP Act 2023 / CERT-In:** If unauthorized access to personal data (phone numbers, emails, worker profiles, grievances) is confirmed, escalate immediately to legal/data-protection leadership for statutory breach notification within required timelines.
- **User Transparency:** Notify affected workers and partners in plain, respectful language (never marketing jargon), explaining what happened, what actions were taken, and whether they need to reset passwords or re-enroll MFA.
