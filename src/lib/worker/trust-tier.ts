/**
 * KAAMSETU — Truthful Skill & Trust Tier Resolution
 *
 * Ensures self-declared skills and sandbox test profiles are NEVER misrepresented
 * as institution-verified, DigiLocker-verified, or sovereign-master credentials.
 */

import { SkillVerificationType } from "@/types/dashboard";

const INSTITUTIONAL_OR_VERIFIED_SKILL_TYPES: ReadonlySet<string> = new Set([
  "official_government_verified",
  "digilocker_verified",
  "third_party_verified",
]);

const PEER_OR_CUSTOMER_SKILL_TYPES: ReadonlySet<string> = new Set([
  "peer_confirmed",
  "peer_endorsed",
  "customer_confirmed",
]);

export function isInstitutionallyVerifiedSkill(type: SkillVerificationType | string): boolean {
  return INSTITUTIONAL_OR_VERIFIED_SKILL_TYPES.has(type);
}

export function isPeerVerifiedSkill(type: SkillVerificationType | string): boolean {
  return PEER_OR_CUSTOMER_SKILL_TYPES.has(type);
}

export function isSelfDeclaredSkill(type: SkillVerificationType | string): boolean {
  return !isInstitutionallyVerifiedSkill(type) && !isPeerVerifiedSkill(type);
}

export interface HonestTierInput {
  totalScore: number;
  aadhaarVerified: boolean;
  digiLockerLinked: boolean;
  phoneVerificationStatus?: string | null;
  verifiedSkillsCount?: number;
  peerConfirmedSkillsCount?: number;
}

export function resolveHonestTrustTier(input: HonestTierInput): {
  tier: string;
  isInstitutionallyVerified: boolean;
  isSandboxOnly: boolean;
} {
  const hasInstitutionalProof = Boolean(
    input.aadhaarVerified ||
      input.digiLockerLinked ||
      (input.verifiedSkillsCount ?? 0) > 0
  );

  if (hasInstitutionalProof && input.totalScore >= 820) {
    return {
      tier: "Sovereign Master",
      isInstitutionallyVerified: true,
      isSandboxOnly: false,
    };
  }

  if (hasInstitutionalProof) {
    return {
      tier: "Institution Verified",
      isInstitutionallyVerified: true,
      isSandboxOnly: false,
    };
  }

  if ((input.peerConfirmedSkillsCount ?? 0) > 0) {
    return {
      tier: "Peer-Endorsed Artisan",
      isInstitutionallyVerified: false,
      isSandboxOnly: input.phoneVerificationStatus === "sandbox_verified",
    };
  }

  if (input.phoneVerificationStatus === "sms_verified") {
    return {
      tier: "Phone-Verified Profile",
      isInstitutionallyVerified: false,
      isSandboxOnly: false,
    };
  }

  if (input.phoneVerificationStatus === "sandbox_verified") {
    return {
      tier: "Sandbox Test Profile",
      isInstitutionallyVerified: false,
      isSandboxOnly: true,
    };
  }

  return {
    tier: "Self-Declared Profile",
    isInstitutionallyVerified: false,
    isSandboxOnly: false,
  };
}
