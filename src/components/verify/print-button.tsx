"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Printer, Share2, Check } from "lucide-react";

interface PrintCredentialButtonProps {
  shareUrl?: string;
  workerName?: string;
}

export function PrintCredentialButton({
  shareUrl,
  workerName,
}: PrintCredentialButtonProps) {
  const [copied, setCopied] = React.useState(false);

  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  const handleShare = async () => {
    if (typeof window === "undefined") return;
    const targetUrl = shareUrl || window.location.href;
    const shareTitle = workerName
      ? `${workerName} — KAAMSETU Digital Skill Card`
      : "KAAMSETU Digital Skill Card";

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: shareTitle,
          text: "Verify this KAAMSETU digital skill profile:",
          url: targetUrl,
        });
        return;
      } catch {
        // User cancelled or share unsupported; fall back to clipboard copy
      }
    }

    if (navigator?.clipboard) {
      try {
        await navigator.clipboard.writeText(targetUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch {
        // Clipboard unavailable
      }
    }
  };

  return (
    <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full sm:w-auto">
      <Button
        type="button"
        variant="outline"
        onClick={handleShare}
        className="w-full sm:w-auto border-forest/25 text-forest text-xs font-semibold min-h-[44px] px-5"
      >
        {copied ? (
          <>
            <Check className="w-4 h-4 mr-2 text-emerald-700" />
            Verification Link Copied
          </>
        ) : (
          <>
            <Share2 className="w-4 h-4 mr-2" />
            Share Card Link
          </>
        )}
      </Button>

      <Button
        type="button"
        variant="outline"
        onClick={handlePrint}
        className="w-full sm:w-auto border-forest/25 text-forest text-xs font-semibold min-h-[44px] px-5"
      >
        <Printer className="w-4 h-4 mr-2" />
        Print / Save PDF Card
      </Button>
    </div>
  );
}
