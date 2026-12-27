/**
 * KAAMSETU — Edge-Compatible Nonce Content Security Policy Builder
 *
 * Replaces static production `script-src 'unsafe-inline'` with per-request
 * cryptographically random 128-bit nonces (`'nonce-<val>' 'strict-dynamic'`).
 * Uses Web Crypto API so it runs cleanly in Next.js Edge Middleware and Node.js.
 */

export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function buildContentSecurityPolicy(options: {
  nonce?: string;
  isDevelopment?: boolean;
} = {}): string {
  const isDevelopment = options.isDevelopment ?? process.env.NODE_ENV !== "production";
  const nonce = options.nonce?.trim();

  const scriptSrc = isDevelopment
    ? "script-src 'self' 'unsafe-eval' 'unsafe-inline'"
    : nonce
      ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`
      : "script-src 'self'";

  const directives = [
    "default-src 'self'",
    scriptSrc,
    // Inline style attributes remain required for Tailwind/Framer Motion dynamic transforms
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https://images.unsplash.com https://lh3.googleusercontent.com https://*.supabase.co",
    "font-src 'self' data:",
    "media-src 'self' blob: data:",
    "connect-src 'self' https://*.supabase.co https://api.twilio.com https://generativelanguage.googleapis.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];

  if (!isDevelopment) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}
