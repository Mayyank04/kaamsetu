/**
 * KAAMSETU 2.0 — Bounded Retry, Timeout & Circuit-Breaker Resilience Utility
 *
 * Prevents cascading failures, runaway serverless retry loops, and hung upstream calls
 * when Supabase, Twilio, Gemini, or Razorpay experience transient degradation.
 */

import { logger } from "@/lib/security/privacy-logger";

export interface BoundedRetryOptions {
  operationName: string;
  maxAttempts?: number; // Total attempts including first try (capped at 5)
  baseDelayMs?: number;
  maxDelayMs?: number;
  attemptTimeoutMs?: number;
  totalDeadlineMs?: number;
  isRetryable?: (error: unknown) => boolean;
}

export class BoundedRetryExhaustedError extends Error {
  public readonly attempts: number;
  public readonly lastError: unknown;

  constructor(operationName: string, attempts: number, lastError: unknown) {
    super(
      `${operationName} failed after ${attempts} bounded attempt(s): ${
        lastError instanceof Error ? lastError.message : String(lastError)
      }`
    );
    this.name = "BoundedRetryExhaustedError";
    this.attempts = attempts;
    this.lastError = lastError;
  }
}

export class CircuitOpenError extends Error {
  public readonly serviceName: string;
  public readonly retryAfterMs: number;

  constructor(serviceName: string, retryAfterMs: number) {
    super(`${serviceName} circuit breaker is OPEN; failing fast for ${retryAfterMs}ms.`);
    this.name = "CircuitOpenError";
    this.serviceName = serviceName;
    this.retryAfterMs = retryAfterMs;
  }
}

export function defaultIsRetryableError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof CircuitOpenError) return false;
  if (typeof error === "object" && "status" in error) {
    const status = Number((error as { status?: number }).status);
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
      return false;
    }
    if (status === 408 || status === 429 || status >= 500) {
      return true;
    }
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    if (
      msg.includes("timeout") ||
      msg.includes("timed out") ||
      msg.includes("aborted") ||
      msg.includes("econnreset") ||
      msg.includes("econnrefused") ||
      msg.includes("etimedout") ||
      msg.includes("enotfound") ||
      msg.includes("fetch failed") ||
      msg.includes("rate limit") ||
      msg.includes("503") ||
      msg.includes("502") ||
      msg.includes("504")
    ) {
      return true;
    }
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`Operation timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Executes an async operation with strictly bounded attempts, per-attempt timeout,
 * exponential backoff, and total wall-clock deadline cap.
 */
export async function withBoundedRetry<T>(
  operation: (context: { attempt: number; signal: AbortSignal }) => Promise<T>,
  options: BoundedRetryOptions
): Promise<T> {
  const maxAttempts = Math.min(Math.max(1, options.maxAttempts ?? 3), 5);
  const baseDelayMs = Math.max(10, options.baseDelayMs ?? 150);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 2000);
  const attemptTimeoutMs = Math.max(50, options.attemptTimeoutMs ?? 4000);
  const totalDeadlineMs = Math.max(attemptTimeoutMs, options.totalDeadlineMs ?? 10000);
  const isRetryable = options.isRetryable ?? defaultIsRetryableError;

  const deadlineAt = Date.now() + totalDeadlineMs;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) {
      break;
    }

    try {
      const effectiveTimeout = Math.min(attemptTimeoutMs, remainingMs);
      return await runWithTimeout(
        (signal) => operation({ attempt, signal }),
        effectiveTimeout
      );
    } catch (err) {
      lastError = err;
      const canRetry = attempt < maxAttempts && isRetryable(err);
      if (!canRetry) {
        throw err;
      }

      const expDelay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
      const jitter = Math.floor(Math.random() * Math.min(50, Math.ceil(expDelay * 0.25)));
      const sleepMs = Math.min(expDelay + jitter, Math.max(0, deadlineAt - Date.now() - 25));

      logger.warn(`Bounded retry scheduled for ${options.operationName}`, {
        attempt,
        maxAttempts,
        sleepMs,
        error: err instanceof Error ? err.message : String(err),
      });

      if (sleepMs > 0) {
        await sleep(sleepMs);
      }
    }
  }

  throw new BoundedRetryExhaustedError(options.operationName, maxAttempts, lastError);
}

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

/**
 * Lightweight in-process circuit breaker to fail fast during sustained upstream outages
 * and recover cleanly via half-open probe after cooldown.
 */
export class CircuitBreaker {
  private state: CircuitState = "CLOSED";
  private consecutiveFailures = 0;
  private openedAt = 0;
  private readonly serviceName: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  constructor(options: {
    serviceName: string;
    failureThreshold?: number;
    cooldownMs?: number;
  }) {
    this.serviceName = options.serviceName;
    this.failureThreshold = Math.max(1, options.failureThreshold ?? 3);
    this.cooldownMs = Math.max(100, options.cooldownMs ?? 30_000);
  }

  getSnapshot() {
    return {
      serviceName: this.serviceName,
      state: this.resolveCurrentState(),
      consecutiveFailures: this.consecutiveFailures,
      failureThreshold: this.failureThreshold,
      cooldownMs: this.cooldownMs,
    };
  }

  private resolveCurrentState(): CircuitState {
    if (this.state === "OPEN" && Date.now() - this.openedAt >= this.cooldownMs) {
      this.state = "HALF_OPEN";
    }
    return this.state;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const current = this.resolveCurrentState();
    if (current === "OPEN") {
      const retryAfterMs = Math.max(0, this.cooldownMs - (Date.now() - this.openedAt));
      throw new CircuitOpenError(this.serviceName, retryAfterMs);
    }

    try {
      const result = await fn();
      this.consecutiveFailures = 0;
      this.state = "CLOSED";
      return result;
    } catch (err) {
      this.consecutiveFailures += 1;
      if (current === "HALF_OPEN" || this.consecutiveFailures >= this.failureThreshold) {
        this.state = "OPEN";
        this.openedAt = Date.now();
        logger.error(`Circuit breaker OPENED for ${this.serviceName}`, {
          consecutiveFailures: this.consecutiveFailures,
          cooldownMs: this.cooldownMs,
        });
      }
      throw err;
    }
  }
}
