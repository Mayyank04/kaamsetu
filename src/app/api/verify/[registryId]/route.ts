import { NextRequest, NextResponse } from "next/server";
import { CredentialService } from "@/server/services/credential.service";

/**
 * Public Privacy-Preserving Cryptographic Credential Verification Endpoint
 *
 * Returns truthful verification status (`active`, `demo`, `tampered`, `expired`,
 * `suspended`, `revoked`, `unverified`, `private`, `missing`) with `Cache-Control: no-store`
 * so revocations and privacy mode toggles take effect immediately.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ registryId: string }> }
) {
  const { registryId } = await context.params;
  const result = await CredentialService.verifyPublicCredential(registryId);

  const httpStatus =
    result.status === "missing"
      ? 404
      : result.status === "private"
        ? 403
        : 200;

  return NextResponse.json(
    {
      success: result.found && result.status !== "private",
      data: result,
    },
    {
      status: httpStatus,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
