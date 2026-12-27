import { NextRequest } from "next/server";
import crypto from "crypto";
import { requireWorker } from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/env";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  NotFoundError,
  RateLimitError,
  AppError,
} from "@/lib/error/handler";
import { logger } from "@/lib/security/privacy-logger";
import { validateIdentityExportRateLimit } from "@/lib/security/rate-limiter";
import { isIsolatedDemoEnvironment } from "@/lib/env";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import { maskPhoneForPrivacySummary } from "@/server/domain/privacy-rules";

export async function GET(req: NextRequest) {
  try {
    const user = await requireWorker();

    // Rate limit check: max 10 exports per hour per worker/IP
    const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
    const rateLimit = await validateIdentityExportRateLimit(user.id, clientIp);
    if (!rateLimit.allowed) {
      throw new RateLimitError(rateLimit.reason || "Rate limit exceeded");
    }

    const searchParams = req.nextUrl.searchParams;
    const format = (searchParams.get("format") || "json").toLowerCase();

    if (format !== "json" && format !== "pdf" && format !== "csv") {
      throw new ValidationError("Invalid format. Supported: 'json', 'pdf', 'csv'.");
    }

    if (!isConfigured.supabase) {
      const isStrictLiveProd =
        process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
      if (isStrictLiveProd || !isDemoPersistenceAllowed()) {
        throw new AppError(
          "Identity export backend is currently unavailable.",
          503,
          "SERVICE_UNAVAILABLE"
        );
      }

      const localWp = localDemoStore.findWorkerProfileByUserId(user.id);
      if (!localWp) {
        throw new NotFoundError(
          "Worker profile not found. Complete worker onboarding before exporting an identity dossier."
        );
      }

      const localDossier = {
        workerProfile: {
          registryId: localWp.registry_id,
          fullName: localWp.full_name || user.fullName,
          phoneMasked: maskPhoneForPrivacySummary(user.phone) || "Masked",
          trade: localWp.headline || localWp.occupation,
          kaamscore: localWp.kaamscore,
          kaamscoreLevel: localWp.kaamscore_level,
          city: localWp.city,
          state: localWp.state,
          isPublished: localWp.is_published,
        },
        skills: (localWp.skill_records || []).map((s) => ({
          name: s.name,
          category: s.category,
          verificationType: s.verificationType,
        })),
        workRecordsCount: (localWp.work_records || []).length,
        confirmedReviewsCount: (localWp.reviews || []).length,
        exportMetadata: {
          exportedAt: new Date().toISOString(),
          format,
          issuer: "KAAMSETU Digital Skill Identity Platform",
          isDemoArchive: true,
          nonGovernmentNotice:
            "This portable dossier is not a government ID or UIDAI Aadhaar credential.",
        },
      };

      const cryptoHash = crypto
        .createHash("sha256")
        .update(JSON.stringify(localDossier))
        .digest("hex");

      return createSuccessResponse({
        exportFormat: format,
        cryptographicHash: cryptoHash,
        dossier: localDossier,
      });
    }

    const supabase = await createServerSupabaseClient();

    // 1. Fetch complete worker profile with relations
    const { data: wp, error: wpError } = await supabase
      .from("worker_profiles")
      .select(`
        id,
        registry_id,
        slug,
        headline,
        bio,
        years_experience,
        city,
        state,
        pincode,
        kaamscore,
        kaamscore_level,
        is_published,
        created_at,
        occupations (title, nsqf_level, code)
      `)
      .eq("user_id", user.id)
      .single();

    if (wpError || !wp) {
      throw new NotFoundError("Worker profile not found.");
    }

    // 2. Fetch skills
    const { data: skills } = await supabase
      .from("worker_skills")
      .select("skill_id, proficiency_level, verified, skills(name, category)")
      .eq("worker_profile_id", wp.id);

    // 3. Fetch verified work records
    const { data: workRecords } = await supabase
      .from("work_records")
      .select("project_title, customer_name, verification_source, verification_hash, completed_at")
      .eq("worker_profile_id", wp.id);

    // 4. Fetch customer reviews
    const { data: reviews } = await supabase
      .from("reviews")
      .select("rating, feedback, contractor_signed, created_at")
      .eq("worker_profile_id", wp.id);

    const dossier = {
      workerProfile: {
        registryId: wp.registry_id,
        fullName: user.fullName,
        phoneMasked: user.phone ? `${user.phone.slice(0, 3)} ••••• ••${user.phone.slice(-3)}` : "Masked",
        headline: wp.headline,
        bio: wp.bio,
        yearsExperience: wp.years_experience,
        occupation: wp.occupations,
        kaamscore: wp.kaamscore,
        kaamscoreLevel: wp.kaamscore_level,
        city: wp.city,
        state: wp.state,
        pincode: wp.pincode,
        memberSince: wp.created_at,
      },
      skills: skills || [],
      workRecords: workRecords || [],
      reviews: reviews || [],
      exportMetadata: {
        exportedAt: new Date().toISOString(),
        format,
        protocol: "KAAMSETU Sovereign Trust Protocol v1.0",
        dpdpCompliance: "Section 12 Portable Credential Right",
      },
    };

    const cryptoHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(dossier))
      .digest("hex");

    // 5. Insert audit log
    await supabase.from("worker_identity_exports").insert({
      worker_profile_id: wp.id,
      export_format: format as any,
      cryptographic_hash: cryptoHash,
      exported_by: user.id,
    });

    logger.info("Worker exported portable identity dossier", {
      workerProfileId: wp.id,
      format,
    });

    return createSuccessResponse({
      exportFormat: format,
      cryptographicHash: cryptoHash,
      dossier,
    });
  } catch (err: any) {
    return handleApiError(err);
  }
}
