"use client";

import * as React from "react";
import { Mic, MicOff, Square, Play, RefreshCw, AlertCircle, FileText } from "lucide-react";
import { SupportedLanguageCode } from "@/schemas/onboarding.schema";
import { ONBOARDING_I18N } from "@/lib/i18n/onboarding";
import { Button } from "@/components/ui/button";
import { getSpeechBCP47Tag } from "@/lib/translation/speech";

interface AudioRecorderProps {
  language: SupportedLanguageCode;
  transcript: string;
  onChangeTranscript: (text: string) => void;
  onAnalyze: () => void;
  isAnalyzing: boolean;
  inputMode: "voice" | "text";
}

// Browser SpeechRecognition interface
interface SpeechRecognitionEvent {
  resultIndex: number;
  results: {
    [index: number]: {
      [index: number]: {
        transcript: string;
      };
      isFinal: boolean;
    };
    length: number;
  };
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: (event: SpeechRecognitionEvent) => void;
  onerror: (event: unknown) => void;
  onend: () => void;
}

export function AudioRecorder({
  language,
  transcript,
  onChangeTranscript,
  onAnalyze,
  isAnalyzing,
  inputMode,
}: AudioRecorderProps) {
  const i18n = ONBOARDING_I18N[language];
  const [isRecording, setIsRecording] = React.useState(false);
  const [recordingSeconds, setRecordingSeconds] = React.useState(0);
  const [speechSupported, setSpeechSupported] = React.useState<boolean>(true);
  const [activeMode, setActiveMode] = React.useState<"voice" | "text">(inputMode);
  const [micError, setMicError] = React.useState<string | null>(null);

  const recognitionRef = React.useRef<SpeechRecognitionInstance | null>(null);
  const timerRef = React.useRef<NodeJS.Timeout | null>(null);
  const onChangeTranscriptRef = React.useRef(onChangeTranscript);
  onChangeTranscriptRef.current = onChangeTranscript;

  const speechBcp47 = getSpeechBCP47Tag(language);
  const languageSpeechSupported = Boolean(speechBcp47);

  React.useEffect(() => {
    // Check Web Speech API availability AND whether the selected language has a real BCP-47 speech model
    const SpeechRecognitionClass =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionInstance }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionInstance }).webkitSpeechRecognition;

    if (!SpeechRecognitionClass || !speechBcp47) {
      setSpeechSupported(false);
      setActiveMode("text");
      return;
    }

    setSpeechSupported(true);

    try {
      const recognition = new SpeechRecognitionClass();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = speechBcp47;

      recognition.onresult = (event: SpeechRecognitionEvent) => {
        let currentTranscript = "";
        for (let i = 0; i < event.results.length; i++) {
          currentTranscript += event.results[i][0].transcript + " ";
        }
        if (currentTranscript.trim()) {
          onChangeTranscriptRef.current(currentTranscript.trim());
        }
      };

      recognition.onerror = (event: unknown) => {
        setIsRecording(false);
        const errType = (event as { error?: string })?.error || "unknown";
        if (errType === "not-allowed" || errType === "permission-denied") {
          setMicError(
            language === "as"
              ? "মাইক্ৰ'ফ'ন অনুমতি পোৱা নগ'ল। ব্ৰাউজাৰ ছেটিংছত মাইকৰ অনুমতি দিয়ক বা তলত লিখক।"
              : language === "hi"
              ? "माइक्रोफोन की अनुमति नहीं मिली। कृपया ब्राउज़र सेटिंग्स में अनुमति दें या नीचे लिखें।"
              : "Microphone permission was denied. Please allow microphone access or type below."
          );
        } else if (errType === "no-speech") {
          setMicError(
            language === "as"
              ? "কোনো মাত ধৰা নপৰিল। অনুগ্ৰহ কৰি মাইকৰ ওচৰত স্পষ্টকৈ কওক।"
              : language === "hi"
              ? "कोई आवाज नहीं सुनाई दी। कृपया माइक के पास स्पष्ट रूप से बोलें।"
              : "No speech detected. Please speak closer to the microphone."
          );
        }
      };

      recognition.onend = () => {
        setIsRecording(false);
      };

      recognitionRef.current = recognition;
    } catch {
      setSpeechSupported(false);
      setActiveMode("text");
    }

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.abort();
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [language, speechBcp47]);

  const toggleRecording = () => {
    setMicError(null);
    if (!speechSupported || !speechBcp47) {
      setActiveMode("text");
      return;
    }

    if (isRecording) {
      // Stop
      if (recognitionRef.current) recognitionRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
    } else {
      // Start
      try {
        if (recognitionRef.current) {
          recognitionRef.current.lang = speechBcp47;
          recognitionRef.current.start();
        }
        setIsRecording(true);
        setRecordingSeconds(0);
        timerRef.current = setInterval(() => {
          setRecordingSeconds((prev) => prev + 1);
        }, 1000);
      } catch {
        // Fall back to text if microphone permission denied
        setSpeechSupported(false);
        setActiveMode("text");
      }
    }
  };

  const handleLoadSample = (sampleText: string) => {
    onChangeTranscript(sampleText);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      {/* Speech Support Warning if voice recognition unavailable */}
      {!speechSupported && (
        <div className="rounded-sm bg-status-warning-bg border border-status-warning/30 p-4 flex items-start gap-3 text-xs text-status-warning">
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <strong className="block font-semibold">
              {!languageSpeechSupported
                ? `Browser voice input is not available for ${language.toUpperCase()}`
                : "Browser voice recognition not detected"}
            </strong>
            <p className="leading-relaxed text-foreground">
              {!languageSpeechSupported
                ? "Most browsers do not ship a speech recognition model for this regional language yet. Type or paste your trade details below, or load a sample description."
                : "Your browser does not expose the Web Speech API. Type or paste your craft details below, or load a sample testimony to continue."}
            </p>
          </div>
        </div>
      )}

      {/* Voice Attestation Controls Box */}
      {activeMode === "voice" && speechSupported && (
        <div className="rounded-md border border-border bg-card p-4 sm:p-6 shadow-sovereign-sm text-center space-y-6">
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-ink">
              {isRecording ? i18n.recordingActive : i18n.recordPrompt}
            </span>
            <div className="font-mono text-2xl font-bold text-brand-ink tabular-nums">
              {formatTimer(recordingSeconds)}
            </div>
          </div>

          {/* Central Recording Pulse Button */}
          <div className="flex justify-center items-center py-4">
            <button
              onClick={toggleRecording}
              className={`relative flex h-24 w-24 items-center justify-center rounded-full transition-all duration-300 focus:outline-none select-none ${
                isRecording
                  ? "bg-terracotta text-white ring-8 ring-terracotta/20 animate-pulse"
                  : "bg-forest hover:bg-forest-500 text-sand shadow-sovereign-md hover:scale-105"
              }`}
              aria-label={isRecording ? i18n.stopRecording : i18n.holdToSpeak}
            >
              {isRecording ? (
                <Square className="h-8 w-8 fill-current" />
              ) : (
                <Mic className="h-10 w-10 text-sand" />
              )}
            </button>
          </div>

          {micError && (
            <div
              role="alert"
              className="rounded-sm bg-status-warning-bg border border-status-warning/35 p-3 text-xs text-foreground flex flex-wrap items-center justify-between gap-2 text-left"
            >
              <span>{micError}</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMicError(null);
                    setActiveMode("text");
                  }}
                  className="font-semibold underline text-brand-ink text-xs"
                >
                  Type instead
                </button>
                <button
                  type="button"
                  onClick={() => setMicError(null)}
                  className="font-semibold underline text-muted-foreground text-xs"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
            <span className="text-muted-foreground">
              {isRecording ? "Click square to finish speaking" : "Click mic to speak in your language"}
            </span>
            <span aria-hidden="true">•</span>
            <button
              type="button"
              onClick={() => setActiveMode("text")}
              className="text-brand-ink hover:underline font-semibold min-h-[36px]"
            >
              Switch to text typing
            </button>
          </div>
        </div>
      )}

      {/* Real-Time Transcript & Review Editor */}
      <div className="rounded-md border border-border bg-card p-4 sm:p-6 shadow-sovereign-sm space-y-4">
        <div className="flex items-center justify-between border-b border-divider pb-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-brand-ink" />
            <h3 className="font-bold text-sm text-brand-ink uppercase tracking-wide">
              {i18n.reviewTranscript}
            </h3>
          </div>
          <span className="text-xs text-muted-foreground tabular-nums">
            {transcript.trim().length} characters
          </span>
        </div>

        <textarea
          value={transcript}
          onChange={(e) => onChangeTranscript(e.target.value)}
          rows={5}
          lang={language}
          dir={language === "ur" || language === "ks" || language === "sd" ? "rtl" : "ltr"}
          placeholder={i18n.placeholderTranscript}
          aria-label={i18n.reviewTranscript}
          className="w-full rounded-sm border border-border-strong p-4 text-sm text-foreground bg-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring leading-relaxed font-sans"
        />

        {/* Quick Sample Testimonies Loader for Testing */}
        {i18n.sampleTestimonies && i18n.sampleTestimonies.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-divider">
            <span className="text-xs font-semibold text-muted-foreground block">
              Example Craft Descriptions ({language.toUpperCase()}):
            </span>
            <div className="flex flex-wrap gap-2">
              {i18n.sampleTestimonies.map((s, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleLoadSample(s.text)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-sm bg-surface-subtle hover:bg-surface-elevated text-brand-ink text-xs font-medium border border-border transition-colors"
                >
                  <Play className="h-3 w-3 shrink-0" />
                  <span>{s.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Action CTA to trigger Structured Extraction */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
        <p className="text-xs text-muted-foreground max-w-sm">
          We structure only the craft details you state above without inventing experience or credentials.
        </p>

        <Button
          type="button"
          variant="default"
          size="lg"
          onClick={() => onAnalyze()}
          disabled={isAnalyzing || transcript.trim().length < 10}
          className="font-bold h-12 px-8 w-full sm:w-auto shadow-sm"
        >
          {isAnalyzing ? (
            <>
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
              Extracting Trade Details...
            </>
          ) : (
            <>
              <FileText className="mr-2 h-4 w-4" />
              {i18n.analyzeBtn}
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
