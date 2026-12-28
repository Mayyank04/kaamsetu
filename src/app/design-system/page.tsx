import type { Metadata } from "next";
import { DesignSystemShowcase } from "@/components/design-system/design-system-showcase";

export const metadata: Metadata = {
  title: "KAAMSETU Design System QA Showcase",
  description:
    "Isolated internal visual QA surface for KAAMSETU tokens, light and dark modes, regional typography, and shared UI primitives.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function DesignSystemPage() {
  return <DesignSystemShowcase />;
}
