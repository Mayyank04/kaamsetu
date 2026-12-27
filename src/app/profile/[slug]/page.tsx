import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Lock } from "lucide-react";
import { getPublicWorkerProfileData } from "@/lib/supabase/db/dashboard";
import { PublicProfileContainer } from "@/components/profile/public-profile-container";
import { Button } from "@/components/ui/button";
import { buildPublicMetadata } from "@/lib/seo/metadata";
import { getCanonicalAppUrl } from "@/lib/config/site";
import { serializeSafeJsonLd } from "@/lib/security/sanitize";
import { sanitizePublicWorkerProfileData } from "@/server/domain/privacy-rules";

interface ProfilePageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: ProfilePageProps): Promise<Metadata> {
  const { slug } = await params;
  const data = await getPublicWorkerProfileData(slug);

  if (!data?.profile || !data.profile.isPublished) {
    return buildPublicMetadata({
      title: "Skill Profile | KAAMSETU",
      description: "KAAMSETU digital skill profile.",
      path: `/profile/${encodeURIComponent(slug)}`,
      noIndex: true,
    });
  }

  return buildPublicMetadata({
    title: `${data.profile.fullName} — ${data.profile.occupation} | KAAMSETU`,
    description: `${data.profile.fullName} practices ${data.profile.occupation} in ${data.profile.city}, ${data.profile.state} with ${data.profile.yearsExperience} years of stated experience on KAAMSETU.`,
    path: `/profile/${encodeURIComponent(data.profile.slug)}`,
    type: "profile",
  });
}

export default async function PublicProfilePage({ params }: ProfilePageProps) {
  const { slug } = await params;
  const data = await getPublicWorkerProfileData(slug);

  if (!data?.profile) {
    notFound();
  }

  // Self-Sovereignty Check: If worker unpublished their profile, hide it from public view
  if (!data.profile.isPublished) {
    return (
      <div className="min-h-[calc(100vh-12rem)] flex items-center justify-center p-4 bg-background">
        <div className="max-w-md w-full p-8 rounded-md bg-card border border-border shadow-sovereign-sm text-center space-y-4">
          <div className="w-12 h-12 rounded-sm bg-surface-subtle border border-border flex items-center justify-center text-brand-ink mx-auto">
            <Lock className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-brand-ink">
            This skill profile is currently private
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            This professional has chosen to keep their profile in private draft mode. On KAAMSETU, workers decide when to make their skill profile public.
          </p>
          <div className="pt-2">
            <Button asChild variant="outline" className="min-h-[44px]">
              <Link href="/find-professionals">
                Browse Available Professionals
              </Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const origin = getCanonicalAppUrl();
  const personJsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: data.profile.fullName,
    jobTitle: data.profile.occupation,
    url: `${origin}/profile/${encodeURIComponent(data.profile.slug)}`,
    address: {
      "@type": "PostalAddress",
      addressLocality: data.profile.city,
      addressRegion: data.profile.state,
      addressCountry: "IN",
    },
  };

  // Privacy defense-in-depth: strip bookings (customer phones/addresses), userId, exact PIN & private analytics before crossing server->client RSC boundary
  const publicData = sanitizePublicWorkerProfileData(data);

  return (
    <div className="min-h-screen bg-background">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(personJsonLd) }}
      />
      <PublicProfileContainer data={publicData} />
    </div>
  );
}
