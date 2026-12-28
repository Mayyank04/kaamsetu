/**
 * KAAMSETU — Offline Reconnection & Duplicate-Mutation Guard
 *
 * Ensures state-changing client submissions (bookings, vendor enquiries, billing orders)
 * preserve a stable idempotency key across offline drops, slow-network timeouts, and
 * reconnection retries so the same logical user action is never duplicated.
 */

const STORAGE_PREFIX = "kaamsetu_pending_mutation:";

function hashFingerprint(input: string): string {
  // Deterministic non-cryptographic FNV-1a 32-bit hash for client payload keying
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function generateIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rand}`;
}

export function buildMutationStorageKey(scope: string, payloadFingerprint: string): string {
  return `${STORAGE_PREFIX}${scope}:${hashFingerprint(payloadFingerprint)}`;
}

/**
 * Returns an existing pending idempotency key for the exact (scope, payloadFingerprint)
 * if a previous attempt dropped offline or timed out, or creates & stores a fresh key.
 */
export function getOrCreatePendingMutationKey(
  scope: string,
  payloadFingerprint: string,
  storage?: Pick<Storage, "getItem" | "setItem">
): string {
  const targetStorage =
    storage ?? (typeof window !== "undefined" ? window.sessionStorage : undefined);
  const storageKey = buildMutationStorageKey(scope, payloadFingerprint);

  if (targetStorage) {
    try {
      const raw = targetStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { key?: string; createdAt?: number };
        // Expire stale client keys after 30 minutes
        if (
          typeof parsed.key === "string" &&
          parsed.key.length >= 10 &&
          typeof parsed.createdAt === "number" &&
          Date.now() - parsed.createdAt < 30 * 60 * 1000
        ) {
          return parsed.key;
        }
      }
    } catch {
      // Ignore malformed storage entries
    }
  }

  const freshKey = generateIdempotencyKey(scope);
  if (targetStorage) {
    try {
      targetStorage.setItem(
        storageKey,
        JSON.stringify({ key: freshKey, createdAt: Date.now() })
      );
    } catch {
      // sessionStorage unavailable (private browsing quota)
    }
  }
  return freshKey;
}

/**
 * Clears the stored pending idempotency key once the server confirms a terminal
 * response (2xx success or non-retryable 4xx validation error).
 */
export function clearPendingMutationKey(
  scope: string,
  payloadFingerprint: string,
  storage?: Pick<Storage, "removeItem">
): void {
  const targetStorage =
    storage ?? (typeof window !== "undefined" ? window.sessionStorage : undefined);
  if (!targetStorage) return;
  try {
    targetStorage.removeItem(buildMutationStorageKey(scope, payloadFingerprint));
  } catch {
    // ignore
  }
}

export function isTransientNetworkFailure(error: unknown, responseStatus?: number): boolean {
  if (typeof responseStatus === "number") {
    return responseStatus === 408 || responseStatus === 429 || responseStatus >= 500;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (error instanceof TypeError) {
    // Browser fetch throws TypeError on offline / DNS / connection reset
    return true;
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes("network") ||
      msg.includes("failed to fetch") ||
      msg.includes("load failed") ||
      msg.includes("offline") ||
      msg.includes("timeout") ||
      msg.includes("aborted")
    );
  }
  return false;
}
