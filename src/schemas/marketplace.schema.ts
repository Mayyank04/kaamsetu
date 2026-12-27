import { z } from "zod";

const optionalInt = (min: number, max: number) =>
  z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? undefined : Number(v)),
    z.number().int().min(min).max(max).optional()
  );

export const marketplaceWorkerQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(),
  subcategory: z.string().trim().max(100).optional(),
  phoneVerificationStatus: z.string().trim().max(40).optional(),
  phoneStatus: z.string().trim().max(40).optional(),
  profileType: z
    .enum(["all", "service_professional", "goods_vendor", "hybrid_artisan"])
    .optional(),
  vendorType: z.string().trim().max(80).optional(),
  stallType: z.string().trim().max(80).optional(),
  skill: z.string().trim().max(100).optional(),
  state: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  pincode: z.string().trim().max(12).optional(),
  language: z.string().trim().max(60).optional(),
  minExp: optionalInt(0, 80),
  maxExp: optionalInt(0, 80),
  availability: z.enum(["all", "available", "on_site"]).optional(),
  minScore: optionalInt(0, 900),
  limit: optionalInt(1, 100),
  offset: optionalInt(0, 10000),
});

export const marketplaceCategoryQuerySchema = z.object({
  slug: z.string().trim().max(80).optional(),
  q: z.string().trim().max(120).optional(),
  query: z.string().trim().max(120).optional(),
});

export type MarketplaceWorkerQuery = z.infer<typeof marketplaceWorkerQuerySchema>;
export type MarketplaceCategoryQuery = z.infer<typeof marketplaceCategoryQuerySchema>;
