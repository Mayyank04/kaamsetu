# KAAMSETU 2.0 — PHASE 19 IMPLEMENTATION & ACCEPTANCE PLAN
## Privacy Engineering, Accessibility & Compliance Readiness

- **Branch:** `upgrade/19-privacy-accessibility`
- **Base Commit:** `840e175f4573a367f8569ecc9cd8e84f92060efb` (Phase 18)
- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban). No expansion of geographic or live commercial financial scope.
- **Compliance Honesty Rule:** Technical readiness controls and an Indian data-protection review checklist (DPDP Act, 2023; IT Rules) are provided for qualified legal counsel. This phase does **not** constitute legal advice or legal certification.

---

## Confirmed Baseline Findings (Audit Evidence)

| ID | Severity | Finding | Target Remediation |
|---|---|---|---|
| `DEF-19-01` | P0 | `/profile/[slug]` passes raw `WorkerDashboardData` (including `bookings` with customer phone/address, `userId`, `pincode`, and private `analytics`) into a Client Component, serializing private records into public RSC HTML. | Enforce pure `sanitizePublicWorkerProfileData()` in `src/server/domain/privacy-rules.ts`, `src/lib/supabase/db/dashboard.ts`, and `src/app/profile/[slug]/page.tsx`. |
| `DEF-19-02` | P0 | No unified self-service consent withdrawal, all-persona data export, or reauth-gated erasure workflow. `GET /api/worker/identity/export` returns hardcoded mock worker data (`"Master Teak Wood Carpenter"`) when Supabase is unconfigured. | Add Migration 59 (`user_consents` RLS/immutability + `privacy_data_requests`), `src/server/services/privacy.service.ts`, `/api/privacy/{consents,export,deletion}`, `/account/privacy` UI, and repair `/api/worker/identity/export`. |
| `DEF-19-03` | P1 | Legacy UI components (`trust-badge.tsx`, `sovereign-card.tsx`, `credential-dialog.tsx`, `profile-hero.tsx`, `dashboard-header.tsx`, `professional-card.tsx`, `skills-manager.tsx`, `profile-skills.tsx`, `find-professionals/page.tsx`) display unsupported `"Aadhaar Verified"`, `"Aadhaar Linked"`, `"DigiLocker Linked"`, and `"National Skill Registry Linked"` badges/copy without live UIDAI/DigiLocker integrations. `/privacy` and `/terms` omit real processors, cookies, localStorage keys, and retention windows. | Remove unsupported government/Aadhaar/DigiLocker claims across UI components; align `/privacy` and `/terms` strictly to actual runtime behavior and third-party boundaries. |
| `DEF-19-04` | P1 | Cookie `kaamsetu_user_locale` omits `Secure` on HTTPS; optional browser history (`kaamsetu_recent_searches`, `kaamsetu_translation_history`) lacks a centralized clear control; geolocation privacy boundary is not explained inline before permission prompt. | Harden cookie flags on HTTPS; add one-click local browser data clearing in `/account/privacy`; add inline local-only geolocation disclosure on `/find-professionals`. |
| `DEF-19-05` | P1 | Duplicate nested `<main>` landmarks on `/translate`, `/account/security`, `/vendor/[slug]`, and `vendor-dashboard-view.tsx` (root layout already renders `<main id="main-content">`). Footer uses `<h4>` skipping `h2`/`h3`. | Replace nested `<main>` with `<div>`/`<section>` (preserving untouched user-formatted contractor/institution files and documenting them honestly); fix footer headings to `<h2>`. |
| `DEF-19-06` | P1 | 11 custom modals + mobile header drawer lack keyboard focus trapping, `Escape` closing, and focus restoration; `onboarding-wizard.tsx` auth modal and `translated-content.tsx` feedback modal lack `role="dialog"` / `aria-modal="true"`; `CredentialDialog` lacks `<DialogTitle>`. | Introduce shared `useModalFocusTrap` hook (`src/lib/a11y/use-modal-focus.ts`) and wire into all custom modals & mobile drawer; add missing dialog ARIA semantics & `<DialogTitle>`. |
| `DEF-19-07` | P2 | `/account/security` uses light-only Tailwind colors that fail dark-mode contrast, lacks explicit `<label>` tags on 4 inputs, and uses `< 44px` buttons; header `A`/`A+` lacks `aria-pressed`; progress bar lacks `role="progressbar"`; sticky header can obscure focused anchors. | Upgrade `/account/security` and `CredentialDialog` to semantic `DESIGN.md` v3.0 tokens, add explicit labels & `44px` touch targets, add `aria-pressed`/`role="progressbar"`, and add global `:focus-visible` + `scroll-margin-top` rules in `globals.css`. |

---

## Acceptance Criteria

1. Public `/profile/[slug]` HTML contains zero private booking records, customer phones, street addresses, `userId`, or exact `pincode`.
2. Any authenticated persona can inspect their data inventory, grant/withdraw consents (with immediate public unpublishing on `public_directory_listing` withdrawal), download a SHA-256 verified JSON data archive, clear local device storage, and execute reauth-gated self-service deletion with immediate session invalidation & PII scrubbing.
3. Zero unsupported UIDAI/Aadhaar/DigiLocker/government-verification claims remain in public UI.
4. Automated WCAG 2.2 AA + manual keyboard/focus/contrast/zoom/regional-script checks pass across Light & Dark themes at `360px`, `768px`, `1440px`, and `200%` text scaling.
5. `typecheck`, `check:boundaries`, `lint`, `test:core`, `test:crypto`, `check:migrations:live` (59/59 + `T1–T19`), and `npm run build` all pass cleanly.
