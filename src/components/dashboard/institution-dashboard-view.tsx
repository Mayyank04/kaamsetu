"use client";

import React, { useState, useCallback, useEffect } from "react";
import Link from "next/link";
import {
  GraduationCap,
  ShieldCheck,
  Users,
  FileCheck2,
  ClipboardCheck,
  History,
  UserCog,
  Plus,
  Search,
  RefreshCw,
  AlertTriangle,
  Lock,
  Check,
  X,
  Download,
  ExternalLink,
  Award,
} from "lucide-react";
import { toast } from "sonner";
import {
  CohortWithMetrics,
  EvidenceOrigin,
  EvidenceType,
  InstitutionalAssessmentView,
  InstitutionalCredentialView,
  InstitutionDashboardData,
  InstitutionMemberRole,
  ParticipantWithWorkerDetail,
} from "@/types/institution";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";

type InstitutionTab =
  | "overview"
  | "cohorts"
  | "assessments"
  | "credentials"
  | "verifiers"
  | "audit";

interface InstitutionDashboardViewProps {
  initialData: InstitutionDashboardData | null;
  userFullName?: string;
  currentUserId?: string;
}

interface DiscoveredWorker {
  id: string;
  slug: string;
  fullName: string;
  occupation: string;
  city: string;
}

interface LiveVerificationResult {
  isValid: boolean;
  status: string;
  credentialIdentifier: string;
  tradeTitle: string;
  nsqfLevel: number;
  authorizedIssuerName: string;
  authorizedIssuerRole: string;
  issuedAt: string;
  expiresAt?: string | null;
  revokedAt?: string | null;
  revocationReason?: string | null;
  signatureVerified: boolean;
  tamperEvident: boolean;
  isSimulated: boolean;
  evidenceOrigin: EvidenceOrigin;
  workerDisclosureEnabled: boolean;
  institutionName?: string;
  workerName?: string;
  reason?: string;
}

const INSTITUTION_TYPE_OPTIONS = [
  { value: "vocational_iti", label: "Vocational ITI" },
  { value: "state_mission", label: "State Skill Mission" },
  { value: "polytechnic", label: "Polytechnic Institute" },
  { value: "ngo", label: "Skill Development NGO" },
  { value: "industry_association", label: "Industry Association" },
] as const;

const EVIDENCE_TYPE_OPTIONS: Array<{ value: EvidenceType; label: string }> = [
  { value: "practical_rubric", label: "Practical Assessment Rubric" },
  { value: "exam_sheet", label: "Theory / Trade Exam Sheet" },
  { value: "workshop_photo", label: "Workshop Practical Photograph" },
  { value: "video_demonstration", label: "Video Skill Demonstration" },
  { value: "attendance_log", label: "Training Attendance Log" },
  { value: "external_certificate", label: "External NCVT / NSQF Reference" },
];

const ROLE_LABELS: Record<InstitutionMemberRole, string> = {
  owner: "Owner",
  lead_verifier: "Lead Verifier",
  assessor: "Skill Assessor",
  auditor: "Read-Only Auditor",
};

const ROLE_DESCRIPTIONS: Record<InstitutionMemberRole, string> = {
  owner: "Full institution profile, verifier/signatory governance, dual approvals, and credential issuance/revocation.",
  lead_verifier: "Cohorts, assessments, evidence, primary & secondary multi-party approvals, and credential issuance/revocation.",
  assessor: "Cohorts, evidence submission, and primary skill review only (cannot grant final secondary approval or issue/revoke badges).",
  auditor: "Read-only inspection of cohorts, restricted evidence, credentials, and verification audit history.",
};

function canRoleDo(
  role: InstitutionMemberRole,
  action:
    | "inst:update"
    | "members:manage"
    | "signatories:manage"
    | "cohorts:write"
    | "assessments:write"
    | "assessments:primary_review"
    | "assessments:secondary_approve"
    | "evidence:submit"
    | "credentials:issue"
    | "credentials:transition"
): boolean {
  if (role === "owner") return true;
  if (role === "lead_verifier") {
    return (
      action === "cohorts:write" ||
      action === "assessments:write" ||
      action === "assessments:primary_review" ||
      action === "assessments:secondary_approve" ||
      action === "evidence:submit" ||
      action === "credentials:issue" ||
      action === "credentials:transition"
    );
  }
  if (role === "assessor") {
    return (
      action === "cohorts:write" ||
      action === "assessments:write" ||
      action === "assessments:primary_review" ||
      action === "evidence:submit"
    );
  }
  return false;
}

export function InstitutionDashboardView({
  initialData,
  userFullName,
  currentUserId,
}: InstitutionDashboardViewProps) {
  const [data, setData] = useState<InstitutionDashboardData | null>(initialData);
  const [activeTab, setActiveTab] = useState<InstitutionTab>("overview");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Onboarding registration state (when account has no linked institution yet)
  const [setupName, setSetupName] = useState("");
  const [setupType, setSetupType] = useState("vocational_iti");
  const [setupDistrict, setSetupDistrict] = useState("Kamrup Metropolitan");
  const [setupState, setSetupState] = useState("Assam");
  const [setupEmail, setSetupEmail] = useState("");
  const [setupAccreditation, setSetupAccreditation] = useState("");
  const [isRegisteringInst, setIsRegisteringInst] = useState(false);

  // Institution profile edit form
  const [editName, setEditName] = useState(initialData?.institution.name || "");
  const [editType, setEditType] = useState<string>(initialData?.institution.institution_type || "vocational_iti");
  const [editDistrict, setEditDistrict] = useState(initialData?.institution.district || "");
  const [editState, setEditState] = useState(initialData?.institution.state || "Assam");
  const [editEmail, setEditEmail] = useState(initialData?.institution.contact_email || "");
  const [editAccreditation, setEditAccreditation] = useState(initialData?.institution.accreditation_code || "");
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Cohorts & participants
  const [selectedCohortId, setSelectedCohortId] = useState<string | null>(
    initialData?.cohorts[0]?.id ?? null
  );
  const [participants, setParticipants] = useState<ParticipantWithWorkerDetail[]>([]);
  const [loadingParticipants, setLoadingParticipants] = useState(false);
  const [showNewCohortForm, setShowNewCohortForm] = useState(false);
  const [cohortName, setCohortName] = useState("");
  const [cohortTrade, setCohortTrade] = useState("Solar Electrical");
  const [cohortCapacity, setCohortCapacity] = useState("30");
  const [cohortStart, setCohortStart] = useState(new Date().toISOString().split("T")[0]);
  const [isCreatingCohort, setIsCreatingCohort] = useState(false);

  // Worker search (for enrolling into cohorts & creating assessments)
  const [workerQuery, setWorkerQuery] = useState("");
  const [discoveredWorkers, setDiscoveredWorkers] = useState<DiscoveredWorker[]>([]);
  const [isSearchingWorkers, setIsSearchingWorkers] = useState(false);
  const [enrollWorkerId, setEnrollWorkerId] = useState("");
  const [enrollConsent, setEnrollConsent] = useState(true);
  const [isEnrolling, setIsEnrolling] = useState(false);

  // Assessments & Evidence
  const [showNewAssessmentForm, setShowNewAssessmentForm] = useState(false);
  const [assessWorkerId, setAssessWorkerId] = useState("");
  const [assessCohortId, setAssessCohortId] = useState(initialData?.cohorts[0]?.id || "");
  const [assessTrade, setAssessTrade] = useState("Solar Rooftop Electrician");
  const [assessNsqf, setAssessNsqf] = useState("5");
  const [assessRef, setAssessRef] = useState(`NSQF-${new Date().getFullYear()}-001`);
  const [assessOrigin, setAssessOrigin] = useState<EvidenceOrigin>("simulated_sandbox");
  const [assessScore, setAssessScore] = useState("88");
  const [assessConsent, setAssessConsent] = useState(true);
  const [isCreatingAssessment, setIsCreatingAssessment] = useState(false);

  const [evidenceTargetId, setEvidenceTargetId] = useState<string | null>(null);
  const [evidenceType, setEvidenceType] = useState<EvidenceType>("practical_rubric");
  const [evidenceTitle, setEvidenceTitle] = useState("");
  const [evidenceSummary, setEvidenceSummary] = useState("");
  const [evidenceOrigin, setEvidenceOrigin] = useState<EvidenceOrigin>("simulated_sandbox");
  const [isSubmittingEvidence, setIsSubmittingEvidence] = useState(false);

  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rejectReasonById, setRejectReasonById] = useState<Record<string, string>>({});

  // Credentials & Live Verifier
  const [issuingAssessmentId, setIssuingAssessmentId] = useState<string | null>(null);
  const [issueExpiryDays, setIssueExpiryDays] = useState("365");
  const [transitioningCredId, setTransitioningCredId] = useState<string | null>(null);
  const [revokeReasonById, setRevokeReasonById] = useState<Record<string, string>>({});
  const [verifyInputId, setVerifyInputId] = useState("");
  const [verifyingLive, setVerifyingLive] = useState(false);
  const [verifyResult, setVerifyResult] = useState<LiveVerificationResult | null>(null);

  // Verifier Members & Signatories
  const [memberPhone, setMemberPhone] = useState("");
  const [memberName, setMemberName] = useState("");
  const [memberDesignation, setMemberDesignation] = useState("Lead Trade Assessor");
  const [newMemberRole, setNewMemberRole] = useState<"lead_verifier" | "assessor" | "auditor">("assessor");
  const [isAddingMember, setIsAddingMember] = useState(false);
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);

  const [sigName, setSigName] = useState("");
  const [sigDesignation, setSigDesignation] = useState("Principal / Controller of Examinations");
  const [isAddingSig, setIsAddingSig] = useState(false);

  const syncProfileForm = useCallback((next: InstitutionDashboardData) => {
    setEditName(next.institution.name);
    setEditType(next.institution.institution_type);
    setEditDistrict(next.institution.district);
    setEditState(next.institution.state);
    setEditEmail(next.institution.contact_email);
    setEditAccreditation(next.institution.accreditation_code || "");
    if (!selectedCohortId && next.cohorts[0]) {
      setSelectedCohortId(next.cohorts[0].id);
      setAssessCohortId(next.cohorts[0].id);
    }
  }, [selectedCohortId]);

  const refreshDashboard = useCallback(async () => {
    setIsRefreshing(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/institution/organization", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Could not load institution data.");
      setData(json.data ?? null);
      if (json.data) syncProfileForm(json.data);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "Failed to refresh institution dashboard.");
    } finally {
      setIsRefreshing(false);
    }
  }, [syncProfileForm]);

  const fetchParticipants = useCallback(async (cohortId: string) => {
    setLoadingParticipants(true);
    try {
      const res = await fetch(`/api/institution/cohorts/${cohortId}/participants`, { cache: "no-store" });
      if (!res.ok) {
        setParticipants([]);
        return;
      }
      const json = await res.json();
      setParticipants(Array.isArray(json.data) ? json.data : []);
    } catch {
      setParticipants([]);
    } finally {
      setLoadingParticipants(false);
    }
  }, []);

  const searchWorkers = useCallback(async (q: string) => {
    setIsSearchingWorkers(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      params.set("limit", "8");
      const res = await fetch(`/api/workers?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      const rows = json.data?.workers || json.data || [];
      if (Array.isArray(rows)) {
        setDiscoveredWorkers(
          rows.map((w: any) => ({
            id: w.id,
            slug: w.slug || w.id,
            fullName: w.full_name || w.fullName || "Skilled Craftsperson",
            occupation: w.occupation || w.headline || "Tradesperson",
            city: w.city || "Guwahati",
          }))
        );
      }
    } catch {
      // ignore transient search error
    } finally {
      setIsSearchingWorkers(false);
    }
  }, []);

  useEffect(() => {
    if (!data) return;
    searchWorkers("");
  }, [data?.institution.id, searchWorkers]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (selectedCohortId) {
      fetchParticipants(selectedCohortId);
    } else {
      setParticipants([]);
    }
  }, [selectedCohortId, fetchParticipants]);

  // ── 1. Register Institution (if not yet linked) ─────────────────────────────
  const handleRegisterInstitution = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsRegisteringInst(true);
    try {
      const res = await fetch("/api/institution/organization", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: setupName.trim(),
          institutionType: setupType,
          district: setupDistrict.trim(),
          state: setupState.trim(),
          contactEmail: setupEmail.trim(),
          accreditationCode: setupAccreditation.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Institution registration failed.");
      toast.success("Institution profile registered (status: in review).");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not register institution.");
    } finally {
      setIsRegisteringInst(false);
    }
  };

  // ── 2. Update Institution Profile ───────────────────────────────────────────
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingProfile(true);
    try {
      const res = await fetch("/api/institution/organization", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          institutionType: editType,
          district: editDistrict.trim(),
          state: editState.trim(),
          contactEmail: editEmail.trim(),
          accreditationCode: editAccreditation.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Update failed.");
      toast.success("Institution profile updated.");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not update institution profile.");
    } finally {
      setIsSavingProfile(false);
    }
  };

  // ── 3. Cohorts & Participant Consent Enrollment ─────────────────────────────
  const handleCreateCohort = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreatingCohort(true);
    try {
      const res = await fetch("/api/institution/cohorts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cohortName.trim(),
          trade: cohortTrade.trim(),
          targetCapacity: Number(cohortCapacity) || 30,
          startDate: cohortStart,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to create cohort.");
      toast.success("Training cohort created.");
      setCohortName("");
      setShowNewCohortForm(false);
      await refreshDashboard();
      if (json.data?.id) {
        setSelectedCohortId(json.data.id);
        setAssessCohortId(json.data.id);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not create cohort.");
    } finally {
      setIsCreatingCohort(false);
    }
  };

  const handleEnrollParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCohortId || !enrollWorkerId.trim()) {
      toast.error("Select a cohort and a worker to enroll.");
      return;
    }
    setIsEnrolling(true);
    try {
      const res = await fetch(`/api/institution/cohorts/${selectedCohortId}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerProfileId: enrollWorkerId.trim(),
          consent: enrollConsent,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Enrollment failed.");
      toast.success("Trainee enrolled with recorded consent status.");
      setEnrollWorkerId("");
      await Promise.all([fetchParticipants(selectedCohortId), refreshDashboard()]);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not enroll participant.");
    } finally {
      setIsEnrolling(false);
    }
  };

  // ── 4. Assessments, Restricted Evidence & Multi-Party Approvals ─────────────
  const handleCreateAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assessWorkerId.trim() || !assessTrade.trim() || !assessRef.trim()) {
      toast.error("Select a worker, trade title, and assessment reference.");
      return;
    }
    setIsCreatingAssessment(true);
    try {
      const res = await fetch("/api/institution/assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cohortId: assessCohortId || null,
          workerProfileId: assessWorkerId.trim(),
          tradeTitle: assessTrade.trim(),
          nsqfLevel: Number(assessNsqf) || 4,
          assessmentReference: assessRef.trim(),
          evidenceOrigin: assessOrigin,
          workerConsentGranted: assessConsent,
          score: assessScore ? Number(assessScore) : null,
          practicalPassed: Number(assessScore || 0) >= 60,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Could not create assessment.");
      toast.success(json.meta?.message || "Skill assessment created.");
      setShowNewAssessmentForm(false);
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Assessment creation failed.");
    } finally {
      setIsCreatingAssessment(false);
    }
  };

  const handleSubmitEvidence = async (e: React.FormEvent, assessmentId: string) => {
    e.preventDefault();
    if (!evidenceTitle.trim() || evidenceSummary.trim().length < 10) {
      toast.error("Enter an evidence title and at least 10 characters summarizing the reviewed artifact.");
      return;
    }
    setIsSubmittingEvidence(true);
    try {
      const res = await fetch(`/api/institution/assessments/${assessmentId}/evidence`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          evidenceType,
          title: evidenceTitle.trim(),
          artifactSummary: evidenceSummary.trim(),
          evidenceOrigin,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Evidence submission failed.");
      toast.success("Restricted evidence artifact stored with SHA-256 fingerprint.");
      setEvidenceTitle("");
      setEvidenceSummary("");
      setEvidenceTargetId(null);
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not store evidence.");
    } finally {
      setIsSubmittingEvidence(false);
    }
  };

  const handleReviewAssessment = async (
    assessmentId: string,
    action: "primary_approve" | "secondary_approve" | "reject"
  ) => {
    setReviewingId(assessmentId);
    try {
      const res = await fetch(`/api/institution/assessments/${assessmentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          notes:
            action === "primary_approve"
              ? "Practical rubric and evidence verified by primary assessor."
              : action === "secondary_approve"
                ? "Independent secondary verification confirmed."
                : undefined,
          reason: action === "reject" ? rejectReasonById[assessmentId] || "Insufficient practical evidence" : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Review action blocked.");
      toast.success(json.meta?.message || "Assessment review recorded.");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Review failed.");
    } finally {
      setReviewingId(null);
    }
  };

  // ── 5. Issue, Suspend/Revoke & Verify Credentials ───────────────────────────
  const handleIssueFromAssessment = async (assess: InstitutionalAssessmentView) => {
    setIssuingAssessmentId(assess.id);
    try {
      const res = await fetch("/api/institution/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          institutionId: data?.institution.id,
          cohortId: assess.cohort_id,
          assessmentId: assess.id,
          workerProfileId: assess.worker_profile_id,
          tradeTitle: assess.trade_title,
          nsqfLevel: assess.nsqf_level,
          assessmentReference: assess.assessment_reference,
          learnerConsentObtained: assess.worker_consent_granted,
          expiresInDays: Number(issueExpiryDays) || 365,
          evidenceOrigin: assess.evidence_origin,
          isSimulated: assess.evidence_origin === "simulated_sandbox",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Credential issuance rejected.");
      const issuedId = json.data?.credential?.credential_identifier;
      toast.success(`Issued cryptographic credential ${issuedId || ""}`);
      if (issuedId) setVerifyInputId(issuedId);
      setActiveTab("credentials");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not issue credential.");
    } finally {
      setIssuingAssessmentId(null);
    }
  };

  const handleTransitionCredential = async (
    credId: string,
    action: "suspend" | "revoke" | "reactivate"
  ) => {
    setTransitioningCredId(credId);
    try {
      const res = await fetch("/api/institution/credentials", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credentialId: credId,
          action,
          reason:
            revokeReasonById[credId]?.trim() ||
            (action === "revoke"
              ? "Revoked by authorized institutional verifier"
              : action === "suspend"
                ? "Suspended pending audit review"
                : "Reinstated after audit clearance"),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Status update failed.");
      toast.success(json.data?.message || `Credential ${action}d.`);
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not update credential status.");
    } finally {
      setTransitioningCredId(null);
    }
  };

  const handleLiveVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyInputId.trim()) return;
    setVerifyingLive(true);
    try {
      const res = await fetch("/api/institution/sandbox/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credentialIdentifier: verifyInputId.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Verification query failed.");
      setVerifyResult(json.data?.verification || null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Verification lookup failed.");
    } finally {
      setVerifyingLive(false);
    }
  };

  // ── 6. Verifier Members & Signatories ───────────────────────────────────────
  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberPhone.trim()) {
      toast.error("Enter the verifier's registered mobile number.");
      return;
    }
    setIsAddingMember(true);
    try {
      const res = await fetch("/api/institution/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: memberPhone.trim(),
          fullName: memberName.trim() || undefined,
          designation: memberDesignation.trim() || "Authorized Verifier",
          memberRole: newMemberRole,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Could not add verifier.");
      toast.success(`Added ${ROLE_LABELS[newMemberRole]} to institution.`);
      setMemberPhone("");
      setMemberName("");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to add verifier.");
    } finally {
      setIsAddingMember(false);
    }
  };

  const handleUpdateMember = async (
    memberId: string,
    updates: { memberRole?: "lead_verifier" | "assessor" | "auditor"; status?: "active" | "revoked" }
  ) => {
    setUpdatingMemberId(memberId);
    try {
      const res = await fetch("/api/institution/members", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, ...updates }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Update failed.");
      toast.success(updates.status === "revoked" ? "Verifier access revoked." : "Verifier role updated.");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not update verifier.");
    } finally {
      setUpdatingMemberId(null);
    }
  };

  const handleRegisterSignatory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sigName.trim() || !sigDesignation.trim()) return;
    setIsAddingSig(true);
    try {
      const res = await fetch("/api/institution/signatories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          institutionId: data?.institution.id,
          fullName: sigName.trim(),
          designation: sigDesignation.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || json.error?.message || "Signatory registration failed.");
      toast.success("Authorized signatory registered with SHA-256 fingerprint.");
      setSigName("");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to register signatory.");
    } finally {
      setIsAddingSig(false);
    }
  };

  const handleDeactivateSignatory = async (signatoryId: string) => {
    try {
      const res = await fetch("/api/institution/signatories", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signatoryId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to deactivate signatory.");
      toast.success("Signatory deactivated.");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not deactivate signatory.");
    }
  };

  // ── RENDER: NO INSTITUTION REGISTERED YET ───────────────────────────────────
  if (!data) {
    return (
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-12 pb-24 sm:pb-12 space-y-6">
        {loadError && (
          <ErrorState
            title="Could not load institution profile"
            description={loadError}
            onRetry={refreshDashboard}
          />
        )}
        <section className="rounded-md border border-border bg-card p-6 sm:p-8 shadow-sovereign-sm space-y-6">
          <div className="space-y-2 border-b border-divider pb-5">
            <Badge variant="outline" className="text-xs font-mono">
              INSTITUTIONAL VERIFICATION PORTAL
            </Badge>
            <h1 className="text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight">
              Register your training or certifying institution
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {userFullName ? `Welcome, ${userFullName}. ` : ""}
              Register your ITI, polytechnic, or state skill mission to manage vocational cohorts,
              review skill evidence with multi-party approvals, and issue tamper-evident credentials.
            </p>
          </div>

          <form onSubmit={handleRegisterInstitution} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="inst-setup-name">Official institution name</Label>
              <Input
                id="inst-setup-name"
                required
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                placeholder="e.g. Industrial Training Institute (ITI) Guwahati"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="inst-setup-type">Institution type</Label>
                <select
                  id="inst-setup-type"
                  value={setupType}
                  onChange={(e) => setSetupType(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                >
                  {INSTITUTION_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="inst-setup-email">Official contact email</Label>
                <Input
                  id="inst-setup-email"
                  type="email"
                  required
                  value={setupEmail}
                  onChange={(e) => setSetupEmail(e.target.value)}
                  placeholder="principal@iti-guwahati.gov.in"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="inst-setup-district">District</Label>
                <Input
                  id="inst-setup-district"
                  required
                  value={setupDistrict}
                  onChange={(e) => setSetupDistrict(e.target.value)}
                  placeholder="Kamrup Metropolitan"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="inst-setup-state">State</Label>
                <Input
                  id="inst-setup-state"
                  required
                  value={setupState}
                  onChange={(e) => setSetupState(e.target.value)}
                  placeholder="Assam"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="inst-setup-accred">Accreditation or NCVT code (optional)</Label>
              <Input
                id="inst-setup-accred"
                value={setupAccreditation}
                onChange={(e) => setSetupAccreditation(e.target.value)}
                placeholder="e.g. NCVT-AS-0361"
              />
            </div>

            <div className="rounded-sm border border-border bg-surface-elevated p-4 text-xs text-muted-foreground">
              New institutions start in <strong className="text-foreground">In Review</strong> status.
              Sandbox assessments can be tested immediately; live production badges activate only after
              governance verification.
            </div>

            <Button type="submit" disabled={isRegisteringInst} className="w-full min-h-[44px]">
              {isRegisteringInst ? "Registering..." : "Register Institution & Open Dashboard"}
            </Button>
          </form>
        </section>
      </main>
    );
  }

  // ── DERIVED STATE & PERMISSIONS ─────────────────────────────────────────────
  const { institution, memberRole, cohorts, members, signatories, assessments, credentials, auditHistory, analytics } = data;
  const canUpdateInst = canRoleDo(memberRole, "inst:update");
  const canManageMembers = canRoleDo(memberRole, "members:manage");
  const canManageSignatories = canRoleDo(memberRole, "signatories:manage");
  const canWriteCohorts = canRoleDo(memberRole, "cohorts:write");
  const canWriteAssessments = canRoleDo(memberRole, "assessments:write");
  const canPrimaryReview = canRoleDo(memberRole, "assessments:primary_review");
  const canSecondaryApprove = canRoleDo(memberRole, "assessments:secondary_approve");
  const canSubmitEvidence = canRoleDo(memberRole, "evidence:submit");
  const canIssueCreds = canRoleDo(memberRole, "credentials:issue");
  const canTransitionCreds = canRoleDo(memberRole, "credentials:transition");

  const selectedCohort: CohortWithMetrics | null =
    cohorts.find((c) => c.id === selectedCohortId) || cohorts[0] || null;
  const approvedAssessmentsReady = assessments.filter((a) => a.status === "approved");

  const tabs: Array<{ id: InstitutionTab; label: string; icon: React.ReactNode }> = [
    { id: "overview", label: "Overview", icon: <GraduationCap className="w-4 h-4" aria-hidden="true" /> },
    { id: "cohorts", label: `Cohorts (${cohorts.length})`, icon: <Users className="w-4 h-4" aria-hidden="true" /> },
    { id: "assessments", label: `Assessments (${assessments.length})`, icon: <ClipboardCheck className="w-4 h-4" aria-hidden="true" /> },
    { id: "credentials", label: `Credentials (${credentials.length})`, icon: <Award className="w-4 h-4" aria-hidden="true" /> },
    { id: "verifiers", label: "Verifiers & Org", icon: <UserCog className="w-4 h-4" aria-hidden="true" /> },
    { id: "audit", label: `Audit Log (${auditHistory.length})`, icon: <History className="w-4 h-4" aria-hidden="true" /> },
  ];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 sm:pb-10 space-y-6">
      {/* Institution Header */}
      <header className="rounded-md border border-border bg-card p-5 sm:p-6 shadow-sovereign-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-xs font-mono">
                {ROLE_LABELS[memberRole].toUpperCase()}
              </Badge>
              <Badge
                variant={institution.verification_status === "verified" ? "verified" : "sand"}
                className="text-xs font-mono uppercase"
              >
                {institution.verification_status === "verified"
                  ? "VERIFIED ISSUER"
                  : `VERIFICATION: ${institution.verification_status.replace("_", " ")}`}
              </Badge>
              <Badge variant="outline" className="text-xs font-mono">
                DPDP CONSENT ENFORCED
              </Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight break-words">
              {institution.name}
            </h1>
            <p className="text-sm text-muted-foreground">
              {institution.district}, {institution.state}
              {institution.accreditation_code ? ` · Code ${institution.accreditation_code}` : ""}
              {institution.contact_email ? ` · ${institution.contact_email}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refreshDashboard}
              disabled={isRefreshing}
              className="min-h-[44px]"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} aria-hidden="true" />
              Refresh
            </Button>
            {canWriteAssessments && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setActiveTab("assessments");
                  setShowNewAssessmentForm(true);
                }}
                className="min-h-[44px]"
              >
                <Plus className="w-4 h-4 mr-2" aria-hidden="true" />
                New Skill Assessment
              </Button>
            )}
          </div>
        </div>

        {/* Truthful Governance Notice when Institution is in_review */}
        {institution.verification_status !== "verified" && (
          <div
            role="status"
            className="rounded-sm border border-border bg-surface-elevated p-3.5 flex items-start gap-2.5 text-xs text-muted-foreground"
          >
            <AlertTriangle className="w-4 h-4 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              <strong className="text-foreground">Sandbox / Pre-Verification Mode:</strong> Your
              institution verification status is{" "}
              <strong className="text-foreground">{institution.verification_status.replace("_", " ")}</strong>.
              Simulated sandbox credentials can be evaluated cleanly, while live production badges
              require verified institutional status.
            </p>
          </div>
        )}
      </header>

      {loadError && (
        <ErrorState
          title="Could not sync institutional records"
          description={loadError}
          onRetry={refreshDashboard}
        />
      )}

      {/* Accessible Navigation Tab Rail */}
      <nav aria-label="Institution dashboard sections" className="overflow-x-auto pb-1">
        <div
          role="tablist"
          className="inline-flex min-w-full sm:min-w-0 items-center gap-1 rounded-md border border-border bg-surface-subtle p-1"
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 whitespace-nowrap rounded-sm px-3.5 min-h-[44px] text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  selected
                    ? "bg-card text-brand-ink shadow-sovereign-sm border border-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ===================================================================== */}
      {/* TAB 1: OVERVIEW & INSTITUTION-SCOPED ANALYTICS                        */}
      {/* ===================================================================== */}
      {activeTab === "overview" && (
        <section className="space-y-6" aria-label="Institution scoped analytics">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-md border border-border bg-card p-5 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Enrolled Trainees
              </p>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                {analytics.totalEnrolledTrainees}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {analytics.consentRatePercent}% granted disclosure consent across{" "}
                {analytics.activeCohortsCount} active{" "}
                {analytics.activeCohortsCount === 1 ? "cohort" : "cohorts"}
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-5 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Dual-Approval Queue
              </p>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                {analytics.assessments.primaryApprovedAwaitingDual}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {analytics.assessments.approvedReadyToIssue} approved ready to issue ·{" "}
                {analytics.assessments.rejected} rejected
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-5 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Active Credentials
              </p>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                {analytics.credentials.active}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {analytics.credentials.suspended} suspended · {analytics.credentials.revoked} revoked ·{" "}
                {analytics.credentials.expired} expired
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-5 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Authorized Verifiers
              </p>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                {analytics.verifiers.activeMembersCount}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {analytics.verifiers.activeSignatoriesCount} active cryptographic{" "}
                {analytics.verifiers.activeSignatoriesCount === 1 ? "signatory" : "signatories"}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Evidence Separation Summary */}
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
              <h2 className="text-lg font-bold text-brand-ink">Real vs Simulated Evidence Separation</h2>
              <p className="text-xs text-muted-foreground leading-relaxed">
                KAAMSETU cryptographically separates sandbox/simulated practice artifacts from real
                institutional evidence. Simulated evidence can never issue a verified live badge.
              </p>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-sm border border-border bg-surface-elevated p-3.5">
                  <span className="text-xs text-muted-foreground block">Real Evidence / Badges</span>
                  <strong className="text-xl font-bold text-brand-ink tabular-nums">
                    {analytics.evidenceCount.real} / {analytics.credentials.realCount}
                  </strong>
                </div>
                <div className="rounded-sm border border-border bg-surface-elevated p-3.5">
                  <span className="text-xs text-muted-foreground block">Simulated Sandbox / Test</span>
                  <strong className="text-xl font-bold text-foreground tabular-nums">
                    {analytics.evidenceCount.simulated} / {analytics.credentials.simulatedCount}
                  </strong>
                </div>
              </div>
            </div>

            {/* Governance Charter & Quick Actions */}
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
              <h2 className="text-lg font-bold text-brand-ink">Credential Trust Charter</h2>
              <ul className="space-y-2 text-xs text-muted-foreground">
                <li className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-status-success shrink-0 mt-0.5" aria-hidden="true" />
                  <span>All actor identities are derived from authenticated server sessions, never client claims.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Lock className="w-4 h-4 text-brand-ink shrink-0 mt-0.5" aria-hidden="true" />
                  <span>NSQF Level 5+ and sensitive attestations require two distinct verifiers (separation of duties).</span>
                </li>
                <li className="flex items-start gap-2">
                  <FileCheck2 className="w-4 h-4 text-brand-ink shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Workers retain full consent and public disclosure control over every issued credential.</span>
                </li>
              </ul>
              <div className="flex flex-wrap gap-2 pt-1">
                {canWriteCohorts && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setActiveTab("cohorts");
                      setShowNewCohortForm(true);
                    }}
                    className="min-h-[44px]"
                  >
                    Create Cohort
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setActiveTab("credentials")}
                  className="min-h-[44px]"
                >
                  Open Credential Verifier
                </Button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: COHORTS & CONSENT-GUARDED TRAINEES                             */}
      {/* ===================================================================== */}
      {activeTab === "cohorts" && (
        <section className="space-y-6" aria-label="Vocational cohorts and participants">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-brand-ink">Training Cohorts ({cohorts.length})</h2>
              <p className="text-xs text-muted-foreground">
                Participants without explicit disclosure consent are automatically redacted from rosters and exports.
              </p>
            </div>
            {canWriteCohorts && (
              <Button
                type="button"
                onClick={() => setShowNewCohortForm((prev) => !prev)}
                className="min-h-[44px]"
              >
                <Plus className="w-4 h-4 mr-2" aria-hidden="true" />
                {showNewCohortForm ? "Hide Form" : "Create Cohort"}
              </Button>
            )}
          </div>

          {showNewCohortForm && canWriteCohorts && (
            <form
              onSubmit={handleCreateCohort}
              className="rounded-md border border-border bg-card p-5 space-y-4"
            >
              <h3 className="text-base font-bold text-brand-ink">New Vocational Training Cohort</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="cohort-name">Cohort / Batch name</Label>
                  <Input
                    id="cohort-name"
                    required
                    value={cohortName}
                    onChange={(e) => setCohortName(e.target.value)}
                    placeholder="e.g. Solar Rooftop Batch 2026-A"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cohort-trade">Primary trade</Label>
                  <Input
                    id="cohort-trade"
                    required
                    value={cohortTrade}
                    onChange={(e) => setCohortTrade(e.target.value)}
                    placeholder="Electrical & Solar"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cohort-cap">Target capacity</Label>
                  <Input
                    id="cohort-cap"
                    type="number"
                    min="1"
                    max="500"
                    value={cohortCapacity}
                    onChange={(e) => setCohortCapacity(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cohort-start">Start date</Label>
                  <Input
                    id="cohort-start"
                    type="date"
                    required
                    value={cohortStart}
                    onChange={(e) => setCohortStart(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowNewCohortForm(false)} className="min-h-[44px]">
                  Cancel
                </Button>
                <Button type="submit" disabled={isCreatingCohort} className="min-h-[44px]">
                  {isCreatingCohort ? "Saving..." : "Save Cohort"}
                </Button>
              </div>
            </form>
          )}

          {cohorts.length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" aria-hidden="true" />}
              title="No vocational cohorts created yet"
              description="Create your first training batch to enroll trainees with DPDP consent and track assessments."
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="space-y-3">
                {cohorts.map((cohort) => {
                  const selected = selectedCohort?.id === cohort.id;
                  return (
                    <button
                      key={cohort.id}
                      type="button"
                      onClick={() => setSelectedCohortId(cohort.id)}
                      className={`w-full text-left rounded-md border p-4 space-y-2 transition-colors ${
                        selected
                          ? "border-primary bg-surface-subtle"
                          : "border-border bg-card hover:bg-surface-elevated"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-sm text-brand-ink">{cohort.name}</p>
                          <p className="text-xs text-muted-foreground">{cohort.trade}</p>
                        </div>
                        <Badge variant="outline" className="text-[11px] uppercase">
                          {cohort.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {cohort.enrolledCount}/{cohort.target_capacity} enrolled · {cohort.consentedCount} consented ·{" "}
                        {cohort.credentialsIssuedCount} certified
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-2 rounded-md border border-border bg-card p-5 space-y-5">
                {selectedCohort && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-divider pb-3">
                      <div>
                        <h3 className="text-lg font-bold text-brand-ink">{selectedCohort.name}</h3>
                        <p className="text-xs text-muted-foreground">
                          {selectedCohort.trade} · Starts {selectedCohort.start_date}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" asChild className="min-h-[44px]">
                          <a href={`/api/institution/cohorts/${selectedCohort.id}/export?format=csv`}>
                            <Download className="w-4 h-4 mr-1.5" aria-hidden="true" />
                            Export CSV
                          </a>
                        </Button>
                        <Button variant="outline" size="sm" asChild className="min-h-[44px]">
                          <a href={`/api/institution/cohorts/${selectedCohort.id}/export?format=json`}>
                            Export JSON
                          </a>
                        </Button>
                      </div>
                    </div>

                    {canWriteCohorts && (
                      <form
                        onSubmit={handleEnrollParticipant}
                        className="rounded-sm border border-border bg-surface-elevated p-4 space-y-3"
                      >
                        <p className="text-xs font-semibold text-foreground">
                          Enroll Worker into {selectedCohort.name}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                          <div className="sm:col-span-2 space-y-1">
                            <Label htmlFor="enroll-worker-select" className="text-xs">
                              Select published worker
                            </Label>
                            <select
                              id="enroll-worker-select"
                              value={enrollWorkerId}
                              onChange={(e) => setEnrollWorkerId(e.target.value)}
                              className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                            >
                              <option value="">Choose worker...</option>
                              {discoveredWorkers.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.fullName} ({w.occupation} · {w.city})
                                </option>
                              ))}
                            </select>
                          </div>
                          <Button type="submit" disabled={isEnrolling || !enrollWorkerId} className="min-h-[44px]">
                            {isEnrolling ? "Enrolling..." : "Enroll Trainee"}
                          </Button>
                        </div>
                        <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enrollConsent}
                            onChange={(e) => setEnrollConsent(e.target.checked)}
                            className="h-4 w-4 accent-primary"
                          />
                          <span>Worker granted institutional consent for cohort tracking and credential records</span>
                        </label>
                      </form>
                    )}

                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Cohort Participants ({participants.length})
                      </h4>
                      {loadingParticipants ? (
                        <p className="text-xs text-muted-foreground py-3">Loading participants...</p>
                      ) : participants.length === 0 ? (
                        <p className="text-xs text-muted-foreground py-3">
                          No trainees enrolled in this cohort yet.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {participants.map((p) => (
                            <div
                              key={p.id}
                              className="rounded-sm border border-border bg-surface-elevated p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-sm text-foreground">
                                    {p.worker.fullName}
                                  </span>
                                  <Badge
                                    variant={p.consent_for_institution ? "verified" : "sand"}
                                    className="text-[11px]"
                                  >
                                    {p.consent_for_institution ? "Consented" : "Redacted (No Consent)"}
                                  </Badge>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {p.worker.trade} · {p.worker.city} · {p.worker.phoneMasked}
                                </p>
                              </div>
                              <Badge variant="outline" className="text-xs capitalize self-start sm:self-center">
                                {p.lifecycle_stage.replace("_", " ")}
                              </Badge>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: SKILL ASSESSMENTS, RESTRICTED EVIDENCE & MULTI-PARTY APPROVALS */}
      {/* ===================================================================== */}
      {activeTab === "assessments" && (
        <section className="space-y-6" aria-label="Skill assessments and evidence review">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-brand-ink">
                Skill Assessments &amp; Evidence Vault ({assessments.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                NSQF Level 5+ and sensitive attestations enforce two-person approval (primary assessor and secondary approver must be distinct authenticated users).
              </p>
            </div>
            {canWriteAssessments && (
              <Button
                type="button"
                onClick={() => setShowNewAssessmentForm((prev) => !prev)}
                className="min-h-[44px]"
              >
                <Plus className="w-4 h-4 mr-2" aria-hidden="true" />
                {showNewAssessmentForm ? "Hide Form" : "Create Assessment"}
              </Button>
            )}
          </div>

          {showNewAssessmentForm && canWriteAssessments && (
            <form
              onSubmit={handleCreateAssessment}
              className="rounded-md border border-border bg-card p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-brand-ink">New Worker Skill Assessment</h3>
                <div className="flex gap-2">
                  <Input
                    aria-label="Filter workers for assessment"
                    value={workerQuery}
                    onChange={(e) => setWorkerQuery(e.target.value)}
                    placeholder="Search worker..."
                    className="w-44"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => searchWorkers(workerQuery)}
                    disabled={isSearchingWorkers}
                    className="min-h-[44px]"
                  >
                    <Search className="w-4 h-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="assess-worker">Worker subject</Label>
                  <select
                    id="assess-worker"
                    required
                    value={assessWorkerId}
                    onChange={(e) => setAssessWorkerId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                  >
                    <option value="">Select worker...</option>
                    {discoveredWorkers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.fullName} ({w.occupation})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="assess-cohort">Training cohort (optional)</Label>
                  <select
                    id="assess-cohort"
                    value={assessCohortId}
                    onChange={(e) => setAssessCohortId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                  >
                    <option value="">Independent RPL assessment</option>
                    {cohorts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="assess-trade">Assessed trade title</Label>
                  <Input
                    id="assess-trade"
                    required
                    value={assessTrade}
                    onChange={(e) => setAssessTrade(e.target.value)}
                    placeholder="Master Solar Electrician"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="assess-nsqf">NSQF Level (5+ requires dual approval)</Label>
                  <select
                    id="assess-nsqf"
                    value={assessNsqf}
                    onChange={(e) => setAssessNsqf(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((lvl) => (
                      <option key={lvl} value={String(lvl)}>
                        NSQF Level {lvl}{lvl >= 5 ? " (Dual Approval)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="assess-ref">Assessment reference code</Label>
                  <Input
                    id="assess-ref"
                    required
                    value={assessRef}
                    onChange={(e) => setAssessRef(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="assess-origin">Evidence classification</Label>
                  <select
                    id="assess-origin"
                    value={assessOrigin}
                    onChange={(e) => setAssessOrigin(e.target.value as EvidenceOrigin)}
                    className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                  >
                    <option value="simulated_sandbox">Simulated / Sandbox Evidence</option>
                    <option value="real">Real Institutional Evidence</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div className="space-y-1">
                  <Label htmlFor="assess-score">Practical score (0–100)</Label>
                  <Input
                    id="assess-score"
                    type="number"
                    min="0"
                    max="100"
                    value={assessScore}
                    onChange={(e) => setAssessScore(e.target.value)}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-foreground pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={assessConsent}
                    onChange={(e) => setAssessConsent(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span>Worker explicitly consented to assessment &amp; evidence review</span>
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowNewAssessmentForm(false)} className="min-h-[44px]">
                  Cancel
                </Button>
                <Button type="submit" disabled={isCreatingAssessment} className="min-h-[44px]">
                  {isCreatingAssessment ? "Creating..." : "Create Assessment"}
                </Button>
              </div>
            </form>
          )}

          {assessments.length === 0 ? (
            <EmptyState
              icon={<ClipboardCheck className="w-6 h-6" aria-hidden="true" />}
              title="No skill assessments recorded yet"
              description="Start a worker skill assessment, attach restricted evidence artifacts, and complete single or dual-party verification."
            />
          ) : (
            <div className="space-y-4">
              {assessments.map((a) => {
                const isSameAsPrimary = Boolean(
                  currentUserId && a.primary_reviewer_id && a.primary_reviewer_id === currentUserId
                );
                const isLocked = a.status === "credential_issued" || a.status === "rejected";
                return (
                  <article
                    key={a.id}
                    className="rounded-md border border-border bg-card p-5 space-y-4"
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-divider pb-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-brand-ink">
                            {a.trade_title} · NSQF {a.nsqf_level}
                          </h3>
                          <Badge
                            variant={
                              a.status === "approved" || a.status === "credential_issued"
                                ? "verified"
                                : a.status === "rejected"
                                  ? "destructive"
                                  : "sand"
                            }
                            className="text-xs capitalize"
                          >
                            {a.status.replace("_", " ")}
                          </Badge>
                          {a.requires_dual_approval && (
                            <Badge variant="outline" className="text-xs font-mono">
                              DUAL APPROVAL REQUIRED
                            </Badge>
                          )}
                          <Badge
                            variant={a.evidence_origin === "simulated_sandbox" ? "sand" : "verified"}
                            className="text-xs font-mono"
                          >
                            {a.evidence_origin === "simulated_sandbox" ? "SIMULATED SANDBOX" : "REAL EVIDENCE"}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Worker: <strong className="text-foreground">{a.workerName}</strong> · Ref{" "}
                          <span className="font-mono">{a.assessment_reference}</span>
                          {a.score !== null ? ` · Score ${a.score}/100` : ""}
                          {a.cohortName ? ` · ${a.cohortName}` : ""}
                        </p>
                        {a.primary_reviewer_id && (
                          <p className="text-xs text-muted-foreground">
                            Primary review: <strong className="text-foreground">{a.primaryReviewerName || a.primary_reviewer_id}</strong>
                            {a.secondary_approver_id ? (
                              <>
                                {" · "}Secondary approval:{" "}
                                <strong className="text-foreground">
                                  {a.secondaryApproverName || a.secondary_approver_id}
                                </strong>
                              </>
                            ) : null}
                          </p>
                        )}
                        {a.rejection_reason && (
                          <p className="text-xs text-destructive">Rejected: {a.rejection_reason}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2 shrink-0">
                        {canSubmitEvidence && !isLocked && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setEvidenceTargetId(evidenceTargetId === a.id ? null : a.id)
                            }
                            className="min-h-[44px]"
                          >
                            Attach Evidence
                          </Button>
                        )}
                        {canPrimaryReview && (a.status === "draft" || a.status === "submitted") && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={reviewingId === a.id}
                            onClick={() => handleReviewAssessment(a.id, "primary_approve")}
                            className="min-h-[44px]"
                          >
                            Primary Approve
                          </Button>
                        )}
                        {canSecondaryApprove && a.status === "primary_approved" && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={reviewingId === a.id}
                            onClick={() => handleReviewAssessment(a.id, "secondary_approve")}
                            className="min-h-[44px]"
                            title={
                              isSameAsPrimary
                                ? "Blocked: Secondary approver must be distinct from primary reviewer"
                                : "Grant secondary multi-party approval"
                            }
                          >
                            Secondary Dual-Approve
                          </Button>
                        )}
                        {canIssueCreds && a.status === "approved" && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={issuingAssessmentId === a.id}
                            onClick={() => handleIssueFromAssessment(a)}
                            className="min-h-[44px]"
                          >
                            {issuingAssessmentId === a.id ? "Signing..." : "Issue Signed Credential"}
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Restricted Evidence Artifacts */}
                    <div className="space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Restricted Evidence Vault ({a.evidenceItems.length})
                      </p>
                      {a.evidenceItems.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          No evidence artifacts attached yet. At least one evidence item is required before approval.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {a.evidenceItems.map((ev) => (
                            <div
                              key={ev.id}
                              className="rounded-sm border border-border bg-surface-elevated p-3 space-y-1 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-foreground">{ev.title}</span>
                                <Badge variant="outline" className="text-[10px] uppercase">
                                  {ev.evidence_type.replace("_", " ")}
                                </Badge>
                              </div>
                              <p className="text-muted-foreground">{ev.artifact_summary}</p>
                              <p
                                className="font-mono text-[11px] text-muted-foreground"
                                title={ev.artifact_sha256 || undefined}
                              >
                                SHA-256: {ev.artifact_sha256 ? `${ev.artifact_sha256.slice(0, 16)}…` : "n/a"} ·{" "}
                                {ev.evidence_origin === "simulated_sandbox"
                                  ? "Simulated Sandbox"
                                  : "Real Evidence"}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Inline Evidence Attachment Form */}
                    {evidenceTargetId === a.id && canSubmitEvidence && !isLocked && (
                      <form
                        onSubmit={(e) => handleSubmitEvidence(e, a.id)}
                        className="rounded-sm border border-border bg-surface-subtle p-4 space-y-3"
                      >
                        <p className="text-xs font-semibold text-brand-ink">
                          Submit Restricted Evidence Artifact
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <select
                            aria-label="Evidence type"
                            value={evidenceType}
                            onChange={(e) => setEvidenceType(e.target.value as EvidenceType)}
                            className="min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                          >
                            {EVIDENCE_TYPE_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <Input
                            aria-label="Evidence artifact title"
                            required
                            value={evidenceTitle}
                            onChange={(e) => setEvidenceTitle(e.target.value)}
                            placeholder="e.g. Inverter Isolation Lab Sheet"
                          />
                          <select
                            aria-label="Evidence origin"
                            value={evidenceOrigin}
                            onChange={(e) => setEvidenceOrigin(e.target.value as EvidenceOrigin)}
                            className="min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                          >
                            <option value="simulated_sandbox">Simulated / Sandbox</option>
                            <option value="real">Real Evidence</option>
                          </select>
                        </div>
                        <Input
                          aria-label="Evidence factual summary"
                          required
                          value={evidenceSummary}
                          onChange={(e) => setEvidenceSummary(e.target.value)}
                          placeholder="Summarize observed practical demonstration, safety checks, and measured rubric score..."
                        />
                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="outline" size="sm" onClick={() => setEvidenceTargetId(null)} className="min-h-[44px]">
                            Cancel
                          </Button>
                          <Button type="submit" size="sm" disabled={isSubmittingEvidence} className="min-h-[44px]">
                            {isSubmittingEvidence ? "Saving..." : "Store Evidence"}
                          </Button>
                        </div>
                      </form>
                    )}

                    {/* Reject Control */}
                    {canPrimaryReview && !isLocked && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <Input
                          aria-label={`Rejection reason for ${a.assessment_reference}`}
                          value={rejectReasonById[a.id] || ""}
                          onChange={(e) =>
                            setRejectReasonById((prev) => ({ ...prev, [a.id]: e.target.value }))
                          }
                          placeholder="Optional rejection reason (min 5 chars)..."
                          className="flex-1"
                        />
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={reviewingId === a.id}
                          onClick={() => handleReviewAssessment(a.id, "reject")}
                          className="min-h-[44px] shrink-0"
                        >
                          Reject Assessment
                        </Button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: ISSUED CREDENTIALS & LIVE CRYPTOGRAPHIC VERIFIER               */}
      {/* ===================================================================== */}
      {activeTab === "credentials" && (
        <section className="space-y-6" aria-label="Issued credentials and cryptographic verifier">
          {/* Ready-to-issue Approved Assessments Banner */}
          {canIssueCreds && approvedAssessmentsReady.length > 0 && (
            <div className="rounded-md border border-border bg-surface-elevated p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-brand-ink">
                  Approved Assessments Ready for Credential Issuance ({approvedAssessmentsReady.length})
                </h2>
                <div className="flex items-center gap-2 text-xs">
                  <Label htmlFor="cred-expiry-days">Validity (days)</Label>
                  <Input
                    id="cred-expiry-days"
                    type="number"
                    min="1"
                    max="1825"
                    value={issueExpiryDays}
                    onChange={(e) => setIssueExpiryDays(e.target.value)}
                    className="w-24"
                  />
                </div>
              </div>
              <div className="space-y-2">
                {approvedAssessmentsReady.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-sm border border-border bg-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold text-sm text-foreground">
                        {a.workerName} · {a.trade_title} (NSQF {a.nsqf_level})
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Ref {a.assessment_reference} · {a.evidence_origin === "simulated_sandbox" ? "Simulated Sandbox" : "Real Evidence"}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={issuingAssessmentId === a.id}
                      onClick={() => handleIssueFromAssessment(a)}
                      className="min-h-[44px]"
                    >
                      {issuingAssessmentId === a.id ? "Issuing..." : "Issue Signed Credential"}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Built-in Live Cryptographic Verifier */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-brand-ink">Cryptographic Credential Verifier</h2>
              <p className="text-xs text-muted-foreground">
                Verify any institutional credential ID (<code className="font-mono text-foreground">KST-INST-...</code>) for signature integrity, revocation, expiration, worker disclosure consent, and real vs simulated provenance.
              </p>
            </div>
            <form onSubmit={handleLiveVerify} className="flex flex-col sm:flex-row gap-3">
              <Input
                aria-label="Institutional credential identifier"
                value={verifyInputId}
                onChange={(e) => setVerifyInputId(e.target.value)}
                placeholder="Enter KST-INST-5-..."
                className="flex-1 font-mono"
              />
              <Button type="submit" disabled={verifyingLive || !verifyInputId.trim()} className="min-h-[44px]">
                <Search className="w-4 h-4 mr-2" aria-hidden="true" />
                {verifyingLive ? "Verifying..." : "Verify Cryptographic Signature"}
              </Button>
            </form>

            {verifyResult && (
              <div
                role="status"
                className={`rounded-sm border p-4 space-y-2 text-sm ${
                  verifyResult.isValid
                    ? "border-status-success/40 bg-surface-elevated"
                    : "border-destructive/40 bg-destructive/10"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={verifyResult.isValid ? "verified" : "destructive"} className="text-xs uppercase">
                    {verifyResult.status}
                  </Badge>
                  <Badge variant={verifyResult.isSimulated ? "sand" : "verified"} className="text-xs font-mono">
                    {verifyResult.isSimulated ? "SIMULATED SANDBOX EVIDENCE" : "REAL INSTITUTIONAL CREDENTIAL"}
                  </Badge>
                  <span className="font-mono text-xs text-muted-foreground">
                    Signature: {verifyResult.signatureVerified ? "VERIFIED" : "FAILED"}
                  </span>
                </div>
                {verifyResult.tradeTitle && (
                  <p className="font-semibold text-foreground">
                    {verifyResult.workerName ? `${verifyResult.workerName} · ` : ""}
                    {verifyResult.tradeTitle} (NSQF {verifyResult.nsqfLevel})
                  </p>
                )}
                <p className="text-xs text-muted-foreground">{verifyResult.reason}</p>
              </div>
            )}
          </div>

          {/* Issued Credentials Ledger */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <h2 className="text-lg font-bold text-brand-ink">
              Issued Credentials Registry ({credentials.length})
            </h2>
            {credentials.length === 0 ? (
              <EmptyState
                icon={<Award className="w-6 h-6" aria-hidden="true" />}
                title="No institutional credentials issued yet"
                description="Approve a worker skill assessment first, then issue a cryptographically signed credential with expiration and audit trail."
              />
            ) : (
              <div className="space-y-3">
                {credentials.map((cred: InstitutionalCredentialView) => {
                  const isTerminal = cred.status === "revoked" || cred.status === "expired";
                  return (
                    <div
                      key={cred.id}
                      className="rounded-sm border border-border bg-surface-elevated p-4 space-y-3"
                    >
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-brand-ink">
                              {cred.credential_identifier}
                            </span>
                            <Badge
                              variant={
                                cred.status === "revoked" || cred.status === "expired"
                                  ? "destructive"
                                  : cred.status === "suspended"
                                    ? "sand"
                                    : "verified"
                              }
                              className="text-xs uppercase"
                            >
                              {cred.status}
                            </Badge>
                            <Badge
                              variant={cred.is_simulated ? "sand" : "verified"}
                              className="text-[11px] font-mono"
                            >
                              {cred.is_simulated ? "SIMULATED SANDBOX" : "REAL VERIFIED"}
                            </Badge>
                            <Badge variant="outline" className="text-[11px]">
                              {cred.worker_disclosure_enabled ? "Public Disclosure On" : "Worker Hidden"}
                            </Badge>
                          </div>
                          <p className="font-semibold text-sm text-foreground">
                            {cred.workerName} · {cred.trade_title} (NSQF Level {cred.nsqf_level})
                          </p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            Issuer: {cred.authorized_issuer_name} ({cred.authorized_issuer_role}) · Issued{" "}
                            {new Date(cred.issued_at).toLocaleDateString("en-IN")}
                            {cred.expires_at
                              ? ` · Expires ${new Date(cred.expires_at).toLocaleDateString("en-IN")}`
                              : ""}
                          </p>
                          {cred.revocation_reason && (
                            <p className="text-xs text-destructive">Reason: {cred.revocation_reason}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setVerifyInputId(cred.credential_identifier)}
                            className="min-h-[44px] text-xs"
                          >
                            Verify ID
                          </Button>
                          <Button variant="outline" size="sm" asChild className="min-h-[44px] text-xs">
                            <Link href={`/verify/${encodeURIComponent(cred.credential_identifier)}`}>
                              Public Page
                              <ExternalLink className="w-3.5 h-3.5 ml-1" aria-hidden="true" />
                            </Link>
                          </Button>
                        </div>
                      </div>

                      {canTransitionCreds && !isTerminal && (
                        <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-divider">
                          <Input
                            aria-label={`Suspension or revocation reason for ${cred.credential_identifier}`}
                            value={revokeReasonById[cred.id] || ""}
                            onChange={(e) =>
                              setRevokeReasonById((prev) => ({ ...prev, [cred.id]: e.target.value }))
                            }
                            placeholder="Reason for suspension or permanent revocation..."
                            className="flex-1"
                          />
                          {cred.status === "suspended" ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={transitioningCredId === cred.id}
                              onClick={() => handleTransitionCredential(cred.id, "reactivate")}
                              className="min-h-[44px]"
                            >
                              Reactivate
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={transitioningCredId === cred.id}
                              onClick={() => handleTransitionCredential(cred.id, "suspend")}
                              className="min-h-[44px]"
                            >
                              Suspend
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={transitioningCredId === cred.id}
                            onClick={() => handleTransitionCredential(cred.id, "revoke")}
                            className="min-h-[44px]"
                          >
                            Revoke Permanently
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: AUTHORIZED VERIFIERS, SIGNATORIES & INSTITUTION PROFILE        */}
      {/* ===================================================================== */}
      {activeTab === "verifiers" && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6" aria-label="Authorized verifiers and institution settings">
          {/* Institution Profile Settings */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-brand-ink">Institution Profile</h2>
              {!canUpdateInst && <Badge variant="outline">Owner Only</Badge>}
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <div className="space-y-1">
                <Label htmlFor="edit-inst-name">Institution name</Label>
                <Input
                  id="edit-inst-name"
                  required
                  disabled={!canUpdateInst}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="edit-inst-type">Institution type</Label>
                  <select
                    id="edit-inst-type"
                    disabled={!canUpdateInst}
                    value={editType}
                    onChange={(e) => setEditType(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                  >
                    {INSTITUTION_TYPE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-inst-accred">Accreditation code</Label>
                  <Input
                    id="edit-inst-accred"
                    disabled={!canUpdateInst}
                    value={editAccreditation}
                    onChange={(e) => setEditAccreditation(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="edit-inst-district">District</Label>
                  <Input
                    id="edit-inst-district"
                    required
                    disabled={!canUpdateInst}
                    value={editDistrict}
                    onChange={(e) => setEditDistrict(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-inst-state">State</Label>
                  <Input
                    id="edit-inst-state"
                    required
                    disabled={!canUpdateInst}
                    value={editState}
                    onChange={(e) => setEditState(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-inst-email">Official email</Label>
                <Input
                  id="edit-inst-email"
                  type="email"
                  required
                  disabled={!canUpdateInst}
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                />
              </div>
              {canUpdateInst && (
                <Button type="submit" disabled={isSavingProfile} className="min-h-[44px]">
                  {isSavingProfile ? "Saving..." : "Save Institution Profile"}
                </Button>
              )}
            </form>

            {/* Authorized Signatories */}
            <div className="border-t border-divider pt-5 space-y-3">
              <h3 className="text-base font-bold text-brand-ink">
                Cryptographic Authorized Signatories ({signatories.length})
              </h3>
              {canManageSignatories && (
                <form onSubmit={handleRegisterSignatory} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Input
                    aria-label="Signatory full name"
                    required
                    value={sigName}
                    onChange={(e) => setSigName(e.target.value)}
                    placeholder="Full name"
                  />
                  <Input
                    aria-label="Signatory designation"
                    required
                    value={sigDesignation}
                    onChange={(e) => setSigDesignation(e.target.value)}
                    placeholder="Designation"
                  />
                  <Button type="submit" size="sm" disabled={isAddingSig} className="min-h-[44px]">
                    {isAddingSig ? "Adding..." : "Register Signatory"}
                  </Button>
                </form>
              )}
              <div className="space-y-2">
                {signatories.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-sm border border-border bg-surface-elevated p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">
                        {s.full_name} · {s.designation}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground truncate">
                        {s.signatory_key_fingerprint}
                      </p>
                    </div>
                    {s.is_active ? (
                      canManageSignatories ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleDeactivateSignatory(s.id)}
                          className="min-h-[36px] text-xs shrink-0"
                        >
                          Deactivate
                        </Button>
                      ) : (
                        <Badge variant="verified">Active</Badge>
                      )
                    ) : (
                      <Badge variant="outline">Inactive</Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Role-Based Verifier Members */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <h2 className="text-lg font-bold text-brand-ink">
              Authorized Verifier Roles ({members.filter((m) => m.status === "active").length} Active)
            </h2>
            <div className="rounded-sm border border-border bg-surface-elevated p-3 space-y-1.5 text-xs">
              {(["owner", "lead_verifier", "assessor", "auditor"] as InstitutionMemberRole[]).map((r) => (
                <p key={r} className="text-muted-foreground">
                  <strong className="text-foreground">{ROLE_LABELS[r]}:</strong> {ROLE_DESCRIPTIONS[r]}
                </p>
              ))}
            </div>

            {canManageMembers && (
              <form
                onSubmit={handleAddMember}
                className="rounded-sm border border-border bg-surface-subtle p-3.5 space-y-3"
              >
                <p className="text-xs font-semibold text-foreground">Add Registered Verifier Member</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Input
                    aria-label="Verifier mobile number"
                    required
                    value={memberPhone}
                    onChange={(e) => setMemberPhone(e.target.value)}
                    placeholder="+91 9864000000"
                  />
                  <Input
                    aria-label="Verifier full name"
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                    placeholder="Full name (optional)"
                  />
                  <Input
                    aria-label="Verifier designation"
                    value={memberDesignation}
                    onChange={(e) => setMemberDesignation(e.target.value)}
                    placeholder="Designation"
                  />
                  <select
                    aria-label="Verifier role"
                    value={newMemberRole}
                    onChange={(e) =>
                      setNewMemberRole(e.target.value as "lead_verifier" | "assessor" | "auditor")
                    }
                    className="min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                  >
                    <option value="lead_verifier">Lead Verifier</option>
                    <option value="assessor">Skill Assessor</option>
                    <option value="auditor">Read-Only Auditor</option>
                  </select>
                </div>
                <Button type="submit" size="sm" disabled={isAddingMember} className="min-h-[44px]">
                  {isAddingMember ? "Adding..." : "Authorize Verifier"}
                </Button>
              </form>
            )}

            <div className="space-y-2">
              {members.map((m) => {
                const isOwnerRow = m.member_role === "owner";
                return (
                  <div
                    key={m.id}
                    className="rounded-sm border border-border bg-surface-elevated p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-foreground">{m.fullName}</span>
                        <Badge variant={m.status === "active" ? "verified" : "outline"} className="text-[11px] capitalize">
                          {m.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {ROLE_LABELS[m.member_role]} · {m.designation || "Verifier"} · {m.phoneMasked}
                      </p>
                    </div>
                    {canManageMembers && !isOwnerRow && (
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label={`Role for ${m.fullName}`}
                          value={m.member_role}
                          disabled={updatingMemberId === m.id || m.status === "revoked"}
                          onChange={(e) =>
                            handleUpdateMember(m.id, {
                              memberRole: e.target.value as "lead_verifier" | "assessor" | "auditor",
                            })
                          }
                          className="min-h-[44px] px-2.5 rounded-sm border border-border-strong bg-card text-foreground text-xs"
                        >
                          <option value="lead_verifier">Lead Verifier</option>
                          <option value="assessor">Skill Assessor</option>
                          <option value="auditor">Read-Only Auditor</option>
                        </select>
                        {m.status === "active" && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={updatingMemberId === m.id}
                            onClick={() => handleUpdateMember(m.id, { status: "revoked" })}
                            className="min-h-[44px] text-xs"
                          >
                            Revoke
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 6: IMMUTABLE VERIFICATION & ATTESTATION AUDIT HISTORY             */}
      {/* ===================================================================== */}
      {activeTab === "audit" && (
        <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4" aria-label="Verification audit log">
          <div>
            <h2 className="text-lg font-bold text-brand-ink">
              Auditable Verification &amp; Attestation History ({auditHistory.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Every assessment, evidence upload, multi-party approval, blocked conflict, credential issuance, revocation, and disclosure toggle is recorded with authenticated actor identity.
            </p>
          </div>
          {auditHistory.length === 0 ? (
            <EmptyState
              icon={<History className="w-6 h-6" aria-hidden="true" />}
              title="No verification events recorded yet"
              description="Audit records will appear here automatically as assessments, evidence, and credentials are processed."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle text-left text-xs font-semibold text-muted-foreground">
                    <th className="py-3 px-3">Event</th>
                    <th className="py-3 px-3">Authenticated Actor</th>
                    <th className="py-3 px-3">Origin</th>
                    <th className="py-3 px-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {auditHistory.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-3 px-3">
                        <Badge
                          variant={
                            ev.event_type.includes("conflict") || ev.event_type.includes("revoked") || ev.event_type.includes("rejected")
                              ? "destructive"
                              : "outline"
                          }
                          className="text-xs font-mono"
                        >
                          {ev.event_type}
                        </Badge>
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-medium text-foreground">{ev.actor_name}</span>
                        <span className="text-xs text-muted-foreground ml-1.5">({ev.actor_role})</span>
                      </td>
                      <td className="py-3 px-3">
                        <Badge variant={ev.is_simulated ? "sand" : "verified"} className="text-[11px] font-mono">
                          {ev.is_simulated ? "SIMULATED" : "REAL"}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-xs text-muted-foreground tabular-nums">
                        {new Date(ev.created_at).toLocaleString("en-IN")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
