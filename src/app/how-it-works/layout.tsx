import type { Metadata } from "next";
import { serializeSafeJsonLd } from "@/lib/security/sanitize";

export const metadata: Metadata = {
  title: "How Verification Works | KAAMSETU — Sovereign Skill Recognition",
  description:
    "Discover how KAAMSETU combines voice attestation across 39 languages, peer references, and DigiLocker credentials into a portable, tamper-evident KAAMSCORE.",
  keywords: [
    "Skill Verification",
    "KAAMSCORE",
    "DigiLocker Integration",
    "Voice Skill Extraction",
    "Informal Worker Credentialing",
  ],
  alternates: {
    canonical: "/how-it-works",
  },
  openGraph: {
    title: "How Verification Works | KAAMSETU",
    description:
      "Voice attestation in 39 languages, peer endorsements, and verifiable digital skill passports for Indian craftspersons.",
    url: "https://kaamsetu-neon.vercel.app/how-it-works",
    siteName: "KAAMSETU",
  },
};

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  "mainEntity": [
    {
      "@type": "Question",
      "name": "How does KAAMSETU verify a worker's craft without academic degrees?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text":
          "KAAMSETU uses a 4-phase verification protocol: 1) Voice attestation in the worker's native language, 2) Algorithmic skill classification, 3) Peer reference endorsements from prior clients or site supervisors, and 4) Optional DigiLocker identity and vocational certificate linkage.",
      },
    },
    {
      "@type": "Question",
      "name": "Does KAAMSETU charge commission on artisan wages?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text":
          "No. A permanent constitutional invariant of KAAMSETU is platform_commission_amount = ₹0.00. 100% of agreed compensation is paid directly between the client and the artisan.",
      },
    },
    {
      "@type": "Question",
      "name": "What is KAAMSCORE?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text":
          "KAAMSCORE is a multi-dimensional reputation score (out of 1000) reflecting verified tenure, peer recommendations, voice attestation precision, and validated identity credentials.",
      },
    },
    {
      "@type": "Question",
      "name": "Where is KAAMSETU currently operating?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text":
          "Digital skill profile generation and search is available nationwide across all 36 States and Union Territories. Active commercial dispatch and pilot services are authorized in Guwahati Urban and Shillong Urban under CLASS_B_CONTROLLED_ROLLOUT.",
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
