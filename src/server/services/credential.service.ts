/**
 * KAAMSETU — Cryptographic Credential Lifecycle, Verification & Key Rotation Service
 *
 * Single authoritative backend service for:
 * - Issuing & refreshing tamper-evident RFC 8785 signed digital skill credentials
 * - Public privacy-preserving QR / Registry ID verification (never fails open)
 * - Active key-version rotation & revoked-key enforcement
 * - Suspension and revocation lifecycle transitions
 */

import { assertServerOnly } from "@/server/guard/server-only";
import {
  CanonicalCredentialPayload,
  CredentialSignatureResult,
  VerificationResult,
  computeCanonicalHash,
  DEFAULT_KEY_VERSION,
  getActiveKeyVersion,
  isSigningKeyVersionRevoked,
  listConfiguredSigningKeyVersions,
  signCredentialPayload,
  signEd25519Credential,
  verifyCredentialSignature,
  verifyEd25519Credential,
} from "@/lib/crypto/credential-signer";
import { ValidationError } from "@/lib/errors/app-error";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { getCanonicalAppUrl } from "@/lib/config/site";
import {
  DemoCredentialRecord,
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import {
  CredentialLifecycleStatus,
  DashboardCredentialInfo,
} from "@/types/dashboard";
import { resolveHonestTrustTier } from "@/lib/worker/trust-tier";
import { verifyInstitutionalCredentialByIdentifier } from "@/lib/institution/credential-service";

assertServerOnly("src/server/services/credential.service");

const CREDENTIAL_ISSUER = "KAAMSETU National Workforce Trust Protocol" as const;
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export interface IssueWorkerCredentialInput {
  registryId: string;
  workerProfileId: string;
  fullName: string;
  primaryTrade: string;
  category: string;
  nsqfLevel?: number | null;
  phoneVerificationStatus?: string | null;
  issuedAt?: string;
  expiresAt?: string | null;
  status?: "active" | "suspended" | "revoked";
  statusReason?: string | null;
  keyVersion?: string;
  algorithm?: "HMAC-SHA256" | "Ed25519";
  isDemo?: boolean;
}

export interface PublicCredentialWorkerSummary {
  registryId: string;
  slug: string;
  fullName: string;
  avatarUrl: string | null;
  primaryTrade: string;
  category: string;
  nsqfLevel: number | null;
  yearsExperience: number;
  city: string;
  state: string;
  kaamScore: number;
  kaamScoreLevel: number;
  kaamScoreTier: string;
  aadhaarVerified: boolean;
  digiLockerLinked: boolean;
  phoneVerificationStatus: string;
  createdAt: string;
}

export interface PublicCredentialVerificationResult {
  found: boolean;
  isValid: boolean;
  status: CredentialLifecycleStatus;
  isDemo: boolean;
  reason: string;
  verificationUrl: string;
  credential: {
    registryId: string;
    algorithm: "HMAC-SHA256" | "Ed25519" | "NONE";
    keyVersion: string;
    issuedAt: string | null;
    expiresAt: string | null;
    canonicalHash: string | null;
    issuer: string;
  } | null;
  worker: PublicCredentialWorkerSummary | null;
}

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

function buildVerificationUrl(registryId: string): string {
  return `${getCanonicalAppUrl()}/verify/${encodeURIComponent(registryId)}`;
}

export class CredentialService {
  /**
   * Signs a worker credential using Ed25519 asymmetric cryptography (W3C Verifiable Credential)
   */
  public static signCredential(
    payload: CanonicalCredentialPayload,
    keyVersion: string = DEFAULT_KEY_VERSION
  ): CredentialSignatureResult {
    if (!payload.workerProfileId) {
      throw new ValidationError("Worker profile ID is required for credential signing", {
        field: "workerProfileId",
      });
    }
    if (!payload.fullName) {
      throw new ValidationError("Full name is required for credential signing", {
        field: "fullName",
      });
    }
    return signEd25519Credential(payload, { keyVersion });
  }

  /**
   * Verifies an Ed25519 cryptographic credential assertion
   */
  public static verifyCredential(
    payload: CanonicalCredentialPayload,
    signature: string,
    keyVersion: string = DEFAULT_KEY_VERSION
  ): VerificationResult {
    if (!signature) {
      throw new ValidationError("Signature is required for credential verification", {
        field: "signature",
      });
    }
    return verifyEd25519Credential(payload, signature, { keyVersion });
  }

  /**
   * Formats a W3C-compliant Verifiable Credential presentation
   */
  public static formatVerifiableCredential(
    payload: CanonicalCredentialPayload,
    sigResult: CredentialSignatureResult
  ) {
    return {
      "@context": [
        "https://www.w3.org/2018/credentials/v1",
        `${getCanonicalAppUrl()}/schemas/v1`,
      ],
      id: `urn:uuid:${payload.registryId}`,
      type: ["VerifiableCredential", "VocationalSkillCredential"],
      issuer: {
        id: "did:kaamsetu:trust-protocol",
        name: payload.issuer,
      },
      issuanceDate: sigResult.issuedAt,
      credentialSubject: {
        id: `did:kaamsetu:worker:${payload.workerProfileId}`,
        name: payload.fullName,
        trade: payload.primaryTrade,
        category: payload.category,
        nsqfLevel: payload.nsqfLevel,
        status: payload.status,
      },
      proof: {
        type: "Ed25519Signature2020",
        created: sigResult.issuedAt,
        verificationMethod: `did:kaamsetu:trust-protocol#${sigResult.keyVersion}`,
        proofPurpose: "assertionMethod",
        proofValue: sigResult.signature,
        canonicalHash: sigResult.canonicalHash,
      },
    };
  }

  /**
   * Signs and persists a canonical digital skill credential for a worker.
   */
  public static async issueOrRefreshWorkerCredential(
    input: IssueWorkerCredentialInput
  ): Promise<DashboardCredentialInfo> {
    const nowIso = new Date().toISOString();
    const issuedAt = input.issuedAt || nowIso;
    const expiresAt =
      input.expiresAt !== undefined
        ? input.expiresAt
        : new Date(Date.parse(issuedAt) + ONE_YEAR_MS).toISOString();
    const status = input.status || "active";
    const activeKeyVersion = getActiveKeyVersion();
    const keyVersion = input.keyVersion || activeKeyVersion;
    const isDemo =
      input.isDemo ??
      (isIsolatedDemoEnvironment() ||
        (input.phoneVerificationStatus !== undefined &&
          input.phoneVerificationStatus !== null &&
          input.phoneVerificationStatus !== "sms_verified"));

    const payload: CanonicalCredentialPayload = {
      registryId: input.registryId,
      workerProfileId: input.workerProfileId,
      fullName: input.fullName,
      primaryTrade: input.primaryTrade,
      category: input.category,
      nsqfLevel: input.nsqfLevel ?? null,
      issuer: CREDENTIAL_ISSUER,
      issuedAt,
      expiresAt,
      status,
      keyVersion,
    };

    const signed = signCredentialPayload(payload, {
      keyVersion,
      algorithm: input.algorithm,
    });

    // 1. Persist to Supabase credential_registry when configured
    if (isConfigured.supabase) {
      try {
        const supabase = createAdminClient();
        await supabase.from("credential_registry").upsert(
          {
            registry_id: input.registryId,
            worker_profile_id: input.workerProfileId,
            canonical_payload_hash: signed.canonicalHash,
            signature: signed.signature,
            algorithm: signed.algorithm,
            key_version: signed.keyVersion,
            issued_at: issuedAt,
            expires_at: expiresAt,
            status,
            revocation_reason: status === "active" ? null : input.statusReason || null,
          },
          { onConflict: "registry_id" }
        );
      } catch (err) {
        if (isStrictLiveProduction() || !isNetworkOrConnectivityError(err)) {
          // Non-blocking if column diff in dev; strict production logs and surfaces
          if (isStrictLiveProduction()) {
            console.error("[CredentialService] Failed to persist credential_registry row:", err);
          }
        }
      }
    }

    // 2. Persist to isolated local/demo store when permitted
    if (isDemoPersistenceAllowed()) {
      const demoRec: DemoCredentialRecord = {
        registry_id: input.registryId,
        worker_profile_id: input.workerProfileId,
        payload: { ...payload, keyVersion: signed.keyVersion },
        canonical_payload_hash: signed.canonicalHash,
        signature: signed.signature,
        algorithm: signed.algorithm,
        key_version: signed.keyVersion,
        issued_at: issuedAt,
        expires_at: expiresAt,
        status,
        status_reason: status === "active" ? null : input.statusReason || null,
        is_demo: isDemo,
        updated_at: nowIso,
      };
      localDemoStore.saveCredential(demoRec);
    }

    const effectiveStatus: CredentialLifecycleStatus =
      status === "revoked"
        ? "revoked"
        : status === "suspended"
          ? "suspended"
          : expiresAt && Date.now() > Date.parse(expiresAt)
            ? "expired"
            : isDemo
              ? "demo"
              : "active";

    return {
      registryId: input.registryId,
      status: effectiveStatus,
      isValid: effectiveStatus === "active" || effectiveStatus === "demo",
      isDemo,
      algorithm: signed.algorithm,
      keyVersion: signed.keyVersion,
      activeKeyVersion,
      needsRotation:
        signed.keyVersion.toLowerCase() !== activeKeyVersion.toLowerCase() ||
        isSigningKeyVersionRevoked(signed.keyVersion),
      issuedAt,
      expiresAt,
      canonicalHash: signed.canonicalHash,
      statusReason: input.statusReason || null,
      verificationUrl: buildVerificationUrl(input.registryId),
    };
  }

  /**
   * Public privacy-preserving cryptographic verification by Registry ID.
   * NEVER fails open, NEVER exposes unpublished worker details, and NEVER exposes phone/email/user_id.
   */
  public static async verifyPublicCredential(
    rawRegistryId: string
  ): Promise<PublicCredentialVerificationResult> {
    const registryId = decodeURIComponent(rawRegistryId || "").trim();
    const verificationUrl = buildVerificationUrl(registryId);

    if (!registryId || registryId.length > 64) {
      return {
        found: false,
        isValid: false,
        status: "missing",
        isDemo: false,
        reason: "Registry identifier is missing or malformed.",
        verificationUrl,
        credential: null,
        worker: null,
      };
    }

    // 0. Institutional Credential Verification (`KST-INST-...`)
    if (registryId.toUpperCase().startsWith("KST-INST-")) {
      const instVer = await verifyInstitutionalCredentialByIdentifier(registryId);
      if (instVer.status === "not_found") {
        return {
          found: false,
          isValid: false,
          status: "missing",
          isDemo: false,
          reason: instVer.reason || `No institutional credential '${registryId}' exists.`,
          verificationUrl,
          credential: null,
          worker: null,
        };
      }
      if (instVer.status === "private") {
        return {
          found: true,
          isValid: false,
          status: "private",
          isDemo: instVer.isSimulated,
          reason:
            instVer.reason ||
            "Worker has disabled public disclosure for this institutional credential.",
          verificationUrl,
          credential: null,
          worker: null,
        };
      }

      const mappedStatus: CredentialLifecycleStatus =
        instVer.status === "tampered"
          ? "tampered"
          : instVer.status === "revoked"
            ? "revoked"
            : instVer.status === "suspended"
              ? "suspended"
              : instVer.status === "expired"
                ? "expired"
                : instVer.isSimulated
                  ? "demo"
                  : "active";

      return {
        found: true,
        isValid: instVer.isValid,
        status: mappedStatus,
        isDemo: instVer.isSimulated,
        reason: instVer.reason || "Institutional credential verification completed.",
        verificationUrl,
        credential: {
          registryId: instVer.credentialIdentifier,
          algorithm: "HMAC-SHA256",
          keyVersion: instVer.keyVersion || DEFAULT_KEY_VERSION,
          issuedAt: instVer.issuedAt || null,
          expiresAt: instVer.expiresAt ?? null,
          canonicalHash: instVer.canonicalHash ?? null,
          issuer: instVer.institutionName
            ? `${instVer.institutionName} (${instVer.authorizedIssuerName})`
            : CREDENTIAL_ISSUER,
        },
        worker: {
          registryId: instVer.credentialIdentifier,
          slug: instVer.credentialIdentifier.toLowerCase(),
          fullName: instVer.workerName || "Certified Craftsperson",
          avatarUrl: null,
          primaryTrade: instVer.tradeTitle,
          category: instVer.tradeTitle,
          nsqfLevel: instVer.nsqfLevel || null,
          yearsExperience: 0,
          city: "Guwahati",
          state: "Assam",
          kaamScore: 0,
          kaamScoreLevel: 1,
          kaamScoreTier: instVer.isSimulated
            ? "Simulated Institutional Evidence (Sandbox)"
            : "Institution Verified",
          aadhaarVerified: false,
          digiLockerLinked: false,
          phoneVerificationStatus: instVer.isSimulated ? "sandbox_verified" : "sms_verified",
          createdAt: instVer.issuedAt || new Date().toISOString(),
        },
      };
    }

    // 1. Check isolated local/demo store first when demo persistence is enabled
    if (isDemoPersistenceAllowed()) {
      const localWp = localDemoStore.findWorkerProfileBySlugOrId(registryId);
      const localCred = localDemoStore.findCredentialByRegistryId(
        localWp ? localWp.registry_id : registryId
      );

      if (localWp) {
        // Suspended or deleted account guard: NEVER publicly expose suspended workers
        if (!localDemoStore.isWorkerAccountActive(localWp.user_id)) {
          return {
            found: true,
            isValid: false,
            status: "suspended",
            isDemo: true,
            reason:
              "This worker account is currently suspended or inactive and is not publicly verifiable.",
            verificationUrl: buildVerificationUrl(localWp.registry_id),
            credential: null,
            worker: null,
          };
        }

        // Worker self-sovereign privacy guard: NEVER leak private profile info
        if (!localWp.is_published) {
          return {
            found: true,
            isValid: false,
            status: "private",
            isDemo: true,
            reason:
              "This craftsperson has set their digital skill card to private mode. No profile details are publicly exposed.",
            verificationUrl: buildVerificationUrl(localWp.registry_id),
            credential: null,
            worker: null,
          };
        }

        const tierInfo = resolveHonestTrustTier({
          totalScore: localWp.kaamscore,
          aadhaarVerified: false,
          digiLockerLinked: false,
          phoneVerificationStatus: localWp.phone_verification_status,
        });

        const publicWorker: PublicCredentialWorkerSummary = {
          registryId: localWp.registry_id,
          slug: localWp.slug,
          fullName: localWp.full_name,
          avatarUrl: localWp.avatar_url ?? null,
          primaryTrade: localWp.headline || localWp.occupation,
          category: localWp.category,
          nsqfLevel: localCred?.payload.nsqfLevel ?? null,
          yearsExperience: localWp.years_experience,
          city: localWp.city,
          state: localWp.state,
          kaamScore: localWp.kaamscore,
          kaamScoreLevel: localWp.kaamscore_level,
          kaamScoreTier: tierInfo.tier,
          aadhaarVerified: false,
          digiLockerLinked: false,
          phoneVerificationStatus: localWp.phone_verification_status || "not_verified",
          createdAt: localWp.created_at,
        };

        if (!localCred) {
          return {
            found: true,
            isValid: false,
            status: "unverified",
            isDemo: true,
            reason:
              "No cryptographic signature record exists for this skill card yet. Re-issue the credential from the worker dashboard.",
            verificationUrl: buildVerificationUrl(localWp.registry_id),
            credential: null,
            worker: publicWorker,
          };
        }

        return this.evaluateSignedRecord({
          registryId: localWp.registry_id,
          workerProfileId: localWp.id,
          payload: localCred.payload,
          storedHash: localCred.canonical_payload_hash,
          signature: localCred.signature,
          algorithm: localCred.algorithm,
          keyVersion: localCred.key_version,
          issuedAt: localCred.issued_at,
          expiresAt: localCred.expires_at,
          statusReason: localCred.status_reason,
          isDemo:
            localCred.is_demo ||
            localWp.phone_verification_status !== "sms_verified",
          worker: publicWorker,
        });
      }
    }

    // 2. Check Supabase authoritative database when configured
    if (isConfigured.supabase) {
      try {
        const supabase = await createServerSupabaseClient();
        const { data, error } = await supabase
          .from("worker_profiles")
          .select(
            `
            id,
            registry_id,
            slug,
            headline,
            years_experience,
            city,
            state,
            kaamscore,
            kaamscore_level,
            aadhaar_verified,
            digilocker_linked,
            phone_verification_status,
            is_published,
            created_at,
            occupation:occupations(name, nsqf_level),
            profile:profiles(full_name, avatar_url, account_status)
          `
          )
          .eq("registry_id", registryId)
          .maybeSingle();

        if (data && !error) {
          const profCheck = Array.isArray(data.profile) ? data.profile[0] : data.profile;
          if (profCheck?.account_status && profCheck.account_status !== "active") {
            return {
              found: true,
              isValid: false,
              status: "suspended",
              isDemo: isIsolatedDemoEnvironment(),
              reason:
                "This worker account is currently suspended or inactive and is not publicly verifiable.",
              verificationUrl: buildVerificationUrl(data.registry_id),
              credential: null,
              worker: null,
            };
          }

          if (!data.is_published) {
            return {
              found: true,
              isValid: false,
              status: "private",
              isDemo: isIsolatedDemoEnvironment(),
              reason:
                "This craftsperson has set their digital skill card to private mode. No profile details are publicly exposed.",
              verificationUrl: buildVerificationUrl(data.registry_id),
              credential: null,
              worker: null,
            };
          }

          const occ = Array.isArray(data.occupation) ? data.occupation[0] : data.occupation;
          const prof = Array.isArray(data.profile) ? data.profile[0] : data.profile;
          const phoneStatus = (data as { phone_verification_status?: string }).phone_verification_status || "not_verified";

          const tierInfo = resolveHonestTrustTier({
            totalScore: data.kaamscore || 300,
            aadhaarVerified: Boolean(data.aadhaar_verified),
            digiLockerLinked: Boolean(data.digilocker_linked),
            phoneVerificationStatus: phoneStatus,
          });

          const publicWorker: PublicCredentialWorkerSummary = {
            registryId: data.registry_id,
            slug: data.slug,
            fullName: prof?.full_name || "Craftsperson",
            avatarUrl: prof?.avatar_url || null,
            primaryTrade: occ?.name || data.headline,
            category: occ?.name || "Trade Craft",
            nsqfLevel:
              data.digilocker_linked && typeof occ?.nsqf_level === "number"
                ? occ.nsqf_level
                : null,
            yearsExperience: data.years_experience || 0,
            city: data.city,
            state: data.state,
            kaamScore: data.kaamscore || 300,
            kaamScoreLevel: data.kaamscore_level || 1,
            kaamScoreTier: tierInfo.tier,
            aadhaarVerified: Boolean(data.aadhaar_verified),
            digiLockerLinked: Boolean(data.digilocker_linked),
            phoneVerificationStatus: phoneStatus,
            createdAt: data.created_at,
          };

          const { data: credRow } = await supabase
            .from("credential_registry")
            .select("*")
            .eq("registry_id", data.registry_id)
            .maybeSingle();

          // Fail closed when credential_registry record is missing (never claim active!)
          if (!credRow) {
            return {
              found: true,
              isValid: false,
              status: "unverified",
              isDemo: isIsolatedDemoEnvironment(),
              reason:
                "This profile does not have a signed cryptographic record in the credential registry yet.",
              verificationUrl: buildVerificationUrl(data.registry_id),
              credential: null,
              worker: publicWorker,
            };
          }

          const payload: CanonicalCredentialPayload = {
            registryId: credRow.registry_id,
            workerProfileId: credRow.worker_profile_id,
            fullName: publicWorker.fullName,
            primaryTrade: publicWorker.primaryTrade,
            category: publicWorker.category,
            nsqfLevel: publicWorker.nsqfLevel,
            issuer: CREDENTIAL_ISSUER,
            issuedAt: credRow.issued_at,
            expiresAt: credRow.expires_at ?? null,
            status: credRow.status,
            keyVersion: credRow.key_version || DEFAULT_KEY_VERSION,
          };

          return this.evaluateSignedRecord({
            registryId: data.registry_id,
            workerProfileId: data.id,
            payload,
            storedHash: credRow.canonical_payload_hash,
            signature: credRow.signature,
            algorithm: (credRow.algorithm as "HMAC-SHA256" | "Ed25519") || "HMAC-SHA256",
            keyVersion: credRow.key_version || DEFAULT_KEY_VERSION,
            issuedAt: credRow.issued_at,
            expiresAt: credRow.expires_at ?? null,
            statusReason: credRow.revocation_reason ?? null,
            isDemo: isIsolatedDemoEnvironment() || phoneStatus !== "sms_verified",
            worker: publicWorker,
          });
        }
      } catch (err) {
        if (!isDemoPersistenceAllowed()) {
          console.error("[CredentialService] Verification lookup error:", err);
        }
      }
    }

    // 3. Illustrative sample cards ONLY in non-production / isolated demo mode
    if (isDemoPersistenceAllowed()) {
      const sample = FEATURED_PROFESSIONALS.find(
        (p) =>
          p.registryId.toLowerCase() === registryId.toLowerCase() ||
          p.id.toLowerCase() === registryId.toLowerCase()
      );
      if (sample) {
        const slug =
          sample.fullName.toLowerCase().replace(/\s+/g, "-") +
          "-" +
          sample.location.city.toLowerCase();
        return {
          found: true,
          isValid: false,
          status: "demo",
          isDemo: true,
          reason:
            "Illustrative sample profile shown only in demonstration mode. Not an active carrier-verified or government-issued credential.",
          verificationUrl: buildVerificationUrl(sample.registryId),
          credential: {
            registryId: sample.registryId,
            algorithm: "NONE",
            keyVersion: "demo-sample",
            issuedAt: "2025-03-12T00:00:00.000Z",
            expiresAt: null,
            canonicalHash: null,
            issuer: CREDENTIAL_ISSUER,
          },
          worker: {
            registryId: sample.registryId,
            slug,
            fullName: sample.fullName,
            avatarUrl: sample.photoUrl || null,
            primaryTrade: sample.primaryTrade,
            category: sample.primaryTrade.split("&")[0].trim(),
            nsqfLevel: null,
            yearsExperience: sample.yearsExperience,
            city: sample.location.city,
            state: sample.location.state,
            kaamScore: sample.kaamScore.totalScore,
            kaamScoreLevel: sample.kaamScore.level,
            kaamScoreTier: "Sandbox Test Profile",
            aadhaarVerified: false,
            digiLockerLinked: false,
            phoneVerificationStatus: "sandbox_verified",
            createdAt: "2025-03-12T00:00:00.000Z",
          },
        };
      }
    }

    // 4. Not Found
    return {
      found: false,
      isValid: false,
      status: "missing",
      isDemo: false,
      reason: `No workforce credential matching '${registryId}' exists in the KAAMSETU registry.`,
      verificationUrl,
      credential: null,
      worker: null,
    };
  }

  /**
   * Evaluates a stored signed credential against canonical hash, cryptographic signature,
   * key-version revocation, expiration, suspension, and revocation rules.
   */
  private static evaluateSignedRecord(params: {
    registryId: string;
    workerProfileId: string;
    payload: CanonicalCredentialPayload;
    storedHash: string;
    signature: string;
    algorithm: "HMAC-SHA256" | "Ed25519";
    keyVersion: string;
    issuedAt: string | null;
    expiresAt: string | null;
    statusReason: string | null;
    isDemo: boolean;
    worker: PublicCredentialWorkerSummary;
  }): PublicCredentialVerificationResult {
    const verificationUrl = buildVerificationUrl(params.registryId);
    const credMeta = {
      registryId: params.registryId,
      algorithm: params.algorithm,
      keyVersion: params.keyVersion,
      issuedAt: params.issuedAt,
      expiresAt: params.expiresAt,
      canonicalHash: params.storedHash,
      issuer: CREDENTIAL_ISSUER,
    };

    // Registry & profile binding check
    if (
      params.payload.registryId !== params.registryId ||
      params.payload.workerProfileId !== params.workerProfileId
    ) {
      return {
        found: true,
        isValid: false,
        status: "tampered",
        isDemo: params.isDemo,
        reason:
          "Credential registry identifier or worker profile binding does not match the signed record.",
        verificationUrl,
        credential: credMeta,
        worker: params.worker,
      };
    }

    // Canonical hash integrity check
    const expectedPayloadForHash: CanonicalCredentialPayload = {
      ...params.payload,
      keyVersion: params.keyVersion,
    };
    const recomputedHash = computeCanonicalHash(expectedPayloadForHash);
    if (params.storedHash && recomputedHash !== params.storedHash) {
      return {
        found: true,
        isValid: false,
        status: "tampered",
        isDemo: params.isDemo,
        reason:
          "Stored payload hash mismatch: Credential content has been altered since issuance.",
        verificationUrl,
        credential: credMeta,
        worker: params.worker,
      };
    }

    const ver = verifyCredentialSignature(params.payload, params.signature, {
      keyVersion: params.keyVersion,
      algorithm: params.algorithm,
    });

    if (!ver.isValid) {
      const mappedStatus: CredentialLifecycleStatus =
        ver.status === "unknown" ? "unverified" : ver.status;
      return {
        found: true,
        isValid: false,
        status: mappedStatus,
        isDemo: params.isDemo,
        reason:
          params.statusReason ||
          ver.reason ||
          "Cryptographic credential verification failed.",
        verificationUrl,
        credential: credMeta,
        worker: params.worker,
      };
    }

    if (params.isDemo) {
      return {
        found: true,
        isValid: true,
        status: "demo",
        isDemo: true,
        reason:
          "Cryptographic signature is valid in sandbox/demonstration mode. This card does not prove government ID, institutional certification, or live carrier phone verification.",
        verificationUrl,
        credential: credMeta,
        worker: params.worker,
      };
    }

    return {
      found: true,
      isValid: true,
      status: "active",
      isDemo: false,
      reason:
        "Cryptographic signature verified against KAAMSETU trust key registry.",
      verificationUrl,
      credential: credMeta,
      worker: params.worker,
    };
  }

  /**
   * Builds dashboard credential summary for the authenticated worker's own card.
   */
  public static async getWorkerCredentialSummary(params: {
    registryId: string;
    workerProfileId: string;
    fullName: string;
    primaryTrade: string;
    category: string;
    phoneVerificationStatus?: string | null;
  }): Promise<DashboardCredentialInfo> {
    const activeKeyVersion = getActiveKeyVersion();
    const verificationUrl = buildVerificationUrl(params.registryId);

    if (!params.workerProfileId || params.registryId === "PENDING-ONBOARDING") {
      return {
        registryId: params.registryId,
        status: "unverified",
        isValid: false,
        isDemo: isIsolatedDemoEnvironment(),
        algorithm: "NONE",
        keyVersion: activeKeyVersion,
        activeKeyVersion,
        needsRotation: false,
        issuedAt: null,
        expiresAt: null,
        canonicalHash: null,
        statusReason: "Complete worker onboarding to issue your signed skill card.",
        verificationUrl,
      };
    }

    if (isDemoPersistenceAllowed()) {
      const localCred = localDemoStore.findCredentialByRegistryId(params.registryId);
      if (localCred) {
        const ver = verifyCredentialSignature(localCred.payload, localCred.signature, {
          keyVersion: localCred.key_version,
          algorithm: localCred.algorithm,
        });
        const isDemo =
          localCred.is_demo || params.phoneVerificationStatus !== "sms_verified";
        const status: CredentialLifecycleStatus = !ver.isValid
          ? ver.status === "unknown"
            ? "unverified"
            : ver.status
          : isDemo
            ? "demo"
            : "active";

        return {
          registryId: params.registryId,
          status,
          isValid: ver.isValid,
          isDemo,
          algorithm: localCred.algorithm,
          keyVersion: localCred.key_version,
          activeKeyVersion,
          needsRotation:
            localCred.key_version.toLowerCase() !== activeKeyVersion.toLowerCase() ||
            isSigningKeyVersionRevoked(localCred.key_version),
          issuedAt: localCred.issued_at,
          expiresAt: localCred.expires_at,
          canonicalHash: localCred.canonical_payload_hash,
          statusReason: localCred.status_reason || ver.reason || null,
          verificationUrl,
        };
      }
    }

    if (isConfigured.supabase) {
      try {
        const supabase = await createServerSupabaseClient();
        const { data: credRow } = await supabase
          .from("credential_registry")
          .select("*")
          .eq("registry_id", params.registryId)
          .maybeSingle();

        if (credRow) {
          const payload: CanonicalCredentialPayload = {
            registryId: credRow.registry_id,
            workerProfileId: credRow.worker_profile_id,
            fullName: params.fullName,
            primaryTrade: params.primaryTrade,
            category: params.category,
            nsqfLevel: null,
            issuer: CREDENTIAL_ISSUER,
            issuedAt: credRow.issued_at,
            expiresAt: credRow.expires_at ?? null,
            status: credRow.status,
            keyVersion: credRow.key_version || DEFAULT_KEY_VERSION,
          };
          const ver = verifyCredentialSignature(payload, credRow.signature, {
            keyVersion: credRow.key_version || DEFAULT_KEY_VERSION,
          });
          const isDemo =
            isIsolatedDemoEnvironment() || params.phoneVerificationStatus !== "sms_verified";
          const status: CredentialLifecycleStatus = !ver.isValid
            ? ver.status === "unknown"
              ? "unverified"
              : ver.status
            : isDemo
              ? "demo"
              : "active";

          return {
            registryId: params.registryId,
            status,
            isValid: ver.isValid,
            isDemo,
            algorithm: (credRow.algorithm as "HMAC-SHA256" | "Ed25519") || "HMAC-SHA256",
            keyVersion: credRow.key_version || DEFAULT_KEY_VERSION,
            activeKeyVersion,
            needsRotation:
              (credRow.key_version || DEFAULT_KEY_VERSION).toLowerCase() !==
                activeKeyVersion.toLowerCase() ||
              isSigningKeyVersionRevoked(credRow.key_version || DEFAULT_KEY_VERSION),
            issuedAt: credRow.issued_at,
            expiresAt: credRow.expires_at ?? null,
            canonicalHash: credRow.canonical_payload_hash,
            statusReason: credRow.revocation_reason || ver.reason || null,
            verificationUrl,
          };
        }
      } catch {
        // Fallback below
      }
    }

    return {
      registryId: params.registryId,
      status: "unverified",
      isValid: false,
      isDemo: isIsolatedDemoEnvironment() || params.phoneVerificationStatus !== "sms_verified",
      algorithm: "NONE",
      keyVersion: activeKeyVersion,
      activeKeyVersion,
      needsRotation: false,
      issuedAt: null,
      expiresAt: null,
      canonicalHash: null,
      statusReason: "Not yet cryptographically signed. Use Re-Sign Credential to anchor.",
      verificationUrl,
    };
  }

  /**
   * Re-signs an eligible worker's credential under the current active key version.
   * Strictly blocks self-reissuance of revoked or suspended credentials.
   */
  public static async rotateWorkerCredential(params: {
    registryId: string;
    workerProfileId: string;
    fullName: string;
    primaryTrade: string;
    category: string;
    phoneVerificationStatus?: string | null;
  }): Promise<{
    allowed: boolean;
    errorCode?: "CREDENTIAL_REVOKED" | "CREDENTIAL_SUSPENDED";
    errorMessage?: string;
    previousKeyVersion: string | null;
    newKeyVersion: string;
    rotated: boolean;
    credential?: DashboardCredentialInfo;
    keyRegistry?: ReturnType<typeof listConfiguredSigningKeyVersions>;
  }> {
    let previousKeyVersion: string | null = null;
    let currentStatus: "active" | "suspended" | "revoked" | null = null;

    if (isDemoPersistenceAllowed()) {
      const existing = localDemoStore.findCredentialByRegistryId(params.registryId);
      if (existing) {
        previousKeyVersion = existing.key_version;
        currentStatus = existing.status;
      }
    }

    if (!currentStatus && isConfigured.supabase) {
      try {
        const supabase = createAdminClient();
        const { data } = await supabase
          .from("credential_registry")
          .select("key_version, status")
          .eq("registry_id", params.registryId)
          .maybeSingle();
        if (data) {
          previousKeyVersion = data.key_version || DEFAULT_KEY_VERSION;
          currentStatus = data.status as "active" | "suspended" | "revoked";
        }
      } catch {
        // ignore if unreachable in local/demo
      }
    }

    if (currentStatus === "revoked") {
      return {
        allowed: false,
        errorCode: "CREDENTIAL_REVOKED",
        errorMessage:
          "Revoked credentials cannot be self-reissued. Contact KAAMSETU institutional support.",
        previousKeyVersion,
        newKeyVersion: getActiveKeyVersion(),
        rotated: false,
      };
    }

    if (currentStatus === "suspended") {
      return {
        allowed: false,
        errorCode: "CREDENTIAL_SUSPENDED",
        errorMessage:
          "Suspended credentials cannot be re-signed while under review.",
        previousKeyVersion,
        newKeyVersion: getActiveKeyVersion(),
        rotated: false,
      };
    }

    const newKeyVersion = getActiveKeyVersion();
    const credential = await this.issueOrRefreshWorkerCredential({
      registryId: params.registryId,
      workerProfileId: params.workerProfileId,
      fullName: params.fullName,
      primaryTrade: params.primaryTrade,
      category: params.category,
      phoneVerificationStatus: params.phoneVerificationStatus,
      keyVersion: newKeyVersion,
      status: "active",
    });

    return {
      allowed: true,
      previousKeyVersion,
      newKeyVersion: credential.keyVersion,
      rotated: previousKeyVersion !== null && previousKeyVersion !== credential.keyVersion,
      credential,
      keyRegistry: listConfiguredSigningKeyVersions(),
    };
  }

  /**
   * Administrative/institutional lifecycle status update (active, suspended, revoked).
   * Re-signs canonical payload with updated status so signature integrity stays truthful.
   */
  public static async transitionCredentialStatus(
    registryId: string,
    status: "active" | "suspended" | "revoked",
    reason: string | null = null
  ): Promise<DashboardCredentialInfo | null> {
    if (isDemoPersistenceAllowed()) {
      const existing = localDemoStore.findCredentialByRegistryId(registryId);
      if (existing) {
        return this.issueOrRefreshWorkerCredential({
          registryId: existing.registry_id,
          workerProfileId: existing.worker_profile_id,
          fullName: existing.payload.fullName,
          primaryTrade: existing.payload.primaryTrade,
          category: existing.payload.category,
          nsqfLevel: existing.payload.nsqfLevel,
          issuedAt: existing.issued_at,
          expiresAt: existing.expires_at,
          status,
          statusReason: reason,
          keyVersion: existing.key_version,
          algorithm: existing.algorithm,
          isDemo: existing.is_demo,
        });
      }
    }

    if (isConfigured.supabase) {
      const supabase = createAdminClient();
      const { data: credRow } = await supabase
        .from("credential_registry")
        .select("*")
        .eq("registry_id", registryId)
        .maybeSingle();
      if (!credRow) return null;

      const { data: wp } = await supabase
        .from("worker_profiles")
        .select("headline, occupation:occupations(name), profile:profiles(full_name)")
        .eq("id", credRow.worker_profile_id)
        .maybeSingle();

      const occ = Array.isArray(wp?.occupation) ? wp?.occupation[0] : wp?.occupation;
      const prof = Array.isArray(wp?.profile) ? wp?.profile[0] : wp?.profile;

      return this.issueOrRefreshWorkerCredential({
        registryId: credRow.registry_id,
        workerProfileId: credRow.worker_profile_id,
        fullName: prof?.full_name || "Craftsperson",
        primaryTrade: occ?.name || wp?.headline || "Skilled Trade",
        category: occ?.name || "Trade Craft",
        issuedAt: credRow.issued_at,
        expiresAt: credRow.expires_at ?? null,
        status,
        statusReason: reason,
        keyVersion: credRow.key_version || DEFAULT_KEY_VERSION,
      });
    }

    return null;
  }
}
