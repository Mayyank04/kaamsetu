/**
 * KAAMSETU — Outbound URL & SSRF Protection Guard
 *
 * Validates server-side outbound HTTP targets before invoking `fetch()`.
 * Defends against SSRF targeting cloud metadata endpoints (169.254.169.254),
 * loopback (127.0.0.0/8, ::1), RFC 1918 private networks, and non-allowlisted hosts.
 */

const PRIVATE_OR_METADATA_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^0\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, // CGNAT 100.64.0.0/10
  /^::1$/,
  /^::$/,
  /^fc[0-9a-f]{2}:/i,
  /^fd[0-9a-f]{2}:/i,
  /^fe80:/i,
  /^::ffff:/i, // IPv4-mapped IPv6
];

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "169.254.169.254",
  "0.0.0.0",
]);

function matchesHostAllowlist(hostname: string, allowlist: string[]): boolean {
  const lower = hostname.toLowerCase();
  for (const pattern of allowlist) {
    const norm = pattern.toLowerCase().trim();
    if (!norm) continue;
    if (norm.startsWith("*.")) {
      const suffix = norm.slice(1); // ".example.com"
      if (lower.endsWith(suffix) && lower.length > suffix.length) {
        return true;
      }
    } else if (lower === norm) {
      return true;
    }
  }
  return false;
}

export interface SsrfValidationResult {
  allowed: boolean;
  normalizedUrl?: string;
  reason?: string;
}

/**
 * Validates an outbound URL against protocol, credential, private-IP, and host-allowlist policies.
 */
export function validateExternalUrl(
  rawUrl: string,
  allowedHosts: string[],
  options: { allowHttpInDev?: boolean } = {}
): SsrfValidationResult {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { allowed: false, reason: "External URL is empty or invalid." };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { allowed: false, reason: "Malformed external URL." };
  }

  // 1. Require HTTPS (only permit HTTP if explicitly opted-in outside production)
  const allowHttp = Boolean(options.allowHttpInDev && process.env.NODE_ENV !== "production");
  if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) {
    return { allowed: false, reason: `Disallowed URL protocol '${parsed.protocol}'. HTTPS is required.` };
  }

  // 2. Reject embedded basic-auth credentials in URLs
  if (parsed.username || parsed.password) {
    return { allowed: false, reason: "Embedded credentials in external URLs are forbidden." };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");

  // 3. Reject integer/octal/hex IP obfuscations (e.g. http://2130706433 or 0x7f000001)
  if (/^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
    return { allowed: false, reason: "Numeric or hex-encoded IP hostnames are forbidden." };
  }

  // 4. Reject loopback, cloud metadata, and private IP ranges
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return { allowed: false, reason: `Blocked internal/metadata host '${hostname}'.` };
  }
  for (const ipPattern of PRIVATE_OR_METADATA_IP_PATTERNS) {
    if (ipPattern.test(hostname)) {
      return { allowed: false, reason: `Blocked private or link-local IP '${hostname}'.` };
    }
  }

  // 5. Enforce explicit host allowlist
  if (!matchesHostAllowlist(hostname, allowedHosts)) {
    return {
      allowed: false,
      reason: `Host '${hostname}' is not in the permitted outbound allowlist.`,
    };
  }

  return { allowed: true, normalizedUrl: parsed.toString() };
}

/**
 * Throws a security error if an outbound URL violates the SSRF allowlist policy.
 */
export function assertAllowedExternalUrl(
  rawUrl: string,
  allowedHosts: string[],
  contextLabel: string = "External integration"
): string {
  const result = validateExternalUrl(rawUrl, allowedHosts);
  if (!result.allowed || !result.normalizedUrl) {
    throw new Error(`SSRF_BLOCKED (${contextLabel}): ${result.reason || "Disallowed outbound target."}`);
  }
  return result.normalizedUrl;
}
