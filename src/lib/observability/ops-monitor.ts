/**
 * KAAMSETU 2.0 — Structured Operational Monitoring & Redacted Alert Dispatch
 *
 * Provides PII/secret-redacted structured incident logging, SLO budget helpers,
 * and deduplicated webhook alerting (Slack/PagerDuty/generic HTTPS webhook)
 * with SSRF validation and bounded 2.5s timeout.
 */

import { redactSensitiveString, sanitizeLogData } from "@/lib/security/privacy-logger";
import { assertAllowedExternalUrl } from "@/lib/security/ssrf";
import { getDeploymentEnvironment } from "@/lib/env";

export type OpsSeverity = "info" | "warn" | "error" | "critical";

export interface OperationalAlertInput {
  fingerprint: string;
  component: string;
  severity: OpsSeverity;
  title: string;
  message: string;
  route?: string;
  correlationId?: string;
  metadata?: Record<string, unknown>;
}

export interface RedactedAlertPayload {
  service: "kaamsetu";
  environment: string;
  commitShort: string;
  timestamp: string;
  correlationId: string;
  fingerprint: string;
  component: string;
  severity: OpsSeverity;
  route?: string;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
}

export interface AlertDispatchResult {
  dispatched: boolean;
  deduplicated: boolean;
  configured: boolean;
  reason?: string;
  status?: number;
  payload: RedactedAlertPayload;
}

export const SERVICE_SLO_TARGETS = {
  availabilityMonthlyPercent: 99.5,
  maxMonthlyDowntimeMinutes: 216,
  apiReadP95Ms: 500,
  apiWriteP95Ms: 1200,
  readinessProbeTimeoutMs: 2500,
  rpoMinutes: 15, // Supabase PITR / automated daily + WAL archiving target on Pro; 24h on Free/Hobby fallback
  rtoMinutes: 60, // Isolated backup restore + Vercel redeployment target
} as const;

const MAX_DEDUP_CACHE_ENTRIES = 500;
const lastAlertTimestamps = new Map<string, number>();

export function resetAlertDeduplicationCache() {
  lastAlertTimestamps.clear();
}

export function getAlertDeduplicationCacheSize(): number {
  return lastAlertTimestamps.size;
}

function pruneAlertDeduplicationCache(now: number, cooldownMs: number) {
  for (const [key, ts] of lastAlertTimestamps.entries()) {
    if (now - ts >= cooldownMs) {
      lastAlertTimestamps.delete(key);
    }
  }
  while (lastAlertTimestamps.size >= MAX_DEDUP_CACHE_ENTRIES) {
    const oldestKey = lastAlertTimestamps.keys().next().value;
    if (oldestKey === undefined) break;
    lastAlertTimestamps.delete(oldestKey);
  }
}

export function buildRedactedAlertPayload(input: OperationalAlertInput): RedactedAlertPayload {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT || "local";
  const sanitizedMeta = (sanitizeLogData(input.metadata || {}) || {}) as Record<string, unknown>;

  return {
    service: "kaamsetu",
    environment: getDeploymentEnvironment(),
    commitShort: commit.slice(0, 7),
    timestamp: new Date().toISOString(),
    correlationId: input.correlationId || crypto.randomUUID(),
    fingerprint: redactSensitiveString(input.fingerprint).slice(0, 120),
    component: redactSensitiveString(input.component).slice(0, 80),
    severity: input.severity,
    ...(input.route ? { route: redactSensitiveString(input.route).slice(0, 160) } : {}),
    title: redactSensitiveString(input.title).slice(0, 160),
    message: redactSensitiveString(input.message).slice(0, 800),
    metadata: sanitizedMeta,
  };
}

/**
 * Emits a structured redacted JSON log and, when OPS_ALERT_WEBHOOK_URL is configured
 * and severity meets threshold, dispatches a deduplicated bounded-timeout HTTPS alert.
 */
export async function dispatchOperationalAlert(
  input: OperationalAlertInput,
  options?: {
    cooldownMs?: number;
    allowExternalWebhook?: boolean;
    webhookUrlOverride?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<AlertDispatchResult> {
  const payload = buildRedactedAlertPayload(input);
  const cooldownMs = options?.cooldownMs ?? 5 * 60 * 1000;
  const allowExternalWebhook = options?.allowExternalWebhook ?? true;

  // Always emit structured redacted log line for Vercel / log-drain ingestion
  if (input.severity === "error" || input.severity === "critical") {
    console.error(JSON.stringify({ type: "kaamsetu_ops_alert", ...payload }));
  } else {
    console.log(JSON.stringify({ type: "kaamsetu_ops_alert", ...payload }));
  }

  if (!allowExternalWebhook) {
    return {
      dispatched: false,
      deduplicated: false,
      configured: Boolean(options?.webhookUrlOverride || process.env.OPS_ALERT_WEBHOOK_URL),
      reason: "EXTERNAL_WEBHOOK_DISABLED_FOR_UNTRUSTED_SOURCE",
      payload,
    };
  }

  const now = Date.now();
  const prev = lastAlertTimestamps.get(payload.fingerprint) || 0;
  if (prev > 0 && now - prev < cooldownMs) {
    return {
      dispatched: false,
      deduplicated: true,
      configured: Boolean(options?.webhookUrlOverride || process.env.OPS_ALERT_WEBHOOK_URL),
      reason: "DEDUPLICATED_WITHIN_COOLDOWN",
      payload,
    };
  }

  const webhookUrl = (options?.webhookUrlOverride ?? process.env.OPS_ALERT_WEBHOOK_URL ?? "").trim();
  if (!webhookUrl) {
    return {
      dispatched: false,
      deduplicated: false,
      configured: false,
      reason: "ALERT_WEBHOOK_NOT_CONFIGURED",
      payload,
    };
  }

  try {
    const parsed = new URL(webhookUrl);
    const validatedUrl = assertAllowedExternalUrl(
      webhookUrl,
      [parsed.hostname],
      "OpsAlertWebhook"
    );
    const doFetch = options?.fetchImpl ?? fetch;
    const res = await doFetch(validatedUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `[${payload.severity.toUpperCase()}] KAAMSETU (${payload.environment}/${payload.commitShort}) ${payload.title}: ${payload.message}`,
        ...payload,
      }),
      signal: AbortSignal.timeout(2500),
    });

    if (res.ok) {
      pruneAlertDeduplicationCache(now, cooldownMs);
      lastAlertTimestamps.set(payload.fingerprint, now);
    }

    return {
      dispatched: res.ok,
      deduplicated: false,
      configured: true,
      status: res.status,
      reason: res.ok ? undefined : `WEBHOOK_HTTP_${res.status}`,
      payload,
    };
  } catch (err) {
    return {
      dispatched: false,
      deduplicated: false,
      configured: true,
      reason: err instanceof Error ? redactSensitiveString(err.message) : "WEBHOOK_DISPATCH_FAILED",
      payload,
    };
  }
}
