"use client";

import * as React from "react";
import Link from "next/link";
import { PublicVendorProfileView } from "@/types/vendor";
import { useAuth } from "@/lib/auth/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { CheckCircle2, Send } from "lucide-react";
import {
  clearPendingMutationKey,
  getOrCreatePendingMutationKey,
  isTransientNetworkFailure,
} from "@/lib/network/resilient-mutation";

interface PublicVendorEnquiryFormProps {
  vendor: PublicVendorProfileView;
}

export function PublicVendorEnquiryForm({ vendor }: PublicVendorEnquiryFormProps) {
  const { user, isLoading } = useAuth();
  const [enquiryType, setEnquiryType] = React.useState<
    "service_booking" | "quote_request" | "availability_check" | "callback_request"
  >("service_booking");
  const [serviceOrItemName, setServiceOrItemName] = React.useState(
    vendor.servicesCatalog[0]?.name || vendor.productCatalog[0]?.name || ""
  );
  const [message, setMessage] = React.useState("");
  const [locationCity, setLocationCity] = React.useState(vendor.city || "Guwahati");
  const [locationPincode, setLocationPincode] = React.useState(vendor.pincode || "781001");
  const [locationAddress, setLocationAddress] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submittedRef, setSubmittedRef] = React.useState<string | null>(null);

  if (!vendor.allowDirectContact || vendor.availability === "temporarily_paused") {
    return (
      <div className="rounded-md border border-border bg-surface-elevated p-5 space-y-2 text-sm">
        <p className="font-semibold text-brand-ink">Direct enquiries currently paused</p>
        <p className="text-xs text-muted-foreground">
          {vendor.businessName} is not accepting new online service enquiries right now.
        </p>
      </div>
    );
  }

  if (submittedRef) {
    return (
      <div
        role="status"
        className="rounded-md border border-status-success/35 bg-status-success-bg p-5 space-y-3"
      >
        <div className="flex items-center gap-2 text-status-success font-bold text-sm">
          <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>Enquiry Sent ({submittedRef})</span>
        </div>
        <p className="text-xs text-foreground">
          Your request has been sent directly to {vendor.businessName}. Platform commission is ₹0.00.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setSubmittedRef(null);
            setMessage("");
          }}
          className="min-h-[44px]"
        >
          Send Another Enquiry
        </Button>
      </div>
    );
  }

  if (!isLoading && !user) {
    return (
      <div className="rounded-md border border-border bg-surface-elevated p-5 space-y-3">
        <h3 className="text-base font-bold text-brand-ink">Request a Service or Quote</h3>
        <p className="text-xs text-muted-foreground">
          Sign in with your verified mobile number to message {vendor.businessName} directly with ₹0.00 commission.
        </p>
        <Button asChild className="min-h-[44px] w-full">
          <Link href={`/login?redirect=/vendor/${vendor.slug}`}>Sign In to Send Enquiry</Link>
        </Button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (serviceOrItemName.trim().length < 2) {
      toast.error("Specify the service or item you are enquiring about.");
      return;
    }
    if (message.trim().length < 5) {
      toast.error("Please add a brief description of your requirement.");
      return;
    }
    if (!/^[1-9][0-9]{5}$/.test(locationPincode.trim())) {
      toast.error("Enter a valid 6-digit Indian PIN code.");
      return;
    }

    const fingerprint = JSON.stringify([
      vendor.id,
      enquiryType,
      serviceOrItemName.trim(),
      message.trim(),
      locationPincode.trim(),
    ]);
    const idempotencyKey = getOrCreatePendingMutationKey("venq", fingerprint);

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      toast.error(
        "You appear to be offline. Your enquiry key is preserved — retry once reconnected with zero duplicates."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/vendor/enquiries", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          vendorId: vendor.id,
          enquiryType,
          serviceOrItemName: serviceOrItemName.trim(),
          message: message.trim(),
          locationCity: locationCity.trim(),
          locationState: vendor.state || "Assam",
          locationPincode: locationPincode.trim(),
          locationAddress: locationAddress.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!isTransientNetworkFailure(null, res.status)) {
          clearPendingMutationKey("venq", fingerprint);
        }
        throw new Error(json.error?.message || json.error || "Could not send enquiry.");
      }
      clearPendingMutationKey("venq", fingerprint);
      setSubmittedRef(json.data?.enquiry?.enquiryReference || "SUBMITTED");
      toast.success("Enquiry sent to the business owner.");
    } catch (err: unknown) {
      if (isTransientNetworkFailure(err)) {
        toast.error(
          "Connection dropped. Retry when online — the same request key will prevent duplicate enquiries."
        );
      } else {
        toast.error(err instanceof Error ? err.message : "Failed to submit enquiry.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-md border border-border bg-card p-5 space-y-4 shadow-sovereign-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-bold text-brand-ink">Send Local Enquiry</h3>
        <Badge variant="verified" className="text-[11px] font-mono">
          ₹0.00 FEE
        </Badge>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="enq-type">Request type</Label>
        <select
          id="enq-type"
          value={enquiryType}
          onChange={(e) =>
            setEnquiryType(
              e.target.value as
                | "service_booking"
                | "quote_request"
                | "availability_check"
                | "callback_request"
            )
          }
          className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
        >
          <option value="service_booking">Service booking</option>
          <option value="quote_request">Estimate / quote request</option>
          <option value="availability_check">Availability check</option>
          <option value="callback_request">Callback request</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="enq-service">Service or offering needed *</Label>
        <Input
          id="enq-service"
          required
          value={serviceOrItemName}
          onChange={(e) => setServiceOrItemName(e.target.value)}
          placeholder="e.g. Custom stitching, inverter check"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="enq-message">Details &amp; preferred timing *</Label>
        <Textarea
          id="enq-message"
          rows={3}
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Describe what you need and when you prefer service."
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="enq-city">City *</Label>
          <Input
            id="enq-city"
            required
            value={locationCity}
            onChange={(e) => setLocationCity(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="enq-pin">PIN code *</Label>
          <Input
            id="enq-pin"
            required
            maxLength={6}
            value={locationPincode}
            onChange={(e) => setLocationPincode(e.target.value.replace(/\D/g, ""))}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="enq-address">Neighborhood / Landmark (optional)</Label>
        <Input
          id="enq-address"
          value={locationAddress}
          onChange={(e) => setLocationAddress(e.target.value)}
          placeholder="e.g. Near Dispur Last Gate"
        />
      </div>

      <Button type="submit" disabled={isSubmitting} className="min-h-[44px] w-full">
        <Send className="w-4 h-4 mr-2" aria-hidden="true" />
        {isSubmitting ? "Sending..." : "Send Enquiry Directly"}
      </Button>
    </form>
  );
}
