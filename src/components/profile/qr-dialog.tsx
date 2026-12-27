"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { X, QrCode, ShieldCheck, Download, Copy, Check, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useModalFocusTrap } from "@/lib/a11y/use-modal-focus";
import QRCode from "qrcode";

interface QRDialogProps {
  isOpen: boolean;
  onClose: () => void;
  registryId: string;
  fullName: string;
  verificationUrl: string;
}

export function QRDialog({
  isOpen,
  onClose,
  registryId,
  fullName,
  verificationUrl,
}: QRDialogProps) {
  const [copied, setCopied] = React.useState(false);
  const [qrDataUrl, setQrDataUrl] = React.useState<string>("");
  const dialogRef = useModalFocusTrap<HTMLDivElement>(isOpen, onClose);

  React.useEffect(() => {
    if (isOpen && verificationUrl) {
      QRCode.toDataURL(verificationUrl, {
        width: 260,
        margin: 2,
        color: {
          dark: "#153E35",
          light: "#F7F5F0",
        },
      })
        .then((url) => setQrDataUrl(url))
        .catch(() => {});
    }
  }, [isOpen, verificationUrl]);

  if (!isOpen) return null;

  const handleCopy = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(verificationUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownload = () => {
    if (qrDataUrl) {
      const a = document.createElement("a");
      a.href = qrDataUrl;
      a.download = `KAAMSETU-QR-${registryId}.png`;
      a.click();
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-dialog-title"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-card w-full max-w-sm rounded-md border border-border-strong shadow-sovereign-lg p-5 sm:p-6 space-y-4 text-center my-auto max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-divider">
          <div className="flex items-center gap-2 text-brand-ink">
            <QrCode className="w-4 h-4" aria-hidden="true" />
            <span id="qr-dialog-title" className="font-serif text-base font-bold">
              Credential Verification QR
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR dialog"
            className="text-muted-foreground hover:text-brand-ink p-2 rounded-sm min-w-[44px] min-h-[44px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 rounded-md bg-[#F7F5F0] border border-border-strong max-w-[220px] mx-auto">
          {qrDataUrl ? (
            <Image
              src={qrDataUrl}
              alt={`Scannable verification QR for ${registryId}`}
              width={200}
              height={200}
              unoptimized
              className="w-full h-full rounded-xs"
            />
          ) : (
            <div className="w-48 h-48 flex items-center justify-center text-xs text-forest">
              Generating QR...
            </div>
          )}
        </div>

        <div className="space-y-1">
          <p className="font-serif font-bold text-sm text-brand-ink">{fullName}</p>
          <p className="font-mono text-xs text-muted-foreground">{registryId}</p>
          <p className="text-[11px] text-status-success font-mono flex items-center justify-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Scannable by Any Smartphone Camera
          </p>
          <p className="text-[11px] text-muted-foreground leading-relaxed pt-1">
            Opens the live KAAMSETU cryptographic verification status page for this Registry ID.
          </p>
        </div>

        <div className="pt-2 flex flex-col gap-2">
          <Button
            variant="default"
            size="sm"
            onClick={handleCopy}
            className="w-full min-h-[44px] text-xs"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 mr-1.5" aria-hidden="true" />
                Copied Verification Link
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 mr-1.5" aria-hidden="true" />
                Copy Verification Link
              </>
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleDownload}
            className="w-full min-h-[44px] text-xs"
          >
            <Download className="w-4 h-4 mr-1.5" aria-hidden="true" />
            Download QR Code PNG
          </Button>

          <Button
            variant="ghost"
            size="sm"
            asChild
            className="w-full min-h-[44px] text-xs"
          >
            <Link href={`/verify/${encodeURIComponent(registryId)}`}>
              Open Verification Page
              <ExternalLink className="w-3.5 h-3.5 ml-1.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
