import type { Metadata } from "next";
import { serializeSafeJsonLd } from "@/lib/security/sanitize";
import { buildPublicMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildPublicMetadata({
  title: "How Verification Works | KAAMSETU",
  description:
    "See how KAAMSETU turns spoken trade experience across 39 Indian languages into structured skill profiles, scannable QR cards, and transparent verification labels.",
  path: "/how-it-works",
  keywords: [
    "Skill Verification",
    "KAAMSCORE",
    "Voice Skill Extraction",
    "Digital Skill Card India",
    "Zero Commission Workforce",
  ],
});

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "How does KAAMSETU verify a worker's craft without academic degrees?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "KAAMSETU separates verification into clear stages: voice or text self-declaration in 39 languages, phone OTP verification proving mobile access, peer endorsements from prior clients or site supervisors, and optional training institute credentials.",
      },
    },
    {
      "@type": "Question",
      name: "Does KAAMSETU charge commission on artisan wages?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "No. KAAMSETU permanently sets platform_commission_amount to ₹0.00. Workers keep 100% of the wages agreed with customers and contractors.",
      },
    },
    {
      "@type": "Question",
      name: "What does Phone Verified prove?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Phone Verified confirms the worker proved access to their mobile number via a one-time SMS code. It does not represent a government ID check or background check.",
      },
    },
    {
      "@type": "Question",
      name: "Where is KAAMSETU currently operating?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Digital skill profiles and search work across all 36 States and Union Territories. Direct booking dispatch is currently authorized in Guwahati Urban and Shillong Urban under Class B Controlled Rollout.",
      },
    },
  ],
};

export default function HowItWorksLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(faqJsonLd) }}
      />
      {children}
    </>
  );
}
