/**
 * KAAMSETU — Canonical Platform & Site Configuration
 *
 * Single source of truth for canonical domain resolution, constitutional invariants,
 * controlled rollout scope, and default AI model settings.
 * Safe to import in both Server Components, Route Handlers, and metadata generators.
 */

export const SITE_CONFIG = {
  name: "KAAMSETU",
  localizedName: "कामसेतु",
  mission: "Every skill deserves to be seen, even without a degree.",
  canonicalDefaultUrl: "https://www.kaamsetu.cv",
  legacyVercelAliasUrl: "https://kaamsetu-neon.vercel.app",
  repository: "Mayyank04/kaamsetu",
  operatingClassification: "CLASS_B_CONTROLLED_ROLLOUT" as const,
  authorizedDispatchZones: ["Guwahati Urban", "Shillong Urban"] as const,
  platformCommissionAmount: 0.0 as const,
  platformCommissionFormatted: "0.00" as const,
  defaultGeminiModel: "gemini-3.5-flash-lite" as const,
  defaultGeminiTtsModel: "gemini-3.8-flash-lite-tts" as const,
} as const;

/**
 * Resolves the canonical public application origin without trailing slash.
 * Precedence: NEXT_PUBLIC_APP_URL -> VERCEL_PROJECT_PRODUCTION_URL -> canonicalDefaultUrl.
 */
export function getCanonicalAppUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured && configured.length > 0) {
    return configured.replace(/\/$/, "");
  }
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd && vercelProd.length > 0) {
    const withProto = /^https?:\/\//i.test(vercelProd) ? vercelProd : `https://${vercelProd}`;
    return withProto.replace(/\/$/, "");
  }
  return SITE_CONFIG.canonicalDefaultUrl;
}
