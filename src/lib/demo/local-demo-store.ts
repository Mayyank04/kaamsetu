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
import { AppRole, Booking, BookingStatus } from "@/types/database.types";
import { getDeploymentEnvironment } from "@/lib/env";
import { getRateLimitHmacSecret } from "@/lib/security/rate-limiter";

export const DEMO_ACCOUNT_COOKIE = "kaamsetu_demo_account";
export const DEMO_PROFILE_COOKIE = "kaamsetu_demo_profile";
export const DEMO_APPLICATIONS_COOKIE = "kaamsetu_demo_apps";
export const DEMO_BOOKINGS_COOKIE = "kaamsetu_demo_bookings";

export interface DemoOpportunityApplicationRecord {
  id: string;
  opportunity_id: string;
  user_id: string;
  worker_profile_id: string | null;
  applicant_name: string;
  note: string | null;
  status: "applied" | "shortlisted" | "withdrawn";
  age_eligible_confirmed: boolean;
  worker_consent_given: boolean;
  applied_at: string;
}

export interface DemoAbuseReportRecord {
  id: string;
  reporter_user_id: string;
  target_type: string;
  target_id: string;
  reason: string;
  details: string | null;
  status: "submitted";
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
  account_status: "active" | "suspended";
  phone_verification_status: string;
  verification_method: string;
  phone_verified: boolean;
  is_demo_account: boolean;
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
  bookings: Record<string, Booking>;
  consumedProofJtis: Record<string, number>;
  opportunityApplications: Record<string, DemoOpportunityApplicationRecord>;
  abuseReports: Record<string, DemoAbuseReportRecord>;
}

const STORE_FILE_PATH = path.join(os.tmpdir(), "kaamsetu-isolated-demo-store.json");

export function isDemoPersistenceAllowed(): boolean {
  return getDeploymentEnvironment() !== "production";
}

/**
 * Signs an isolated demonstration payload into an HMAC-SHA256 HttpOnly cookie value
 * so Vercel serverless cold starts preserve synthetic demo state without touching live DB.
 * Strictly returns null in live production.
 */
export function signDemoCookiePayload<T extends object>(namespace: string, payload: T): string | null {
  if (!isDemoPersistenceAllowed()) return null;
  try {
    const secret = getRateLimitHmacSecret();
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = crypto
      .createHmac("sha256", secret)
      .update(`demo-cookie:${namespace}:${encoded}`)
      .digest("base64url");
    return `${encoded}.${sig}`;
  } catch {
    return null;
  }
}

export function verifyDemoCookiePayload<T>(namespace: string, token?: string | null): T | null {
  if (!isDemoPersistenceAllowed() || !token) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const secret = getRateLimitHmacSecret();
    const expected = crypto
      .createHmac("sha256", secret)
      .update(`demo-cookie:${namespace}:${encoded}`)
      .digest("base64url");
    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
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
    bookings: {},
    consumedProofJtis: {},
    opportunityApplications: {},
    abuseReports: {},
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
          bookings: parsed.bookings || {},
          consumedProofJtis: parsed.consumedProofJtis || {},
          opportunityApplications: parsed.opportunityApplications || {},
          abuseReports: parsed.abuseReports || {},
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
    store.workerProfiles[profile.id] = profile;
    flushToDisk(store);
    return profile;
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

  findOpportunityApplication(userId: string, opportunityId: string): DemoOpportunityApplicationRecord | null {
    const store = getMemoryContainer();
    for (const app of Object.values(store.opportunityApplications)) {
      if (app.user_id === userId && app.opportunity_id === opportunityId && app.status !== "withdrawn") {
        return app;
      }
    }
    return null;
  },

  saveOpportunityApplication(app: DemoOpportunityApplicationRecord): DemoOpportunityApplicationRecord {
    const store = getMemoryContainer();
    store.opportunityApplications[app.id] = app;
    flushToDisk(store);
    return app;
  },

  listUserOpportunityApplications(userId: string): DemoOpportunityApplicationRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.opportunityApplications)
      .filter((a) => a.user_id === userId)
      .sort((a, b) => Date.parse(b.applied_at) - Date.parse(a.applied_at));
  },

  saveAbuseReport(report: DemoAbuseReportRecord): DemoAbuseReportRecord {
    const store = getMemoryContainer();
    store.abuseReports[report.id] = report;
    flushToDisk(store);
    return report;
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
