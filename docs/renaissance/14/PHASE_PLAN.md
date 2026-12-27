# KAAMSETU 2.0 — Phase 14 Implementation Plan
## Institution Dashboard & Trusted Credential Verification

- **Branch:** `upgrade/14-institutional-verification`
- **Base Commit:** `fc3a6b8c6f4576e5e4478fcb223a70280c6a97bc` (Approved Phase 13)
- **Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban)
- **Constitutional Invariant:** `platform_commission_amount = 0.00`; worker skill identities remain self-sovereign and free; simulated/sandbox evidence is strictly separated from real institutional certification.

---

## 1. Confirmed Defects Identified in Forensic Audit

| ID | Severity | Area | Confirmed Defect |
|---|---|---|---|
| `DEF-14-01` | P0 | PostgreSQL RLS (`migrations 12 & 14`) | `institutional_credentials` and `institution_authorized_signatories` RLS policies checked only `p.role = 'institution'` without scoping to `institution_id`, enabling cross-institution reads/writes at DB layer. No `institution_members` table or verification anti-spoofing trigger existed. |
| `DEF-14-02` | P0 | `governance/attestations/route.ts`, `institution/credentials/route.ts` | Client-supplied `verifierIdentity`, `revokedBy`, and `authorizedIssuerName` were accepted without deriving actor identity strictly from authenticated sessions; DB write `{ error }` results in `governance/attestations` were unchecked before returning success. |
| `DEF-14-03` | P0 | Assessment, Evidence & Dual-Approval | Missing persisted worker skill assessment workflow, restricted evidence vault, separation-of-duties multi-party approval (`primary_reviewer_id <> secondary_approver_id`) for sensitive/NSQF ≥ 5 attestations, and conflict protection (`409`). |
| `DEF-14-04` | P1 | `institutions.ts`, `institution/metrics/route.ts`, `institution-dashboard-view.tsx` | Hardcoded global fake metrics (`44` trainees, `32` credentials), hardcoded fallback demo cohorts/trainees (`Rameshwar Sharma`, `Jaipur`), and a read-only Light-only UI with hardcoded Assam expansion badges and zero operational workflows. |
| `DEF-14-05` | P1 | Credential Verification & Disclosure | Missing `expires_at` enforcement, worker disclosure consent control (`worker_disclosure_enabled`), real-vs-simulated separation (`is_simulated`, `evidence_origin`), and immutable verification history audit trail. |

---

## 2. Authorized Verifier Role Permission Matrix

| Capability | `owner` | `lead_verifier` | `assessor` | `auditor` |
|---|---|---|---|---|
| Read institution, cohorts, assessments, credentials, analytics, audit log | Yes | Yes | Yes | Yes |
| Update institution profile (non-privileged fields only) | Yes | No (`403`) | No (`403`) | No (`403`) |
| Add / update / revoke verifier members & authorized signatories | Yes | No (`403`) | No (`403`) | No (`403`) |
| Create cohorts & enroll consented trainees | Yes | Yes | Yes | No (`403`) |
| Create skill assessments & submit restricted evidence artifacts | Yes | Yes | Yes | No (`403`) |
| Perform primary skill assessment review (`primary_approved` / `rejected`) | Yes | Yes | Yes | No (`403`) |
| Perform secondary multi-party approval (`approved`, distinct actor required) | Yes | Yes | No (`403`) | No (`403`) |
| Issue, suspend, or revoke cryptographic institutional credentials | Yes | Yes | No (`403`) | No (`403`) |

---

## 3. Verification & Acceptance Plan

1. **Database & RLS (`npm run check:migrations:live`):** `55/55` migrations on empty & legacy DBs, `100%` RLS enabled, `0` unsafe `SECURITY DEFINER` grants, `15/15` live PostgreSQL behavioral tests (`T1`–`T15`, verifying cross-institution isolation, dual-approval DB constraint, anti-spoofing trigger, and revoked-member lockout).
2. **Automated Regression (`test:core` + `test:crypto`):** Full `test/phase-14-institutional-verification.test.ts` testing unauthorized verifiers, conflicting/self-approvals (`409`), revoked/expired/tampered credentials, cross-institution isolation (`Inst A` vs `Inst B`), worker consent & disclosure controls, real vs simulated evidence separation, and session-derived actor identity, with zero regression on Phases 02–13, 37, 50–54.
3. **Real Headless Chrome E2E & Visual Audit:** Multi-account browser journey across Institution A Owner, Institution A Assessor (secondary verifier workflow), Institution B Owner (isolation), and Worker 1 (consent & disclosure toggle + public `/verify/[id]`), across `360px`, `768px`, and `1440px` Light & Dark viewports with zero console/page errors and zero overflow.
