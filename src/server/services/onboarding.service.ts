/**
 * KAAMSETU — Onboarding Service
 * Coordinates vernacular voice onboarding, geographic eligibility, and credential initialization.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { ApprovedProfileSubmission } from "@/schemas/onboarding.schema";

assertServerOnly("src/server/services/onboarding.service");
import { AuthenticatedUser } from "@/server/auth/session";
import { GeographicAuthorizationService } from "@/lib/geo/geographic-authorization-service";
import { calculateKaamScore } from "@/lib/scoring/kaamscore";
import { signCredentialPayload, CanonicalCredentialPayload } from "@/lib/crypto/credential-signer";
import { CredentialService } from "@/server/services/credential.service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { AuthorizationError, DatabaseError } from "@/lib/errors/app-error";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import { getCanonicalAppUrl } from "@/lib/config/site";

// Per-user in-flight concurrency guard preventing duplicate worker profiles under rapid retries
const inFlightOnboardingSaves = new Map<string, Promise<any>>();

export class OnboardingService {
  /**
   * Orchestrates the complete worker profile registration and credential initialization.
   * Idempotent per user_id: updates reuse the existing worker profile ID, registryId, and slug
   * instead of creating duplicate profiles or duplicate credential_registry records.
   */
  public static async saveProfile(
    user: AuthenticatedUser,
    data: ApprovedProfileSubmission
  ) {
    const existingInFlight = inFlightOnboardingSaves.get(user.id);
    if (existingInFlight) {
      return existingInFlight;
    }

    const work = this.executeSaveProfile(user, data).finally(() => {
      inFlightOnboardingSaves.delete(user.id);
    });
    inFlightOnboardingSaves.set(user.id, work);
    return work;
  }

  private static async executeSaveProfile(
    user: AuthenticatedUser,
    data: ApprovedProfileSubmission
  ) {
    // 1. Strict Geographic Authorization Check (Class B Controlled Rollout)
    const geoValidation = GeographicAuthorizationService.validateLocation({
      city: data.city,
      state: data.state,
      district: data.district,
      pincode: data.pincode,
      latitude: data.latitude,
      longitude: data.longitude,
    });

    if (!geoValidation.allowed && !data.allowNonDispatchProfile) {
      throw new AuthorizationError(
        geoValidation.reason || "Location outside authorized operating zone."
      );
    }

    const resolvedPincode = geoValidation.pincode;

    // 2. Preserve existing worker profile identity (id, registryId, slug) on repeat/duplicate submission
    const existingLocalProfile = isDemoPersistenceAllowed()
      ? localDemoStore.findWorkerProfileByUserId(user.id)
      : null;

    const statePrefix = data.state ? data.state.slice(0, 2).toUpperCase() : "IN";
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    let registryId = existingLocalProfile?.registry_id || `IN-${statePrefix}-2026-${randomSuffix}-KS`;

    const baseSlug = `${data.fullName}-${data.city || "india"}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    let slug = existingLocalProfile?.slug || `${baseSlug}-${randomSuffix}`;
    let resolvedProfileId = existingLocalProfile?.id || `w-reg-${Date.now()}`;

    // 4. Evidence-driven KAAMSCORE Calculation
    const hasGenuineAudioEvidence = Boolean(
      (data.audioStoragePath || data.audioRecordingId) && data.workerConfirmedVoice
    );

    const scoreResult = calculateKaamScore({
      hasVoiceAttestation: hasGenuineAudioEvidence,
      workerConfirmedVoice: Boolean(data.workerConfirmedVoice && hasGenuineAudioEvidence),
      yearsExperience: data.yearsExperience,
      verifiedSkillsCount: data.skills?.length || 0,
      completedBookingsCount: 0,
      peerEndorsementsCount: 0,
      officialGovVerified: false,
    });

    const provisionalScore = scoreResult.totalScore;
    const scoreLevel = provisionalScore >= 500 ? 3 : 2;
    const isPublished = Boolean(data.isPublished);
    const nowIso = new Date().toISOString();

    const appUrl = getCanonicalAppUrl();

    // 5. Database Persistence whenever Supabase is configured
    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
    if (isConfigured.supabase) {
      try {
        const supabase = createAdminClient();

        const { data: occupations, error: occErr } = await supabase
          .from("occupations")
          .select("id, name, slug")
          .eq("is_active", true);

        if (occErr) {
          if (!isStrictLiveProduction) {
            console.warn("[OnboardingService] Supabase occupations query bypassed in local/demo mode:", occErr.message);
          } else {
            throw new DatabaseError(`Failed to query occupations: ${occErr.message}`);
          }
        }

        const fallbackOccupations = [
          { id: "11111111-1111-1111-1111-111111111101", name: "Electrical & Solar", slug: "electrical-solar" },
          { id: "11111111-1111-1111-1111-111111111102", name: "Carpentry & Joinery", slug: "carpentry-joinery" },
          { id: "11111111-1111-1111-1111-111111111103", name: "Plumbing & Sanitation", slug: "plumbing-sanitation" },
        ];

        const validOccupations = occupations && occupations.length > 0 ? occupations : fallbackOccupations;

        const matchedOcc =
          validOccupations.find((o) =>
            data.occupation.toLowerCase().includes(o.name.toLowerCase().split(" ")[0]) ||
            data.category.toLowerCase().includes(o.slug)
          ) || validOccupations[0];

        if (!matchedOcc && isStrictLiveProduction) {
          throw new DatabaseError("No active occupation category found.");
        }

        const { data: existingProfile } = await supabase
          .from("worker_profiles")
          .select("id, registry_id, slug")
          .eq("user_id", user.id)
          .maybeSingle();

        if (existingProfile) {
          resolvedProfileId = existingProfile.id;
          if (existingProfile.registry_id) registryId = existingProfile.registry_id;
          if (existingProfile.slug) slug = existingProfile.slug;
        }

        let targetWorkerProfileId = existingProfile?.id;

        const corePayload = {
          headline: data.headline,
          bio: data.bio,
          years_experience: data.yearsExperience,
          daily_rate_min: data.dailyRateMin ?? null,
          daily_rate_max: data.dailyRateMax ?? null,
          city: data.city,
          state: data.state,
          pincode: resolvedPincode,
          languages: data.languages,
          kaamscore: provisionalScore,
          kaamscore_level: scoreLevel,
          is_published: isPublished,
          is_dispatch_eligible: geoValidation.isDispatchEligible,
          dispatch_status: geoValidation.isDispatchEligible ? "active" : "non_dispatch_region",
        };

        const extendedFields = {
          district: data.district || geoValidation.district || null,
          locality: data.locality || null,
          profile_type: data.profileType || "service_professional",
          business_name: data.businessName || null,
          vendor_type: data.vendorType || null,
          stall_type: data.stallType || null,
          operating_hours: data.operatingHours || null,
          product_catalog: data.productCatalog || [],
          delivery_available: Boolean(data.deliveryAvailable),
          contact_preference: data.contactPreference || "phone",
        };

        if (existingProfile) {
          let { error: updateErr } = await supabase
            .from("worker_profiles")
            .update({
              ...corePayload,
              ...extendedFields,
              updated_at: nowIso,
            })
            .eq("id", existingProfile.id);

          if (updateErr && (updateErr.message.includes("schema cache") || updateErr.message.includes("does not exist"))) {
            console.warn("[OnboardingService] Extended columns not yet migrated; updating core schema:", updateErr.message);
            const retryUpdate = await supabase
              .from("worker_profiles")
              .update({
                ...corePayload,
                updated_at: nowIso,
              })
              .eq("id", existingProfile.id);
            updateErr = retryUpdate.error;
          }

          if (updateErr) {
            if (!isStrictLiveProduction) {
              console.warn("[OnboardingService] Worker profile update error in local/demo mode:", updateErr.message);
            } else {
              throw new DatabaseError(`Worker profile update error: ${updateErr.message}`);
            }
          }
        } else {
          let { data: inserted, error: insertErr } = await supabase
            .from("worker_profiles")
            .insert({
              user_id: user.id,
              registry_id: registryId,
              slug,
              occupation_id: matchedOcc?.id || fallbackOccupations[0].id,
              ...corePayload,
              ...extendedFields,
            })
            .select("id")
            .single();

          if (insertErr && (insertErr.message.includes("schema cache") || insertErr.message.includes("does not exist"))) {
            console.warn("[OnboardingService] Extended columns not yet migrated; inserting core schema:", insertErr.message);
            const retryInsert = await supabase
              .from("worker_profiles")
              .insert({
                user_id: user.id,
                registry_id: registryId,
                slug,
                occupation_id: matchedOcc?.id || fallbackOccupations[0].id,
                ...corePayload,
              })
              .select("id")
              .single();
            inserted = retryInsert.data;
            insertErr = retryInsert.error;
          }

          if (insertErr || !inserted) {
            if (!isStrictLiveProduction) {
              console.warn("[OnboardingService] Database persistence bypassed in local/demo mode:", insertErr?.message);
              targetWorkerProfileId = resolvedProfileId;
            } else {
              throw new DatabaseError(`Database persistence failed: ${insertErr?.message}`);
            }
          } else {
            targetWorkerProfileId = inserted.id;
            resolvedProfileId = inserted.id;
          }
        }

        // Link confirmed skills
        const initialVerificationType = hasGenuineAudioEvidence
          ? "voice_submitted"
          : "self_declared";

        if (targetWorkerProfileId && data.skills && data.skills.length > 0) {
          for (const skillName of data.skills) {
            const { data: existingSkill } = await supabase
              .from("skills")
              .select("id")
              .ilike("name", skillName)
              .maybeSingle();

            let skillId = existingSkill?.id;
            if (!skillId) {
              const skillSlug = skillName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
              const { data: newSkill } = await supabase
                .from("skills")
                .insert({
                  occupation_id: matchedOcc.id,
                  name: skillName,
                  slug: `${skillSlug}-${Date.now().toString().slice(-4)}`,
                  category: matchedOcc.name,
                })
                .select("id")
                .maybeSingle();
              skillId = newSkill?.id;
            }

            if (skillId) {
              await supabase
                .from("worker_skills")
                .upsert(
                  {
                    worker_profile_id: targetWorkerProfileId,
                    skill_id: skillId,
                    verification_type: initialVerificationType,
                    is_primary: true,
                    years_practiced: data.yearsExperience || 2,
                  },
                  { onConflict: "worker_profile_id,skill_id" }
                );
            }
          }
        }

        // Anchor initial cryptographic credential (idempotent on registry_id)
        if (targetWorkerProfileId) {
          try {
            const credentialPayload: CanonicalCredentialPayload = {
              registryId,
              workerProfileId: targetWorkerProfileId,
              fullName: data.fullName,
              primaryTrade: data.occupation,
              category: data.category,
              nsqfLevel: null as any,
              issuer: "KAAMSETU National Workforce Trust Protocol",
              issuedAt: nowIso,
              expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
              status: "active",
            };
            const signed = signCredentialPayload(credentialPayload);

            await supabase
              .from("credential_registry")
              .upsert(
                {
                  registry_id: registryId,
                  worker_profile_id: targetWorkerProfileId,
                  canonical_payload_hash: signed.canonicalHash,
                  signature: signed.signature,
                  algorithm: signed.algorithm,
                  key_version: signed.keyVersion,
                  issued_at: credentialPayload.issuedAt,
                  status: "active",
                },
                { onConflict: "registry_id" }
              );
          } catch (credErr) {
            console.warn("Credential registry auto-anchoring bypassed:", credErr);
          }
        }

        // Mark onboarding completed & clear saved onboarding draft in Supabase
        try {
          await supabase
            .from("profiles")
            .update({
              onboarding_completed_at: nowIso,
              privacy_preferences: {
                publicDirectoryVisible: isPublished,
                voiceConsentGranted: Boolean(data.workerConfirmedVoice),
                contactPreference: data.contactPreference || "phone",
              },
              updated_at: nowIso,
            })
            .eq("id", user.id);
          await supabase.from("user_onboarding_drafts").delete().eq("user_id", user.id);
        } catch {
          // Non-fatal if Phase 09 migration is pending on remote DB
        }
      } catch (err: unknown) {
        if (err instanceof DatabaseError || err instanceof AuthorizationError) throw err;
        if (!isStrictLiveProduction) {
          console.warn("[OnboardingService] Local/demo database exception bypassed");
        } else {
          throw new DatabaseError(err instanceof Error ? err.message : "Database error during onboarding profile persistence.");
        }
      }
    }

    const qrVerificationUrl = `${appUrl}/verify/${registryId}`;

    const savedRecord = {
      id: resolvedProfileId,
      userId: user.id,
      registryId,
      slug,
      fullName: data.fullName,
      headline: data.headline,
      bio: data.bio,
      occupation: data.occupation,
      category: data.category,
      yearsExperience: data.yearsExperience,
      city: data.city,
      state: data.state,
      district: data.district || geoValidation.district || null,
      locality: data.locality || null,
      pincode: resolvedPincode,
      dailyRateEstimate: {
        min: data.dailyRateMin ?? null,
        max: data.dailyRateMax ?? null,
      },
      profileType: data.profileType || "service_professional",
      businessName: data.businessName || undefined,
      vendorType: data.vendorType || undefined,
      stallType: data.stallType || undefined,
      operatingHours: data.operatingHours || undefined,
      productCatalog: data.productCatalog || [],
      deliveryAvailable: Boolean(data.deliveryAvailable),
      contactPreference: data.contactPreference || "phone",
      skills: data.skills,
      equipmentHandled: data.equipmentHandled,
      languages: data.languages,
      kaamScore: {
        totalScore: provisionalScore,
        level: scoreLevel,
        tier: scoreResult.tier,
        isProvisional: scoreResult.isProvisional,
        completenessPercent: scoreResult.provisionalCompletenessPercent,
        dimensions: scoreResult.dimensions,
      },
      aadhaarVerified: false,
      digiLockerLinked: false,
      isPublished,
      isDispatchEligible: geoValidation.isDispatchEligible,
      dispatchStatus: geoValidation.isDispatchEligible ? "active" : "non_dispatch_region",
      is_dispatch_eligible: geoValidation.isDispatchEligible,
      dispatch_status: geoValidation.isDispatchEligible ? "active" : "non_dispatch_region",
      dispatchNotice: geoValidation.isDispatchEligible ? undefined : geoValidation.reason,
      onboardingCompleted: true,
      qrVerificationUrl,
      createdAt: existingLocalProfile?.created_at || nowIso,
      isDemo: isIsolatedDemoEnvironment(),
    };

    // In local dev / isolated demo mode, persist idempotently per user_id and mark onboarding completed.
    if (isDemoPersistenceAllowed()) {
      const existingAcc = localDemoStore.findAccountById(user.id);
      const categorySlug = (data.category || "other")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const persisted = localDemoStore.saveWorkerProfile({
        id: savedRecord.id,
        user_id: user.id,
        registry_id: savedRecord.registryId,
        slug: savedRecord.slug,
        full_name: savedRecord.fullName,
        occupation: savedRecord.occupation,
        category: savedRecord.category,
        category_slug: categorySlug,
        headline: savedRecord.headline,
        bio: savedRecord.bio,
        years_experience: savedRecord.yearsExperience ?? 0,
        daily_rate_min: savedRecord.dailyRateEstimate.min,
        daily_rate_max: savedRecord.dailyRateEstimate.max,
        city: savedRecord.city,
        state: savedRecord.state,
        district: savedRecord.district,
        locality: savedRecord.locality,
        pincode: savedRecord.pincode || "781001",
        languages: savedRecord.languages || ["Hindi"],
        skills: savedRecord.skills || [],
        equipment_handled: savedRecord.equipmentHandled || [],
        kaamscore: savedRecord.kaamScore.totalScore,
        kaamscore_level: savedRecord.kaamScore.level,
        is_published: savedRecord.isPublished,
        availability_status: "available",
        phone_verification_status: existingAcc?.phone_verification_status || "sandbox_verified",
        is_dispatch_eligible: savedRecord.isDispatchEligible,
        profile_type: savedRecord.profileType || "service_professional",
        business_name: savedRecord.businessName || null,
        vendor_type: savedRecord.vendorType || null,
        stall_type: savedRecord.stallType || null,
        operating_hours: savedRecord.operatingHours || null,
        product_catalog: savedRecord.productCatalog || [],
        delivery_available: savedRecord.deliveryAvailable,
        contact_preference: savedRecord.contactPreference,
        created_at: savedRecord.createdAt,
        updated_at: nowIso,
      });
      savedRecord.id = persisted.id;
      savedRecord.registryId = persisted.registry_id;
      savedRecord.slug = persisted.slug;
      savedRecord.qrVerificationUrl = `${appUrl}/verify/${persisted.registry_id}`;

      localDemoStore.markAccountOnboardingCompleted(user.id, {
        publicDirectoryVisible: isPublished,
        voiceConsentGranted: Boolean(data.workerConfirmedVoice),
        contactPreference: data.contactPreference || "phone",
      });
      localDemoStore.deleteOnboardingDraft(user.id);

      // Anchor tamper-evident cryptographic credential for the persisted local/demo worker
      try {
        await CredentialService.issueOrRefreshWorkerCredential({
          registryId: persisted.registry_id,
          workerProfileId: persisted.id,
          fullName: persisted.full_name,
          primaryTrade: persisted.headline || persisted.occupation,
          category: persisted.category,
          nsqfLevel: null,
          phoneVerificationStatus: persisted.phone_verification_status,
          issuedAt: nowIso,
          isDemo:
            isIsolatedDemoEnvironment() ||
            persisted.phone_verification_status !== "sms_verified",
        });
      } catch (credErr) {
        console.warn("[OnboardingService] Local credential anchoring skipped:", credErr);
      }
    }

    return savedRecord;
  }
}
