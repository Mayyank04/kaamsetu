import { z } from "zod";

export const translationFeedbackSchema = z.object({
  originalText: z.string().trim().min(1, "originalText is required").max(4000),
  translatedText: z.string().trim().min(1, "translatedText is required").max(4000),
  rating: z.union([z.number().min(1).max(5), z.enum(["positive", "negative", "helpful", "unhelpful"])]),
  sourceLang: z.string().trim().max(24).optional(),
  targetLang: z.string().trim().max(24).optional(),
  suggestedCorrection: z.string().trim().max(4000).optional(),
  provider: z.string().trim().max(60).optional(),
});

export const translationRequestSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Text string is required for translation.")
    .max(5000, "Text exceeds maximum 5,000-character limit."),
  sourceLanguage: z.string().trim().max(24).optional().default("auto"),
  targetLanguage: z.string().trim().min(2, "Target language code is required.").max(24),
  provider: z.enum(["gemini", "bhashini", "google_cloud", "azure", "deterministic"]).optional(),
  contentType: z.string().trim().max(48).optional().default("general"),
  isPrivate: z.boolean().optional().default(false),
  includeTransliteration: z.boolean().optional().default(true),
  includeEnglishMeaning: z.boolean().optional().default(true),
});

export const languageDetectRequestSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Text string is required for language detection.")
    .max(5000, "Text exceeds maximum 5,000-character limit."),
});

export const ttsSynthesisRequestSchema = z.object({
  text: z.string().trim().min(1, "Text parameter is required for speech synthesis.").max(2000),
  languageCode: z.string().trim().max(24).optional(),
  language: z.string().trim().max(24).optional(),
  speed: z.number().min(0.5).max(2.0).optional(),
  channel: z.enum(["original", "translated", "transliteration"]).optional(),
  provider: z.enum(["auto", "google_cloud", "azure", "bhashini", "gemini"]).optional(),
  voiceGender: z.enum(["male", "female", "neutral"]).optional(),
  speakingRate: z.number().min(0.5).max(2.0).optional(),
});

export type TranslationRequestInput = z.infer<typeof translationRequestSchema>;
export type LanguageDetectRequestInput = z.infer<typeof languageDetectRequestSchema>;
export type TranslationFeedbackInput = z.infer<typeof translationFeedbackSchema>;
export type TtsSynthesisRequestInput = z.infer<typeof ttsSynthesisRequestSchema>;
