import { requireAdmin } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { NextResponse } from "next/server";
import { isConfigured } from "@/lib/env";

export async function GET() {
  try {
    await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  const integrations = [
    {
      id: "supabase_postgres",
      name: "Supabase PostgreSQL & Auth",
      configured: Boolean(isConfigured.supabase),
      status: isConfigured.supabase ? "configured" : "not_configured",
      telemetryNote: "Live traffic metrics are not fabricated; check /api/admin/overview for live DB counts.",
    },
    {
      id: "twilio_sms_otp",
      name: "Twilio SMS OTP Delivery",
      configured: Boolean(
        process.env.TWILIO_ACCOUNT_SID &&
          process.env.TWILIO_AUTH_TOKEN &&
          process.env.TWILIO_PHONE_NUMBER
      ),
      status:
        process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
          ? "configured"
          : "not_configured",
      telemetryNote: "Live SMS verification requires carrier credentials.",
    },
    {
      id: "gemini_ai",
      name: "Gemini Multilingual & TTS Provider",
      configured: Boolean(process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.includes("placeholder")),
      status:
        process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.includes("placeholder")
          ? "configured"
          : "not_configured",
      telemetryNote: "Server-side only; protected by per-user quotas.",
    },
    {
      id: "razorpay_payments",
      name: "Razorpay Billing Gateway",
      configured: Boolean(
        process.env.ENABLE_LIVE_PAYMENTS === "true" &&
          process.env.RAZORPAY_KEY_ID?.startsWith("rzp_live_") &&
          process.env.RAZORPAY_KEY_SECRET
      ),
      status:
        process.env.ENABLE_LIVE_PAYMENTS === "true" &&
        process.env.RAZORPAY_KEY_ID?.startsWith("rzp_live_")
          ? "live_configured"
          : "sandbox_only",
      telemetryNote: "Fail-closed in production without live credentials and explicit activation.",
    },
  ];

  return NextResponse.json({
    success: true,
    containsSimulatedData: false,
    dataSource: "runtime_configuration",
    integrations,
    generatedAt: new Date().toISOString(),
  });
}
