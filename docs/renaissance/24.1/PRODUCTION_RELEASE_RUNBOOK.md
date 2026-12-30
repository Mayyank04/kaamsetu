# KAAMSETU 2.0 — Phase 24.1 Production Release Runbook

**Phase:** Phase 24.1
**Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban, Assam & Shillong Urban, Meghalaya)
**Permanent Financial Invariant:** `platform_commission_amount = 0.00` on artisan earnings

---

## Mandatory Fail-Closed Production Promotion Sequence

Do **NOT** promote production traffic until every step below is completed in order:

1. **Merge Phase 24.1 PR #50 (`hotfix/24-1-release-gate-remediation` → `main`):**
   - Confirm all 6 GitHub Actions jobs (`Static Analysis`, `Unit/Security/Coverage`, `Disposable PostgreSQL`, `Build & Budgets`, `Playwright`, and `KAAMSETU Release Gate`) show `success` on PR #50.
   - Require explicit owner review & approval before merging.
2. **Enable GitHub Branch Protection on `main` (Immediate — Zero Cost):**
   - Apply the exact `gh api --method PUT repos/Mayyank04/kaamsetu/branches/main/protection` command documented in `./BRANCH_PROTECTION_REPORT.md` requiring `KAAMSETU Release Gate` + 5 upstream checks + PR review + `enforce_admins: true`.
3. **Close External P0 Production Blockers (Owner Infrastructure Actions):**
   - **`BLK-P0-01`:** Provision separate Mumbai (`ap-south-1`) Staging and Production Supabase projects (Pro tier with PITR on Production), apply all 60 migrations from `supabase/migrations/`, and verify `138/138` RLS tables + zero-commission constraints.
   - **`BLK-P0-02`:** Delete `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` from Vercel `Production`, split shared `Preview, Production` variables (`DATABASE_URL`, `AUTH_VERIFICATION_MODE`, `ED25519_ISSUER_PRIVATE_KEY_PEM`, `ED25519_ISSUER_PUBLIC_KEY_PEM`), set `KAAMSETU_DEPLOYMENT_ENV=production`, `PHONE_OTP_MODE=sms`, `AUTH_VERIFICATION_MODE=sms`, and rotate Production cryptographic keys.
   - **`BLK-P0-03`:** Provision Twilio production SMS + India TRAI DLT (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_DLT_ENTITY_ID`, `TWILIO_DLT_TEMPLATE_ID`) and `OPS_ALERT_WEBHOOK_URL`.
4. **Configure Controlled Production Promotion on Vercel:**
   - Gate production deployment via protected `main` + Vercel Pro Deployment Checks or manual-approval GitHub Actions `production` environment workflow (`./VERCEL_DEPLOYMENT_PROTECTION_REPORT.md`).
5. **Post-Deploy Non-Destructive Smoke Verification:**
   ```bash
   npm run ops:verify-release -- --url=https://www.kaamsetu.cv --expected-sha=<deployed-sha> --profile=production
   ```
   - Must return **`GO`** with `HTTP 200 READY` on `/api/ready`, `HTTP 200` on `/api/auth/health` (`mode: sms`, `smsProviderConfigured: true`), exact commit SHA match, `commission: 0.00`, and Guwahati=`true` / Shillong=`true` / Delhi=`false` on `/api/geo/validate`.
   - Confirm 1 real-handset SMS OTP test in Guwahati/Shillong and clean test-account erasure via `/account/privacy`.
6. **Rollback Trigger:** If any smoke check fails or `5xx` error rate exceeds `1%`, execute `./ROLLBACK_PLAN.md` immediately (< 5 min Vercel rollback RTO).
