/**
 * KAAMSETU — Administration & Governance Domain Service
 * Consolidates regional rollout checks, signatory governance, and administrative health boundaries.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { GeographicAuthorizationService } from "@/lib/geo/geographic-authorization-service";
import { registerAuthorizedSignatory } from "@/lib/institution/credential-interop-service";
import { SITE_CONFIG } from "@/lib/config/site";
import { GeoValidationRequestInput, InstitutionSignatoryCreateInput } from "@/schemas/administration.schema";

assertServerOnly("src/server/services/administration.service");

export class AdministrationService {
  public static validateRegionalLocation(input: GeoValidationRequestInput) {
    const validation = GeographicAuthorizationService.validateLocation({
      city: input.city || "",
      state: input.state || "",
      district: input.district,
      pincode: input.pincode,
      latitude: input.latitude,
      longitude: input.longitude,
    });

    return {
      validation,
      meta: {
        nationwide_permitted: validation.allowedForRegistration,
        dispatch_authorized: validation.isDispatchEligible,
        operating_classification: SITE_CONFIG.operatingClassification,
      },
    };
  }

  public static async registerInstitutionSignatory(input: InstitutionSignatoryCreateInput) {
    return registerAuthorizedSignatory({
      institutionId: input.institutionId,
      fullName: input.fullName,
      designation: input.designation,
      authorizedUntil: input.authorizedUntil,
    });
  }
}
