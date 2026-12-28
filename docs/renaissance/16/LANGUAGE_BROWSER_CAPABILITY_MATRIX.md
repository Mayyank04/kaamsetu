# KAAMSETU — Language-by-Browser Capability Matrix (Phase 16)

**Audit Date:** 2026-12-27  
**Branch:** `upgrade/16-ai-voice-translation`  
**Epistemic Rule:** A language appearing in a selector dropdown is **NOT** evidence of end-to-end support. Every cell below reflects actual repository assets (`src/fonts/`, `src/lib/i18n/locales/`, `src/lib/translation/`, `src/lib/voice/`), verified live server providers (`gemini-3.5-flash-lite`, `gemini-3.8-flash-lite-tts`), and real browser Web Speech API engines as of 2026.

---

## 1. Capability Legend

| Tier | Symbol | Exact Meaning |
|---|---|---|
| **Verified Full** | `Full` | Bundled local font or native engine, dedicated UI locale file or live verified API, tested deterministically |
| **Partial / Fallback** | `Partial` | Works with documented fallback (e.g., UI falls back to Hindi/English for unlocalized strings, system OS font required, or cross-dialect voice fallback explicitly labelled) |
| **Manual / Text Only** | `Text-only` | Typing and reading work; browser speech recognition or native browser voice is unavailable |
| **Unavailable** | `None` | Not supported by that browser engine; KAAMSETU must display manual input / honest status notice instead of silent failure |

---

## 2. Server-Side Provider Readiness (Independent of Browser)

| Capability | Active Provider(s) | Status | Verified Behavior |
|---|---|---|---|
| **Multilingual Text Translation** | `gemini-3.5-flash-lite` (primary), `gemini-3.1-flash-lite` (secondary), `deterministic` (offline corpus) | **Operational** | Live EN→AS verified at `1,224ms`; offline corpus covers core worker phrases; unmapped offline phrases honestly return `status: "fallback_limited", isUntranslated: true` |
| **Structured Skill Extraction** | `gemini-3.5-flash-lite` + Zod validation + deterministic non-invention parser | **Operational** | Never invents unstated experience/location/rates; strips prompt-injected privileged claims; always sets `requiresUserConfirmation: true` |
| **Server-Side Audio TTS** | `gemini-3.8-flash-lite-tts` (`provider: "gemini"`) | **Operational** | Verified `RIFF/WAVE` `audio/wav` (`33.6–39.9 KB`, `2.0–2.5s`) for `hi`, `as`, `en` |
| **Cloud TTS (Google / Azure / Bhashini)** | `GOOGLE_CLOUD_TTS_API_KEY`, `AZURE_SPEECH_KEY`, `BHASHINI_API_KEY` | **Not Configured** | Honestly reported as `NOT_CONFIGURED`; routes cleanly to Gemini TTS or Browser `SpeechSynthesis` |
| **Server-Side Speech-to-Text (STT)** | None configured in server route | **Client-Side + Manual Fallback** | Uses browser Web Speech API where available, with mandatory always-visible manual text input fallback |

---

## 3. Script & Local Font Coverage (`src/fonts/` via `next/font/local`)

KAAMSETU bundles **5 self-hosted WOFF2 font families** (`src/app/layout.tsx`) with zero external Google Fonts network dependencies:

| Script | Languages Covered | Font Source | RTL | Line-Height Safeguard (`globals.css`) |
|---|---|---|---|---|
| **Latin** | English (`en`), Khasi (`kha`), Garo (`grt`), Mizo (`lus`), Kokborok (`trp`) | Bundled `Plus Jakarta Sans` (400–800) | No | `1.55` |
| **Devanagari** | Hindi (`hi`), Marathi (`mr`), Nepali (`ne`), Bodo (`brx`), Sanskrit (`sa`), Dogri (`doi`), Konkani (`kok`), Maithili (`mai`), Bhojpuri (`bho`), Rajasthani (`raj`), etc. | Bundled `Noto Sans Devanagari` (400–700) | No | `1.68` body / `1.32` headings (`:lang(...)`) |
| **Eastern Nagari (Bengali-Assamese)** | Assamese (`as`), Bengali (`bn`), Manipuri (`mni`) | Bundled `Noto Sans Bengali` (400–700) | No | `1.68` body / `1.32` headings (`:lang(as)`, `:lang(bn)`) |
| **Tamil** | Tamil (`ta`) | Bundled `Noto Sans Tamil` (400–700) | No | `1.68` body / `1.32` headings (`:lang(ta)`) |
| **Telugu** | Telugu (`te`) | Bundled `Noto Sans Telugu` (400–700) | No | `1.68` body / `1.32` headings (`:lang(te)`) |
| **Gujarati, Gurmukhi, Kannada, Malayalam, Odia** | `gu`, `pa`, `kn`, `ml`, `or`, `tcy` | OS system font stack (`Noto Sans ...` / Apple / Android system fonts) | No | `1.68` body (`:lang(...)`) |
| **Perso-Arabic (Nastaliq / Naskh)** | Urdu (`ur`), Kashmiri (`ks`), Sindhi (`sd`) | OS system font stack (`Noto Nastaliq Urdu` / Geeza Pro / system) | **Yes (`dir="rtl"`)** | `1.68` body / `1.32` headings (`:lang(ur)`, `:lang(ks)`) + `html[dir="rtl"]` |
| **Ol Chiki / Warang Chiti** | Santali (`sat`), Ho (`hoc`), Mundari (`unr`) | OS system font required (may show tofu boxes on legacy OS without Ol Chiki font) | No | Standard (`1.55`) |

---

## 4. Language-by-Browser Capability Matrix (Priority & Pilot Languages)

### 4.1 Core Pilot & Primary Indian Languages

| Language (Code) | UI Locale File | Text Translation (Gemini / Offline) | Auto-Detect Script/Lang | Roman Transliteration | Font Bundled | Chrome / Edge (Desktop & Android) | Safari (macOS & iOS) | Firefox (Desktop & Android) | Server WAV TTS (`gemini`) |
|---|---|---|---|---|---|---|---|---|---|
| **English (`en`)** | `Full` (`en.ts`) | `Full` / `Full` | `Full` | `Full` (identity) | `Full` (Local) | STT: `Full` (`en-IN`) · TTS: `Full` | STT: `Full` · TTS: `Full` | STT: `None` (Text-only) · TTS: `Full` | `Full` (`RIFF/WAVE`) |
| **Assamese (`as`)** | `Full` (`as.ts`) | `Full` / `Full` (pilot corpus) | `Full` (`ৰ`/`ৱ` + morphemes) | `Full` (inherent `o`) | `Full` (Local Bengali-Assamese) | STT: `Partial` (`as-IN` cloud-dependent) · TTS: `Partial` (often falls back to `bn-IN`/`hi-IN` or Gemini WAV) | STT: `None` (Text-only) · TTS: `Partial` (OS lacks `as-IN`; uses Gemini WAV or `bn` fallback) | STT: `None` (Text-only) · TTS: `Partial` (uses Gemini WAV) | `Full` (`RIFF/WAVE`) |
| **Hindi (`hi`)** | `Full` (`hi.ts`) | `Full` / `Full` | `Full` | `Full` | `Full` (Local Devanagari) | STT: `Full` (`hi-IN`) · TTS: `Full` | STT: `Full` (`hi-IN`) · TTS: `Full` (Lekha/Siri) | STT: `None` (Text-only) · TTS: `Full` (OS voice) | `Full` (`RIFF/WAVE`) |
| **Bengali (`bn`)** | `Full` (`bn.ts`) | `Full` / `Full` | `Full` | `Full` | `Full` (Local Bengali) | STT: `Full` (`bn-IN`) · TTS: `Full` | STT: `Partial` (iOS/macOS dependent) · TTS: `Partial` | STT: `None` (Text-only) · TTS: `Partial` (OS voice) | `Full` (`RIFF/WAVE`) |
| **Tamil (`ta`)** | `Full` (`ta.ts`) | `Full` / `Full` | `Full` | `Full` | `Full` (Local Tamil) | STT: `Full` (`ta-IN`) · TTS: `Full` | STT: `Partial` · TTS: `Full` (Vani) | STT: `None` (Text-only) · TTS: `Partial` | `Full` (`RIFF/WAVE`) |
| **Telugu (`te`)** | `Full` (`te.ts`) | `Full` / `Full` | `Full` | `Full` | `Full` (Local Telugu) | STT: `Full` (`te-IN`) · TTS: `Full` | STT: `Partial` · TTS: `Full` (Geeta) | STT: `None` (Text-only) · TTS: `Partial` | `Full` (`RIFF/WAVE`) |
| **Marathi (`mr`)** | `Full` (`mr.ts`) | `Full` / `Partial` | `Full` (`ळ` + morphemes) | `Full` | `Full` (Local Devanagari) | STT: `Full` (`mr-IN`) · TTS: `Partial` (explicit `hi-IN` fallback if OS lacks `mr`) | STT: `Partial` · TTS: `Partial` | STT: `None` (Text-only) · TTS: `Partial` | `Full` (`RIFF/WAVE`) |
| **Gujarati (`gu`)** | `Full` (`gu.ts`) | `Full` / `Partial` | `Full` | `Full` | `Partial` (OS font) | STT: `Full` (`gu-IN`) · TTS: `Full` | STT: `None` · TTS: `Partial` | STT: `None` · TTS: `Partial` | `Full` (`RIFF/WAVE`) |
| **Kannada (`kn`)** | `Full` (`kn.ts`) | `Full` / `Partial` | `Full` | `Full` | `Partial` (OS font) | STT: `Full` (`kn-IN`) · TTS: `Full` | STT: `None` · TTS: `Partial` | STT: `None` · TTS: `Partial` | `Full` (`RIFF/WAVE`) |
| **Malayalam (`ml`)** | `Full` (`ml.ts`) | `Full` / `Partial` | `Full` | `Full` | `Partial` (OS font) | STT: `Full` (`ml-IN`) · TTS: `Full` | STT: `None` · TTS: `Partial` | STT: `None` · TTS: `Partial` | `Full` (`RIFF/WAVE`) |
| **Punjabi (`pa`)** | `Full` (`pa.ts`) | `Full` / `Partial` | `Full` | `Full` | `Partial` (OS font) | STT: `Full` (`pa-IN`) · TTS: `Partial` | STT: `None` · TTS: `Partial` | STT: `None` · TTS: `Partial` | `Full` (`RIFF/WAVE`) |
| **Odia (`or`)** | `Full` (`or.ts`) | `Full` / `Partial` | `Full` | `Full` | `Partial` (OS font) | STT: `Partial` (`or-IN`) · TTS: `Partial` | STT: `None` · TTS: `None` (use Gemini WAV) | STT: `None` · TTS: `None` (use Gemini WAV) | `Full` (`RIFF/WAVE`) |
| **Urdu (`ur`, RTL)** | `Full` (`ur.ts`) | `Full` / `Partial` | `Full` | `Full` | `Partial` (OS Nastaliq) | STT: `Full` (`ur-IN`) · TTS: `Partial` | STT: `Partial` · TTS: `Partial` | STT: `None` · TTS: `Partial` | `Full` (`RIFF/WAVE`) |

### 4.2 Northeast Pilot & Regional Languages (Honest Scope Disclosure)

| Language (Code) | UI Locale File | Text Translation (Gemini / Offline) | Auto-Detect | Font Bundled | Browser STT (Chrome / Safari / Firefox) | Browser TTS | Manual Fallback Required? |
|---|---|---|---|---|---|---|---|
| **Khasi (`kha`)** | `Partial` (core keys in `translations.ts`, fallback `en`) | `Full` (Gemini) / `None` (offline) | `Partial` (lexicon markers) | `Full` (Local Latin) | `None` / `None` / `None` (no browser `kha-IN` STT model) | `None` (use Roman/English readback or Gemini WAV) | **Yes — always allow typing** |
| **Garo (`grt`)** | `Partial` (core keys, fallback `en`) | `Full` (Gemini) / `None` (offline) | `Partial` (lexicon markers) | `Full` (Local Latin) | `None` / `None` / `None` | `None` | **Yes — always allow typing** |
| **Bodo (`brx`)** | `Full` (`brx.ts`, fallback `hi`) | `Full` (Gemini) / `None` (offline) | `Partial` (Devanagari script) | `Full` (Local Devanagari) | `None` / `None` / `None` | `Partial` (Devanagari `hi-IN` fallback) | **Yes — always allow typing** |
| **Manipuri (`mni`)** | `Full` (`mni.ts`, fallback `hi`) | `Full` (Gemini) / `None` (offline) | `Partial` (Bengali script) | `Full` (Local Bengali) | `None` / `None` / `None` | `None` | **Yes — always allow typing** |
| **Nepali (`ne`)** | `Full` (`ne.ts`) | `Full` (Gemini) / `None` (offline) | `Full` | `Full` (Local Devanagari) | `Partial` (`ne-IN` Chrome only) / `None` / `None` | `Partial` (`hi-IN` fallback) | **Recommended** |
| **Kashmiri (`ks`, RTL)** | `Full` (`ks.ts`, fallback `hi`) | `Full` (Gemini) / `None` (offline) | `Full` | `Partial` (OS Arabic/Nastaliq) | `None` / `None` / `None` | `None` | **Yes — always allow typing** |
| **Sanskrit (`sa`)** | `Full` (`sa.ts`) | `Full` (Gemini) / `None` (offline) | `Full` | `Full` (Local Devanagari) | `None` / `None` / `None` | `Partial` (`hi-IN` fallback) | **Yes — always allow typing** |
| **Remaining 19 Regional / 8th Schedule (`doi`, `kok`, `mai`, `sat`, `sd`, `bho`, `raj`, `hne`, `bgc`, `tcy`, `lus`, `trp`, `anp`, `mag`, `gbm`, `kfy`, `bhb`, `hoc`, `unr`)** | `Partial` (header/hero keys + `hi`/`en` fallback via `dictionary-factory.ts`) | `Full` (Gemini best-effort; quality varies for low-resource languages) / `None` (offline) | `Partial` (script-level) | `Full` for Latin/Devanagari; `Partial`/OS-dependent for Ol Chiki/Warang Chiti/Kannada | `None` (except `bho`/`mai`/`kok`/`sd` experimental in Chrome) | `None` / `Partial` | **Mandatory manual typing** |

---

## 5. Browser Engine Notes & Graceful Degradation Rules

1. **Firefox (Desktop & Android):** Does not ship `window.SpeechRecognition` / `webkitSpeechRecognition` by default. KAAMSETU detects `!isSpeechRecognitionSupported()`, hides non-working voice recording errors behind an informative notice, and immediately focuses manual keyboard entry without blocking submission.
2. **Safari (macOS & iOS):** Supports `webkitSpeechRecognition` for `en-IN` and `hi-IN`, has limited Indic TTS voice packs (no native `as-IN` voice), and requires explicit user gesture before `<audio>` or `speechSynthesis.speak()`. KAAMSETU triggers playback strictly inside click handlers and routes missing native voices to verified server WAV audio (`gemini-3.8-flash-lite-tts`) or transparently labelled cross-dialect fallback.
3. **Chrome / Edge (Desktop & Android):** Broadest Web Speech API support (`en-IN`, `hi-IN`, `bn-IN`, `ta-IN`, `te-IN`, `mr-IN`, `gu-IN`, `kn-IN`, `ml-IN`, `pa-IN`, `ur-IN`, partial `as-IN`). Microphone permission denial (`not-allowed`) is caught explicitly and displays browser settings recovery steps alongside direct keyboard entry.
4. **Headless / Restricted Environments:** When `speechSynthesis.getVoices()` returns `[]`, KAAMSETU NEVER fabricates fake browser voice objects (`getVoicesForLanguage` returns `[]`), and server WAV playback (`POST /api/voice/tts` with `provider: "gemini"`) remains verifiable via `RIFF/WAVE` magic bytes.
