# PHASE 16 — AI, Voice & Multilingual Reliability — Execution Plan

- **Phase:** 16 (`upgrade/16-ai-voice-translation`)
- **Base Commit:** `abf54fed9e4fe6de595ad3ef7bf9e7090777cfb9` (Approved Phase 15)
- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban); permanent `platform_commission_amount = 0.00`
- **Design Governance:** `DESIGN.md` v3.0 (Light & Dark semantic tokens, `>= 44px` touch targets, zero `rounded-xl`/`2xl`/`3xl`, Indic/RTL line-height headroom)

---

## 1. Live Provider Audit Findings (2026-12-27)

Safe server-side configuration and model probes (zero secrets printed or bundled client-side):

| Provider | Env Configuration | Live Probe Result | Status |
|---|---|---|---|
| **Google Gemini Text (`gemini-3.5-flash-lite`)** | `GEMINI_API_KEY` set (server-only) | `HTTP 200` (`422ms` ping; `1,224ms` EN→AS `"মই গুৱাহাটীৰ এজন কাঠমিস্ত্ৰী।"`) | **VERIFIED OPERATIONAL** |
| **Google Gemini Text (`gemini-3.1-flash-lite`)** | `GEMINI_API_KEY` set (server-only) | `HTTP 200` (`1,126ms` EN→AS) | **VERIFIED OPERATIONAL** |
| **Google Gemini Text (`gemini-3.8-flash` / `gemini-3.5-flash`)** | `GEMINI_API_KEY` set | Timed out (`>15,000ms` abort) | **DEGRADED / LATENCY-UNSAFE** (demoted from priority order) |
| **Google Gemini Legacy (`gemini-2.5-flash` / `2.0-flash` / `1.5-flash`)** | `GEMINI_API_KEY` set | `HTTP 404 NOT_FOUND` (deprecated for new keys) | **DEPRECATED** (removed from default) |
| **Google Gemini Audio TTS (`gemini-3.8-flash-lite-tts`)** | `GEMINI_API_KEY` set (server-only) | `HTTP 200` (`2,049–2,536ms`); verified `RIFF/WAVE` `audio/wav` (`33.6–39.9 KB`) for `hi`, `as`, `en` | **VERIFIED OPERATIONAL** |
| **Google Cloud Translate / TTS** | `GOOGLE_TRANSLATE_API_KEY` / `GOOGLE_CLOUD_TTS_API_KEY` unset | Not configured | **NOT CONFIGURED** (truthfully reported) |
| **Azure Translator / Speech** | `AZURE_TRANSLATOR_KEY` / `AZURE_SPEECH_KEY` unset | Not configured | **NOT CONFIGURED** (truthfully reported) |
| **Bhashini ULCA** | `BHASHINI_API_KEY` / `BHASHINI_USER_ID` unset | Not configured | **NOT CONFIGURED** (truthfully reported) |
| **Deterministic Offline Corpus & Lexicon** | Local runtime | `100%` operational, zero network cost | **VERIFIED OPERATIONAL** |
| **Browser Web Speech API (STT / TTS)** | Client browser dependent | Varies by browser & OS voice packs (see Capability Matrix) | **BROWSER-DEPENDENT** |

---

## 2. Confirmed Defects To Remediate

| Defect ID | Severity | Location | Root Cause & Remediation |
|---|---|---|---|
| `DEF-16-01` | **P0** | `src/lib/gemini/client.ts`, `src/lib/gemini/onboarding-extractor.ts`, `src/lib/translation/provider.ts` | Raw user transcripts interpolated directly without untrusted-content delimiters or prompt-injection defenses; `gemini-3.8-flash` (15s timeout) and `gemini-2.5-flash` (404) tried before working `gemini-3.5-flash-lite` (1.2s); `extractSkillsFromTranscript` lacks Zod output validation, timeout/AbortSignal, and explicit `requiresUserConfirmation: true`. Fix with shared `src/server/domain/ai-guardrails.ts` + hardened extractors/providers. |
| `DEF-16-02` | **P0** | `src/app/api/ai/extract-skill/route.ts`, `src/app/api/worker/onboarding/extract/route.ts`, `src/app/api/translate/route.ts`, `src/app/api/voice/tts/route.ts`, `src/lib/translation/service.ts` | Missing per-actor/IP character budgets and daily cost-control quotas; missing `Cache-Control: no-store` on sensitive/private translation and speech endpoints; manual JSON parsing in `/api/translate` instead of strict Zod schema; raw `console.log` in `submitFeedback`. Fix with `ai-guardrails.ts` quota engine, `translationRequestSchema`, redacted `logger`, and private-mode isolation. |
| `DEF-16-03` | **P1** | `src/app/api/voice/tts/route.ts`, `src/lib/voice/tts-provider.ts`, `src/lib/voice/playback-controller.ts`, `src/lib/security/csp.ts` | `/api/voice/tts` overwrote `success: true` unconditionally even on failed synthesis; CSP lacked `media-src 'self' blob: data:` needed for Blob WAV audio playback; no live server WAV TTS option despite `gemini-3.8-flash-lite-tts` being available. Fix with honest error status on failed explicit provider requests, verified `RIFF/WAVE` Gemini TTS channel (`provider: "gemini"`), `PlaybackController` Blob `<audio>` playback with speed/stop/mutual-exclusion, and `GET /api/ai/capabilities`. |
| `DEF-16-04` | **P1** | `scripts/check-architecture-boundaries.mjs`, `src/components/onboarding/audio-recorder.tsx`, `src/components/voice/intelligent-voice-assistant.tsx` | Private Gemini/TTS modules not listed in `SERVER_ONLY_PREFIXES`; `AudioRecorder` fabricated unsupported BCP-47 tags (`kha-IN`, `grt-IN`) instead of consulting `getSpeechBCP47Tag`; `IntelligentVoiceAssistant` hid manual text entry until after mic interaction and did not reject prompt-injection attempts for privileged actions. Fix boundary script, add explicit manual typing + permission-denial guidance, and enforce user confirmation + non-privileged action allowlist. |
| `DEF-16-05` | **P2** | `src/app/translate/page.tsx`, `src/components/translation/universal-translator-workspace.tsx`, `src/components/translation/audio-channel-bar.tsx` | Light-only `text-forest` / `bg-ivory/70` / `bg-red-50` / `bg-amber-50` classes break Dark Mode readability; sub-44px touch targets and `w-72` dropdown overflow risk on `360px` mobile; no `AbortController` cancel button; no Private Mode toggle (`isPrivate`); unchanged fallback text lacked prominent untranslated warning; missing `lang={...}` attributes for Indic/RTL vertical line-height headroom. Refactor to `DESIGN.md` v3.0 Light/Dark semantic tokens with honest status notices and full mobile responsiveness. |

---

## 3. Acceptance Criteria

1. Live provider capabilities verified truthfully via `GET /api/ai/capabilities` with zero secrets exposed or bundled in client JS.
2. Strict input size/byte validation (`400`/`413`), prompt-injection sanitization, privileged-field stripping, Zod output schemas, and mandatory `requiresUserConfirmation: true` enforced across AI skill extraction endpoints and UI flows.
3. Bounded retries, timeouts, and `AbortController` cancellation working on both server providers and client UI.
4. Rolling per-minute and daily character/request usage quotas returning `429` with `Retry-After` and quota headers across AI, translation, and TTS endpoints.
5. Private Mode (`isPrivate: true`) bypasses server translation cache, skips browser `localStorage` history, sets `Cache-Control: no-store`, and redacts PII from server logs.
6. Multilingual text translation verified live for Assamese, Hindi, Bengali, English, Tamil, Telugu, and Urdu (RTL) with honest degraded/untranslated warnings when offline fallback cannot translate a phrase.
7. Real server-generated `RIFF/WAVE` audio verified through `POST /api/voice/tts` (`provider: "gemini"`) + decodable header checks, while preserving 100% backward compatibility with Phase 50.1, 50.3, and 50.4 test suites.
8. Real headless Chrome E2E verification across `1440px`, `768px`, and `360px` (Light & Dark) verifying script rendering, local font loading, RTL direction, Private Mode, mic permission denial & manual fallback, cancellation, and zero console/page/overflow errors.
9. Evidence-backed `docs/renaissance/16/LANGUAGE_BROWSER_CAPABILITY_MATRIX.md` and `docs/renaissance/16/PHASE_REPORT.md` committed on `upgrade/16-ai-voice-translation`.
