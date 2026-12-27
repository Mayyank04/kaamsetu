/**
 * KAAMSETU — Isolated Local & Demonstration Persistence Store
 *
 * Strictly scoped to Local Development (NODE_ENV !== 'production') and
 * Isolated Demonstration Deployments (KAAMSETU_DEPLOYMENT_ENV === 'demo').
 *
 * NEVER enabled in live production. Never accesses or mixes with live production data.
 * Uses scrypt password hashing with per-account random salt (zero plaintext passwords).
 */

import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import {
  AppRole,
  Booking,
  BookingStatus,
  ContractorOrganization,
  Institution,
} from "@/types/database.types";
import { VendorProfile } from "@/types/vendor";

export interface DemoOnboardingDraftRecord {
  user_id: string;
  role: AppRole;
  workflow_style: "guided_12_step" | "voice_attestation" | "role_guided";
  language: string;
  current_step: number;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface DemoCustomerPreferenceRecord {
  user_id: string;
  display_name: string;
  city: string;
  state: string;
  district: string;
  locality: string;
  pincode: string;
  preferred_language: string;
  service_interests: string[];
  contact_preference: "phone" | "whatsapp" | "in_app";
  is_dispatch_eligible: boolean;
  created_at: string;
  updated_at: string;
}

export interface DemoRecoveryCodeRecord {
  id: string;
  hash: string;
  salt: string;
  used_at: string | null;
}

export interface DemoSessionRecord {
  id: string;
  user_id: string;
  device_label: string;
  user_agent_hash: string | null;
  ip_masked: string | null;
  mfa_verified: boolean;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

export interface DemoEmailChangeRecord {
  id: string;
  user_id: string;
  new_email: string;
  token_hash: string;
  attempts: number;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
}

export interface DemoAccountRecord {
  id: string;
  email: string | null;
  email_verified: boolean;
  full_name: string;
  phone: string;
  role: AppRole;
  password_hash: string;
  account_status: "active" | "suspended" | "deleted";
  phone_verification_status: string;
  verification_method: string;
  phone_verified: boolean;
  is_demo_account: boolean;
  onboarding_completed?: boolean;
  onboarding_completed_at?: string | null;
  privacy_preferences?: Record<string, unknown>;
  mfa_enabled?: boolean;
  mfa_encrypted_secret?: string | null;
  mfa_last_verified_step?: number | null;
  mfa_recovery_codes?: DemoRecoveryCodeRecord[];
  password_changed_at?: string | null;
  suspended_at?: string | null;
  deleted_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DemoWorkerProfileRecord {
  id: string;
  user_id: string;
  registry_id: string;
  slug: string;
  full_name: string;
  occupation: string;
  category: string;
  category_slug: string;
  headline: string;
  bio: string;
  years_experience: number;
  daily_rate_min: number | null;
  daily_rate_max: number | null;
  city: string;
  state: string;
  district: string | null;
  locality: string | null;
  pincode: string;
  languages: string[];
  skills: string[];
  equipment_handled: string[];
  kaamscore: number;
  kaamscore_level: number;
  is_published: boolean;
  availability_status: "available" | "on_site" | "unavailable";
  phone_verification_status: string;
  is_dispatch_eligible: boolean;
  profile_type: string;
  business_name?: string | null;
  vendor_type?: string | null;
  stall_type?: string | null;
  operating_hours?: string | null;
  product_catalog?: unknown[];
  delivery_available?: boolean;
  contact_preference?: string;
  created_at: string;
  updated_at: string;
}

interface PersistedDemoData {
  accounts: Record<string, DemoAccountRecord>;
  workerProfiles: Record<string, DemoWorkerProfileRecord>;
  vendorProfiles: Record<string, VendorProfile>;
  contractorOrgs: Record<string, ContractorOrganization>;
  institutions: Record<string, Institution & { user_id?: string | null; accreditation_code?: string | null; city?: string | null; pincode?: string | null; primary_trades?: string[] }>;
  customerPreferences: Record<string, DemoCustomerPreferenceRecord>;
  onboardingDrafts: Record<string, DemoOnboardingDraftRecord>;
  bookings: Record<string, Booking>;
  consumedProofJtis: Record<string, number>;
  sessions: Record<string, DemoSessionRecord>;
  emailChangeRequests: Record<string, DemoEmailChangeRecord>;
}

const STORE_FILE_PATH = path.join(os.tmpdir(), "kaamsetu-isolated-demo-store.json");

export function isDemoPersistenceAllowed(): boolean {
  if (process.env.KAAMSETU_DEPLOYMENT_ENV === "demo") {
    return true;
  }
  return process.env.NODE_ENV !== "production";
}

export function isNetworkOrConnectivityError(err: unknown): boolean {
  if (!err) return false;
  const msg =
    typeof err === "string"
      ? err
      : err instanceof Error
      ? `${err.message} ${(err as { cause?: { code?: string; message?: string } }).cause?.code || ""} ${(err as { cause?: { message?: string } }).cause?.message || ""}`
      : typeof err === "object" && err !== null && "message" in err
      ? String((err as { message?: unknown }).message)
      : "";
  const lower = msg.toLowerCase();
  return (
    lower.includes("fetch failed") ||
    lower.includes("enotfound") ||
    lower.includes("econnrefused") ||
    lower.includes("etimedout") ||
    lower.includes("eai_again") ||
    lower.includes("network") ||
    lower.includes("abort")
  );
}

function shouldPersistToDisk(): boolean {
  // Keep automated node:test runs isolated in memory; persist to disk in dev/demo servers
  if (process.env.NODE_ENV === "test") return false;
  if (process.argv.some((a) => a.includes("--test") || a.includes(".test."))) return false;
  return isDemoPersistenceAllowed();
}

function createEmptyStore(): PersistedDemoData {
  return {
    accounts: {},
    workerProfiles: {},
    vendorProfiles: {},
    contractorOrgs: {},
    institutions: {},
    customerPreferences: {},
    onboardingDrafts: {},
    bookings: {},
    consumedProofJtis: {},
    sessions: {},
    emailChangeRequests: {},
  };
}

function getMemoryContainer(): PersistedDemoData {
  const g = globalThis as unknown as { __kaamsetu_isolated_demo_store?: PersistedDemoData };
  if (!g.__kaamsetu_isolated_demo_store) {
    if (shouldPersistToDisk() && fs.existsSync(STORE_FILE_PATH)) {
      try {
        const raw = fs.readFileSync(STORE_FILE_PATH, "utf-8");
        const parsed = JSON.parse(raw) as Partial<PersistedDemoData>;
        g.__kaamsetu_isolated_demo_store = {
          accounts: parsed.accounts || {},
          workerProfiles: parsed.workerProfiles || {},
          vendorProfiles: parsed.vendorProfiles || {},
          contractorOrgs: parsed.contractorOrgs || {},
          institutions: parsed.institutions || {},
          customerPreferences: parsed.customerPreferences || {},
          onboardingDrafts: parsed.onboardingDrafts || {},
          bookings: parsed.bookings || {},
          consumedProofJtis: parsed.consumedProofJtis || {},
          sessions: parsed.sessions || {},
          emailChangeRequests: parsed.emailChangeRequests || {},
        };
      } catch {
        g.__kaamsetu_isolated_demo_store = createEmptyStore();
      }
    } else {
      g.__kaamsetu_isolated_demo_store = createEmptyStore();
    }
  }
  return g.__kaamsetu_isolated_demo_store;
}

function flushToDisk(store: PersistedDemoData): void {
  if (!shouldPersistToDisk()) return;
  try {
    fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(store, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal in read-only serverless /tmp edge cases
  }
}

export function hashDemoPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyDemoPassword(password: string, storedHash: string): boolean {
  try {
    const [scheme, salt, expectedHex] = storedHash.split(":");
    if (scheme !== "scrypt" || !salt || !expectedHex) return false;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export const localDemoStore = {
  findAccountByPhone(phone: string): DemoAccountRecord | null {
    const store = getMemoryContainer();
    const clean = phone.trim();
    const digits10 = clean.replace(/\D/g, "").slice(-10);
    for (const acc of Object.values(store.accounts)) {
      if (acc.phone === clean || acc.phone.replace(/\D/g, "").slice(-10) === digits10) {
        return acc;
      }
    }
    return null;
  },

  findAccountByEmail(email: string): DemoAccountRecord | null {
    const store = getMemoryContainer();
    const lower = email.trim().toLowerCase();
    for (const acc of Object.values(store.accounts)) {
      if (acc.email && acc.email.toLowerCase() === lower) {
        return acc;
      }
    }
    return null;
  },

  findAccountById(id: string): DemoAccountRecord | null {
    const store = getMemoryContainer();
    return store.accounts[id] || null;
  },

  saveAccount(record: DemoAccountRecord): DemoAccountRecord {
    const store = getMemoryContainer();
    store.accounts[record.id] = record;
    flushToDisk(store);
    return record;
  },

  saveWorkerProfile(profile: DemoWorkerProfileRecord): DemoWorkerProfileRecord {
    const store = getMemoryContainer();
    // Enforce one worker profile per user_id: preserve original id/registry_id/slug on updates
    const existing = Object.values(store.workerProfiles).find(
      (wp) => wp.user_id === profile.user_id
    );
    const merged: DemoWorkerProfileRecord = existing
      ? {
          ...profile,
          id: existing.id,
          registry_id: existing.registry_id,
          slug: existing.slug,
          created_at: existing.created_at,
        }
      : profile;
    store.workerProfiles[merged.id] = merged;
    flushToDisk(store);
    return merged;
  },

  markAccountOnboardingCompleted(
    userId: string,
    privacyPreferences?: Record<string, unknown>
  ): void {
    const store = getMemoryContainer();
    const acc = store.accounts[userId];
    if (acc) {
      const nowIso = new Date().toISOString();
      acc.onboarding_completed = true;
      acc.onboarding_completed_at = acc.onboarding_completed_at || nowIso;
      if (privacyPreferences) {
        acc.privacy_preferences = {
          ...(acc.privacy_preferences || {}),
          ...privacyPreferences,
        };
      }
      acc.updated_at = nowIso;
      flushToDisk(store);
    }
  },

  saveOnboardingDraft(draft: DemoOnboardingDraftRecord): DemoOnboardingDraftRecord {
    const store = getMemoryContainer();
    const existing = store.onboardingDrafts[draft.user_id];
    const saved: DemoOnboardingDraftRecord = {
      ...draft,
      created_at: existing?.created_at || draft.created_at,
    };
    store.onboardingDrafts[draft.user_id] = saved;
    flushToDisk(store);
    return saved;
  },

  getOnboardingDraft(userId: string): DemoOnboardingDraftRecord | null {
    const store = getMemoryContainer();
    return store.onboardingDrafts[userId] || null;
  },

  deleteOnboardingDraft(userId: string): void {
    const store = getMemoryContainer();
    if (store.onboardingDrafts[userId]) {
      delete store.onboardingDrafts[userId];
      flushToDisk(store);
    }
  },

  saveVendorProfile(profile: VendorProfile): VendorProfile {
    const store = getMemoryContainer();
    const existing = Object.values(store.vendorProfiles).find(
      (v) => v.userId === profile.userId
    );
    const merged: VendorProfile = existing
      ? { ...profile, id: existing.id, createdAt: existing.createdAt }
      : profile;
    store.vendorProfiles[merged.id] = merged;
    flushToDisk(store);
    return merged;
  },

  findVendorProfileByUserId(userId: string): VendorProfile | null {
    const store = getMemoryContainer();
    return (
      Object.values(store.vendorProfiles).find((v) => v.userId === userId) || null
    );
  },

  saveContractorOrg(org: ContractorOrganization): ContractorOrganization {
    const store = getMemoryContainer();
    const existing = Object.values(store.contractorOrgs).find(
      (c) => c.owner_id === org.owner_id
    );
    const merged: ContractorOrganization = existing
      ? { ...org, id: existing.id, created_at: existing.created_at }
      : org;
    store.contractorOrgs[merged.id] = merged;
    flushToDisk(store);
    return merged;
  },

  findContractorOrgByOwnerId(ownerId: string): ContractorOrganization | null {
    const store = getMemoryContainer();
    return (
      Object.values(store.contractorOrgs).find((c) => c.owner_id === ownerId) || null
    );
  },

  saveInstitution(
    inst: Institution & {
      user_id?: string | null;
      accreditation_code?: string | null;
      city?: string | null;
      pincode?: string | null;
      primary_trades?: string[];
    }
  ) {
    const store = getMemoryContainer();
    const existing = inst.user_id
      ? Object.values(store.institutions).find((i) => i.user_id === inst.user_id)
      : store.institutions[inst.id];
    const merged = existing
      ? { ...inst, id: existing.id, created_at: existing.created_at }
      : inst;
    store.institutions[merged.id] = merged;
    flushToDisk(store);
    return merged;
  },

  findInstitutionByUserId(userId: string) {
    const store = getMemoryContainer();
    return (
      Object.values(store.institutions).find((i) => i.user_id === userId) || null
    );
  },

  findInstitutionById(id: string) {
    const store = getMemoryContainer();
    return store.institutions[id] || null;
  },

  saveCustomerPreferences(
    pref: DemoCustomerPreferenceRecord
  ): DemoCustomerPreferenceRecord {
    const store = getMemoryContainer();
    const existing = store.customerPreferences[pref.user_id];
    const merged: DemoCustomerPreferenceRecord = existing
      ? { ...pref, created_at: existing.created_at }
      : pref;
    store.customerPreferences[pref.user_id] = merged;
    flushToDisk(store);
    return merged;
  },

  findCustomerPreferencesByUserId(
    userId: string
  ): DemoCustomerPreferenceRecord | null {
    const store = getMemoryContainer();
    return store.customerPreferences[userId] || null;
  },

  findWorkerProfileByUserId(userId: string): DemoWorkerProfileRecord | null {
    const store = getMemoryContainer();
    for (const wp of Object.values(store.workerProfiles)) {
      if (wp.user_id === userId) return wp;
    }
    return null;
  },

  findWorkerProfileBySlugOrId(identifier: string): DemoWorkerProfileRecord | null {
    const store = getMemoryContainer();
    const target = identifier.toLowerCase();
    for (const wp of Object.values(store.workerProfiles)) {
      if (
        wp.id.toLowerCase() === target ||
        wp.slug.toLowerCase() === target ||
        wp.registry_id.toLowerCase() === target
      ) {
        return wp;
      }
    }
    return null;
  },

  listPublishedWorkerProfiles(): DemoWorkerProfileRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.workerProfiles).filter((wp) => wp.is_published);
  },

  saveBooking(booking: Booking): Booking {
    const store = getMemoryContainer();
    store.bookings[booking.id] = booking;
    flushToDisk(store);
    return booking;
  },

  findDuplicateBooking(
    customerId: string,
    workerProfileId: string,
    serviceTitle: string,
    scheduledStart: string
  ): Booking | null {
    const store = getMemoryContainer();
    const fiveMinAgo = Date.now() - 5 * 60 * 1000;
    for (const bk of Object.values(store.bookings)) {
      const createdMs = Date.parse(bk.created_at || "");
      if (
        bk.customer_id === customerId &&
        bk.worker_profile_id === workerProfileId &&
        bk.service_title.toLowerCase() === serviceTitle.toLowerCase() &&
        bk.scheduled_start === scheduledStart &&
        bk.status !== "cancelled" &&
        createdMs >= fiveMinAgo
      ) {
        return bk;
      }
    }
    return null;
  },

  getCustomerBookings(customerId: string): Booking[] {
    const store = getMemoryContainer();
    return Object.values(store.bookings)
      .filter((b) => b.customer_id === customerId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  getWorkerBookings(workerProfileId: string): Booking[] {
    const store = getMemoryContainer();
    return Object.values(store.bookings)
      .filter((b) => b.worker_profile_id === workerProfileId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  getBookingById(bookingId: string): Booking | null {
    const store = getMemoryContainer();
    return store.bookings[bookingId] || null;
  },

  updateBookingStatus(
    bookingId: string,
    status: BookingStatus,
    cancellationReason?: string
  ): Booking | null {
    const store = getMemoryContainer();
    const existing = store.bookings[bookingId];
    if (!existing) return null;
    const updated: Booking = {
      ...existing,
      status,
      cancellation_reason: cancellationReason ?? existing.cancellation_reason,
      final_cost: status === "completed" ? existing.final_cost ?? existing.estimated_cost : existing.final_cost,
      updated_at: new Date().toISOString(),
    };
    store.bookings[bookingId] = updated;
    flushToDisk(store);
    return updated;
  },

  isProofConsumed(jti: string): boolean {
    const store = getMemoryContainer();
    const nowSec = Math.floor(Date.now() / 1000);
    for (const [key, exp] of Object.entries(store.consumedProofJtis)) {
      if (exp < nowSec) delete store.consumedProofJtis[key];
    }
    return Boolean(store.consumedProofJtis[jti]);
  },

  markProofConsumed(jti: string, expSec: number): void {
    const store = getMemoryContainer();
    store.consumedProofJtis[jti] = expSec;
    flushToDisk(store);
  },

  saveSession(session: DemoSessionRecord): DemoSessionRecord {
    const store = getMemoryContainer();
    store.sessions[session.id] = session;
    flushToDisk(store);
    return session;
  },

  getSession(sessionId: string): DemoSessionRecord | null {
    const store = getMemoryContainer();
    return store.sessions[sessionId] || null;
  },

  listUserSessions(userId: string): DemoSessionRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.sessions)
      .filter((s) => s.user_id === userId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  revokeSession(sessionId: string, userId: string, reason: string): boolean {
    const store = getMemoryContainer();
    const s = store.sessions[sessionId];
    if (!s || s.user_id !== userId || s.revoked_at) return false;
    s.revoked_at = new Date().toISOString();
    s.revoked_reason = reason;
    flushToDisk(store);
    return true;
  },

  revokeAllUserSessions(userId: string, reason: string, exceptSessionId: string | null = null): number {
    const store = getMemoryContainer();
    const nowIso = new Date().toISOString();
    let count = 0;
    for (const s of Object.values(store.sessions)) {
      if (s.user_id === userId && !s.revoked_at && (!exceptSessionId || s.id !== exceptSessionId)) {
        s.revoked_at = nowIso;
        s.revoked_reason = reason;
        count += 1;
      }
    }
    if (count > 0) flushToDisk(store);
    return count;
  },

  markSessionMfaVerified(sessionId: string, userId: string): void {
    const store = getMemoryContainer();
    const s = store.sessions[sessionId];
    if (s && s.user_id === userId) {
      s.mfa_verified = true;
      s.last_seen_at = new Date().toISOString();
      flushToDisk(store);
    }
  },

  saveEmailChangeRequest(record: DemoEmailChangeRecord): DemoEmailChangeRecord {
    const store = getMemoryContainer();
    store.emailChangeRequests[record.id] = record;
    flushToDisk(store);
    return record;
  },

  getLatestEmailChangeRequest(userId: string): DemoEmailChangeRecord | null {
    const store = getMemoryContainer();
    const matches = Object.values(store.emailChangeRequests)
      .filter((r) => r.user_id === userId && !r.consumed_at)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    return matches[0] || null;
  },

  markEmailChangeConsumed(id: string): void {
    const store = getMemoryContainer();
    const r = store.emailChangeRequests[id];
    if (r) {
      r.consumed_at = new Date().toISOString();
      flushToDisk(store);
    }
  },

  incrementEmailChangeAttempt(id: string): number {
    const store = getMemoryContainer();
    const r = store.emailChangeRequests[id];
    if (!r) return 0;
    r.attempts += 1;
    flushToDisk(store);
    return r.attempts;
  },

  reset(): void {
    const g = globalThis as unknown as { __kaamsetu_isolated_demo_store?: PersistedDemoData };
    g.__kaamsetu_isolated_demo_store = createEmptyStore();
    if (shouldPersistToDisk() && fs.existsSync(STORE_FILE_PATH)) {
      try {
        fs.unlinkSync(STORE_FILE_PATH);
      } catch {
        // ignore
      }
    }
  },
};
