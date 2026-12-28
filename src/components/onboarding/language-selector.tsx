"use client";

import * as React from "react";
import { Mic, FileText, Check, Globe } from "lucide-react";
import { SUPPORTED_LANGUAGES, SupportedLanguageCode } from "@/schemas/onboarding.schema";
import { ONBOARDING_I18N } from "@/lib/i18n/onboarding";
import { Button } from "@/components/ui/button";

interface LanguageSelectorProps {
  selectedLanguage: SupportedLanguageCode;
  onSelectLanguage: (lang: SupportedLanguageCode) => void;
  inputMode: "voice" | "text";
  onSelectInputMode: (mode: "voice" | "text") => void;
  onContinue: () => void;
}

export function LanguageSelector({
  selectedLanguage,
  onSelectLanguage,
  inputMode,
  onSelectInputMode,
  onContinue,
}: LanguageSelectorProps) {
  const i18n = ONBOARDING_I18N[selectedLanguage] || ONBOARDING_I18N.en;

  return (
    <div className="space-y-8 max-w-2xl mx-auto">
      {/* 1. Language Selection Grid */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-brand-ink">
          <Globe className="h-4 w-4" />
          <h3 className="font-bold text-sm tracking-wide uppercase">
            {i18n.selectLanguage}
          </h3>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {SUPPORTED_LANGUAGES.map((lang) => {
            const isSelected = selectedLanguage === lang.code;
            return (
              <button
                key={lang.code}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectLanguage(lang.code)}
                className={`min-h-[56px] flex flex-col items-start p-3 rounded-sm border text-left transition-colors ${
                  isSelected
                    ? "border-primary bg-primary text-primary-foreground shadow-sovereign-sm"
                    : "border-border bg-card hover:border-border-strong text-foreground"
                }`}
              >
                <div className="flex items-center justify-between w-full gap-1">
                  <span className="text-sm font-bold leading-snug">{lang.nativeName}</span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                </div>
                <span
                  className={`text-xs mt-0.5 ${
                    isSelected ? "opacity-85" : "text-muted-foreground"
                  }`}
                >
                  {lang.name} • {lang.greeting}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Input Mode Choice (Voice vs Text) */}
      <div className="space-y-3">
        <h3 className="font-bold text-sm tracking-wide uppercase text-brand-ink">
          {i18n.chooseInputMode}
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Voice Mode */}
          <button
            type="button"
            aria-pressed={inputMode === "voice"}
            onClick={() => onSelectInputMode("voice")}
            className={`p-5 rounded-md border text-left transition-colors space-y-3 relative ${
              inputMode === "voice"
                ? "border-primary bg-card ring-2 ring-ring shadow-sovereign-sm"
                : "border-border bg-surface-elevated hover:border-border-strong"
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-sm bg-primary text-primary-foreground">
                <Mic className="h-5 w-5" />
              </div>
              {inputMode === "voice" && (
                <span className="text-xs font-bold text-brand-ink bg-surface-subtle px-2 py-0.5 rounded-xs border border-border">
                  Selected
                </span>
              )}
            </div>

            <div>
              <h4 className="font-bold text-brand-ink text-base">
                {i18n.voiceModeTitle}
              </h4>
              <p className="text-xs text-muted-foreground leading-relaxed mt-1">
                {i18n.voiceModeDesc}
              </p>
            </div>
          </button>

          {/* Text Mode */}
          <button
            type="button"
            aria-pressed={inputMode === "text"}
            onClick={() => onSelectInputMode("text")}
            className={`p-5 rounded-md border text-left transition-colors space-y-3 relative ${
              inputMode === "text"
                ? "border-primary bg-card ring-2 ring-ring shadow-sovereign-sm"
                : "border-border bg-surface-elevated hover:border-border-strong"
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-sm bg-surface-subtle text-brand-ink border border-border">
                <FileText className="h-5 w-5" />
              </div>
              {inputMode === "text" && (
                <span className="text-xs font-bold text-brand-ink bg-surface-subtle px-2 py-0.5 rounded-xs border border-border">
                  Selected
                </span>
              )}
            </div>

            <div>
              <h4 className="font-bold text-brand-ink text-base">
                {i18n.textModeTitle}
              </h4>
              <p className="text-xs text-muted-foreground leading-relaxed mt-1">
                {i18n.textModeDesc}
              </p>
            </div>
          </button>
        </div>
      </div>

      {/* Continue Action */}
      <div className="pt-2 flex justify-end">
        <Button
          type="button"
          variant="default"
          size="lg"
          onClick={onContinue}
          className="font-bold h-12 px-8 shadow-sm"
        >
          {i18n.continueBtn}
        </Button>
      </div>
    </div>
  );
}
