"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { WorkerDashboardData } from "@/types/dashboard";
import { ProfileHero } from "@/components/profile/profile-hero";
import { ProfileSkills } from "@/components/profile/profile-skills";
import { ProfileServices } from "@/components/profile/profile-services";
import { ProfilePortfolio } from "@/components/profile/profile-portfolio";
import { WorkHistoryView } from "@/components/dashboard/work-history-view";
import { ReviewsView } from "@/components/dashboard/reviews-view";
import { getCanonicalAppUrl } from "@/lib/config/site";

// Lazy-load interactive modals only when the user opens them
const BookingRequestDialog = dynamic(
  () =>
    import("@/components/profile/booking-request-dialog").then(
      (mod) => mod.BookingRequestDialog
    ),
  { ssr: false }
);

const QRDialog = dynamic(
  () => import("@/components/profile/qr-dialog").then((mod) => mod.QRDialog),
  { ssr: false }
);

interface PublicProfileContainerProps {
  data: WorkerDashboardData;
}

export function PublicProfileContainer({ data }: PublicProfileContainerProps) {
  const [isBookingOpen, setIsBookingOpen] = React.useState(false);
  const [isQROpen, setIsQROpen] = React.useState(false);
  const [selectedService, setSelectedService] = React.useState<string | undefined>();

  const handleOpenBooking = (serviceTitle?: string) => {
    setSelectedService(serviceTitle);
    setIsBookingOpen(true);
  };

  const verificationUrl =
    data.credential?.verificationUrl ||
    `${
      typeof window !== "undefined"
        ? window.location.origin
        : getCanonicalAppUrl()
    }/verify/${encodeURIComponent(data.profile.registryId)}`;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* 1. Hero Identity & Trust Card */}
      <ProfileHero
        profile={data.profile}
        credential={data.credential}
        onRequestBooking={() => handleOpenBooking()}
        onOpenQR={() => setIsQROpen(true)}
      />

      {/* 2. Skills & Credentials (Distinguishing Verified vs Self-Declared) */}
      <ProfileSkills skills={data.skills} />

      {/* 3. Services Offered & Rates */}
      <ProfileServices
        dailyRateMin={data.profile.dailyRateMin}
        dailyRateMax={data.profile.dailyRateMax}
        onRequestBooking={handleOpenBooking}
        occupation={data.profile.occupation}
        category={data.profile.category}
        skills={data.skills.map((s) => s.name)}
        productCatalog={data.profile.productCatalog}
      />

      {/* 4. Portfolio Projects Gallery */}
      <ProfilePortfolio portfolio={data.portfolio} />

      {/* 5. Work History */}
      <WorkHistoryView workRecords={data.workRecords} />

      {/* 6. Customer & Contractor Reviews */}
      <ReviewsView reviews={data.reviews} />

      {/* Booking Dialog Modal (mounted lazily on open) */}
      {isBookingOpen && (
        <BookingRequestDialog
          isOpen={isBookingOpen}
          onClose={() => setIsBookingOpen(false)}
          workerProfileId={data.profile.id}
          workerName={data.profile.fullName}
          prefilledService={selectedService}
          offeredServices={data.skills.map((s) => s.name)}
          dailyRateEstimate={data.profile.dailyRateMin}
        />
      )}

      {/* QR Verification Modal (mounted lazily on open) */}
      {isQROpen && (
        <QRDialog
          isOpen={isQROpen}
          onClose={() => setIsQROpen(false)}
          registryId={data.profile.registryId}
          fullName={data.profile.fullName}
          verificationUrl={verificationUrl}
        />
      )}
    </div>
  );
}
