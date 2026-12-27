/**
 * KAAMSETU — Voice Engine TTS API Route
 * Endpoint: /api/voice/tts
 */

import { NextRequest, NextResponse } from "next/server";
import { createZeroArgApiHandler, parseJsonBody } from "@/server/http/api-handler";
import { TranslationDomainService } from "@/server/services/translation.service";
import { ttsSynthesisRequestSchema } from "@/schemas/translation.schema";
import { TTSRequest } from "@/lib/voice/types";
import { ValidationError } from "@/lib/errors";
import { ZodError } from "zod";

export const GET = createZeroArgApiHandler(
  async () => {
    const providers = TranslationDomainService.getTtsProviderStatus();
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      providers,
      data: {
        providers,
      },
    });
  },
  { route: "/api/voice/tts" }
);

export async function POST(req: NextRequest) {
  try {
    const input = await parseJsonBody(req, ttsSynthesisRequestSchema, { maxBytes: 16 * 1024 });
    const result = await TranslationDomainService.synthesizeSpeech(input as unknown as TTSRequest);

    return NextResponse.json({
      timestamp: new Date().toISOString(),
      ...result,
      success: true,
      fallbackReason: result.error,
    });
  } catch (error: unknown) {
    if (error instanceof ZodError || error instanceof ValidationError) {
      return NextResponse.json(
        {
          success: false,
          audioGenerated: false,
          error: "Text is required. Text parameter is required for speech synthesis.",
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        audioGenerated: false,
        error: "Speech synthesis failed",
        fallbackToBrowser: true,
      },
      { status: 500 }
    );
  }
}
