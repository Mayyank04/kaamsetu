# KAAMSETU 2.0 — Database Backup, Restoration, Recovery & Rollback Runbook

**Phase:** Phase 03 — Database Recovery, Migration Reconciliation & RLS  
**Governance Rule:** Never reset, truncate, or drop production data without explicit owner authorization.

---

## 1. Backup Strategy & Retention

### 1.1 Automated Supabase Backups (Live Production)
- **Daily Automated Backups:** Enabled on Supabase Pro/Team project (`supabase.com/dashboard -> Database -> Backups`).
- **Point-in-Time Recovery (PITR):** Required before opening production beyond `CLASS_B_CONTROLLED_ROLLOUT` (provides per-second WAL replay recovery).
- **Pre-Migration Logical Snapshot (Mandatory Before Every Release):**
  ```bash
  export TIMESTAMP=$(date -u +"%Y%m%dT%H%M%SZ")
  mkdir -p backups

  # 1. Full schema-only snapshot (versioned, zero PII)
  pg_dump "$DATABASE_URL" --schema-only --no-owner --no-privileges \
    --schema=public --schema=storage \
    -f "backups/kaamsetu_schema_${TIMESTAMP}.sql"

  # 2. Encrypted full logical backup (NEVER commit to Git)
  pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges \
    --schema=public \
    -f "backups/kaamsetu_data_${TIMESTAMP}.dump"
  ```

### 1.2 Backup Verification Drill (Monthly & Pre-Release)
Restore the latest dump into a **disposable local or staging database** (never production) and run `npm run check:migrations:live`:
```bash
createdb kaamsetu_restore_drill
pg_restore --no-owner --no-privileges -d kaamsetu_restore_drill backups/kaamsetu_data_${TIMESTAMP}.dump
psql -d kaamsetu_restore_drill -c "SELECT count(*) FROM public.profiles; SELECT count(*) FROM public.bookings WHERE platform_commission_amount <> 0.00;"
dropdb kaamsetu_restore_drill
```
Expected invariant: `platform_commission_amount <> 0.00` count MUST equal `0`.

---

## 2. Live Supabase Restoration Checklist (Closing External Blocker `DEF-P0-06`)

As verified on 2026-12-27, the previously configured host `anwppwjlismjyovbyfmb.supabase.co` returns `NXDOMAIN` (HTTP 503 `DATABASE_CONNECTION_ERROR` on `/api/auth/health`). Follow these non-destructive steps to restore connectivity:

1. **Check Supabase Project Status (Do NOT create a blank replacement if paused!):**
   - Sign into the Supabase Dashboard under the KAAMSETU organization.
   - If project `anwppwjlismjyovbyfmb` is **Paused**, click **Restore project** so all existing auth/profile records are preserved.
   - If the project was permanently deleted or archived, provision **separate** Supabase projects for **Demo** (`KAAMSETU_DEPLOYMENT_ENV=demo`) and **Production** (`KAAMSETU_DEPLOYMENT_ENV=production`) to enforce Section 6 environment isolation.
2. **Pre-Flight Check for Legacy Phone Duplicates Before Applying Migration 49:**
   ```sql
   -- Read-only audit: inspect any pre-existing duplicate normalized phones before applying Migration 49
   SELECT public.normalize_phone_to_e164(phone) AS norm_phone, count(*) AS acct_count, array_agg(id) AS profile_ids
   FROM public.profiles
   WHERE phone IS NOT NULL
   GROUP BY 1
   HAVING count(*) > 1;
   ```
   - Migration 49 backfills `phone_e164` **only where unambiguous** and never deletes or merges existing accounts. If duplicates exist, resolve them through owner review before setting `phone_e164` on conflicting legacy rows.
3. **Apply Reconciled Migrations Safely:**
   ```bash
   # Verify locally first on disposable Postgres
   npm run check:migrations:live

   # Link target Supabase project and push pending migrations (non-destructive)
   npx supabase link --project-ref <PROJECT_REF>
   npx supabase db push --dry-run
   npx supabase db push
   ```
4. **Update Vercel Environment Variables (Isolated per Environment):**
   - **Production:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `KAAMSETU_DEPLOYMENT_ENV=production`, `PHONE_OTP_MODE=sms`, `AUTH_VERIFICATION_MODE=sms`, `RATE_LIMIT_HMAC_SECRET` (64+ hex chars), `CREDENTIAL_SIGNING_KEY` (64+ hex chars), plus verified Twilio + TRAI DLT credentials. Ensure `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` is **UNSET/false**.
   - **Preview / Demo:** Separate Demo Supabase project credentials + `KAAMSETU_DEPLOYMENT_ENV=demo`, `PHONE_OTP_MODE=sandbox`, `AUTH_VERIFICATION_MODE=sandbox`.
5. **Post-Restore Verification:**
   - Call `GET https://www.kaamsetu.cv/api/auth/health` -> verify `database.connected === true`, all required RPCs (`verify_and_consume_otp`, `consume_verification_proof`, `check_and_increment_rate_limit`, `get_rate_limit_status`, `clear_rate_limit`) report `ok`, and `0` RLS violations.

---

## 3. Phase 03 Rollback Plan

Phase 03 changes are strictly additive, defensive, and backward-compatible. No columns, tables, or user rows are dropped.

### 3.1 Code Rollback
If an application regression is observed after deploying `upgrade/03-database-integrity`:
```bash
git revert <PHASE_03_COMMIT_SHA>
```
Reverting code restores previous `otp-service.ts`, `profiles.ts`, `opportunities/route.ts`, and `database.types.ts` without breaking compatibility with Migration 49 (every added DB object is backward-compatible).

### 3.2 Surgical Database Rollback (Only if Specifically Required)
Migration 49 does NOT drop or mutate user data, so rolling back specific constraints or triggers is reversible without restoring a full dump:
```sql
-- Reversible ONLY if an emergency rollback of specific Phase 03 guards is authorized:
-- 1. Drop proof replay RPC (keeps table intact)
DROP FUNCTION IF EXISTS public.consume_verification_proof(TEXT, TEXT, TIMESTAMPTZ);

-- 2. Drop continuous phone normalization trigger (keeps backfilled phone_e164 intact)
DROP TRIGGER IF EXISTS trg_normalize_profile_identity ON public.profiles;

-- 3. Drop booking numeric checks if legacy invalid rows block an emergency import
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS chk_bookings_positive_estimated_cost;
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS chk_bookings_non_negative_final_cost;
-- NOTE: NEVER drop chk_bookings_zero_commission — zero commission (0.00) is a permanent constitutional invariant.
-- NOTE: NEVER restore profiles SELECT USING (true) — doing so immediately leaks user phone numbers & emails publicly.
```
