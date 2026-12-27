import { GoogleGenAI } from "@google/genai";
import { env, isConfigured } from "@/lib/env";
import { assertServerOnly } from "@/server/guard/server-only";
import { logger } from "@/lib/security/privacy-logger";
import {
  AI_NON_PRIVILEGED_SECURITY_RULES,
  detectPromptInjectionSignals,
  executeWithBoundedRetry,
  sanitizeAiInputText,
  stripPromptInjectionDirectives,
  validateAndSanitizeSkillExtraction,
  wrapUntrustedUserData,
} from "@/server/domain/ai-guardrails";
import { getGeminiModelCandidates } from "@/lib/gemini/onboarding-extractor";

assertServerOnly("src/lib/gemini/client");

let geminiInstance: GoogleGenAI | null = null;
let geminiInstanceKey: string | null = null;

export function getGeminiClient(): GoogleGenAI {
  const activeKey = process.env.GEMINI_API_KEY?.trim() || env.GEMINI_API_KEY || "";
  if (!geminiInstance || geminiInstanceKey !== activeKey) {
    geminiInstance = new GoogleGenAI({
      apiKey: activeKey,
    });
    geminiInstanceKey = activeKey;
  }
  return geminiInstance;
}

export interface VoiceSkillExtractionResult {
  name: string;
  primaryTrade: string;
  secondarySkills: string[];
  yearsOfExperience: number;
  spokenLanguages: string[];
  equipmentHandled: string[];
  recentProjectsSummary: string;
  recommendedCertifications: string[];
  confidenceScore: number;
  extractionMethod: "gemini_ai" | "deterministic_parser";
  requiresUserConfirmation: true;
  promptInjectionFiltered?: boolean;
}

/**
 * System prompt configuring Gemini as the Sovereign Trust Skill Extractor
 * for Indian blue-collar and skilled trade workers.
 */
export const SKILL_EXTRACTOR_SYSTEM_PROMPT = `
You are the AI Skill & Identity Architect for KAAMSETU, India's digital skill identity platform.
Your mission is to read spoken worker testimonies (often in Hinglish, Assamese, Hindi, Bengali, Tamil, Telugu, Marathi, or English)
and extract a draft structured trade profile that the worker MUST review and confirm before saving.

${AI_NON_PRIVILEGED_SECURITY_RULES}

Extract ONLY these allowed JSON fields:
- name: Worker full name if stated, otherwise "Craftsperson"
- primaryTrade: Standardized trade/craft title
- secondarySkills: Array of stated skills (max 12)
- yearsOfExperience: Integer years of stated hands-on experience (0 if not stated)
- spokenLanguages: Array of languages mentioned or used
- equipmentHandled: Array of specific tools/equipment explicitly mentioned
- recentProjectsSummary: Brief factual summary of stated work without embellishment
- recommendedCertifications: Optional relevant NCO/NSQF training suggestions (never claim already certified)
- confidenceScore: Float 0.0 to 1.0

Always output strictly valid JSON with no markdown wrapper and no extra fields.
`.trim();

/**
 * Parses spoken audio transcript into a schema-validated draft worker profile.
 * Always requires explicit user confirmation before any profile persistence.
 */
export async function extractSkillsFromTranscript(
  rawTranscript: string,
  options?: { signal?: AbortSignal }
): Promise<VoiceSkillExtractionResult> {
  const sanitizedInput = sanitizeAiInputText(rawTranscript, 5000);
  const injection = detectPromptInjectionSignals(sanitizedInput);
  const safeTranscript = injection.suspicious
    ? stripPromptInjectionDirectives(sanitizedInput) || sanitizedInput
    : sanitizedInput;

  if (!isConfigured.gemini) {
    return extractFaithfulVoiceProfile(safeTranscript, injection.suspicious);
  }

  const ai = getGeminiClient();
  const prompt = `${SKILL_EXTRACTOR_SYSTEM_PROMPT}\n\n${wrapUntrustedUserData("spoken_worker_testimony", safeTranscript, 5000)}\n\nReturn strictly a JSON object matching the allowed fields.`;

  const candidates = getGeminiModelCandidates();
  let lastError: unknown = null;

  for (const model of candidates) {
    if (options?.signal?.aborted) {
      throw Object.assign(new Error("Skill extraction cancelled by caller."), { name: "AbortError" });
    }

    try {
      const rawText = await executeWithBoundedRetry(
        async () => {
          const response = await ai.models.generateContent({
            model,
            contents: prompt,
          });
          return response.text || "{}";
        },
        {
          timeoutMs: 7000,
          maxRetries: 1,
          backoffMs: 500,
          signal: options?.signal,
        }
      );

      const cleaned = rawText.replace(/```json\n?|```/g, "").trim();
      const parsed = JSON.parse(cleaned);
      const validated = validateAndSanitizeSkillExtraction(parsed, "gemini_ai", injection.suspicious);

      if (validated) {
        return validated;
      }
    } catch (err: unknown) {
      lastError = err;
      if ((err as { name?: string })?.name === "AbortError") {
        throw err;
      }
      const status = (err as { status?: number })?.status;
      if (status === 400 || status === 401 || status === 403) {
        logger.warn("[GEMINI_CLIENT_AUTH_OR_BAD_REQ] Skipping remaining live Gemini candidates", { model, status });
        break;
      }
      logger.warn("[GEMINI_CLIENT_MODEL_FAILED] Trying next model candidate", { model, status });
    }
  }

  logger.warn("[GEMINI_SKILL_FALLBACK] Returning deterministic non-invention draft profile", {
    reason: lastError instanceof Error ? lastError.message : "models_unavailable",
  });
  return extractFaithfulVoiceProfile(safeTranscript, injection.suspicious);
}

/**
 * Parses spoken testimony deterministically without fabricating identities or unearned badges.
 */
function extractFaithfulVoiceProfile(
  transcript: string,
  promptInjectionFiltered: boolean
): VoiceSkillExtractionResult {
  const clean = stripPromptInjectionDirectives(transcript) || transcript.trim();
  const lower = clean.toLowerCase();

  let trade = "Skilled Tradesperson";
  if (lower.includes("electric") || lower.includes("बिजली") || lower.includes("वायरिंग") || lower.includes("wiring") || clean.includes("ৱায়াৰিং")) {
    trade = "Electrician & Wireman";
  } else if (lower.includes("carpent") || lower.includes("बढ़ई") || lower.includes("लकड़ी") || lower.includes("furniture") || clean.includes("কাঠমিস্ত্ৰী")) {
    trade = "Carpenter & Woodworker";
  } else if (lower.includes("plumb") || lower.includes("नल") || lower.includes("पाइप") || lower.includes("pipe") || clean.includes("প্লাম্বাৰ")) {
    trade = "Plumber & Sanitary Technician";
  } else if (lower.includes("mason") || lower.includes("मिस्त्री") || lower.includes("civil") || lower.includes("construction")) {
    trade = "Mason & Civil Craftsman";
  } else if (lower.includes("solar") || lower.includes("सौर") || clean.includes("সৌৰ")) {
    trade = "Solar Panel Technician";
  } else if (lower.includes("diesel") || lower.includes("battery") || lower.includes("automotive") || lower.includes("ev")) {
    trade = "Automotive & EV Technician";
  }

  const yrMatch = clean.match(/(\d+)\s*(?:saal|years|yrs|साल|বছৰ|বছর)/i);
  const years = yrMatch ? parseInt(yrMatch[1], 10) : 0;

  const equipment: string[] = [];
  if (lower.includes("bosch")) equipment.push("Bosch Diagnostic & Power Tools");
  if (lower.includes("megger")) equipment.push("Megger Insulation Tester");
  if (lower.includes("multimeter")) equipment.push("Digital Multimeter");

  return {
    name: "Craftsperson",
    primaryTrade: trade,
    secondarySkills: ["Vocational Trade Practice"],
    yearsOfExperience: Math.min(60, Math.max(0, years)),
    spokenLanguages: ["Hindi", "English"],
    equipmentHandled: equipment,
    recentProjectsSummary: "Self-declared vocational testimony awaiting worker review and confirmation.",
    recommendedCertifications: [],
    confidenceScore: 0.7,
    extractionMethod: "deterministic_parser",
    requiresUserConfirmation: true,
    promptInjectionFiltered,
  };
}
