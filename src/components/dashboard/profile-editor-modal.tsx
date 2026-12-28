"use client";

import * as React from "react";
import Image from "next/image";
import { X, Edit3, AlertCircle, Save, Upload, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DashboardWorkerProfile } from "@/types/dashboard";
import { useModalFocusTrap } from "@/lib/a11y/use-modal-focus";

interface ProfileEditorModalProps {
  profile: DashboardWorkerProfile;
  isOpen: boolean;
  onClose: () => void;
  onSave: (updates: Partial<DashboardWorkerProfile>) => Promise<void>;
}

export function ProfileEditorModal({
  profile,
  isOpen,
  onClose,
  onSave,
}: ProfileEditorModalProps) {
  const [occupation, setOccupation] = React.useState(profile.occupation);
  const dialogRef = useModalFocusTrap<HTMLDivElement>(isOpen, onClose);
  const [headline, setHeadline] = React.useState(profile.headline);
  const [bio, setBio] = React.useState(profile.bio);
  const [yearsExperience, setYearsExperience] = React.useState(
    String(profile.yearsExperience ?? 0)
  );
  const [dailyRateMin, setDailyRateMin] = React.useState(
    String(profile.dailyRateMin ?? 0)
  );
  const [dailyRateMax, setDailyRateMax] = React.useState(
    String(profile.dailyRateMax ?? 0)
  );
  const [city, setCity] = React.useState(profile.city);
  const [state, setState] = React.useState(profile.state);
  const [serviceRadiusKm, setServiceRadiusKm] = React.useState(
    String(profile.serviceRadiusKm || 25)
  );
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(
    profile.avatarUrl ?? null
  );
  const [isUploadingAvatar, setIsUploadingAvatar] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setOccupation(profile.occupation);
      setHeadline(profile.headline);
      setBio(profile.bio);
      setYearsExperience(String(profile.yearsExperience ?? 0));
      setDailyRateMin(String(profile.dailyRateMin ?? 0));
      setDailyRateMax(String(profile.dailyRateMax ?? 0));
      setCity(profile.city);
      setState(profile.state);
      setServiceRadiusKm(String(profile.serviceRadiusKm || 25));
      setAvatarUrl(profile.avatarUrl ?? null);
      setError(null);
    }
  }, [isOpen, profile]);

  if (!isOpen) return null;

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingAvatar(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("workerProfileId", profile.id);
      formData.append("kind", "avatar");

      const res = await fetch("/api/worker/portfolio/upload", {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || json.message || "Profile photo upload failed."
        );
      }
      setAvatarUrl(json.data.publicUrl);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Could not upload profile photo."
      );
    } finally {
      setIsUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);

    const parsedMin = Math.max(0, parseInt(dailyRateMin, 10) || 0);
    const parsedMax = Math.max(0, parseInt(dailyRateMax, 10) || 0);
    if (parsedMax > 0 && parsedMin > parsedMax) {
      setError("Minimum daily rate cannot exceed maximum daily rate.");
      setIsSaving(false);
      return;
    }

    try {
      await onSave({
        occupation: occupation.trim(),
        headline: headline.trim(),
        bio: bio.trim(),
        yearsExperience: Math.max(0, Math.min(60, parseInt(yearsExperience, 10) || 0)),
        dailyRateMin: parsedMin,
        dailyRateMax: parsedMax,
        city: city.trim(),
        state: state.trim(),
        serviceRadiusKm: Math.max(1, Math.min(200, parseInt(serviceRadiusKm, 10) || 25)),
        avatarUrl,
      });
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to save profile changes."
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-profile-modal-title"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-card w-full max-w-xl rounded-md border border-border-strong shadow-sovereign-lg p-5 sm:p-6 space-y-5 my-auto max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-divider">
          <div className="flex items-center gap-2">
            <Edit3 className="w-4 h-4 text-brand-ink" aria-hidden="true" />
            <h3
              id="edit-profile-modal-title"
              className="font-serif text-lg font-bold text-brand-ink"
            >
              Edit Worker Profile &amp; Photo
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit profile dialog"
            className="text-muted-foreground hover:text-brand-ink p-2 rounded-sm min-w-[44px] min-h-[44px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-sm bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Secure Profile Photo Upload */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 p-3.5 rounded-sm bg-surface-elevated border border-border">
            <div className="relative w-16 h-16 rounded-md overflow-hidden border border-border-strong bg-forest shrink-0 flex items-center justify-center">
              {avatarUrl ? (
                <Image
                  src={avatarUrl}
                  alt="Profile photo preview"
                  fill
                  unoptimized={avatarUrl.startsWith("data:")}
                  className="object-cover"
                  sizes="64px"
                />
              ) : (
                <User className="w-7 h-7 text-sand" aria-hidden="true" />
              )}
            </div>
            <div className="flex-1 space-y-1.5">
              <div className="text-xs font-bold text-brand-ink">
                Profile Photograph (JPG, PNG, or WEBP · max 3MB)
              </div>
              <p className="text-[11px] text-muted-foreground">
                Verified by file header check. Shown on your public card and directory listing.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isUploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[40px] text-xs"
                >
                  <Upload className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  {isUploadingAvatar ? "Uploading Photo..." : "Upload Photo"}
                </Button>
                {avatarUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setAvatarUrl(null)}
                    className="min-h-[40px] text-xs text-muted-foreground"
                  >
                    Remove
                  </Button>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarChange}
                className="hidden"
                aria-label="Upload profile photo"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="edit-occupation"
                className="text-xs font-semibold text-brand-ink block"
              >
                Primary Trade / Profession *
              </label>
              <Input
                id="edit-occupation"
                value={occupation}
                onChange={(e) => setOccupation(e.target.value)}
                required
                minLength={2}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="edit-radius"
                className="text-xs font-semibold text-brand-ink block"
              >
                Service Radius (km) *
              </label>
              <Input
                id="edit-radius"
                type="number"
                min={1}
                max={200}
                value={serviceRadiusKm}
                onChange={(e) => setServiceRadiusKm(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="edit-headline"
              className="text-xs font-semibold text-brand-ink block"
            >
              Professional Headline *
            </label>
            <Input
              id="edit-headline"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              required
              minLength={5}
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="edit-bio"
              className="text-xs font-semibold text-brand-ink block"
            >
              Work Summary &amp; Specialization *
            </label>
            <Textarea
              id="edit-bio"
              value={bio}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                setBio(e.target.value)
              }
              required
              minLength={10}
              className="min-h-[96px] leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="edit-rate-min"
                className="text-xs font-semibold text-brand-ink block"
              >
                Daily Rate Min (₹)
              </label>
              <Input
                id="edit-rate-min"
                type="number"
                min={0}
                value={dailyRateMin}
                onChange={(e) => setDailyRateMin(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="edit-rate-max"
                className="text-xs font-semibold text-brand-ink block"
              >
                Daily Rate Max (₹)
              </label>
              <Input
                id="edit-rate-max"
                type="number"
                min={0}
                value={dailyRateMax}
                onChange={(e) => setDailyRateMax(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="edit-city"
                className="text-xs font-semibold text-brand-ink block"
              >
                City / District *
              </label>
              <Input
                id="edit-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="edit-state"
                className="text-xs font-semibold text-brand-ink block"
              >
                State *
              </label>
              <Input
                id="edit-state"
                value={state}
                onChange={(e) => setState(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="edit-experience"
                className="text-xs font-semibold text-brand-ink block"
              >
                Experience (Yrs) *
              </label>
              <Input
                id="edit-experience"
                type="number"
                min={0}
                max={60}
                value={yearsExperience}
                onChange={(e) => setYearsExperience(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-divider">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="min-h-[44px] text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSaving || isUploadingAvatar}
              className="min-h-[44px] text-xs px-5 font-semibold"
            >
              <Save className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              {isSaving ? "Saving Changes..." : "Save Profile"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
