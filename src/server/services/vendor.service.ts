/**
 * KAAMSETU — Vendor Domain Service
 * Orchestrates local shop, stall, and vendor profile lifecycle operations.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { VendorRepository } from "@/server/database/repositories/vendor.repository";
import { VendorProfileUpsertInput } from "@/schemas/vendor.schema";
import { ValidationError } from "@/lib/errors/app-error";

assertServerOnly("src/server/services/vendor.service");

export class VendorService {
  public static async getProfileForUser(userId: string) {
    if (!userId) {
      throw new ValidationError("Authenticated user ID is required.");
    }
    return VendorRepository.findByUserId(userId);
  }

  public static async saveProfileForUser(userId: string, input: VendorProfileUpsertInput) {
    if (!userId) {
      throw new ValidationError("Authenticated user ID is required.");
    }
    return VendorRepository.upsertByUserId(userId, input);
  }
}
