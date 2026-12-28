import { requireAdmin } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  const connectors = [
    {
      connectorId: "ondc-bpp-gateway",
      connectorName: "ONDC Beckn Gateway (BPP)",
      category: "digital_public_good",
      configured: Boolean(process.env.ONDC_SIGNING_PRIVATE_KEY && process.env.ONDC_SUBSCRIBER_ID),
      lifecycleState:
        process.env.ONDC_SIGNING_PRIVATE_KEY && process.env.ONDC_SUBSCRIBER_ID
          ? "configured"
          : "not_activated",
      liveMetricsAvailable: false,
      notes: "External ONDC council credentials not active; simulated latency benchmarks removed.",
    },
    {
      connectorId: "onest-dsep-provider",
      connectorName: "ONest DSEP Skilling & Opportunity Gateway",
      category: "digital_public_good",
      configured: Boolean(process.env.ONEST_BPP_ID && process.env.ONEST_SIGNING_KEY),
      lifecycleState:
        process.env.ONEST_BPP_ID && process.env.ONEST_SIGNING_KEY ? "configured" : "not_activated",
      liveMetricsAvailable: false,
      notes: "Pending external consortium registry credentials.",
    },
    {
      connectorId: "razorpay-billing",
      connectorName: "Razorpay Commercial Billing Gateway",
      category: "payments",
      configured: Boolean(
        process.env.ENABLE_LIVE_PAYMENTS === "true" &&
          process.env.RAZORPAY_KEY_ID?.startsWith("rzp_live_") &&
          process.env.RAZORPAY_KEY_SECRET
      ),
      lifecycleState:
        process.env.ENABLE_LIVE_PAYMENTS === "true" &&
        process.env.RAZORPAY_KEY_ID?.startsWith("rzp_live_")
          ? "live_configured"
          : "sandbox_only",
      liveMetricsAvailable: false,
      notes: "Live commercial charges remain disabled unless ENABLE_LIVE_PAYMENTS=true and live keys are configured.",
    },
    {
      connectorId: "gemini-ai-voice",
      connectorName: "Google Gemini AI & Audio TTS",
      category: "ai_voice",
      configured: Boolean(process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.includes("placeholder")),
      lifecycleState:
        process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.includes("placeholder")
          ? "configured"
          : "not_configured",
      liveMetricsAvailable: false,
      notes: "Used for server-side translation, WAV TTS, and user-confirmed skill extraction.",
    },
  ];

  return NextResponse.json({
    success: true,
    containsSimulatedData: false,
    dataSource: "runtime_environment_configuration",
    snapshot: {
      totalConnectors: connectors.length,
      configuredCount: connectors.filter((c) => c.configured).length,
      connectors,
      generatedAt: new Date().toISOString(),
    },
  });
}
