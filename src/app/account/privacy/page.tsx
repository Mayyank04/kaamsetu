import type { Metadata } from "next";
import { PrivacyRightsConsole } from "@/components/privacy/privacy-rights-console";

export const metadata: Metadata = {
  title: "Privacy & Data Rights | KAAMSETU",
  description:
    "Manage consents, withdraw public directory visibility, export your personal data archive, clear local device history, or request self-service account deletion on KAAMSETU.",
  robots: { index: false, follow: false },
};

export default function AccountPrivacyPage() {
  return <PrivacyRightsConsole />;
}
