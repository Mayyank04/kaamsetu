"use client";

import * as React from "react";
import {
  Languages,
  Mic,
  MicOff,
  VolumeX,
  Copy,
  Check,
  ArrowRightLeft,
  X,
  History,
  Trash2,
  AlertCircle,
  AlertTriangle,
  Globe,
  Search,
  ChevronDown,
  ArrowRight,
  Clipboard,
  Lock,
  Unlock,
  RotateCcw,
} from "lucide-react";
import { ALL_TRANSLATION_CAPABILITIES } from "@/lib/translation/registry";
import { TranslationStatus } from "@/lib/translation/types";
import {
  createSpeechRecognitionSession,
  getSpeechBCP47Tag,
  isSpeechRecognitionSupported,
  VoiceInputState,
} from "@/lib/translation/speech";
import { playbackController } from "@/lib/voice/playback-controller";
import {
  AudioChannel,
  PlaybackSpeed,
  ChannelPlaybackStatus,
  VoiceInfo,
} from "@/lib/voice/types";
import { identifyTextLanguage } from "@/lib/voice/language-identification";
import { AudioChannelBar } from "./audio-channel-bar";

export interface TranslationHistoryItem {
  id: string;
  sourceText: string;
  translatedText: string;
  transliteration?: string;
  englishMeaning?: string;
  sourceLanguage: string;
  targetLanguage: string;
  timestamp: number;
}

interface UniversalTranslatorWorkspaceProps {
  initialText?: string;
  initialSourceLang?: string;
  initialTargetLang?: string;
  isModal?: boolean;
  onClose?: () => void;
  className?: string;
}

const POPULAR_LANGUAGES = [
  { code: "hi", name: "Hindi", native: "हिन्दी" },
  { code: "as", name: "Assamese", native: "অসমীয়া" },
  { code: "bn", name: "Bengali", native: "বাংলা" },
  { code: "ta", name: "Tamil", native: "தமிழ்" },
  { code: "te", name: "Telugu", native: "తెలుగు" },
  { code: "ur", name: "Urdu", native: "اردو" },
  { code: "en", name: "English", native: "English" },
];

export function UniversalTranslatorWorkspace({
  initialText = "",
  initialSourceLang = "auto",
  initialTargetLang = "as",
  isModal = false,
  onClose,
  className = "",
}: UniversalTranslatorWorkspaceProps) {
  // Main Translation States
  const [sourceText, setSourceText] = React.useState(initialText);
  const [sourceLang, setSourceLang] = React.useState(initialSourceLang);
  const [targetLang, setTargetLang] = React.useState(initialTargetLang);
  const [detectedSource, setDetectedSource] = React.useState<string | null>(null);
  const [translatedText, setTranslatedText] = React.useState<string | null>(null);
  const [transliteration, setTransliteration] = React.useState<string | null>(null);
  const [englishMeaning, setEnglishMeaning] = React.useState<string | null>(null);
  const [transliterationAvailable, setTransliterationAvailable] = React.useState(false);
  const [englishMeaningAvailable, setEnglishMeaningAvailable] = React.useState(false);
  const [providerName, setProviderName] = React.useState<string | null>(null);
  const [translationStatus, setTranslationStatus] = React.useState<TranslationStatus | null>(null);
  const [confidenceScore, setConfidenceScore] = React.useState<number | null>(null);
  const [isFallback, setIsFallback] = React.useState(false);
  const [isUntranslated, setIsUntranslated] = React.useState(false);
  const [fallbackReason, setFallbackReason] = React.useState<string | null>(null);

  // Privacy & Request Control States
  const [isPrivateMode, setIsPrivateMode] = React.useState(false);
  const [isTranslating, setIsTranslating] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [showHistory, setShowHistory] = React.useState(false);
  const [historyItems, setHistoryItems] = React.useState<TranslationHistoryItem[]>([]);

  // Language Dropdown States
  const [isSourceDropdownOpen, setIsSourceDropdownOpen] = React.useState(false);
  const [isTargetDropdownOpen, setIsTargetDropdownOpen] = React.useState(false);
  const [sourceSearchQuery, setSourceSearchQuery] = React.useState("");
  const [targetSearchQuery, setTargetSearchQuery] = React.useState("");

  // Speech Recognition States
  const [voiceState, setVoiceState] = React.useState<VoiceInputState>("idle");
  const [speechError, setSpeechError] = React.useState<{ message: string; actionable: string } | null>(null);
  const [interimSpeech, setInterimSpeech] = React.useState("");
  const [browserSpeechAvailable, setBrowserSpeechAvailable] = React.useState<boolean>(true);
  const speechSessionRef = React.useRef<{ start: () => void; stop: () => void; abort: () => void; destroy: () => void } | null>(null);
  const translateAbortRef = React.useRef<AbortController | null>(null);
  const sourceTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  // SSR-safe static audio channel defaults
  const [channelStatuses, setChannelStatuses] = React.useState<Record<AudioChannel, ChannelPlaybackStatus>>(() => ({
    original: {
      channel: "original",
      state: "idle",
      speed: 1.0,
      selectedVoice: null,
      availableVoices: [],
      hasNativeVoice: false,
      text: "",
      language: "en",
      bcp47: "en-IN",
    },
    translated: {
      channel: "translated",
      state: "idle",
      speed: 1.0,
      selectedVoice: null,
      availableVoices: [],
      hasNativeVoice: false,
      text: "",
      language: "as",
      bcp47: "as-IN",
    },
    transliteration: {
      channel: "transliteration",
      state: "idle",
      speed: 0.75,
      selectedVoice: null,
      availableVoices: [],
      hasNativeVoice: false,
      text: "",
      language: "en",
      bcp47: "en-IN",
    },
  }));

  React.useEffect(() => {
    setBrowserSpeechAvailable(isSpeechRecognitionSupported());
    const unsubscribe = playbackController.subscribe((status) => {
      setChannelStatuses((prev) => ({
        ...prev,
        [status.channel]: status,
      }));
    });

    return () => {
      unsubscribe();
      playbackController.stopAll();
    };
  }, []);

  React.useEffect(() => {
    if (initialText && initialText.trim()) {
      handleTranslate(initialText, initialTargetLang);
    }
    return () => {
      translateAbortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("kaamsetu_translation_history");
        if (stored) {
          setHistoryItems(JSON.parse(stored));
        }
      } catch {
        // ignore storage restrictions
      }
    }
  }, []);

  const saveToHistory = (item: TranslationHistoryItem) => {
    if (isPrivateMode) return;
    setHistoryItems((prev) => {
      const updated = [item, ...prev.filter((i) => i.sourceText !== item.sourceText).slice(0, 24)];
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("kaamsetu_translation_history", JSON.stringify(updated));
        } catch {
          // ignore
        }
      }
      return updated;
    });
  };

  const clearHistory = () => {
    setHistoryItems([]);
    if (typeof window !== "undefined") {
      localStorage.removeItem("kaamsetu_translation_history");
    }
  };

  React.useEffect(() => {
    return () => {
      if (speechSessionRef.current) {
        speechSessionRef.current.destroy();
      }
      translateAbortRef.current?.abort();
      playbackController.stopAll();
    };
  }, []);

  const allCapabilities = React.useMemo(() => Object.values(ALL_TRANSLATION_CAPABILITIES), []);

  const filteredSourceLanguages = React.useMemo(() => {
    const q = sourceSearchQuery.toLowerCase().trim();
    return allCapabilities.filter((cap) => {
      if (!cap.sourceSupported) return false;
      if (!q) return true;
      return (
        cap.name.toLowerCase().includes(q) ||
        cap.nativeName.toLowerCase().includes(q) ||
        cap.code.toLowerCase().includes(q)
      );
    });
  }, [allCapabilities, sourceSearchQuery]);

  const filteredTargetLanguages = React.useMemo(() => {
    const q = targetSearchQuery.toLowerCase().trim();
    return allCapabilities.filter((cap) => {
      if (!cap.targetSupported) return false;
      if (!q) return true;
      return (
        cap.name.toLowerCase().includes(q) ||
        cap.nativeName.toLowerCase().includes(q) ||
        cap.code.toLowerCase().includes(q)
      );
    });
  }, [allCapabilities, targetSearchQuery]);

  const targetCap = ALL_TRANSLATION_CAPABILITIES[targetLang] || ALL_TRANSLATION_CAPABILITIES.as;
  const sourceCap =
    sourceLang === "auto"
      ? { name: "Auto Detect", nativeName: "স্বয়ংক্রিয় / पहचानें", code: "auto", direction: "ltr" as const }
      : ALL_TRANSLATION_CAPABILITIES[sourceLang] || {
          name: sourceLang,
          nativeName: "",
          code: sourceLang,
          direction: "ltr" as const,
        };

  const effectiveSourceLang = React.useMemo(() => {
    if (sourceLang !== "auto") return sourceLang;
    if (detectedSource) return detectedSource;
    if (sourceText.trim()) {
      const idResult = identifyTextLanguage(sourceText, undefined);
      return idResult.identifiedLanguage;
    }
    return "en";
  }, [sourceLang, detectedSource, sourceText]);

  const sourceDirection = ALL_TRANSLATION_CAPABILITIES[effectiveSourceLang]?.direction || "ltr";
  const selectedSpeechTag = getSpeechBCP47Tag(sourceLang === "auto" ? effectiveSourceLang : sourceLang);

  // ==========================================================================
  // TRANSLATION API DISPATCH WITH ABORT CANCELLATION
  // ==========================================================================
  const handleCancelTranslation = () => {
    if (translateAbortRef.current) {
      translateAbortRef.current.abort();
      translateAbortRef.current = null;
    }
    setIsTranslating(false);
    setErrorMessage("Translation request was cancelled.");
  };

  const handleTranslate = async (overrideText?: string, overrideTarget?: string) => {
    const textToTranslate = (overrideText !== undefined ? overrideText : sourceText).trim();
    const effectiveTarget = overrideTarget || targetLang;

    if (!textToTranslate) {
      setErrorMessage("Enter text or use voice input before translating.");
      return;
    }

    // Cancel any previous in-flight translation request
    if (translateAbortRef.current) {
      translateAbortRef.current.abort();
    }
    const controller = new AbortController();
    translateAbortRef.current = controller;

    setIsTranslating(true);
    setErrorMessage(null);
    playbackController.stopAll();

    try {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: textToTranslate,
          sourceLanguage: sourceLang === "auto" ? undefined : sourceLang,
          targetLanguage: effectiveTarget,
          contentType: "general",
          isPrivate: isPrivateMode,
          includeTransliteration: true,
          includeEnglishMeaning: true,
        }),
        signal: controller.signal,
      });

      const json = await response.json();

      if (!response.ok || !json.success) {
        throw new Error(json.error || `Translation request failed (HTTP ${response.status})`);
      }

      const data = json.data;
      setTranslatedText(data.translatedText);
      setDetectedSource(data.detectedSourceLanguage || null);
      setTransliteration(data.transliteration || null);
      setEnglishMeaning(data.englishMeaning || null);
      setTransliterationAvailable(Boolean(data.transliterationAvailable));
      setEnglishMeaningAvailable(Boolean(data.englishMeaningAvailable));
      setProviderName(data.provider || "deterministic");
      setTranslationStatus(data.status || null);
      setConfidenceScore(data.confidence ?? null);
      setIsFallback(Boolean(data.isFallback));
      setIsUntranslated(Boolean(data.isUntranslated || data.status === "fallback_limited"));
      setFallbackReason(data.fallbackReason || null);

      // Save to history ONLY when not in Private mode and genuinely translated
      if (!isPrivateMode && !data.isUntranslated && data.status !== "fallback_limited") {
        saveToHistory({
          id: `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          sourceText: textToTranslate,
          translatedText: data.translatedText,
          transliteration: data.transliteration,
          englishMeaning: data.englishMeaning,
          sourceLanguage: data.detectedSourceLanguage || sourceLang,
          targetLanguage: effectiveTarget,
          timestamp: Date.now(),
        });
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "AbortError") {
        return;
      }
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Translation could not be completed. Check your connection and try again."
      );
    } finally {
      if (translateAbortRef.current === controller) {
        translateAbortRef.current = null;
        setIsTranslating(false);
      }
    }
  };

  // ==========================================================================
  // AUDIO PLAYBACK HANDLERS (ORIGINAL, TRANSLATED, TRANSLITERATION)
  // ==========================================================================
  const resolveChannelPayload = (channel: AudioChannel) => {
    if (channel === "original") {
      return { text: sourceText.trim(), lang: effectiveSourceLang };
    }
    if (channel === "translated") {
      return { text: (translatedText || "").trim(), lang: targetLang };
    }
    return { text: (transliteration || "").trim(), lang: "en" };
  };

  const handlePlayChannel = (channel: AudioChannel) => {
    const { text, lang } = resolveChannelPayload(channel);
    if (!text) return;

    const currentStatus = channelStatuses[channel];
    if (currentStatus.state === "speaking") {
      playbackController.pause(channel);
    } else if (currentStatus.state === "paused") {
      playbackController.resume(channel);
    } else {
      playbackController.play({
        channel,
        text,
        language: lang,
        speed: currentStatus.speed,
        preferredVoiceId: currentStatus.selectedVoice?.id,
        userSelectedLang: channel === "original" && sourceLang !== "auto" ? sourceLang : undefined,
      });
    }
  };

  const handlePlayServerAudio = (channel: AudioChannel) => {
    const { text, lang } = resolveChannelPayload(channel);
    if (!text) return;
    const currentStatus = channelStatuses[channel];
    playbackController.playServerAudio({
      channel,
      text,
      language: lang,
      speed: currentStatus.speed,
      userSelectedLang: channel === "original" && sourceLang !== "auto" ? sourceLang : undefined,
    });
  };

  const handlePauseChannel = (channel: AudioChannel) => playbackController.pause(channel);
  const handleResumeChannel = (channel: AudioChannel) => playbackController.resume(channel);
  const handleStopChannel = (channel: AudioChannel) => playbackController.stop(channel);
  const handleReplayChannel = (channel: AudioChannel) => playbackController.replay(channel);
  const handleSpeedChange = (channel: AudioChannel, speed: PlaybackSpeed) => playbackController.setSpeed(channel, speed);
  const handleVoiceChange = (channel: AudioChannel, voice: VoiceInfo) => playbackController.setVoice(channel, voice);

  // ==========================================================================
  // SWAP SOURCE AND TARGET
  // ==========================================================================
  const handleSwap = () => {
    if (sourceLang === "auto" && !detectedSource) {
      setErrorMessage("Select a source language or translate once before swapping.");
      return;
    }

    playbackController.stopAll();

    const newSource = targetLang;
    const newTarget = sourceLang === "auto" ? detectedSource || "hi" : sourceLang;
    const newText = translatedText || "";

    setSourceLang(newSource);
    setTargetLang(newTarget);
    setSourceText(newText);
    setTranslatedText(sourceText);
    setTransliteration(null);
    setEnglishMeaning(null);

    if (newText.trim()) {
      handleTranslate(newText, newTarget);
    }
  };

  const copyToClipboard = async (text: string, key: string) => {
    if (!text || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // clipboard denied
    }
  };

  const copyAll = () => {
    const parts = [
      `Original (${ALL_TRANSLATION_CAPABILITIES[effectiveSourceLang]?.name || effectiveSourceLang}): ${sourceText}`,
      `Translation (${targetCap.name}): ${translatedText}`,
      transliteration ? `Pronunciation (Roman): ${transliteration}` : "",
      englishMeaning ? `Meaning (English): ${englishMeaning}` : "",
    ].filter(Boolean);

    copyToClipboard(parts.join("\n\n"), "all");
  };

  const handlePaste = async () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setSourceText((prev) => (prev ? `${prev} ${text}` : text));
      }
    } catch {
      // clipboard access not permitted
    }
  };

  // ==========================================================================
  // VOICE INPUT (MICROPHONE + GRACEFUL MANUAL FALLBACK)
  // ==========================================================================
  const handleToggleMic = () => {
    setSpeechError(null);

    if (voiceState === "listening" || voiceState === "requesting_permission") {
      if (speechSessionRef.current) {
        speechSessionRef.current.stop();
      }
      setVoiceState("idle");
      return;
    }

    const recognitionLang = sourceLang === "auto" ? detectedSource || "hi" : sourceLang;

    if (!isSpeechRecognitionSupported()) {
      setBrowserSpeechAvailable(false);
      setSpeechError({
        message: "Voice recognition is not supported in this browser.",
        actionable: "Type or paste your text directly in the box below. Voice input works in Chrome, Edge, and Safari.",
      });
      sourceTextareaRef.current?.focus();
      return;
    }

    if (!getSpeechBCP47Tag(recognitionLang)) {
      const langLabel = ALL_TRANSLATION_CAPABILITIES[recognitionLang]?.name || recognitionLang;
      setSpeechError({
        message: `Browser voice recognition is not available for ${langLabel}.`,
        actionable: "Type directly in the text box below, or switch source language to Hindi, Assamese, Bengali, or English for voice input.",
      });
      sourceTextareaRef.current?.focus();
      return;
    }

    if (speechSessionRef.current) {
      speechSessionRef.current.destroy();
    }

    const session = createSpeechRecognitionSession({
      langCode: recognitionLang,
      onStateChange: (newState) => {
        setVoiceState(newState);
        if (newState === "idle" || newState === "completed") {
          setInterimSpeech("");
        }
      },
      onInterimTranscript: (interim) => {
        setInterimSpeech(interim);
      },
      onFinalTranscript: (final) => {
        setSourceText((prev) => (prev ? `${prev} ${final}` : final));
        setInterimSpeech("");
        setVoiceState("idle");
      },
      onError: (err) => {
        setSpeechError(err);
        setVoiceState("failed");
        setInterimSpeech("");
        if (err.code === "not-allowed" || err.code === "language-not-supported") {
          sourceTextareaRef.current?.focus();
        }
      },
    });

    speechSessionRef.current = session;
    session.start();
  };

  const handleCancelMic = () => {
    if (speechSessionRef.current) {
      speechSessionRef.current.abort();
    }
    setVoiceState("idle");
    setInterimSpeech("");
    setSpeechError(null);
  };

  const anyAudioPlaying =
    channelStatuses.original.state === "speaking" ||
    channelStatuses.translated.state === "speaking" ||
    channelStatuses.transliteration.state === "speaking";

  const providerBadgeLabel = React.useMemo(() => {
    if (!providerName) return null;
    if (isUntranslated || translationStatus === "fallback_limited") {
      return "Offline fallback (untranslated)";
    }
    if (translationStatus === "partial_translation") {
      return "Offline lexicon (partial)";
    }
    if (translationStatus === "same_language") {
      return "Same language";
    }
    if (providerName === "gemini") {
      return "Gemini AI";
    }
    if (providerName === "deterministic") {
      return isFallback ? "Verified offline phrase (fallback)" : "Verified offline phrase";
    }
    return providerName;
  }, [providerName, isUntranslated, translationStatus, isFallback]);

  return (
    <div
      className={`w-full max-w-5xl mx-auto flex flex-col rounded-md bg-card border border-border shadow-sovereign-md overflow-hidden ${className}`}
    >
      {/* 1. WORKSPACE HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5 border-b border-border bg-surface-elevated">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-sm bg-forest text-ivory flex items-center justify-center shrink-0">
            <Languages className="w-5 h-5 text-sand" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-bold text-base sm:text-lg text-brand-ink leading-tight">
                Universal Multilingual Translator
              </h1>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-xs bg-surface-subtle text-brand-ink border border-border font-semibold">
                39 Indian Languages
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Native script, Roman pronunciation, English meaning, voice input, and speed-controlled audio
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Private Mode Toggle */}
          <button
            type="button"
            onClick={() => setIsPrivateMode((prev) => !prev)}
            aria-pressed={isPrivateMode}
            data-testid="translator-private-toggle"
            className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-sm border transition-colors inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              isPrivateMode
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card border-border-strong text-brand-ink hover:bg-surface-subtle"
            }`}
            title="Skip server caching and browser history for sensitive text"
          >
            {isPrivateMode ? (
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{isPrivateMode ? "Private Mode: On" : "Private Mode"}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowHistory(!showHistory)}
            className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-sm border transition-colors inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              showHistory
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card border-border-strong text-brand-ink hover:bg-surface-subtle"
            }`}
            title="View recent translations on this device"
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span>History ({historyItems.length})</span>
          </button>

          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] rounded-sm text-muted-foreground hover:text-brand-ink hover:bg-surface-subtle transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Close translator"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* PRIVATE MODE NOTICE BAR */}
      {isPrivateMode && (
        <div
          data-testid="private-mode-banner"
          className="px-4 py-2.5 bg-surface-subtle border-b border-border text-xs text-brand-ink flex items-center gap-2"
        >
          <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            Private mode is active. Translations bypass server caches and are not stored in this device&apos;s history.
          </span>
        </div>
      )}

      {/* 2. DUAL LANGUAGE SELECTOR BAR */}
      <div className="p-3 sm:p-4 border-b border-border bg-card flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        {/* Source Language Selector */}
        <div className="relative flex-1 min-w-0">
          <span className="block text-[11px] uppercase tracking-wider font-semibold text-muted-foreground mb-1">
            Source Language
          </span>
          <button
            type="button"
            data-testid="source-lang-trigger"
            onClick={() => {
              setIsSourceDropdownOpen(!isSourceDropdownOpen);
              setIsTargetDropdownOpen(false);
            }}
            aria-expanded={isSourceDropdownOpen}
            className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-sm border border-border-strong bg-card hover:bg-surface-elevated text-left text-xs font-medium text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Globe className="w-4 h-4 text-brand-ink shrink-0" aria-hidden="true" />
              <span className="font-semibold text-brand-ink truncate">{sourceCap.name}</span>
              {sourceCap.nativeName && (
                <span className="text-muted-foreground text-xs truncate">({sourceCap.nativeName})</span>
              )}
              {detectedSource && sourceLang === "auto" && (
                <span className="px-1.5 py-0.5 rounded-xs bg-surface-subtle text-brand-ink text-[11px] font-mono shrink-0">
                  Detected: {ALL_TRANSLATION_CAPABILITIES[detectedSource]?.name || detectedSource}
                </span>
              )}
            </div>
            <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0 ml-1" aria-hidden="true" />
          </button>

          {isSourceDropdownOpen && (
            <div className="absolute left-0 top-full mt-1.5 z-50 w-full sm:w-72 max-w-[calc(100vw-2rem)] max-h-80 overflow-hidden rounded-md bg-card border border-border shadow-sovereign-lg flex flex-col">
              <div className="p-2 border-b border-divider bg-surface-elevated">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-3 text-muted-foreground" aria-hidden="true" />
                  <input
                    type="text"
                    placeholder="Search source language..."
                    aria-label="Search source language"
                    value={sourceSearchQuery}
                    onChange={(e) => setSourceSearchQuery(e.target.value)}
                    className="w-full min-h-[38px] pl-8 pr-3 py-1.5 text-xs rounded-sm border border-border-strong bg-card focus:outline-none focus:ring-2 focus:ring-ring text-foreground"
                    autoFocus
                  />
                </div>
              </div>
              <div className="overflow-y-auto p-1 divide-y divide-divider flex-1">
                <button
                  type="button"
                  onClick={() => {
                    setSourceLang("auto");
                    setIsSourceDropdownOpen(false);
                  }}
                  className={`w-full min-h-[40px] text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-surface-elevated rounded-xs ${
                    sourceLang === "auto" ? "bg-surface-subtle font-bold text-brand-ink" : "text-foreground"
                  }`}
                >
                  <div>
                    <div className="font-semibold">Auto Detect</div>
                    <div className="text-[11px] text-muted-foreground">Recognize input script automatically</div>
                  </div>
                  {sourceLang === "auto" && <Check className="w-4 h-4 text-brand-ink" aria-hidden="true" />}
                </button>

                {filteredSourceLanguages.map((cap) => (
                  <button
                    key={cap.code}
                    type="button"
                    onClick={() => {
                      setSourceLang(cap.code);
                      setIsSourceDropdownOpen(false);
                    }}
                    className={`w-full min-h-[40px] text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-surface-elevated rounded-xs ${
                      sourceLang === cap.code ? "bg-surface-subtle font-bold text-brand-ink" : "text-foreground"
                    }`}
                  >
                    <div className="truncate">
                      <span className="font-medium">{cap.name}</span>
                      <span className="text-muted-foreground ml-1.5">({cap.nativeName})</span>
                    </div>
                    {sourceLang === cap.code && <Check className="w-4 h-4 text-brand-ink shrink-0" aria-hidden="true" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* SWAP LANGUAGES BUTTON */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={handleSwap}
            className="min-w-[44px] min-h-[44px] rounded-full border border-border-strong bg-card hover:bg-surface-subtle text-brand-ink transition-transform active:scale-95 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            title="Swap source and target languages"
            aria-label="Swap source and target languages"
          >
            <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Target Language Selector */}
        <div className="relative flex-1 min-w-0">
          <span className="block text-[11px] uppercase tracking-wider font-semibold text-muted-foreground mb-1">
            Target Language
          </span>
          <button
            type="button"
            data-testid="target-lang-trigger"
            onClick={() => {
              setIsTargetDropdownOpen(!isTargetDropdownOpen);
              setIsSourceDropdownOpen(false);
            }}
            aria-expanded={isTargetDropdownOpen}
            className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-sm border border-border-strong bg-card hover:bg-surface-elevated text-left text-xs font-medium text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-primary shrink-0" aria-hidden="true" />
              <span className="font-semibold text-brand-ink truncate">{targetCap.name}</span>
              <span className="text-muted-foreground text-xs truncate">({targetCap.nativeName})</span>
            </div>
            <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0 ml-1" aria-hidden="true" />
          </button>

          {isTargetDropdownOpen && (
            <div className="absolute right-0 top-full mt-1.5 z-50 w-full sm:w-72 max-w-[calc(100vw-2rem)] max-h-80 overflow-hidden rounded-md bg-card border border-border shadow-sovereign-lg flex flex-col">
              <div className="p-2 border-b border-divider bg-surface-elevated">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-3 text-muted-foreground" aria-hidden="true" />
                  <input
                    type="text"
                    placeholder="Search target language..."
                    aria-label="Search target language"
                    value={targetSearchQuery}
                    onChange={(e) => setTargetSearchQuery(e.target.value)}
                    className="w-full min-h-[38px] pl-8 pr-3 py-1.5 text-xs rounded-sm border border-border-strong bg-card focus:outline-none focus:ring-2 focus:ring-ring text-foreground"
                    autoFocus
                  />
                </div>
              </div>
              <div className="overflow-y-auto p-1 divide-y divide-divider flex-1">
                {filteredTargetLanguages.map((cap) => (
                  <button
                    key={cap.code}
                    type="button"
                    onClick={() => {
                      setTargetLang(cap.code);
                      setIsTargetDropdownOpen(false);
                      if (sourceText.trim()) {
                        handleTranslate(sourceText, cap.code);
                      }
                    }}
                    className={`w-full min-h-[40px] text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-surface-elevated rounded-xs ${
                      targetLang === cap.code ? "bg-surface-subtle font-bold text-brand-ink" : "text-foreground"
                    }`}
                  >
                    <div className="truncate">
                      <span className="font-medium">{cap.name}</span>
                      <span className="text-muted-foreground ml-1.5">({cap.nativeName})</span>
                    </div>
                    {targetLang === cap.code && <Check className="w-4 h-4 text-brand-ink shrink-0" aria-hidden="true" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* QUICK CHIPS ROW */}
      <div className="px-3 sm:px-4 py-2.5 border-b border-divider bg-surface-elevated flex items-center gap-2 overflow-x-auto text-xs">
        <span className="text-xs text-muted-foreground font-medium shrink-0">Quick target:</span>
        {POPULAR_LANGUAGES.map((lang) => (
          <button
            key={lang.code}
            type="button"
            data-testid={`quick-lang-${lang.code}`}
            onClick={() => {
              setTargetLang(lang.code);
              if (sourceText.trim()) {
                handleTranslate(sourceText, lang.code);
              }
            }}
            className={`min-h-[36px] px-2.5 py-1 rounded-sm text-xs font-medium border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              targetLang === lang.code
                ? "bg-primary text-primary-foreground border-primary font-semibold"
                : "bg-card border-border text-foreground hover:border-border-strong"
            }`}
          >
            {lang.native} ({lang.name})
          </button>
        ))}
      </div>

      {/* 3. DUAL-PANE WORKSPACE (INPUT & OUTPUT) */}
      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border flex-1 min-h-[380px]">
        {/* LEFT PANE: INPUT AREA */}
        <div className="p-4 sm:p-5 flex flex-col justify-between bg-card space-y-3">
          <div className="flex-1 flex flex-col space-y-2.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <label htmlFor="kaamsetu-translator-input" className="font-semibold text-brand-ink">
                {sourceCap.name} {sourceLang !== "auto" && `(${sourceCap.nativeName})`}
              </label>
              <span className="text-xs font-mono tabular-nums">{sourceText.length} / 5,000</span>
            </div>

            <textarea
              id="kaamsetu-translator-input"
              ref={sourceTextareaRef}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  handleTranslate();
                }
              }}
              lang={effectiveSourceLang}
              dir={sourceDirection}
              placeholder="Type or paste text to translate, or click Voice Input to speak..."
              className="w-full flex-1 min-h-[140px] sm:min-h-[160px] p-3 text-sm sm:text-base text-foreground bg-background rounded-sm border border-border-strong focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-ring resize-y leading-relaxed"
              maxLength={5000}
            />

            {/* LIVE SPEECH TRANSCRIPTION INDICATOR */}
            {(voiceState === "listening" || voiceState === "requesting_permission" || interimSpeech) && (
              <div className="p-3 rounded-sm bg-surface-subtle border border-border-strong flex items-center justify-between gap-2 text-xs text-brand-ink">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-destructive animate-pulse shrink-0" aria-hidden="true" />
                  <span className="font-medium truncate">
                    {voiceState === "requesting_permission"
                      ? "Requesting microphone permission..."
                      : "Listening... speak clearly"}
                  </span>
                  {interimSpeech && <span className="italic text-foreground font-normal truncate">&ldquo;{interimSpeech}&rdquo;</span>}
                </div>
                <button
                  type="button"
                  onClick={handleCancelMic}
                  className="min-h-[36px] text-xs px-2.5 py-1 rounded-sm bg-card border border-border-strong text-foreground hover:bg-surface-elevated shrink-0"
                >
                  Cancel
                </button>
              </div>
            )}

            {/* HONEST BROWSER STT NOTICE OR PERMISSION DENIAL GUIDANCE */}
            {speechError && (
              <div
                role="alert"
                data-testid="speech-error-banner"
                className="p-3 rounded-sm bg-status-warning-bg border border-status-warning/35 text-xs text-foreground flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <div className="font-semibold text-status-warning">{speechError.message}</div>
                  <div className="text-muted-foreground">{speechError.actionable}</div>
                </div>
              </div>
            )}

            {!speechError && (!browserSpeechAvailable || !selectedSpeechTag) && (
              <div
                data-testid="manual-input-notice"
                className="p-2.5 rounded-sm bg-surface-elevated border border-border text-xs text-muted-foreground flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-brand-ink shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {!browserSpeechAvailable
                    ? "Browser voice input is unavailable here. Type or paste directly above."
                    : `Browser voice recognition has no native model for ${sourceCap.name}. Type directly above to translate.`}
                </span>
              </div>
            )}

            {/* ORIGINAL AUDIO PLAYBACK BAR */}
            {sourceText.trim() && (
              <AudioChannelBar
                channel="original"
                title="Original Audio"
                subtitle={`${ALL_TRANSLATION_CAPABILITIES[effectiveSourceLang]?.name || effectiveSourceLang}`}
                status={channelStatuses.original}
                onPlay={() => handlePlayChannel("original")}
                onPlayServerAudio={() => handlePlayServerAudio("original")}
                onPause={() => handlePauseChannel("original")}
                onResume={() => handleResumeChannel("original")}
                onStop={() => handleStopChannel("original")}
                onReplay={() => handleReplayChannel("original")}
                onSpeedChange={(speed) => handleSpeedChange("original", speed)}
                onVoiceChange={(voice) => handleVoiceChange("original", voice)}
                onDisambiguate={(langCode) => setSourceLang(langCode)}
              />
            )}
          </div>

          {/* INPUT ACTIONS BAR */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-divider">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="voice-input-btn"
                onClick={handleToggleMic}
                className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-sm border transition-colors inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  voiceState === "listening"
                    ? "bg-destructive text-destructive-foreground border-destructive"
                    : "bg-card border-border-strong text-brand-ink hover:bg-surface-subtle"
                }`}
                title="Speak using browser voice recognition"
              >
                {voiceState === "listening" ? (
                  <MicOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Mic className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{voiceState === "listening" ? "Stop Listening" : "Voice Input"}</span>
              </button>

              <button
                type="button"
                onClick={handlePaste}
                className="min-w-[44px] min-h-[44px] rounded-sm text-muted-foreground hover:text-brand-ink hover:bg-surface-subtle border border-border flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Paste from clipboard"
                aria-label="Paste from clipboard"
              >
                <Clipboard className="w-4 h-4" aria-hidden="true" />
              </button>

              {sourceText.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    translateAbortRef.current?.abort();
                    playbackController.stopAll();
                    setSourceText("");
                    setTranslatedText(null);
                    setTransliteration(null);
                    setEnglishMeaning(null);
                    setIsUntranslated(false);
                    setFallbackReason(null);
                    setErrorMessage(null);
                  }}
                  className="min-w-[44px] min-h-[44px] rounded-sm text-muted-foreground hover:text-destructive hover:bg-surface-subtle border border-border flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title="Clear input"
                  aria-label="Clear input text"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {isTranslating && (
                <button
                  type="button"
                  data-testid="cancel-translate-btn"
                  onClick={handleCancelTranslation}
                  className="min-h-[44px] px-3 py-2 text-xs font-semibold rounded-sm border border-border-strong bg-card text-foreground hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Cancel
                </button>
              )}

              <button
                type="button"
                data-testid="translate-submit-btn"
                onClick={() => handleTranslate()}
                disabled={isTranslating || !sourceText.trim()}
                className="min-h-[44px] px-4 py-2 text-xs font-bold rounded-sm bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 transition-colors inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {isTranslating ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                    <span>Translating...</span>
                  </>
                ) : (
                  <>
                    <span>Translate to {targetCap.name}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT PANE: TRANSLATION RESULT AREA */}
        <div className="p-4 sm:p-5 flex flex-col justify-between bg-surface-elevated space-y-4">
          <div className="flex-1 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-brand-ink">{targetCap.name} Translation</span>
                <span>({targetCap.nativeName})</span>
              </div>
              {providerBadgeLabel && (
                <span
                  data-testid="translation-provider-badge"
                  className={`text-[11px] font-mono px-2 py-0.5 rounded-xs border ${
                    isUntranslated
                      ? "bg-status-warning-bg text-status-warning border-status-warning/35"
                      : "bg-card text-brand-ink border-border"
                  }`}
                >
                  {providerBadgeLabel}
                </span>
              )}
            </div>

            {/* ERROR DISPLAY */}
            {errorMessage && (
              <div
                role="alert"
                className="p-3 rounded-sm bg-destructive/10 border border-destructive/30 text-xs text-foreground flex items-start justify-between gap-2"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <div className="font-semibold text-destructive">Translation Error</div>
                    <div>{errorMessage}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleTranslate()}
                  className="min-h-[34px] px-2.5 py-1 rounded-sm border border-border-strong bg-card text-brand-ink font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* HONEST DEGRADED / UNTRANSLATED WARNING */}
            {translatedText && !isTranslating && (isUntranslated || translationStatus === "partial_translation") && (
              <div
                role="status"
                data-testid="translation-degraded-banner"
                className="p-3 rounded-sm bg-status-warning-bg border border-status-warning/35 text-xs text-foreground flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="font-semibold text-status-warning">
                    {isUntranslated
                      ? "Live translation unavailable; original text kept"
                      : "Partial offline trade match"}
                  </div>
                  <p className="text-muted-foreground mt-0.5">
                    {fallbackReason ||
                      "This phrase was not fully translated. Check wording with the worker directly."}
                  </p>
                </div>
              </div>
            )}

            {/* EMPTY STATE */}
            {!translatedText && !isTranslating && !errorMessage && (
              <div className="h-48 flex flex-col items-center justify-center text-center p-6 border border-dashed border-border-strong rounded-sm bg-card">
                <Languages className="w-7 h-7 text-muted-foreground mb-2" aria-hidden="true" />
                <p className="text-sm font-semibold text-brand-ink">Ready to translate</p>
                <p className="text-xs text-muted-foreground max-w-xs mt-1">
                  Enter or speak text on the left to view the native script, Roman pronunciation guide, and English meaning.
                </p>
              </div>
            )}

            {/* TRANSLATION LOADING SKELETON */}
            {isTranslating && (
              <div className="space-y-3 py-6" aria-busy="true" aria-label="Loading translation">
                <div className="h-6 bg-muted rounded-xs w-3/4 animate-pulse" />
                <div className="h-4 bg-muted rounded-xs w-1/2 animate-pulse" />
                <div className="h-4 bg-muted rounded-xs w-5/6 animate-pulse" />
              </div>
            )}

            {/* STRUCTURED TRANSLATION OUTPUT SECTIONS */}
            {translatedText && !isTranslating && (
              <div className="space-y-3.5">
                {/* SECTION A: NATIVE SCRIPT TRANSLATION */}
                <div className="p-3.5 rounded-sm bg-card border border-border space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                    <span className="text-brand-ink uppercase tracking-wider">
                      A. Native Script ({targetCap.name})
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(translatedText, "native")}
                      className="min-w-[36px] min-h-[36px] rounded-xs hover:text-brand-ink hover:bg-surface-subtle flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      title="Copy native script"
                      aria-label="Copy native script translation"
                    >
                      {copiedKey === "native" ? (
                        <Check className="w-4 h-4 text-status-success" aria-hidden="true" />
                      ) : (
                        <Copy className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  <div
                    data-testid="translated-native-output"
                    lang={targetLang}
                    dir={targetCap.direction}
                    className="text-base sm:text-lg font-medium text-foreground leading-relaxed"
                  >
                    {translatedText}
                  </div>

                  <AudioChannelBar
                    channel="translated"
                    title={`Listen in ${targetCap.name}`}
                    subtitle={`${targetCap.name} audio`}
                    status={channelStatuses.translated}
                    onPlay={() => handlePlayChannel("translated")}
                    onPlayServerAudio={() => handlePlayServerAudio("translated")}
                    onPause={() => handlePauseChannel("translated")}
                    onResume={() => handleResumeChannel("translated")}
                    onStop={() => handleStopChannel("translated")}
                    onReplay={() => handleReplayChannel("translated")}
                    onSpeedChange={(speed) => handleSpeedChange("translated", speed)}
                    onVoiceChange={(voice) => handleVoiceChange("translated", voice)}
                  />
                </div>

                {/* SECTION B: ROMAN TRANSLITERATION */}
                <div className="p-3.5 rounded-sm bg-card border border-border space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                    <span className="text-brand-ink uppercase tracking-wider">
                      B. Roman Pronunciation
                    </span>
                    {transliteration && (
                      <button
                        type="button"
                        onClick={() => copyToClipboard(transliteration, "translit")}
                        className="min-w-[36px] min-h-[36px] rounded-xs hover:text-brand-ink hover:bg-surface-subtle flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        title="Copy pronunciation"
                        aria-label="Copy Roman pronunciation"
                      >
                        {copiedKey === "translit" ? (
                          <Check className="w-4 h-4 text-status-success" aria-hidden="true" />
                        ) : (
                          <Copy className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>

                  <div className="text-sm font-medium text-brand-ink italic">
                    {transliteration ||
                      (transliterationAvailable
                        ? "Transliteration unavailable"
                        : "Not applicable for Latin script")}
                  </div>

                  {transliteration && (
                    <AudioChannelBar
                      channel="transliteration"
                      title="Pronunciation Audio"
                      subtitle="Phonetic guide (English voice)"
                      status={channelStatuses.transliteration}
                      compact
                      onPlay={() => handlePlayChannel("transliteration")}
                      onPause={() => handlePauseChannel("transliteration")}
                      onResume={() => handleResumeChannel("transliteration")}
                      onStop={() => handleStopChannel("transliteration")}
                      onReplay={() => handleReplayChannel("transliteration")}
                      onSpeedChange={(speed) => handleSpeedChange("transliteration", speed)}
                      onVoiceChange={(voice) => handleVoiceChange("transliteration", voice)}
                    />
                  )}
                </div>

                {/* SECTION C: ENGLISH MEANING */}
                <div className="p-3.5 rounded-sm bg-surface-subtle border border-border space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                    <span className="text-brand-ink uppercase tracking-wider">
                      C. English Meaning
                    </span>
                    {englishMeaning && englishMeaning !== "English meaning unavailable" && (
                      <button
                        type="button"
                        onClick={() => copyToClipboard(englishMeaning, "meaning")}
                        className="min-w-[36px] min-h-[36px] rounded-xs hover:text-brand-ink hover:bg-card flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        title="Copy English meaning"
                        aria-label="Copy English meaning"
                      >
                        {copiedKey === "meaning" ? (
                          <Check className="w-4 h-4 text-status-success" aria-hidden="true" />
                        ) : (
                          <Copy className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>
                  <div className="text-xs sm:text-sm text-foreground">
                    {englishMeaning || (englishMeaningAvailable ? "English meaning unavailable" : "English meaning unavailable")}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ACTION BUTTONS & CONFIDENCE */}
          {translatedText && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-divider">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={copyAll}
                  className="min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-sm border border-border-strong bg-card hover:bg-surface-subtle text-brand-ink inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {copiedKey === "all" ? (
                    <Check className="w-3.5 h-3.5 text-status-success" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedKey === "all" ? "Copied All" : "Copy All Results"}</span>
                </button>

                {anyAudioPlaying && (
                  <button
                    type="button"
                    onClick={() => playbackController.stopAll()}
                    className="min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-sm border border-border-strong bg-surface-subtle hover:bg-card text-brand-ink inline-flex items-center gap-1.5"
                  >
                    <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Stop All Audio</span>
                  </button>
                )}
              </div>

              {confidenceScore !== null && (
                <div className="text-xs text-muted-foreground font-mono tabular-nums flex items-center gap-1">
                  <span>Confidence:</span>
                  <span className="font-bold text-brand-ink">{Math.round(confidenceScore * 100)}%</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 4. TRANSLATION HISTORY DRAWER */}
      {showHistory && (
        <div className="border-t border-border bg-surface-elevated p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-brand-ink" aria-hidden="true" />
              <h2 className="font-bold text-sm text-brand-ink">Recent Translations</h2>
            </div>
            {historyItems.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className="min-h-[36px] px-2 text-xs text-destructive hover:underline inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear History</span>
              </button>
            )}
          </div>

          {historyItems.length === 0 ? (
            <p className="text-xs text-muted-foreground">No recent translations stored on this device.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto pr-1">
              {historyItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    playbackController.stopAll();
                    setSourceText(item.sourceText);
                    setSourceLang(item.sourceLanguage);
                    setTargetLang(item.targetLanguage);
                    setTranslatedText(item.translatedText);
                    setTransliteration(item.transliteration || null);
                    setEnglishMeaning(item.englishMeaning || null);
                    setShowHistory(false);
                  }}
                  className="text-left p-3 rounded-sm bg-card border border-border hover:border-border-strong text-xs transition-colors space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
                    <span>
                      {ALL_TRANSLATION_CAPABILITIES[item.sourceLanguage]?.name || item.sourceLanguage} to{" "}
                      {ALL_TRANSLATION_CAPABILITIES[item.targetLanguage]?.name || item.targetLanguage}
                    </span>
                    <span>{new Date(item.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                  <div className="font-medium text-foreground truncate">&ldquo;{item.sourceText}&rdquo;</div>
                  <div className="text-brand-ink font-semibold truncate">{item.translatedText}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
