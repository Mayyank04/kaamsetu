# KAAMSETU 2.0 — Phase 24.1 Branch Protection Report

**Phase:** Phase 24.1
**Repository:** `Mayyank04/kaamsetu` (`visibility: public`, `default_branch: main`)
**Current Protection Status:** `BLOCKED` (Not yet configured on GitHub; live repository settings intentionally not mutated without explicit owner approval)

---

## 1. Current Verified State (via `gh api`, `2026-12-30`)

- `GET /repos/Mayyank04/kaamsetu/branches/main/protection` → **`HTTP 404: Branch not protected`**
- `GET /repos/Mayyank04/kaamsetu/rulesets` → **`[]` (0 rulesets)**
- `GET /repos/Mayyank04/kaamsetu/environments` → **`total_count: 0` (0 protected environments)**
- `delete_branch_on_merge`: `false`

Because `Mayyank04/kaamsetu` is a **public** repository, GitHub Branch Protection and Rulesets are available at **zero additional subscription cost**.

---

## 2. Exact Owner-Authorized Command to Enforce Fail-Closed Branch Protection on `main`

Once you explicitly approve applying live GitHub protection on `main`, execute:

```bash
gh api --method PUT repos/Mayyank04/kaamsetu/branches/main/protection \
  -H "Accept: application/vnd.github+json" \
  --input - <<'EOF'
{
  "required_status_checks": {
    "strict": true,
    "contexts": [
      "KAAMSETU Release Gate",
      "Static Analysis, Secrets & Dependency Audit",
      "Unit, Security Contracts & Coverage Thresholds",
      "Disposable PostgreSQL RLS, Concurrency & Migrations",
      "Production Build & Per-Route JS Budgets",
      "Playwright Smoke, E2E, WCAG 2.2 AA & Visual Regression"
    ]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "dismiss_stale_reviews": true,
    "require_code_owner_reviews": false,
    "required_approving_review_count": 1
  },
  "restrictions": null,
  "required_linear_history": false,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF
```

### Verification Command After Application
```bash
gh api repos/Mayyank04/kaamsetu/branches/main/protection --jq '{enforce_admins: .enforce_admins.enabled, checks: .required_status_checks.contexts, strict: .required_status_checks.strict, force_push: .allow_force_pushes.enabled}'
```
