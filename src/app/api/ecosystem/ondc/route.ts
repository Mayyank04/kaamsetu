import { NextRequest, NextResponse } from "next/server";
import { OndcAdapter, BecknRequest } from "@/lib/ecosystem/ondc/ondc-adapter";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured } from "@/lib/env";

// Short-lived replay guard cache (complemented by DB unique idempotency_key when Supabase is active)
const seenIdempotencyKeys = new Map<string, number>();

function recordOrRejectReplay(key: string): boolean {
  const now = Date.now();
  // Prune expired entries (> 5 minutes)
  for (const [k, ts] of seenIdempotencyKeys.entries()) {
    if (now - ts > 5 * 60 * 1000) {
      seenIdempotencyKeys.delete(k);
    }
  }
  if (seenIdempotencyKeys.has(key)) {
    return false;
  }
  seenIdempotencyKeys.set(key, now);
  return true;
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    let body: BecknRequest;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        OndcAdapter.createNackResponse("10000", "Malformed JSON body."),
        { status: 400 }
      );
    }

    if (!body?.context?.transaction_id || !body?.context?.message_id || !body?.context?.action) {
      return NextResponse.json(
        OndcAdapter.createNackResponse(
          "10000",
          "Missing required Beckn context fields (action, transaction_id, message_id)."
        ),
        { status: 400 }
      );
    }

    const authHeader = req.headers.get("authorization") || undefined;
    const timestamp = body.context?.timestamp || "";

    // 1. Cryptographic signature and replay window validation
    const validation = OndcAdapter.verifyIncomingSignature(authHeader, rawBody, timestamp);
    if (!validation.isValid) {
      const status = validation.errorCode === "10006" ? 503 : 401;
      return NextResponse.json(
        OndcAdapter.createNackResponse(
          validation.errorCode || "10001",
          validation.errorMessage || "Signature validation failed."
        ),
        { status }
      );
    }

    // Strictly fail closed unless cryptographically verified OR explicit non-production sandbox opt-in
    const sandboxBypassAllowed =
      process.env.NODE_ENV !== "production" &&
      process.env.ONDC_ALLOW_SANDBOX_SIGNATURE === "true";

    if (!validation.cryptographicallyVerified && !sandboxBypassAllowed) {
      return NextResponse.json(
        OndcAdapter.createNackResponse(
          "10006",
          "ONDC gateway requires a configured trusted network Ed25519 public key."
        ),
        { status: 503 }
      );
    }

    // 2. Replay idempotency check
    const idempotencyKey = `${body.context.transaction_id}:${body.context.message_id}`;
    if (!recordOrRejectReplay(idempotencyKey)) {
      return NextResponse.json(
        OndcAdapter.createNackResponse("10007", "Duplicate ONDC message_id replay rejected."),
        { status: 409 }
      );
    }

    // 3. Audit transaction into PostgreSQL with truthful signature_verified flag
    if (isConfigured.supabase) {
      try {
        const admin = createAdminClient();
        const { error: insertErr } = await admin.from("external_ecosystem_transactions").insert({
          protocol_type: "ondc",
          action: body.context.action,
          transaction_id: body.context.transaction_id,
          message_id: body.context.message_id,
          bap_id: body.context.bap_id,
          bpp_id: body.context.bpp_id,
          signature_verified: Boolean(validation.cryptographicallyVerified),
          idempotency_key: idempotencyKey,
          request_timestamp: timestamp,
          response_status: "acknowledged",
          payload_hash: validation.payloadHash || "",
          worker_contact_masked: true,
        });

        if (insertErr && insertErr.code === "23505") {
          return NextResponse.json(
            OndcAdapter.createNackResponse("10007", "Duplicate ONDC message_id replay rejected."),
            { status: 409 }
          );
        }
      } catch {
        // Non-fatal if database unavailable in isolated non-production tests
      }
    }

    // 4. Return Beckn ACK
    return NextResponse.json(OndcAdapter.createAckResponse());
  } catch {
    return NextResponse.json(
      OndcAdapter.createNackResponse("50000", "Internal gateway processing error."),
      { status: 500 }
    );
  }
}

export async function GET() {
  const keysConfigured = Boolean(
    process.env.ONDC_TRUSTED_PUBLIC_KEYS || process.env.ONDC_TRUSTED_PUBLIC_KEY
  );
  return NextResponse.json({
    status: keysConfigured ? "active" : "awaiting_registry_keys",
    protocol: "ONDC/Beckn",
    version: "1.2.0",
    bpp_id: "kaamsetu.org",
    cryptographic_verification_configured: keysConfigured,
    endpoints: ["/search", "/select", "/init", "/confirm", "/status", "/track", "/cancel"],
    commission_rate: "0.00%",
  });
}
