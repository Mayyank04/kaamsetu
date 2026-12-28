/**
 * KAAMSETU — Translation & Voice Synthesis Domain Service
 * Orchestrates multilingual translation feedback and TTS provider operations.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { translationService } from "@/lib/translation/service";
import { TTSProviderService } from "@/lib/voice/tts-provider";
import { TTSRequest } from "@/lib/voice/types";
import { TranslationFeedbackInput } from "@/schemas/translation.schema";

assertServerOnly("src/server/services/translation.service");

export class TranslationDomainService {
  public static async submitFeedback(input: TranslationFeedbackInput) {
    return translationService.submitFeedback(input as unknown as Parameters<typeof translationService.submitFeedback>[0]);
  }

  public static getTtsProviderStatus() {
    return TTSProviderService.getProvidersStatus();
  }

  public static async synthesizeSpeech(request: TTSRequest) {
    return TTSProviderService.synthesize(request);
  }
}
