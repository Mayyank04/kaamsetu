"use client";

import * as React from "react";
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Volume2,
  ChevronDown,
  SlidersHorizontal,
  AlertCircle,
  HelpCircle,
  Radio,
} from "lucide-react";
import {
  AudioChannel,
  PlaybackSpeed,
  ChannelPlaybackStatus,
  VoiceInfo,
  SUPPORTED_PLAYBACK_SPEEDS,
} from "@/lib/voice/types";
import { previewVoice } from "@/lib/voice/voice-selection";

interface AudioChannelBarProps {
  channel: AudioChannel;
  title: string;
  subtitle?: string;
  status: ChannelPlaybackStatus;
  disabled?: boolean;
  compact?: boolean;
  onPlay: () => void;
  onPlayServerAudio?: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onReplay: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onVoiceChange: (voice: VoiceInfo) => void;
  onDisambiguate?: (langCode: string) => void;
}

export function AudioChannelBar({
  channel,
  title,
  subtitle,
  status,
  disabled = false,
  compact = false,
  onPlay,
  onPlayServerAudio,
  onPause,
  onResume,
  onStop,
  onReplay,
  onSpeedChange,
  onVoiceChange,
  onDisambiguate,
}: AudioChannelBarProps) {
  const [isVoicePickerOpen, setIsVoicePickerOpen] = React.useState(false);
  const [previewingVoiceId, setPreviewingVoiceId] = React.useState<string | null>(null);
  const previewPlayerRef = React.useRef<{ stop: () => void } | null>(null);

  const isSpeaking = status.state === "speaking";
  const isPaused = status.state === "paused";
  const isLoading = status.state === "loading";

  const handlePreviewVoice = (v: VoiceInfo, e: React.MouseEvent) => {
    e.stopPropagation();
    if (previewPlayerRef.current) {
      previewPlayerRef.current.stop();
    }
    if (previewingVoiceId === v.id) {
      setPreviewingVoiceId(null);
      return;
    }
    setPreviewingVoiceId(v.id);
    const player = previewVoice(v, undefined, status.speed);
    previewPlayerRef.current = player;
    setTimeout(() => {
      setPreviewingVoiceId(null);
    }, 2500);
  };

  React.useEffect(() => {
    return () => {
      if (previewPlayerRef.current) {
        previewPlayerRef.current.stop();
      }
    };
  }, []);

  return (
    <div
      data-audio-channel={channel}
      className={`rounded-sm border border-border bg-surface-elevated transition-colors ${
        isSpeaking ? "border-brand-ink bg-surface-subtle" : ""
      } ${compact ? "p-2.5" : "p-3"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* LEFT: Channel Title & Playback Controls */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5">
            {isSpeaking ? (
              <button
                type="button"
                onClick={onPause}
                disabled={disabled}
                className="min-w-[44px] min-h-[44px] rounded-full bg-primary text-primary-foreground hover:opacity-90 flex items-center justify-center transition-colors active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Pause playback"
                aria-label={`Pause ${title}`}
              >
                <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
              </button>
            ) : isPaused ? (
              <button
                type="button"
                onClick={onResume}
                disabled={disabled}
                className="min-w-[44px] min-h-[44px] rounded-full bg-primary text-primary-foreground hover:opacity-90 flex items-center justify-center transition-colors active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Resume playback"
                aria-label={`Resume ${title}`}
              >
                <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onPlay}
                disabled={disabled || isLoading}
                className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  disabled
                    ? "bg-muted text-muted-foreground cursor-not-allowed"
                    : "bg-primary text-primary-foreground hover:opacity-90"
                }`}
                title={`Listen to ${title}`}
                aria-label={`Listen to ${title}`}
              >
                {isLoading ? (
                  <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                )}
              </button>
            )}

            {(isSpeaking || isPaused || isLoading) && (
              <button
                type="button"
                onClick={onStop}
                className="min-w-[40px] min-h-[40px] rounded-sm border border-border-strong bg-card hover:bg-surface-subtle text-brand-ink flex items-center justify-center transition-colors active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Stop audio playback"
                aria-label={`Stop ${title}`}
              >
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              </button>
            )}

            {!isSpeaking && !isPaused && !isLoading && status.text && (
              <button
                type="button"
                onClick={onReplay}
                disabled={disabled}
                className="min-w-[40px] min-h-[40px] rounded-sm border border-border bg-card hover:bg-surface-subtle text-muted-foreground hover:text-brand-ink flex items-center justify-center transition-colors active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Replay from start"
                aria-label={`Replay ${title}`}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold text-brand-ink tracking-wide truncate">
                {title}
              </span>
              {status.audioSource === "server_wav" && (isSpeaking || isLoading) && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-xs bg-status-success-bg text-status-success border border-status-success/25">
                  WAV Audio
                </span>
              )}
              {isSpeaking && (
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded-xs bg-surface-subtle text-brand-ink border border-border"
                  aria-live="polite"
                >
                  <Volume2 className="w-3 h-3" aria-hidden="true" />
                  <span>Playing</span>
                </span>
              )}
            </div>
            {subtitle && (
              <div className="text-xs text-muted-foreground truncate">
                {subtitle}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Server Audio Option, Speed Controls & Voice Selection */}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
          {onPlayServerAudio && (
            <button
              type="button"
              onClick={onPlayServerAudio}
              disabled={disabled || isLoading}
              className="min-h-[36px] px-2.5 py-1 rounded-sm border border-border-strong bg-card hover:bg-surface-subtle text-brand-ink text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title="Play verified server WAV speech audio"
            >
              <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>HD Audio</span>
            </button>
          )}

          {/* SPEED SELECTOR PILLS */}
          <div
            className="flex flex-wrap items-center rounded-sm border border-border bg-card p-0.5 max-w-full"
            role="group"
            aria-label={`${title} playback speed`}
          >
            {SUPPORTED_PLAYBACK_SPEEDS.map((s) => {
              const isSelected = status.speed === s.value;
              return (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => onSpeedChange(s.value)}
                  className={`min-h-[32px] px-1.5 py-0.5 rounded-xs text-[11px] font-mono tabular-nums transition-colors font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    isSelected
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground"
                  }`}
                  title={s.desc}
                  aria-pressed={isSelected}
                >
                  {s.label}
                </button>
              );
            })}
          </div>

          {/* VOICE SELECTOR DROPDOWN */}
          {status.availableVoices.length > 0 && (
            <div className="relative max-w-full">
              <button
                type="button"
                onClick={() => setIsVoicePickerOpen(!isVoicePickerOpen)}
                className="min-h-[36px] max-w-full flex items-center gap-1 px-2 py-1 rounded-sm border border-border bg-card hover:border-border-strong text-xs font-medium text-brand-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Select installed browser voice"
                aria-expanded={isVoicePickerOpen}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden lg:inline max-w-[96px] truncate">
                  {status.selectedVoice?.name.replace(/Google|Microsoft|Apple/i, "").trim() || "Voice"}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
              </button>

              {isVoicePickerOpen && (
                <div className="absolute right-0 top-full mt-1 z-50 w-64 max-w-[calc(100vw-2rem)] max-h-64 overflow-y-auto rounded-md bg-card border border-border shadow-sovereign-md p-1.5">
                  <div className="px-2 py-1 text-[11px] font-semibold text-muted-foreground border-b border-divider mb-1 flex items-center justify-between">
                    <span>Device voices ({status.availableVoices.length})</span>
                    <span className="text-[10px] text-brand-ink">Preview</span>
                  </div>
                  {status.availableVoices.map((v) => {
                    const isSelected = status.selectedVoice?.id === v.id;
                    const isPreviewing = previewingVoiceId === v.id;
                    return (
                      <div
                        key={v.id}
                        onClick={() => {
                          onVoiceChange(v);
                          setIsVoicePickerOpen(false);
                        }}
                        className={`w-full text-left px-2 py-2 rounded-xs text-xs flex items-center justify-between transition-colors cursor-pointer ${
                          isSelected ? "bg-surface-subtle font-bold text-brand-ink" : "text-foreground hover:bg-surface-elevated"
                        }`}
                      >
                        <div className="truncate pr-1">
                          <div className="truncate font-medium">{v.name}</div>
                          <div className="text-[11px] text-muted-foreground font-mono">{v.bcp47}</div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => handlePreviewVoice(v, e)}
                            className="p-1.5 rounded-xs bg-surface-subtle hover:bg-primary text-brand-ink hover:text-primary-foreground transition-colors"
                            title="Preview this voice"
                            aria-label={`Preview voice ${v.name}`}
                          >
                            {isPreviewing ? (
                              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                            )}
                          </button>

                          {v.isNatural && (
                            <span className="px-1.5 py-0.5 rounded-xs bg-secondary/40 text-brand-ink text-[10px] font-semibold">
                              Natural
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* LANGUAGE DISAMBIGUATION BANNER */}
      {status.isLanguageAmbiguous && status.disambiguationCandidates && status.disambiguationCandidates.length > 1 && (
        <div className="mt-2.5 p-2.5 rounded-sm bg-status-warning-bg border border-status-warning/30 text-xs text-foreground flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-status-warning shrink-0" aria-hidden="true" />
            <span>
              Script: <strong>{status.scriptName}</strong>. Choose the exact language for clearer pronunciation:
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {status.disambiguationCandidates.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => onDisambiguate?.(c.code)}
                className="min-h-[34px] px-2.5 py-1 rounded-sm bg-card border border-border-strong text-brand-ink hover:bg-primary hover:text-primary-foreground transition-colors font-semibold text-xs"
              >
                {c.nativeName} ({c.name})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* TRANSPARENT CROSS-DIALECT FALLBACK NOTICE */}
      {status.isCrossDialectFallback && status.fallbackNote && (
        <div className="mt-2 text-xs text-muted-foreground bg-card border border-border rounded-sm px-2.5 py-1.5 flex items-start gap-1.5">
          <AlertCircle className="w-4 h-4 text-brand-ink shrink-0 mt-0.5" aria-hidden="true" />
          <span>{status.fallbackNote}</span>
        </div>
      )}

      {/* ERROR NOTICE */}
      {status.error && (
        <div
          role="alert"
          className="mt-2 text-xs text-status-warning bg-status-warning-bg border border-status-warning/30 rounded-sm px-2.5 py-1.5"
        >
          {status.error}
        </div>
      )}
    </div>
  );
}
