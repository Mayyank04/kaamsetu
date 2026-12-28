/**
 * KAAMSETU — Canonical Auth Cookie & Device Metadata Helper
 * Enforces HttpOnly, SameSite=Lax, Secure on HTTPS origins, and role-appropriate TTLs.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { NextRequest, NextResponse } from "next/server";
import * as crypto from "crypto";
import { AppRole } from "@/types/database.types";

assertServerOnly("src/server/auth/cookie");

export const SESSION_COOKIE_NAME = "kaamsetu_session";
export const STANDARD_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 14; // 14 days
export const PRIVILEGED_SESSION_MAX_AGE_SECONDS = 60 * 60 * 12; // 12 hours for admin sessions

export function isSecureOriginRequest(request?: NextRequest): boolean {
  if (process.env.NODE_ENV !== "production") return false;
  if (!request) return true;
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return request.nextUrl.protocol === "https:";
}

export function getSessionMaxAgeForRole(role: AppRole): number {
  return role === "admin" ? PRIVILEGED_SESSION_MAX_AGE_SECONDS : STANDARD_SESSION_MAX_AGE_SECONDS;
}

export function setSessionCookie(
  response: NextResponse,
  token: string,
  request?: NextRequest,
  role: AppRole = "worker"
): void {
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureOriginRequest(request),
    sameSite: "lax",
    maxAge: getSessionMaxAgeForRole(role),
    path: "/",
  });
}

export function clearSessionCookie(response: NextResponse, request?: NextRequest): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: isSecureOriginRequest(request),
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  response.cookies.set("kaamsetu_demo_persona", "", {
    path: "/",
    maxAge: 0,
    sameSite: "lax",
  });
}

export function extractClientIp(request?: Pick<Request, "headers">): string {
  if (!request) return "127.0.0.1";
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "127.0.0.1";
}

export function maskIpAddress(ip: string): string {
  const clean = ip.trim();
  if (clean.includes(".")) {
    const parts = clean.split(".");
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`;
  }
  if (clean.includes(":")) {
    const parts = clean.split(":");
    return `${parts.slice(0, 2).join(":")}::xxxx`;
  }
  return "redacted";
}

export function extractDeviceMetadata(request?: NextRequest): {
  deviceLabel: string;
  ipMasked: string;
  userAgentHash: string;
} {
  const rawUa = request?.headers.get("user-agent") || "";
  const ip = extractClientIp(request);

  let browser = "Web Browser";
  if (/Edg\//i.test(rawUa)) browser = "Edge";
  else if (/Chrome\//i.test(rawUa) && !/Chromium/i.test(rawUa)) browser = "Chrome";
  else if (/Firefox\//i.test(rawUa)) browser = "Firefox";
  else if (/Safari\//i.test(rawUa) && !/Chrome/i.test(rawUa)) browser = "Safari";
  else if (!rawUa) browser = "API Client";

  let os = "";
  if (/iPhone|iPad|iPod/i.test(rawUa)) os = "iOS";
  else if (/Android/i.test(rawUa)) os = "Android";
  else if (/Macintosh|Mac OS X/i.test(rawUa)) os = "macOS";
  else if (/Windows/i.test(rawUa)) os = "Windows";
  else if (/Linux/i.test(rawUa)) os = "Linux";

  const deviceLabel = os ? `${browser} on ${os}` : browser;
  const userAgentHash = crypto.createHash("sha256").update(rawUa || "unknown").digest("hex").slice(0, 24);

  return {
    deviceLabel,
    ipMasked: maskIpAddress(ip),
    userAgentHash,
  };
}
