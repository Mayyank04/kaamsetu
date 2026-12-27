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

export const ttsSynthesisRequestSchema = z.object({
  text: z.string().trim().min(1, "Text parameter is required for speech synthesis.").max(2000),
  languageCode: z.string().trim().max(24).optional(),
  language: z.string().trim().max(24).optional(),
  voiceGender: z.enum(["male", "female", "neutral"]).optional(),
  speakingRate: z.number().min(0.5).max(2.0).optional(),
});

export type TranslationFeedbackInput = z.infer<typeof translationFeedbackSchema>;
export type TtsSynthesisRequestInput = z.infer<typeof ttsSynthesisRequestSchema>;
