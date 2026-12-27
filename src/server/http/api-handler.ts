/**
 * KAAMSETU — Centralized HTTP API Route Adapter & Validation Utilities
 *
 * Keeps Next.js App Router API route handlers thin by centralizing:
 * 1. Bounded JSON body parsing (defense against oversized payload / Zod collection DoS)
 * 2. Shared Zod request & query validation
 * 3. Consistent correlation IDs, structured redacted logging, and fail-closed error handling
 * 4. Optional Cache-Control headers for strictly public read endpoints
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { NextRequest, NextResponse } from "next/server";
import { ZodType, ZodTypeDef } from "zod";
import { ValidationError } from "@/lib/errors/app-error";
import { handleApiError } from "@/lib/errors/api-response";
import { logger } from "@/server/logging/logger";

assertServerOnly("src/server/http/api-handler");

const DEFAULT_MAX_BODY_BYTES = 100 * 1024; // 100 KiB default JSON ceiling

export interface ParseJsonOptions {
  maxBytes?: number;
}

/**
 * Parses and validates a JSON request body with strict byte-size bounds and Zod schema parsing.
 */
export async function parseJsonBody<TOutput>(
  request: Request | NextRequest,
  schema: ZodType<TOutput, ZodTypeDef, unknown>,
  options: ParseJsonOptions = {}
): Promise<TOutput> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (!Number.isNaN(declaredBytes) && declaredBytes > maxBytes) {
      throw new ValidationError(`Request payload exceeds maximum allowed size (${maxBytes} bytes).`, {
        maxBytes,
      });
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw new ValidationError("Unable to read request body.");
  }

  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    throw new ValidationError(`Request payload exceeds maximum allowed size (${maxBytes} bytes).`, {
      maxBytes,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = rawText.length > 0 ? JSON.parse(rawText) : {};
  } catch {
    throw new ValidationError("Invalid JSON request payload.");
  }

  return schema.parse(parsedJson);
}

/**
 * Extracts URL query parameters into a plain object and validates them via Zod.
 */
export function parseQueryParams<TOutput>(
  request: Request | NextRequest,
  schema: ZodType<TOutput, ZodTypeDef, unknown>
): TOutput {
  const url = new URL(request.url);
  const rawParams: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    rawParams[key] = value;
  });
  return schema.parse(rawParams);
}

export interface ApiHandlerOptions {
  route: string;
  cacheControl?: string;
}

/**
 * Wraps a Next.js App Router route handler with centralized fail-closed error handling,
 * redacted logging, and optional Cache-Control headers.
 */
export function createApiHandler<TContext = unknown>(
  handler: (request: Request | NextRequest, context?: TContext) => Promise<NextResponse>,
  options: ApiHandlerOptions
) {
  return async (request: Request | NextRequest, context?: TContext): Promise<NextResponse> => {
    try {
      const response = await handler(request, context);
      if (options.cacheControl && response.status >= 200 && response.status < 300) {
        response.headers.set("Cache-Control", options.cacheControl);
      }
      return response;
    } catch (error: unknown) {
      logger.error(`API error in ${options.route}`, {
        route: options.route,
        method: request.method || "UNKNOWN",
        errorName: error instanceof Error ? error.name : "UnknownError",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      return handleApiError(error, request);
    }
  };
}

/**
 * Wraps a zero-argument Next.js App Router route handler (e.g. parameterless GET endpoints).
 */
export function createZeroArgApiHandler(
  handler: () => Promise<NextResponse>,
  options: ApiHandlerOptions
) {
  return async (): Promise<NextResponse> => {
    try {
      const response = await handler();
      if (options.cacheControl && response.status >= 200 && response.status < 300) {
        response.headers.set("Cache-Control", options.cacheControl);
      }
      return response;
    } catch (error: unknown) {
      logger.error(`API error in ${options.route}`, {
        route: options.route,
        method: "GET",
        errorName: error instanceof Error ? error.name : "UnknownError",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      return handleApiError(error);
    }
  };
}
