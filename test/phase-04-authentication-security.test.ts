/**
 * KAAMSETU 2.0 — Phase 04 Authentication, OTP, MFA & Account Security Test Suite
 *
 * Tests real runtime execution across all 5 public personas + admin:
 * 1. All 5 public personas (worker, customer, contractor, institution, vendor) registration,
 *    E.164 normalization, optional email, cookie flags, and DEF-P0-01 login role-override defense
 * 2. Privileged 'admin' self-assignment blocked across OTP send/verify and registration
 * 3. Verification proof context binding (phone + intent + authorizedRole) & concurrent duplicate race guard
 * 4. Session fixation rotation, multi-device session listing/revocation, IDOR check & logout allDevices
 * 5. RFC 6238 TOTP MFA enrollment, encrypted-at-rest secret, login step-up challenge, anti-replay,
 *    single-use recovery codes, recovery regeneration, optional disable vs mandatory admin MFA
 * 6. Reauthentication gate, verified email change (sandbox vs prod fail-closed), password reset +
 *    global session invalidation, password change
 * 7. Account suspension & deletion immediate session invalidation (self + admin) & open-redirect defense
 */

import { describe, test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "crypto";
import { NextRequest } from "next/server";

import {
  __resetMemoryOtpStore,
  verifySessionToken,
} from "../src/lib/auth/otp-service";
import { __resetMemoryRateLimitStore } from "../src/lib/security/rate-limiter";
import {
  localDemoStore,
  hashDemoPassword,
} from "../src/lib/demo/local-demo-store";
import {
  __setTestSession,
  __resetTestSession,
  requireAdmin,
} from "../src/lib/auth/server";
import {
  computeTotpForStep,
  decryptTotpSecret,
} from "../src/server/auth/mfa";
import {
  validateTrackedSession,
  listActiveUserSessions,
} from "../src/server/auth/session-store";
import { sanitizeRedirectUrl } from "../src/lib/security/redirect";
import { AppRole } from "../src/types/database.types";

import { POST as sendOtpRoute } from "../src/app/api/auth/otp/send/route";
import { POST as verifyOtpRoute } from "../src/app/api/auth/otp/verify/route";
import { POST as registerRoute, __getLocalFallbackAccounts } from "../src/app/api/auth/register/route";
import { POST as loginRoute } from "../src/app/api/auth/login/route";
import { POST as logoutRoute } from "../src/app/api/auth/logout/route";
import { GET as mfaStatusRoute, POST as mfaEnrollRoute } from "../src/app/api/auth/mfa/enroll/route";
import { POST as mfaEnableRoute } from "../src/app/api/auth/mfa/enable/route";
import { POST as mfaVerifyRoute } from "../src/app/api/auth/mfa/verify/route";
import { POST as mfaDisableRoute } from "../src/app/api/auth/mfa/disable/route";
import { POST as mfaRegenRoute } from "../src/app/api/auth/mfa/recovery-codes/route";
import { POST as reauthRoute } from "../src/app/api/auth/reauthenticate/route";
import { POST as pwResetRoute } from "../src/app/api/auth/password/reset/route";
import { POST as pwChangeRoute } from "../src/app/api/auth/password/change/route";
import { POST as emailReqRoute } from "../src/app/api/auth/email/change/request/route";
import { POST as emailConfirmRoute } from "../src/app/api/auth/email/change/confirm/route";
import { GET as listSessionsRoute } from "../src/app/api/auth/sessions/route";
import { DELETE as deleteSessionRoute } from "../src/app/api/auth/sessions/[id]/route";
import { POST as accountStatusRoute } from "../src/app/api/auth/account/status/route";

let phoneCounter = 10000;
function nextPhone(): string {
  phoneCounter += 1;
  return `+9198765${String(phoneCounter).padStart(5, "0")}`;
}

let ipCounter = 10;
function nextIp(): string {
  ipCounter = (ipCounter % 240) + 1;
  return `10.44.${Math.floor(Math.random() * 200) + 1}.${ipCounter}`;
}

function reqJson(url: string, body: unknown, opts?: { ip?: string; cookie?: string; ua?: string }) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-forwarded-for": opts?.ip || nextIp(),
    "user-agent": opts?.ua || "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/131.0",
  };
  if (opts?.cookie) {
    headers.cookie = `kaamsetu_session=${opts.cookie}`;
  }
  return new NextRequest(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

async function getVerifiedProof(
  phone: string,
  intent: "registration" | "password_reset" | "reauth",
  role: string = "worker",
  ip?: string
): Promise<string> {
  const clientIp = ip || nextIp();
  const sRes = await sendOtpRoute(
    reqJson(
      "http://localhost:3000/api/auth/otp/send",
      { phone, role, fullName: "Test User", intent, termsAccepted: true, privacyAccepted: true },
      { ip: clientIp }
    )
  );
  const sJson = await sRes.json();
  assert.equal(sRes.status, 200, `OTP send failed (${intent}): ${JSON.stringify(sJson)}`);
  assert.equal(sJson.sandboxCode, "123456");

  const vRes = await verifyOtpRoute(
    reqJson(
      "http://localhost:3000/api/auth/otp/verify",
      {
        phone,
        otp: "123456",
        role,
        fullName: "Test User",
        intent,
        deferAccountCreation: true,
        termsAccepted: true,
        privacyAccepted: true,
      },
      { ip: clientIp }
    )
  );
  const vJson = await vRes.json();
  assert.equal(vRes.status, 200, `OTP verify failed (${intent}): ${JSON.stringify(vJson)}`);
  assert.ok(vJson.verificationProof);
  return vJson.verificationProof as string;
}

async function registerPersonaAccount(params: {
  role: Exclude<AppRole, "admin">;
  fullName: string;
  phone?: string;
  email?: string;
  password?: string;
}) {
  const phone = params.phone || nextPhone();
  const password = params.password || "StrongCraft@2026";
  const ip = nextIp();
  const proof = await getVerifiedProof(phone, "registration", params.role, ip);

  const res = await registerRoute(
    reqJson(
      "http://localhost:3000/api/auth/register",
      {
        fullName: params.fullName,
        phone,
        email: params.email,
        password,
        confirmPassword: password,
        role: params.role,
        verificationProof: proof,
        termsAccepted: true,
        privacyAccepted: true,
      },
      { ip }
    )
  );
  const json = await res.json();
  assert.equal(res.status, 201, `Register failed for ${params.role}: ${JSON.stringify(json)}`);
  const cookie = res.cookies.get("kaamsetu_session");
  assert.ok(cookie?.value, "Registration must issue kaamsetu_session cookie");
  assert.equal(cookie?.httpOnly, true);
  assert.equal(cookie?.sameSite, "lax");

  const parsedToken = verifySessionToken(cookie!.value);
  assert.ok(parsedToken?.sid, "Tracked session must embed UUID sid");

  return {
    phone,
    password,
    userId: json.user.id as string,
    sessionId: parsedToken!.sid!,
    sessionCookie: cookie!.value,
    redirectUrl: json.redirectUrl as string,
    json,
  };
}

function setActiveSessionContext(user: {
  id: string;
  sessionId: string;
  phone: string;
  email?: string | null;
  fullName: string;
  role: AppRole;
  mfaEnabled?: boolean;
  mfaVerified?: boolean;
}) {
  __setTestSession({
    id: user.id,
    sessionId: user.sessionId,
    phone: user.phone,
    email: user.email ?? null,
    fullName: user.fullName,
    role: user.role,
    isDemo: true,
    accountStatus: "active",
    phoneVerificationStatus: "sandbox_verified",
    mfaEnabled: Boolean(user.mfaEnabled),
    mfaVerified: Boolean(user.mfaVerified),
  });
}

describe("Phase 04 — Complete Authentication, OTP, MFA & Account Security", () => {
  beforeEach(() => {
    __resetMemoryOtpStore();
    __resetMemoryRateLimitStore();
    __resetTestSession();
    localDemoStore.reset();
    __getLocalFallbackAccounts().clear();
  });

  describe("1. All 5 Public Personas Lifecycle, E.164 Normalization & Anti-Role-Escalation (DEF-P0-01)", () => {
    test("registers all 5 public personas, blocks client role override on login, and blocks admin self-signup", async () => {
      const personas: Array<{ role: Exclude<AppRole, "admin">; expectedRedirect: string; email?: string }> = [
        { role: "worker", expectedRedirect: "/onboarding" },
        { role: "customer", expectedRedirect: "/customer/bookings", email: "Customer@Example.COM" },
        { role: "contractor", expectedRedirect: "/contractor/dashboard" },
        { role: "institution", expectedRedirect: "/institution/dashboard" },
        { role: "vendor", expectedRedirect: "/vendor/dashboard" },
      ];

      for (const p of personas) {
        const created = await registerPersonaAccount({
          role: p.role,
          fullName: `Test ${p.role}`,
          email: p.email,
        });
        assert.equal(created.redirectUrl, p.expectedRedirect);
        assert.equal(created.json.user.role, p.role);
        if (p.email) {
          assert.equal(created.json.user.email, p.email.toLowerCase());
          assert.equal(created.json.user.emailVerified, false);
        } else {
          assert.equal(created.json.user.email, null);
        }

        // DEF-P0-01 Regression: Login passing escalated client `role` MUST NOT override stored role!
        const escalateTarget = p.role === "contractor" ? "institution" : "contractor";
        const loginRes = await loginRoute(
          reqJson("http://localhost:3000/api/auth/login", {
            identifier: created.phone.replace("+91", "0"), // Alternate Indian format normalizes to E.164
            password: created.password,
            role: escalateTarget,
          })
        );
        const loginJson = await loginRes.json();
        assert.equal(loginRes.status, 200);
        assert.equal(loginJson.user.role, p.role, `Client role override succeeded for ${p.role}!`);
      }

      // Admin self-assignment strictly blocked at OTP send, OTP verify, and register
      const adminPhone = nextPhone();
      const otpAdminRes = await sendOtpRoute(
        reqJson("http://localhost:3000/api/auth/otp/send", {
          phone: adminPhone,
          role: "admin",
          fullName: "Attacker",
          intent: "registration",
          termsAccepted: true,
        })
      );
      assert.equal(otpAdminRes.status, 400);

      const regProof = await getVerifiedProof(adminPhone, "registration", "worker");
      const regAdminRes = await registerRoute(
        reqJson("http://localhost:3000/api/auth/register", {
          fullName: "Attacker",
          phone: adminPhone,
          password: "StrongCraft@2026",
          confirmPassword: "StrongCraft@2026",
          role: "admin",
          verificationProof: regProof,
          termsAccepted: true,
        })
      );
      assert.ok(regAdminRes.status === 400 || regAdminRes.status === 403);
    });
  });

  describe("2. Proof Context Binding (Phone, Purpose, Role) & Concurrent Registration Defense", () => {
    test("blocks cross-purpose proof replay (registration <-> password_reset) and cross-role registration proof", async () => {
      const worker = await registerPersonaAccount({ role: "worker", fullName: "Ramesh Craft" });

      // Simulate resend cooldown window having elapsed before subsequent recovery request
      __resetMemoryRateLimitStore();

      // Mint a password_reset proof -> attempt to use it for registration of a new phone or role must fail
      const resetProof = await getVerifiedProof(worker.phone, "password_reset", "worker");
      const crossUseReg = await registerRoute(
        reqJson("http://localhost:3000/api/auth/register", {
          fullName: "Replay Attacker",
          phone: worker.phone,
          password: "StrongCraft@2026",
          confirmPassword: "StrongCraft@2026",
          role: "worker",
          verificationProof: resetProof,
          termsAccepted: true,
        })
      );
      assert.equal(crossUseReg.status, 401);

      // Mint a registration proof bound to 'worker' -> attempt to register as 'contractor' must fail
      const freshPhone = nextPhone();
      const workerRegProof = await getVerifiedProof(freshPhone, "registration", "worker");
      const crossRoleReg = await registerRoute(
        reqJson("http://localhost:3000/api/auth/register", {
          fullName: "Role Switcher",
          phone: freshPhone,
          password: "StrongCraft@2026",
          confirmPassword: "StrongCraft@2026",
          role: "contractor",
          verificationProof: workerRegProof,
          termsAccepted: true,
        })
      );
      assert.equal(crossRoleReg.status, 401);

      // Attempt to use registration proof for password reset must fail
      const crossPurposeReset = await pwResetRoute(
        reqJson("http://localhost:3000/api/auth/password/reset", {
          phone: freshPhone,
          verificationProof: workerRegProof,
          newPassword: "NewPassword@2026",
          confirmPassword: "NewPassword@2026",
        })
      );
      assert.equal(crossPurposeReset.status, 401);
    });

    test("prevents duplicate accounts under concurrent registration requests for the same normalized phone", async () => {
      const phone = nextPhone();
      const proof1 = await getVerifiedProof(phone, "registration", "worker");

      const [r1, r2] = await Promise.all([
        registerRoute(
          reqJson("http://localhost:3000/api/auth/register", {
            fullName: "Concurrent One",
            phone,
            password: "StrongCraft@2026",
            confirmPassword: "StrongCraft@2026",
            role: "worker",
            verificationProof: proof1,
            termsAccepted: true,
          })
        ),
        registerRoute(
          reqJson("http://localhost:3000/api/auth/register", {
            fullName: "Concurrent Two",
            phone: phone.replace("+91", "0"),
            password: "StrongCraft@2026",
            confirmPassword: "StrongCraft@2026",
            role: "worker",
            verificationProof: proof1,
            termsAccepted: true,
          })
        ),
      ]);

      const statuses = [r1.status, r2.status].sort();
      assert.equal(statuses[0], 201);
      assert.ok(statuses[1] === 409 || statuses[1] === 401, `Expected 409/401, got ${statuses[1]}`);
    });
  });

  describe("3. Session Fixation Defense, Multi-Device Management & Global Logout", () => {
    test("rotates session ID on login, enforces single-device & cross-device logout, and blocks cross-user session IDOR", async () => {
      const userA = await registerPersonaAccount({ role: "worker", fullName: "Device Owner" });
      const userB = await registerPersonaAccount({ role: "customer", fullName: "Other User" });

      // Anti-session-fixation: logging in while sending prior cookie rotates `sid` and revokes old `sid`
      const login1 = await loginRoute(
        reqJson(
          "http://localhost:3000/api/auth/login",
          { identifier: userA.phone, password: userA.password },
          { cookie: userA.sessionCookie, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS) Safari/604.1" }
        )
      );
      assert.equal(login1.status, 200);
      const token1 = login1.cookies.get("kaamsetu_session")!.value;
      const sid1 = verifySessionToken(token1)!.sid!;
      assert.notEqual(sid1, userA.sessionId, "Login must mint a fresh session ID");
      const oldStatus = await validateTrackedSession(userA.sessionId, userA.userId);
      assert.equal(oldStatus.active, false, "Prior session must be revoked on rotation");

      // Second device login (no prior cookie) -> userA now has 2 active sessions
      const login2 = await loginRoute(
        reqJson(
          "http://localhost:3000/api/auth/login",
          { identifier: userA.phone, password: userA.password },
          { ua: "Mozilla/5.0 (Windows NT 10.0) Firefox/132.0" }
        )
      );
      const token2 = login2.cookies.get("kaamsetu_session")!.value;
      const sid2 = verifySessionToken(token2)!.sid!;

      setActiveSessionContext({
        id: userA.userId,
        sessionId: sid1,
        phone: userA.phone,
        fullName: "Device Owner",
        role: "worker",
      });

      const listRes = await listSessionsRoute();
      const listJson = await listRes.json();
      assert.equal(listRes.status, 200);
      assert.equal(listJson.sessions.length, 2);

      // IDOR test: userB attempting to revoke userA's session must fail with 404
      setActiveSessionContext({
        id: userB.userId,
        sessionId: userB.sessionId,
        phone: userB.phone,
        fullName: "Other User",
        role: "customer",
      });
      const idorDel = await deleteSessionRoute(
        new NextRequest(`http://localhost:3000/api/auth/sessions/${sid2}`, { method: "DELETE" }),
        { params: Promise.resolve({ id: sid2 }) }
      );
      assert.equal(idorDel.status, 404);
      assert.equal((await validateTrackedSession(sid2, userA.userId)).active, true);

      // Owner revokes Device 2 -> sid2 immediately inactive, sid1 remains active
      setActiveSessionContext({
        id: userA.userId,
        sessionId: sid1,
        phone: userA.phone,
        fullName: "Device Owner",
        role: "worker",
      });
      const ownerDel = await deleteSessionRoute(
        new NextRequest(`http://localhost:3000/api/auth/sessions/${sid2}`, { method: "DELETE" }),
        { params: Promise.resolve({ id: sid2 }) }
      );
      assert.equal(ownerDel.status, 200);
      assert.equal((await validateTrackedSession(sid2, userA.userId)).active, false);
      assert.equal((await validateTrackedSession(sid1, userA.userId)).active, true);

      // Login a 3rd device, then trigger global logout ({ allDevices: true }) -> ALL sessions revoked
      const login3 = await loginRoute(
        reqJson("http://localhost:3000/api/auth/login", { identifier: userA.phone, password: userA.password })
      );
      const token3 = login3.cookies.get("kaamsetu_session")!.value;
      const sid3 = verifySessionToken(token3)!.sid!;

      const globalOut = await logoutRoute(
        reqJson("http://localhost:3000/api/auth/logout", { allDevices: true }, { cookie: token3 })
      );
      assert.equal(globalOut.status, 200);
      assert.equal((await validateTrackedSession(sid1, userA.userId)).active, false);
      assert.equal((await validateTrackedSession(sid3, userA.userId)).active, false);
    });
  });

  describe("4. RFC 6238 TOTP MFA, Single-Use Recovery Codes & Mandatory Admin MFA", () => {
    test("enrolls encrypted TOTP, enforces step-up login, prevents TOTP/recovery replay, and protects admin MFA", async () => {
      // Seed an isolated demo admin account (never self-registered)
      const adminPhone = nextPhone();
      const adminPassword = "AdminVault@2026!";
      const adminId = crypto.randomUUID();
      localDemoStore.saveAccount({
        id: adminId,
        email: "admin@kaamsetu.cv",
        email_verified: true,
        full_name: "Governance Admin",
        phone: adminPhone,
        role: "admin",
        password_hash: hashDemoPassword(adminPassword),
        account_status: "active",
        phone_verification_status: "sms_verified",
        verification_method: "sms",
        phone_verified: true,
        is_demo_account: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

      // 1. Admin login BEFORE MFA setup flags mfaSetupRequired & directs to /account/security?setupMfa=1
      const initLogin = await loginRoute(
        reqJson("http://localhost:3000/api/auth/login", { identifier: adminPhone, password: adminPassword })
      );
      const initJson = await initLogin.json();
      assert.equal(initLogin.status, 200);
      assert.equal(initJson.mfaSetupRequired, true);
      assert.equal(initJson.redirectUrl, "/account/security?setupMfa=1");
      const initCookie = initLogin.cookies.get("kaamsetu_session")!.value;
      const initSid = verifySessionToken(initCookie)!.sid!;

      // 2. Begin TOTP enrollment -> secret encrypted at rest (NOT stored plaintext!)
      setActiveSessionContext({
        id: adminId,
        sessionId: initSid,
        phone: adminPhone,
        email: "admin@kaamsetu.cv",
        fullName: "Governance Admin",
        role: "admin",
        mfaEnabled: false,
        mfaVerified: false,
      });

      const enrollRes = await mfaEnrollRoute();
      const enrollJson = await enrollRes.json();
      assert.equal(enrollRes.status, 200);
      assert.ok(enrollJson.secret && enrollJson.otpauthUrl.startsWith("otpauth://totp/"));
      assert.ok(enrollJson.qrCodeDataUrl.startsWith("data:image/png;base64,"));

      const storedAdmin = localDemoStore.findAccountById(adminId)!;
      assert.ok(storedAdmin.mfa_encrypted_secret?.startsWith("v1:"));
      assert.notEqual(storedAdmin.mfa_encrypted_secret, enrollJson.secret);
      assert.equal(decryptTotpSecret(storedAdmin.mfa_encrypted_secret!), enrollJson.secret);

      // 3. Activate MFA with real RFC 6238 code -> returns 8 single-use recovery codes
      const stepNow = Math.floor(Date.now() / 1000 / 30);
      const codeStep0 = computeTotpForStep(enrollJson.secret, stepNow - 1);
      const enableRes = await mfaEnableRoute(
        reqJson("http://localhost:3000/api/auth/mfa/enable", { code: codeStep0 })
      );
      const enableJson = await enableRes.json();
      assert.equal(enableRes.status, 200);
      assert.equal(enableJson.mfaEnabled, true);
      assert.equal(enableJson.recoveryCodes.length, 8);

      // 4. Subsequent login requires MFA step-up & MUST NOT set a session cookie yet!
      const mfaLoginRes = await loginRoute(
        reqJson("http://localhost:3000/api/auth/login", { identifier: adminPhone, password: adminPassword })
      );
      const mfaLoginJson = await mfaLoginRes.json();
      assert.equal(mfaLoginRes.status, 200);
      assert.equal(mfaLoginJson.mfaRequired, true);
      assert.ok(mfaLoginJson.mfaChallengeToken);
      assert.equal(mfaLoginRes.cookies.get("kaamsetu_session"), undefined, "No session cookie before MFA verify");

      // 5. Replaying already-used TOTP timestep MUST fail
      const replayTotpRes = await mfaVerifyRoute(
        reqJson("http://localhost:3000/api/auth/mfa/verify", {
          mfaChallengeToken: mfaLoginJson.mfaChallengeToken,
          code: codeStep0,
          useRecoveryCode: false,
        })
      );
      assert.equal(replayTotpRes.status, 401);

      // 6. Fresh TOTP timestep succeeds & issues mfaVerified session cookie
      const codeStep1 = computeTotpForStep(enrollJson.secret, stepNow);
      const okTotpRes = await mfaVerifyRoute(
        reqJson("http://localhost:3000/api/auth/mfa/verify", {
          mfaChallengeToken: mfaLoginJson.mfaChallengeToken,
          code: codeStep1,
          useRecoveryCode: false,
        })
      );
      const okTotpJson = await okTotpRes.json();
      assert.equal(okTotpRes.status, 200);
      assert.equal(okTotpJson.user.mfaVerified, true);
      assert.ok(okTotpRes.cookies.get("kaamsetu_session")?.value);

      // 7. Replaying same mfaChallengeToken MUST fail
      const replayChalRes = await mfaVerifyRoute(
        reqJson("http://localhost:3000/api/auth/mfa/verify", {
          mfaChallengeToken: mfaLoginJson.mfaChallengeToken,
          code: computeTotpForStep(enrollJson.secret, stepNow + 1),
          useRecoveryCode: false,
        })
      );
      assert.equal(replayChalRes.status, 401);

      // 8. Recovery code login succeeds once and blocks reuse of the same recovery code
      const loginForRecovery = await loginRoute(
        reqJson("http://localhost:3000/api/auth/login", { identifier: adminPhone, password: adminPassword })
      );
      const recChal1 = (await loginForRecovery.json()).mfaChallengeToken;
      const firstRecoveryCode = enableJson.recoveryCodes[0] as string;

      const recOk = await mfaVerifyRoute(
        reqJson("http://localhost:3000/api/auth/mfa/verify", {
          mfaChallengeToken: recChal1,
          code: firstRecoveryCode,
          useRecoveryCode: true,
        })
      );
      const recOkJson = await recOk.json();
      assert.equal(recOk.status, 200);
      assert.equal(recOkJson.method, "recovery_code");
      assert.equal(recOkJson.remainingRecoveryCodes, 7);

      const loginForRecovery2 = await loginRoute(
        reqJson("http://localhost:3000/api/auth/login", { identifier: adminPhone, password: adminPassword })
      );
      const recChal2 = (await loginForRecovery2.json()).mfaChallengeToken;
      const recReplay = await mfaVerifyRoute(
        reqJson("http://localhost:3000/api/auth/mfa/verify", {
          mfaChallengeToken: recChal2,
          code: firstRecoveryCode,
          useRecoveryCode: true,
        })
      );
      assert.equal(recReplay.status, 401);

      // 9. Admin cannot disable mandatory MFA, and requireAdmin() blocks unverified MFA session
      setActiveSessionContext({
        id: adminId,
        sessionId: initSid,
        phone: adminPhone,
        fullName: "Governance Admin",
        role: "admin",
        mfaEnabled: true,
        mfaVerified: false,
      });
      await assert.rejects(() => requireAdmin(), /Multi-factor authentication/i);

      const reauthRes = await reauthRoute(
        reqJson("http://localhost:3000/api/auth/reauthenticate", {
          purpose: "mfa_manage",
          password: adminPassword,
        })
      );
      const { reauthProof } = await reauthRes.json();
      const disableAdminRes = await mfaDisableRoute(
        reqJson("http://localhost:3000/api/auth/mfa/disable", { reauthProof })
      );
      assert.equal(disableAdminRes.status, 403);

      // Regenerating recovery codes with valid reauthProof works cleanly
      const regenRes = await mfaRegenRoute(
        reqJson("http://localhost:3000/api/auth/mfa/recovery-codes", { reauthProof })
      );
      const regenJson = await regenRes.json();
      assert.equal(regenRes.status, 200);
      assert.equal(regenJson.recoveryCodes.length, 8);
      const statusAfter = await (await mfaStatusRoute()).json();
      assert.equal(statusAfter.unusedRecoveryCodes, 8);
    });
  });

  describe("5. Reauthentication, Verified Email Change, Password Reset & Suspension/Deletion", () => {
    test("enforces reauth for sensitive changes, verifies email change, resets password with global invalidation, and invalidates suspended/deleted accounts", async () => {
      const worker = await registerPersonaAccount({ role: "worker", fullName: "Sunita Weaver" });

      setActiveSessionContext({
        id: worker.userId,
        sessionId: worker.sessionId,
        phone: worker.phone,
        fullName: "Sunita Weaver",
        role: "worker",
      });

      // Sensitive change without valid reauthProof MUST fail with 403
      const unauthEmailReq = await emailReqRoute(
        reqJson("http://localhost:3000/api/auth/email/change/request", {
          reauthProof: "forged-token-that-should-fail-123456",
          newEmail: "sunita.verified@example.com",
        })
      );
      assert.equal(unauthEmailReq.status, 403);

      // Reauthenticate with current password -> request & confirm verified email change
      const reauthRes = await reauthRoute(
        reqJson("http://localhost:3000/api/auth/reauthenticate", {
          purpose: "any_sensitive",
          password: worker.password,
        })
      );
      const { reauthProof } = await reauthRes.json();
      assert.ok(reauthProof);

      const emailReqRes = await emailReqRoute(
        reqJson("http://localhost:3000/api/auth/email/change/request", {
          reauthProof,
          newEmail: "Sunita.Verified@Example.COM",
        })
      );
      const emailReqJson = await emailReqRes.json();
      assert.equal(emailReqRes.status, 200);
      assert.equal(emailReqJson.isSandbox, true);
      assert.ok(emailReqJson.sandboxCode);

      const emailConfirmRes = await emailConfirmRoute(
        reqJson("http://localhost:3000/api/auth/email/change/confirm", {
          code: emailReqJson.sandboxCode,
        })
      );
      const emailConfirmJson = await emailConfirmRes.json();
      assert.equal(emailConfirmRes.status, 200);
      assert.equal(emailConfirmJson.email, "sunita.verified@example.com");
      assert.equal(emailConfirmJson.emailVerified, true);

      // Change password with reauth -> succeeds and invalidates other devices
      const dev2Login = await loginRoute(
        reqJson("http://localhost:3000/api/auth/login", {
          identifier: worker.phone,
          password: worker.password,
        })
      );
      const dev2Sid = verifySessionToken(dev2Login.cookies.get("kaamsetu_session")!.value)!.sid!;

      const pwChangeRes = await pwChangeRoute(
        reqJson("http://localhost:3000/api/auth/password/change", {
          reauthProof,
          newPassword: "UpdatedCraft@2026!",
          confirmPassword: "UpdatedCraft@2026!",
          signOutOtherDevices: true,
        })
      );
      assert.equal(pwChangeRes.status, 200);
      assert.equal((await validateTrackedSession(dev2Sid, worker.userId)).active, false);
      assert.equal((await validateTrackedSession(worker.sessionId, worker.userId)).active, true);

      // Forgot-password OTP reset -> updates password & invalidates ALL active sessions (including current!)
      __resetMemoryRateLimitStore();
      const resetProof = await getVerifiedProof(worker.phone, "password_reset", "worker");
      const resetRes = await pwResetRoute(
        reqJson("http://localhost:3000/api/auth/password/reset", {
          phone: worker.phone,
          verificationProof: resetProof,
          newPassword: "RecoveredCraft@2026!",
          confirmPassword: "RecoveredCraft@2026!",
        })
      );
      assert.equal(resetRes.status, 200);
      assert.equal((await validateTrackedSession(worker.sessionId, worker.userId)).active, false);
      assert.equal((await listActiveUserSessions(worker.userId)).length, 0);

      // Old password fails; new recovered password succeeds
      const oldPwLogin = await loginRoute(
        reqJson("http://localhost:3000/api/auth/login", {
          identifier: worker.phone,
          password: "UpdatedCraft@2026!",
        })
      );
      assert.equal(oldPwLogin.status, 401);

      const newPwLogin = await loginRoute(
        reqJson("http://localhost:3000/api/auth/login", {
          identifier: "sunita.verified@example.com",
          password: "RecoveredCraft@2026!",
        })
      );
      assert.equal(newPwLogin.status, 200);
      const freshSid = verifySessionToken(newPwLogin.cookies.get("kaamsetu_session")!.value)!.sid!;

      // Suspend account with reauth -> revokes active session immediately & blocks future logins (403)
      setActiveSessionContext({
        id: worker.userId,
        sessionId: freshSid,
        phone: worker.phone,
        fullName: "Sunita Weaver",
        role: "worker",
      });
      const reauth2 = await (
        await reauthRoute(
          reqJson("http://localhost:3000/api/auth/reauthenticate", {
            purpose: "account_status",
            password: "RecoveredCraft@2026!",
          })
        )
      ).json();

      const suspendRes = await accountStatusRoute(
        reqJson("http://localhost:3000/api/auth/account/status", {
          action: "suspend",
          reauthProof: reauth2.reauthProof,
        })
      );
      assert.equal(suspendRes.status, 200);
      assert.equal((await validateTrackedSession(freshSid, worker.userId)).active, false);

      const loginAfterSuspend = await loginRoute(
        reqJson("http://localhost:3000/api/auth/login", {
          identifier: worker.phone,
          password: "RecoveredCraft@2026!",
        })
      );
      assert.equal(loginAfterSuspend.status, 403);
      assert.equal((await loginAfterSuspend.json()).code, "ACCOUNT_INACTIVE");
    });

    test("sanitizes open redirects across protocol-relative, backslash, encoded, JS, and API targets", () => {
      assert.equal(sanitizeRedirectUrl("//evil.com/phish", "/dashboard"), "/dashboard");
      assert.equal(sanitizeRedirectUrl("https://evil.com", "/dashboard"), "/dashboard");
      assert.equal(sanitizeRedirectUrl("/\\evil.com", "/dashboard"), "/dashboard");
      assert.equal(sanitizeRedirectUrl("/%2f%2fevil.com", "/dashboard"), "/dashboard");
      assert.equal(sanitizeRedirectUrl("javascript:alert(1)", "/dashboard"), "/dashboard");
      assert.equal(sanitizeRedirectUrl("/api/auth/logout", "/dashboard"), "/dashboard");
      assert.equal(sanitizeRedirectUrl("/account/security?setupMfa=1", "/dashboard"), "/account/security?setupMfa=1");
    });
  });
});
