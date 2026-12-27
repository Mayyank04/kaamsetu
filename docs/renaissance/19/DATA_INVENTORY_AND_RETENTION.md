# KAAMSETU — PERSONAL DATA INVENTORY, RETENTION SCHEDULE & INDIAN DATA PROTECTION REVIEW CHECKLIST

- **Policy Version:** `2026.12-phase19`
- **Source of Truth in Code:** `src/server/domain/privacy-rules.ts`, `src/server/services/privacy.service.ts`, `src/app/privacy/page.tsx`, `src/app/account/privacy/page.tsx`
- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban, Assam & Shillong Urban, Meghalaya)

> **HONEST COMPLIANCE NOTICE (NOT LEGAL CERTIFICATION):** This document is an engineering privacy inventory and technical compliance readiness checklist prepared for review by qualified Indian legal counsel and an appointed Data Protection Officer (DPO). It does **not** constitute legal advice or legal certification under the Digital Personal Data Protection (DPDP) Act, 2023 or the Information Technology Act, 2000.

---

## 1. Personal Data Inventory by Feature

| Feature | Personal Data Elements | Operational Purpose | Persistence & Access Control | Third-Party Sharing | Public Visibility | Documented Retention |
|---|---|---|---|---|---|---|
| **Phone-First Auth & Security** | Full name, normalized E.164 phone, optional email (unverified unless confirmed), password hash, encrypted TOTP secret, hashed recovery codes, masked IP & device label | Account identity, 1-phone-1-account uniqueness, MFA, session revocation | PostgreSQL (`profiles`, `user_sessions`, `user_mfa_factors`, `otp_challenges`) with RLS + `HttpOnly` signed cookie | Configured live SMS provider (Twilio) strictly for OTP dispatch when active; zero ad sharing | **Never public** | Active account lifetime; OTPs expire in 10 min (purged ≤ 24h); revoked sessions retained 30 days |
| **Worker Skill Profile & Portfolio** | Display name, headline, bio, skills, languages, daily wage estimate, city, state, radius, portrait & portfolio images, Registry ID | Opt-in worker discovery, skill portfolio, QR verification | PostgreSQL (`worker_profiles`, `worker_skills`, `portfolio`) + Supabase Storage (`avatars`, `portfolio-images`) | None unless worker opts into public listing | **Only when published** (phone, email, `userId`, exact `pincode`, and `bookings` strictly stripped from `/profile/[slug]` HTML & `/api/workers`) | Active account lifetime; hidden immediately on consent withdrawal or scrubbed on account deletion |
| **Voice Onboarding & Translator** | Spoken transcript or typed text, source/target language, optional non-private device translation history | Structured skill draft for explicit worker confirmation; vernacular translation | In-memory server processing; optional `localStorage` (`kaamsetu_translation_history`) skipped in Private Mode | Google Gemini API strictly when configured and user submits text | **Never public** | Raw audio not permanently stored; server translation cache expires; device history clearable in 1 click |
| **Professional Discovery & Geolocation** | Search query, trade/city filters, optional browser GPS coordinates, optional recent searches | Matching customers to published tradespeople in pilot or All-India scope | URL query params + `localStorage` (`kaamsetu_recent_searches`); GPS checked purely in-browser | **None** (GPS coordinates never leave browser or hit external geocoders) | **Never public** | Transient in browser; clearable via `/account/privacy` |
| **Customer Bookings, Reviews & Disputes** | Job title, date/time slot, site city/PIN/address, estimated direct wage, participant phone (post-acceptance), completed-job reviews & disputes | Bilateral direct booking at permanent ₹0.00 worker commission | PostgreSQL (`bookings`, `reviews`, `booking_disputes`, `user_notifications`) with participant-only RLS | Strictly between customer and assigned worker (plus MFA-verified admin on dispute) | **Counterparty only after acceptance** (zero booking rows serialized on public profiles) | Operational records 3 years for dispute mediation; anonymized aggregates thereafter |
| **Contractor Orgs & Billing** | Org name, optional GSTIN, team roles, crew invitations, subscription tier, payment/refund references, GST tax invoices | Team workforce coordination, entitlement checks, GST compliance | PostgreSQL (`contractor_organizations`, `subscription_orders`, `financial_gst_ledger`, `financial_audit_events`) | Razorpay strictly when live commercial billing is explicitly enabled (`ENABLE_LIVE_PAYMENTS`) | **Never public** | **8 financial years** statutory GST & accounting retention (minimized/anonymized on account erasure) |
| **Training Institutions & Credentials** | Institution name, verifier memberships, trainee cohorts, assessment evidence metadata, cryptographic credential signatures | Auditable institutional verification with worker consent | PostgreSQL (`institutions`, `institutional_cohorts`, `credential_registry`, `worker_consent_audit_events`) | Public `/verify/[registryId]` exposes only validity status, Registry ID, trade, and issuer | **Only validity proof if published** | Credential lifecycle + 5 years revocation/anti-forgery integrity trail |
| **Local Vendor Storefronts & Enquiries** | Business name, category, operating hours, photos, catalog, optional opted-in public phone/address, customer enquiries | Neighborhood shop discovery with explicit contact privacy toggles | PostgreSQL (`vendors`, `vendor_enquiries`, `vendor_media_assets`) with owner-only RLS | None unless published | **Only published & explicitly opted-in contact fields** | Active lifetime; unpublished immediately on consent withdrawal or scrubbed on erasure |
| **Consent, Abuse & Governance Audit** | Immutable consent decisions (`user_consents`), privacy export/erasure requests (`privacy_data_requests`), SHA-256 chained admin logs (`admin_governance_audit_logs`), abuse reports | Demonstrating lawful consent, abuse handling, tamper-evident accountability | PostgreSQL append-only tables with mutation-blocking triggers and owner/admin RLS | None (except lawful regulatory/judicial order) | **Never public** | **5 years** append-only audit log (PII redacted/masked in admin exports) |

---

## 2. Cookies, Local Storage & Third-Party Analytics Audit

### Analytics & Trackers
- **Third-Party Advertising / Behavioral Trackers:** **0 installed, 0 network beacons.**
- **Web Vitals (`src/components/monitoring/web-vitals-reporter.tsx`):** Strictly client-side `PerformanceObserver` logging to `console.debug` in `NODE_ENV === "development"` only. Zero data leaves the browser.

### Cookies & Browser Storage
| Key / Cookie | Mechanism | Category | Security / Expiry | User Clearable |
|---|---|---|---|---|
| `kaamsetu_session` | Cookie | Strictly Necessary | `HttpOnly; SameSite=Lax; Path=/; Secure` (prod HTTPS); 7d max-age | Sign Out / Revoke All |
| `kaamsetu_user_locale` | Cookie | Functional Preference | `SameSite=Lax; Path=/; Secure` (on HTTPS); 1y max-age | Browser settings / locale switch |
| `kaamsetu_demo_persona` | Cookie (demo only) | Isolated Demo | Cleared on logout; disabled in strict live prod | Sign Out |
| `kaamsetu-theme` | `localStorage` | Functional Preference | Light / Dark / System theme string | Theme selector |
| `kaamsetu_user_locale` | `localStorage` | Functional Preference | Selected UI language code | Language selector |
| `kaamsetu_text_size` | `localStorage` | Accessibility Preference | `'normal' | 'large'` (`A` / `A+`) | Header A/A+ toggle |
| `kaamsetu_recent_searches` | `localStorage` | Optional History | Local trade search strings | 1-click clear in `/account/privacy` & `/explore` |
| `kaamsetu_translation_history` | `localStorage` | Optional History | Skipped when Private Mode is ON | 1-click clear in `/account/privacy` & `/translate` |
| `kaamsetu_*_draft*` | `localStorage` | Functional Draft | Never stores passwords/OTPs; cleared on submit | 1-click clear in `/account/privacy` |
| `kaamsetu_reg_draft_v1`, `kaamsetu_otp_flow_*` | `sessionStorage` | Strictly Necessary | Tab-scoped only; never stores passwords/OTPs | Closing tab |

---

## 3. Indian Data Protection Requirements Flagged for Qualified Legal Review

The following statutory areas apply to KAAMSETU in India and **must be reviewed and signed off by qualified legal counsel** prior to general commercial availability beyond the controlled pilot:

| Legal Area | Statutory Reference (India) | Current Technical Posture | Open Legal / Organizational Gaps (Honest Status) |
|---|---|---|---|
| **Notice & Granular Consent** | DPDP Act, 2023 §§ 5–6 | Explicit registration consent + interactive `/account/privacy` consent ledger (`user_consents` append-only) + instant withdrawal unpublishing. | Legal counsel must approve final plain-language English & Eighth Schedule vernacular privacy notices (Assamese, Hindi, Bengali, etc.). |
| **Right to Access, Correction & Erasure** | DPDP Act, 2023 §§ 11–12 | Self-service SHA-256 JSON export (`GET /api/privacy/export`), profile editing, and reauth-gated PII scrubbing & session revocation (`POST /api/privacy/deletion`). | Scheduled background purge job for 30-day orphaned storage blobs (`avatars`/`portfolio-images` of deleted accounts) requires production cron deployment. |
| **Grievance Redressal & DPO** | DPDP Act, 2023 § 13; IT Rules, 2021 | Technical grievance channels in dashboard + `privacy@kaamsetu.org` placeholder disclosure. | Organization must formally appoint a named **Grievance Officer / Data Protection Officer** with published physical India contact address and statutory response SLAs. |
| **Children's Data (Under 18)** | DPDP Act, 2023 § 9 | Terms & Privacy restrict accounts strictly to ages 18+. | Age-gating currently relies on user attestation at signup; verifiable parental consent / age verification flow requires legal determination if minors ever access vocational apprenticeships. |
| **Data Breach Notification** | DPDP Act, 2023 § 8(6); CERT-In Directions (2022) | 7-stage incident lifecycle in `/admin/dashboard` with notification tracking (`notification_dispatched_at`). | Legal/operations team must maintain live 6-hour CERT-In & Data Protection Board of India breach-reporting runbooks and officer contacts. |
| **Aadhaar & Government Identity Boundary** | Aadhaar Act, 2016 §§ 7–8, 29 | **Zero raw Aadhaar numbers collected or stored;** zero unsupported UIDAI/DigiLocker claims in public UI. | Never introduce Aadhaar collection or eKYC without formal UIDAI AUA/KUA licensing and legal sign-off. |
| **Processor Agreements & Cross-Border Flows** | DPDP Act, 2023 § 16 | Processors documented (Supabase, Twilio, Gemini, Razorpay); zero ad trackers. | Execute formal Data Processing Agreements (DPAs) with Supabase, Twilio, Google Cloud/Gemini, and Razorpay and confirm region pinning (`ap-south-1` Mumbai recommended). |
| **Statutory Financial Retention** | CGST Act, 2017 § 36; Income Tax Act | GST ledger & invoices retained 8 financial years in minimized form separate from scrubbed profile PII. | Tax counsel must ratify GSTIN invoice templates and retention archiving policy before `ENABLE_LIVE_PAYMENTS=true`. |
