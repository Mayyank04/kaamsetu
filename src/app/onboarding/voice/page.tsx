import type { Metadata } from "next";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";

export const metadata: Metadata = {
  title: "Voice & Text Craft Onboarding | KAAMSETU",
  description:
    "Speak or type your trade, tools, and experience in your preferred language. Review and confirm every extracted field before creating your KAAMSETU skill profile.",
};

export default function VoiceOnboardingPage() {
  return (
    <div className="min-h-[calc(100vh-8rem)] bg-background py-8">
      <OnboardingWizard initialWorkflowStyle="voice_attestation" />
    </div>
  );
}
