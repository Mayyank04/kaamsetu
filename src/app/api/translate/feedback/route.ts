import { NextResponse } from "next/server";
import { createApiHandler, parseJsonBody } from "@/server/http/api-handler";
import { TranslationDomainService } from "@/server/services/translation.service";
import { translationFeedbackSchema } from "@/schemas/translation.schema";

export const POST = createApiHandler(
  async (request) => {
    const input = await parseJsonBody(request, translationFeedbackSchema, { maxBytes: 32 * 1024 });
    const response = await TranslationDomainService.submitFeedback(input);

    return NextResponse.json({
      success: true,
      data: response,
    });
  },
  { route: "/api/translate/feedback" }
);
