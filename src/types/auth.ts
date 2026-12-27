export type UserRole =
  | "worker"
  | "vendor"
  | "customer"
  | "contractor"
  | "employer"
  | "verifier"
  | "institution"
  | "admin";

export interface UserProfile {
  id: string;
  sessionId?: string | null;
  phone?: string;
  email?: string | null;
  emailVerified?: boolean;
  fullName: string;
  role: UserRole;
  avatarUrl?: string;
  isPhoneVerified: boolean;
  phoneVerificationStatus?: string;
  isDigiLockerVerified: boolean;
  onboardingCompleted?: boolean;
  onboardingCompletedAt?: string | null;
  workerProfileId?: string | null;
  contractorOrgId?: string | null;
  institutionId?: string | null;
  vendorId?: string | null;
  mfaEnabled?: boolean;
  mfaVerified?: boolean;
  accountStatus?: string;
  slug?: string;
  trade?: string;
  registryId?: string;
  city?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSessionState {
  user: UserProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
}
