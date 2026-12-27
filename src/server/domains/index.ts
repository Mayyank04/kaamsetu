/**
 * KAAMSETU — Canonical 10-Domain Modular Monolith Boundary Map
 *
 * Explicitly organizes server-only application capabilities into 10 clear domains
 * without introducing microservice overhead or breaking existing imports:
 * 1. authentication
 * 2. workers
 * 3. marketplace
 * 4. bookings
 * 5. contractors
 * 6. institutions
 * 7. vendors
 * 8. translation
 * 9. payments
 * 10. administration
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { AuthService } from "@/server/services/auth.service";
import { WorkerIdentityService } from "@/server/services/worker-identity.service";
import { OnboardingService } from "@/server/services/onboarding.service";
import { MarketplaceService } from "@/server/services/marketplace.service";
import { BookingService } from "@/server/services/booking.service";
import { ContractorService } from "@/server/services/contractor.service";
import { InstitutionService } from "@/server/services/institution.service";
import { CredentialService } from "@/server/services/credential.service";
import { VendorService } from "@/server/services/vendor.service";
import { TranslationDomainService } from "@/server/services/translation.service";
import { PaymentService } from "@/server/services/payment.service";
import { PayoutService } from "@/server/services/payout.service";
import { AdministrationService } from "@/server/services/administration.service";
import { GrievanceService } from "@/server/services/grievance.service";
import { GeographicAuthorizationService } from "@/server/services/geographic-authorization.service";
import * as BookingRules from "@/server/domain/booking-rules";

assertServerOnly("src/server/domains/index");

export const PLATFORM_DOMAINS = {
  authentication: { AuthService },
  workers: { WorkerIdentityService, OnboardingService },
  marketplace: { MarketplaceService },
  bookings: { BookingService, BookingRules },
  contractors: { ContractorService },
  institutions: { InstitutionService, CredentialService },
  vendors: { VendorService },
  translation: { TranslationDomainService },
  payments: { PaymentService, PayoutService },
  administration: { AdministrationService, GrievanceService, GeographicAuthorizationService },
} as const;

export type PlatformDomainName = keyof typeof PLATFORM_DOMAINS;
