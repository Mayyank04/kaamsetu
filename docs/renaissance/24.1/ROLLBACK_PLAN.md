# KAAMSETU 2.0 — Phase 24.1 Rollback Plan

**Phase:** Phase 24.1 (`hotfix/24-1-release-gate-remediation`)
**Scope of Changes:** Zero SQL schema changes (`0` migrations added); only CI workflow, PostgreSQL binary discovery scripts, awaited timer cleanup in `ai-guardrails.ts`/`resilient-fetch.ts`, additive unit tests, platform-scoped Playwright baselines, and documentation under `docs/renaissance/24.1/`.

---

## 1. Git Revert Procedure (If PR #50 Is Merged and Regression Occurs)

All commits on `hotfix/24-1-release-gate-remediation` are cleanly isolated and non-destructive:
1. Revert the merge commit on `main` via a new rollback PR (never force-push `main`):
   ```bash
   git switch -c revert/phase-24-1-release-gate origin/main
   git revert -m 1 <merge-commit-sha>
   git push -u origin revert/phase-24-1-release-gate
   gh pr create --base main --head revert/phase-24-1-release-gate --title "revert: rollback Phase 24.1 release gate changes"
   ```
2. If reverting a single atomic change while keeping CI fixes intact, revert only the target commit SHA (e.g., `git revert 928d86c` for timer changes, `git revert e49d83a d10c22a` for Playwright visual templates).

## 2. Vercel Application Rollback (Target RTO: < 5 Minutes)

1. List immutable production deployments:
   ```bash
   vercel ls --yes
   ```
2. Promote the last known healthy deployment via Vercel Dashboard (**Deployments → Instant Rollback**) or CLI:
   ```bash
   vercel rollback <previous-healthy-deployment-url>
   ```
3. Verify restored health and zero-commission invariant:
   ```bash
   npm run ops:verify-release -- --url=https://www.kaamsetu.cv --expected-sha=<restored-sha> --profile=production
   ```

## 3. Database Rollback & Backup Recovery

- **Schema Impact of Phase 24.1:** `NONE` (`0` migrations added or modified).
- **Backup/Restore Verification:** Re-verified locally in Phase 24.1 via `npm run ops:backup-drill` (`pg_dump -Fc` `803.8 KiB` in `264ms`, SHA-256 `54b3dae3655e33cd...` → clean `pg_restore` in `442ms`, `138/138` RLS ON, `exactParity: true`).
- **Cloud Production Recovery:** Once the Production Supabase instance (`BLK-P0-01`) is provisioned on Pro tier with PITR enabled, execute PITR restoration inside Supabase Dashboard and verify `138/138` RLS tables and `chk_bookings_zero_commission` before re-enabling traffic.
