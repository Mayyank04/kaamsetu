/**
 * KAAMSETU 2.0 — PHASE 06: APPLICATION SECURITY HARDENING REGRESSION SUITE
 *
 * Verifies:
 * 1. Nonce-based CSP & Cross-Origin Isolation headers (no production 'unsafe-inline' script-src)
 * 2. CSRF protection & hardened non-wildcard CORS in middleware for /api/* mutations
 * 3. Open redirect prevention across encoded, backslash, protocol-relative, and API paths
 * 4. PostgREST filter injection sanitization, JSON-LD XSS escaping & download filename sanitization
 * 5. SSRF URL allowlist defense (metadata IP, loopback, RFC1918, numeric IP, untrusted host)
 * 6. Cryptographic secret fail-closed checks, rotation, webhook signatures & DigiLocker state TTL
 * 7. Privacy log redaction (phones, emails, JWTs, Bearer tokens, OTPs, secrets)
 * 8. Distributed rate limiting & bounded request payload sizes on public AI/translation routes
 * 9. Zero raw HTTP 500 error.message disclosure across src/app/api/
 */

import { describe, test, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

process.env.RATE_LIMIT_HMAC_SECRET =
  process.env.RATE_LIMIT_HMAC_SECRET || "kaamsetu-phase06-test-hmac-secret-32-chars";
process.env.ENABLE_IN_MEMORY_RATE_LIMIT_MOCK = "true";

import { generateCspNonce, buildContentSecurityPolicy } from "../src/lib/security/csp";
import {
  validateApiCsrfAndOrigin,
  buildHardenedCorsHeaders,
  isOriginAllowed,
} from "../src/lib/security/csrf";
import { sanitizeRedirectUrl } from "../src/lib/security/redirect";
import {
  sanitizePostgrestFilterValue,
  serializeSafeJsonLd,
  sanitizeDownloadFilename,
} from "../src/lib/security/sanitize";
import { validateExternalUrl, assertAllowedExternalUrl } from "../src/lib/security/ssrf";
import { redactSensitiveString, sanitizeLogData } from "../src/lib/security/privacy-logger";
import {
  verifyWebhookSignature,
  verifyWebhookReplayDefense,
} from "../src/lib/billing/payment-service";
import {
  generateDigiLockerAuthUrl,
  verifyDigiLockerCallback,
} from "../src/lib/integrations/digilocker";
import { generateOfflineIdentitySummary } from "../src/lib/interop/identity-interop-v2";
import { generateOfflineIdentitySummary2_2 } from "../src/lib/interop/identity-interop-v2-2";
import { __resetMemoryRateLimitStore } from "../src/lib/security/rate-limiter";
import { middleware } from "../src/middleware";
import { POST as postTranslate } from "../src/app/api/translate/route";
import { POST as postTranslateDetect } from "../src/app/api/translate/detect/route";

const ROOT = process.cwd();

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTsFiles(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("PHASE 06: APPLICATION SECURITY HARDENING", () => {
  afterEach(() => {
    __resetMemoryRateLimitStore();
  });

  describe("1. Nonce-Based CSP & Security Headers", () => {
    test("1.1 generateCspNonce creates unique 128-bit nonces and production CSP excludes unsafe-inline/unsafe-eval scripts", () => {
      const n1 = generateCspNonce();
      const n2 = generateCspNonce();
      assert.notStrictEqual(n1, n2);
      assert.ok(Buffer.from(n1, "base64").length >= 16);

      const prodCsp = buildContentSecurityPolicy({ nonce: n1, isDevelopment: false });
      assert.ok(prodCsp.includes(`script-src 'self' 'nonce-${n1}' 'strict-dynamic'`));
      assert.ok(!prodCsp.includes("script-src 'self' 'unsafe-inline'"));
      assert.ok(!prodCsp.includes("'unsafe-eval'"));
      assert.ok(prodCsp.includes("upgrade-insecure-requests"));
      assert.ok(prodCsp.includes("frame-ancestors 'none'"));
      assert.ok(prodCsp.includes("object-src 'none'"));
    });

    test("1.2 next.config.ts enforces non-inline production script-src, COOP, CORP, poweredByHeader=false, sourceMaps=false", () => {
      const configText = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
      assert.ok(configText.includes("poweredByHeader: false"));
      assert.ok(configText.includes("productionBrowserSourceMaps: false"));
      assert.ok(configText.includes("Cross-Origin-Opener-Policy"));
      assert.ok(configText.includes("Cross-Origin-Resource-Policy"));
      assert.ok(!configText.includes(': "script-src \'self\' \'unsafe-inline\'"'));
    });

    test("1.3 Middleware emits per-request nonce CSP and Cross-Origin isolation headers on document routes", async () => {
      const req = new NextRequest("https://kaamsetu-neon.vercel.app/about", { method: "GET" });
      const res = await middleware(req);
      const nonce = res.headers.get("x-nonce");
      const csp = res.headers.get("Content-Security-Policy");
      assert.ok(nonce && nonce.length >= 16);
      assert.ok(csp && csp.includes("frame-ancestors 'none'"));
      assert.strictEqual(res.headers.get("Cross-Origin-Opener-Policy"), "same-origin");
      assert.strictEqual(res.headers.get("Cross-Origin-Resource-Policy"), "same-origin");
    });
  });

  describe("2. CSRF Protection & Hardened CORS for API Mutations", () => {
    test("2.1 Cross-site / untrusted Origin / Referer / stripped-Origin cookie mutations are blocked with 403", async () => {
      // Cross-site Origin
      const evilPost = new NextRequest("https://kaamsetu-neon.vercel.app/api/bookings", {
        method: "POST",
        headers: {
          origin: "https://evil.attacker.example",
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
        body: "{}",
      });
      const evilRes = await middleware(evilPost);
      assert.strictEqual(evilRes.status, 403);

      // Origin: null
      const nullOrigin = new NextRequest("https://kaamsetu-neon.vercel.app/api/worker/profile", {
        method: "PATCH",
        headers: { origin: "null" },
      });
      assert.strictEqual(validateApiCsrfAndOrigin(nullOrigin).allowed, false);

      // Untrusted Referer without Origin
      const evilReferer = new NextRequest("https://kaamsetu-neon.vercel.app/api/bookings", {
        method: "POST",
        headers: { referer: "https://phish.example/form" },
      });
      assert.strictEqual(validateApiCsrfAndOrigin(evilReferer).allowed, false);

      // Browser session cookie mutation with stripped Origin/Referer
      const strippedBrowser = new NextRequest("https://kaamsetu-neon.vercel.app/api/bookings", {
        method: "DELETE",
        headers: {
          cookie: "kaamsetu_session=abc.def",
          "sec-fetch-mode": "cors",
          "sec-fetch-site": "same-site",
        },
      });
      assert.strictEqual(validateApiCsrfAndOrigin(strippedBrowser).allowed, false);
    });

    test("2.2 Same-origin mutations & signed external webhooks pass CSRF; CORS never emits wildcard '*'", async () => {
      const sameOriginPost = new NextRequest("https://kaamsetu-neon.vercel.app/api/bookings", {
        method: "POST",
        headers: {
          origin: "https://kaamsetu-neon.vercel.app",
          "sec-fetch-site": "same-origin",
        },
      });
      assert.strictEqual(validateApiCsrfAndOrigin(sameOriginPost).allowed, true);

      // Signed webhook & ONDC exemptions
      const webhookReq = new NextRequest("https://kaamsetu-neon.vercel.app/api/contractor/billing/webhook", {
        method: "POST",
        headers: { origin: "https://api.razorpay.com" },
      });
      assert.strictEqual(validateApiCsrfAndOrigin(webhookReq).allowed, true);

      const ondcReq = new NextRequest("https://kaamsetu-neon.vercel.app/api/ecosystem/ondc", {
        method: "POST",
        headers: { origin: "https://buyer.ondc.org" },
      });
      assert.strictEqual(validateApiCsrfAndOrigin(ondcReq).allowed, true);

      // CORS preflight hardening
      const badPreflight = await middleware(
        new NextRequest("https://kaamsetu-neon.vercel.app/api/workers", {
          method: "OPTIONS",
          headers: { origin: "https://evil.example" },
        })
      );
      assert.strictEqual(badPreflight.status, 403);
      assert.strictEqual(badPreflight.headers.get("Access-Control-Allow-Origin"), null);

      const goodPreflight = await middleware(
        new NextRequest("https://kaamsetu-neon.vercel.app/api/workers", {
          method: "OPTIONS",
          headers: { origin: "https://kaamsetu-neon.vercel.app" },
        })
      );
      assert.strictEqual(goodPreflight.status, 204);
      assert.strictEqual(
        goodPreflight.headers.get("Access-Control-Allow-Origin"),
        "https://kaamsetu-neon.vercel.app"
      );

      const corsHeaders = buildHardenedCorsHeaders("https://evil.example", "https://kaamsetu-neon.vercel.app");
      assert.strictEqual(corsHeaders["Access-Control-Allow-Origin"], undefined);
      assert.strictEqual(isOriginAllowed("https://evil.example", "https://kaamsetu-neon.vercel.app"), false);
    });
  });

  describe("3. Open Redirect, PostgREST Injection, JSON-LD XSS & Filename Traversal", () => {
    test("3.1 sanitizeRedirectUrl blocks protocol-relative, encoded, backslash, javascript:, CRLF, and /api/ targets", () => {
      const payloads = [
        "https://evil.com",
        "//evil.com/phish",
        "/\\evil.com",
        "/%2f%2fevil.com",
        "/%5cevil.com",
        "javascript:alert(1)",
        "/dashboard\r\nSet-Cookie: hacked=1",
        "/api/auth/logout",
      ];
      for (const p of payloads) {
        assert.strictEqual(sanitizeRedirectUrl(p, "/dashboard"), "/dashboard", `Must neutralize redirect: ${p}`);
      }
      assert.strictEqual(sanitizeRedirectUrl("/find-professionals?city=Guwahati"), "/find-professionals?city=Guwahati");
    });

    test("3.2 sanitizePostgrestFilterValue strips PostgREST filter operators and escapes LIKE wildcards", () => {
      const malicious = "carpenter,is_published.eq.false,(id.neq.0)*%_";
      const safe = sanitizePostgrestFilterValue(malicious);
      assert.ok(!safe.includes(","));
      assert.ok(!safe.includes("("));
      assert.ok(!safe.includes(")"));
      assert.ok(!safe.includes("*"));
      assert.ok(safe.includes("\\%"));
      assert.ok(safe.includes("\\_"));
    });

    test("3.3 serializeSafeJsonLd prevents </script> breakout while remaining valid JSON", () => {
      const payload = { bio: "</script><script>alert('xss')</script>&\u2028\u2029" };
      const serialized = serializeSafeJsonLd(payload);
      assert.ok(!serialized.includes("</script>"));
      assert.ok(!serialized.includes("<"));
      assert.ok(!serialized.includes(">"));
      assert.ok(!serialized.includes("\u2028"));
      assert.deepStrictEqual(JSON.parse(serialized), payload);
    });

    test("3.4 sanitizeDownloadFilename blocks path traversal and HTTP header injection", () => {
      const malicious = '../../etc/passwd"\r\nX-Injected: evil';
      const safe = sanitizeDownloadFilename(malicious, "export");
      assert.ok(!safe.includes(".."));
      assert.ok(!safe.includes("/"));
      assert.ok(!safe.includes('"'));
      assert.ok(!/[\r\n]/.test(safe));
    });
  });

  describe("4. SSRF Outbound URL Allowlist Defense", () => {
    test("4.1 Blocks cloud metadata, loopback, RFC1918 private IPs, numeric IP obfuscations, credentials, and non-allowlisted hosts", () => {
      const blocked = [
        "http://169.254.169.254/latest/meta-data/",
        "https://169.254.169.254/latest/meta-data/",
        "https://127.0.0.1:5432/admin",
        "https://localhost/secret",
        "https://10.0.0.5/internal",
        "https://192.168.1.1/router",
        "https://172.16.0.10/svc",
        "https://[::1]/local",
        "https://2130706433/",
        "https://user:pass@translation.googleapis.com/v2",
        "http://translation.googleapis.com/language/translate/v2",
        "https://evil.example/language/translate/v2",
      ];
      for (const u of blocked) {
        const res = validateExternalUrl(u, ["translation.googleapis.com", "*.digitallocker.gov.in"]);
        assert.strictEqual(res.allowed, false, `Must block SSRF URL: ${u}`);
      }

      assert.strictEqual(
        assertAllowedExternalUrl(
          "https://translation.googleapis.com/language/translate/v2",
          ["translation.googleapis.com"]
        ),
        "https://translation.googleapis.com/language/translate/v2"
      );
      assert.strictEqual(
        assertAllowedExternalUrl(
          "https://centralindia.tts.speech.microsoft.com/cognitiveservices/v1",
          ["*.tts.speech.microsoft.com"]
        ),
        "https://centralindia.tts.speech.microsoft.com/cognitiveservices/v1"
      );
    });
  });

  describe("5. Cryptographic Secrets, Key Rotation, Webhooks & DigiLocker TTL", () => {
    test("5.1 Payment webhook verification supports secret rotation and rejects replay / forged signatures", () => {
      const prevCur = process.env.PAYMENT_GATEWAY_SECRET;
      const prevOld = process.env.PAYMENT_GATEWAY_SECRET_PREVIOUS;
      try {
        const newKey = crypto.randomBytes(32).toString("hex");
        const oldKey = crypto.randomBytes(32).toString("hex");
        process.env.PAYMENT_GATEWAY_SECRET = newKey;
        process.env.PAYMENT_GATEWAY_SECRET_PREVIOUS = oldKey;

        const rawBody = JSON.stringify({ id: "evt_rot_1", event: "payment.captured" });
        const sigWithNew = crypto.createHmac("sha256", newKey).update(rawBody).digest("hex");
        const sigWithOld = crypto.createHmac("sha256", oldKey).update(rawBody).digest("hex");
        const forgedSig = crypto.createHmac("sha256", "wrong-key-value").update(rawBody).digest("hex");

        assert.strictEqual(verifyWebhookSignature(rawBody, sigWithNew).isValid, true);
        assert.strictEqual(verifyWebhookSignature(rawBody, sigWithOld).isValid, true);
        assert.strictEqual(verifyWebhookSignature(rawBody, forgedSig).isValid, false);

        // Stale timestamp (> 300s) rejected
        const staleTs = Math.floor(Date.now() / 1000) - 600;
        assert.strictEqual(verifyWebhookReplayDefense(staleTs, 300).isValid, false);
        assert.strictEqual(verifyWebhookReplayDefense(Math.floor(Date.now() / 1000), 300).isValid, true);
      } finally {
        if (prevCur === undefined) delete process.env.PAYMENT_GATEWAY_SECRET;
        else process.env.PAYMENT_GATEWAY_SECRET = prevCur;
        if (prevOld === undefined) delete process.env.PAYMENT_GATEWAY_SECRET_PREVIOUS;
        else process.env.PAYMENT_GATEWAY_SECRET_PREVIOUS = prevOld;
      }
    });

    test("5.2 DigiLocker rejects expired OAuth states, supports secret rotation, and fails closed in production without secret", async () => {
      const env = process.env as Record<string, string | undefined>;
      const prevNodeEnv = env.NODE_ENV;
      const prevSecret = env.DIGILOCKER_STATE_SECRET;
      const prevOld = env.DIGILOCKER_STATE_SECRET_PREVIOUS;
      const prevAuth = env.AUTH_SECRET;

      try {
        const oldSecret = crypto.randomBytes(32).toString("hex");
        const newSecret = crypto.randomBytes(32).toString("hex");
        env.DIGILOCKER_STATE_SECRET = oldSecret;
        const { state, codeVerifier } = generateDigiLockerAuthUrl("w-pro-A");

        // Rotate key: state issued under oldSecret still verifies during rotation window
        env.DIGILOCKER_STATE_SECRET = newSecret;
        env.DIGILOCKER_STATE_SECRET_PREVIOUS = oldSecret;
        const rotatedRes = await verifyDigiLockerCallback("code-123", state, codeVerifier);
        assert.strictEqual(rotatedRes.status, "pending_partner_agreement");

        // Expired state (> 10 minutes old) is rejected even with valid HMAC
        const expiredRaw = `w-pro-A:${Date.now() - 20 * 60 * 1000}`;
        const expiredSig = crypto.createHmac("sha256", newSecret).update(expiredRaw).digest("hex");
        const expiredState = Buffer.from(JSON.stringify({ raw: expiredRaw, sig: expiredSig })).toString("base64url");
        const expiredRes = await verifyDigiLockerCallback("code-123", expiredState, codeVerifier);
        assert.strictEqual(expiredRes.status, "token_invalid");

        // Production without secret fails closed
        delete env.DIGILOCKER_STATE_SECRET;
        delete env.DIGILOCKER_STATE_SECRET_PREVIOUS;
        delete env.AUTH_SECRET;
        env.NODE_ENV = "production";
        assert.throws(() => generateDigiLockerAuthUrl("w-pro-A"), /FATAL CRYPTOGRAPHIC CONFIGURATION/);
      } finally {
        env.NODE_ENV = prevNodeEnv;
        if (prevSecret === undefined) delete env.DIGILOCKER_STATE_SECRET;
        else env.DIGILOCKER_STATE_SECRET = prevSecret;
        if (prevOld === undefined) delete env.DIGILOCKER_STATE_SECRET_PREVIOUS;
        else env.DIGILOCKER_STATE_SECRET_PREVIOUS = prevOld;
        if (prevAuth === undefined) delete env.AUTH_SECRET;
        else env.AUTH_SECRET = prevAuth;
      }
    });

    test("5.3 Offline identity summary generators fail closed in production without signing key", async () => {
      const env = process.env as Record<string, string | undefined>;
      const prevNodeEnv = env.NODE_ENV;
      const prevKey = env.CREDENTIAL_SIGNING_KEY;
      const prevV1 = env.CREDENTIAL_SIGNING_KEY_V1;
      try {
        env.NODE_ENV = "production";
        delete env.CREDENTIAL_SIGNING_KEY;
        delete env.CREDENTIAL_SIGNING_KEY_V1;
        await assert.rejects(() => generateOfflineIdentitySummary("w-pro-A"), /FATAL CRYPTOGRAPHIC CONFIGURATION/);
        await assert.rejects(() => generateOfflineIdentitySummary2_2("w-pro-A"), /FATAL CRYPTOGRAPHIC CONFIGURATION/);
      } finally {
        env.NODE_ENV = prevNodeEnv;
        if (prevKey === undefined) delete env.CREDENTIAL_SIGNING_KEY;
        else env.CREDENTIAL_SIGNING_KEY = prevKey;
        if (prevV1 === undefined) delete env.CREDENTIAL_SIGNING_KEY_V1;
        else env.CREDENTIAL_SIGNING_KEY_V1 = prevV1;
      }
    });
  });

  describe("6. Privacy Log Redaction, Rate Limiting, Payload Bounds & Zero 500 Leaks", () => {
    test("6.1 redactSensitiveString and sanitizeLogData strip phones, emails, JWTs, Bearer tokens, OTPs & cookies", () => {
      const sampleJwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.abcdefghijkl123456";
      const raw = `Auth failed for +919876543210 (artisan@kaamsetu.in) Bearer secretTokenValue999 jwt=${sampleJwt} otp=123456`;
      const redacted = redactSensitiveString(raw);
      assert.ok(!redacted.includes("9876543210"));
      assert.ok(!redacted.includes("artisan@kaamsetu.in"));
      assert.ok(!redacted.includes(sampleJwt));
      assert.ok(!redacted.includes("secretTokenValue999"));
      assert.ok(!redacted.includes("123456"));

      const obj = sanitizeLogData({
        authorization: "Bearer xyz123456789",
        cookie: "kaamsetu_session=abc.def",
        verificationProof: "proof-abc",
        phone: "+919876543210",
        nested: new Error("Failed for worker@example.com with +919876543210"),
      }) as Record<string, any>;

      assert.strictEqual(obj.authorization, "[REDACTED_SECRET]");
      assert.strictEqual(obj.cookie, "[REDACTED_SECRET]");
      assert.strictEqual(obj.verificationProof, "[REDACTED_SECRET]");
      assert.strictEqual(obj.phone, "******3210");
      assert.ok(!obj.nested.message.includes("worker@example.com"));
      assert.ok(!obj.nested.message.includes("9876543210"));
    });

    test("6.2 Public translation endpoints enforce payload size limits (413) and distributed rate limits (429)", async () => {
      const hugeText = "a".repeat(40 * 1024);
      const bigTranslateRes = await postTranslate(
        new NextRequest("http://localhost:3000/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
          body: JSON.stringify({ text: hugeText, targetLanguage: "hi" }),
        })
      );
      assert.strictEqual(bigTranslateRes.status, 413);

      const bigDetectRes = await postTranslateDetect(
        new NextRequest("http://localhost:3000/api/translate/detect", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.11" },
          body: JSON.stringify({ text: "b".repeat(20 * 1024) }),
        })
      );
      assert.strictEqual(bigDetectRes.status, 413);

      // Exhaust translate rate limit (30 requests/minute) from a dedicated test IP -> 31st gets 429
      let hit429 = false;
      for (let i = 0; i < 32; i++) {
        const res = await postTranslate(
          new NextRequest("http://localhost:3000/api/translate", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.99" },
            body: JSON.stringify({ text: "hello", targetLanguage: "en" }),
          })
        );
        if (res.status === 429) {
          hit429 = true;
          assert.ok(res.headers.get("Retry-After"));
          break;
        }
      }
      assert.strictEqual(hit429, true, "Expected 429 after exceeding /api/translate rate limit");
    });

    test("6.3 Zero API route handlers directly return raw error.message or err.message on HTTP 500", () => {
      const apiFiles = walkTsFiles(path.join(ROOT, "src/app/api"));
      const leaks: string[] = [];
      for (const f of apiFiles) {
        const src = fs.readFileSync(f, "utf8");
        if (/NextResponse\.json\(\s*\{\s*error:\s*(?:error|err)\.message\s*\}\s*,\s*\{\s*status:\s*500\s*\}\s*\)/.test(src)) {
          leaks.push(path.relative(ROOT, f));
        }
      }
      assert.deepStrictEqual(leaks, [], `Found raw HTTP 500 error.message leaks: ${leaks.join(", ")}`);
    });
  });
});
