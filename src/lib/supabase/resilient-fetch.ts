/**
 * KAAMSETU — Bounded-Timeout & Non-Prod Circuit-Breaker Fetch for Supabase
 *
 * Prevents Vercel serverless timeouts and multi-second DNS retry stalls when a remote
 * Supabase project is paused or unreachable:
 * - Live production: enforces a strict 4.5s timeout with zero cross-request failure caching.
 * - Local dev & isolated demo: enforces a 2.5s timeout and caches unreachable host status
 *   for 30s so sandbox/demo requests respond in milliseconds instead of stalling on DNS.
 */

const unreachableHosts: Map<string, number> =
  (globalThis as unknown as { __kaamsetu_unreachable_supabase_hosts?: Map<string, number> })
    .__kaamsetu_unreachable_supabase_hosts || new Map<string, number>();
(globalThis as unknown as { __kaamsetu_unreachable_supabase_hosts?: Map<string, number> })
  .__kaamsetu_unreachable_supabase_hosts = unreachableHosts;

function isLocalOrIsolatedDemo(): boolean {
  if (typeof process === "undefined") return false;
  return (
    process.env.KAAMSETU_DEPLOYMENT_ENV === "demo" ||
    process.env.NODE_ENV !== "production"
  );
}

export async function resilientSupabaseFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  let host = "";
  try {
    host = new URL(urlStr).host;
  } catch {
    host = urlStr;
  }

  const demoOrLocal = isLocalOrIsolatedDemo();
  const now = Date.now();

  if (demoOrLocal && host) {
    const blockedUntil = unreachableHosts.get(host);
    if (blockedUntil && blockedUntil > now) {
      // Return synthetic 502 (not in postgrest-js retry list [520, 503]) so callers fail fast in <1ms
      return new Response(
        JSON.stringify({
          code: "NETWORK_UNREACHABLE",
          message: `fetch failed (cached unreachable host: ${host})`,
        }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }
  }

  const timeoutMs = demoOrLocal ? 2500 : 4500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer === "object" && "unref" in timer && typeof timer.unref === "function") {
    timer.unref();
  }

  const combinedSignal =
    init?.signal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal;

  try {
    const response = await fetch(input, {
      ...init,
      signal: combinedSignal,
    });
    if (host && unreachableHosts.has(host)) {
      unreachableHosts.delete(host);
    }
    return response;
  } catch (err) {
    if (demoOrLocal && host) {
      unreachableHosts.set(host, Date.now() + 30_000);
      return new Response(
        JSON.stringify({
          code: "NETWORK_UNREACHABLE",
          message: `fetch failed (${err instanceof Error ? err.message : "network error"})`,
        }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
