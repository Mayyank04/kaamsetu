"use client";

import * as React from "react";
import { Clock, Compass, CheckCircle2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { AvailabilityState } from "@/types/database.types";

interface AvailabilitySettingsProps {
  currentStatus: AvailabilityState;
  serviceRadiusKm: number;
  city: string;
  state: string;
  onUpdateAvailability: (
    status: AvailabilityState,
    radiusKm: number
  ) => Promise<void>;
}

export function AvailabilitySettings({
  currentStatus,
  serviceRadiusKm,
  city,
  state,
  onUpdateAvailability,
}: AvailabilitySettingsProps) {
  const [status, setStatus] = React.useState<AvailabilityState>(currentStatus);
  const [radius, setRadius] = React.useState<number>(serviceRadiusKm || 25);
  const [isSaving, setIsSaving] = React.useState(false);
  const [savedSuccess, setSavedSuccess] = React.useState(false);

  React.useEffect(() => {
    setStatus(currentStatus);
  }, [currentStatus]);

  React.useEffect(() => {
    setRadius(serviceRadiusKm || 25);
  }, [serviceRadiusKm]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onUpdateAvailability(status, radius);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } finally {
      setIsSaving(false);
    }
  };

  const statusOptions: {
    value: AvailabilityState;
    label: string;
    description: string;
    dotColor: string;
  }[] = [
    {
      value: "available",
      label: "Available for Bookings",
      description: "Actively accepting new client inquiries and site visits.",
      dotColor: "bg-status-success",
    },
    {
      value: "on_site",
      label: "Currently On-Site",
      description: "Working on an active job; accepting advance requests only.",
      dotColor: "bg-status-warning",
    },
    {
      value: "unavailable",
      label: "Temporarily Unavailable",
      description: "Immediate booking inquiries are paused until you return.",
      dotColor: "bg-muted-foreground",
    },
  ];

  return (
    <div className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-divider">
        <div>
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-brand-ink" aria-hidden="true" />
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
              Availability &amp; Service Area
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Set when customers can book you and how far from {city} you travel for work.
          </p>
        </div>

        <Button
          size="sm"
          onClick={handleSave}
          disabled={isSaving}
          className="min-h-[44px] text-xs px-5 self-start sm:self-auto font-semibold"
        >
          {savedSuccess ? (
            <>
              <CheckCircle2 className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Preferences Saved
            </>
          ) : (
            <>
              <Save className="w-4 h-4 mr-1.5" aria-hidden="true" />
              {isSaving ? "Saving..." : "Save Availability"}
            </>
          )}
        </Button>
      </div>

      {/* Status Options */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {statusOptions.map((opt) => {
          const isSelected = status === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setStatus(opt.value)}
              aria-pressed={isSelected}
              className={`text-left p-4 rounded-md border transition-colors flex flex-col justify-between space-y-3 min-h-[120px] ${
                isSelected
                  ? "border-brand-ink bg-surface-subtle shadow-sovereign-xs"
                  : "border-border hover:border-border-strong bg-surface-elevated"
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${opt.dotColor}`} />
                  <span className="font-bold text-xs sm:text-sm text-brand-ink">
                    {opt.label}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {opt.description}
                </p>
              </div>

              <div className="pt-1">
                <span
                  className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-xs border ${
                    isSelected
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-muted-foreground border-border"
                  }`}
                >
                  {isSelected ? "ACTIVE STATE" : "SELECT"}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Service Radius Slider */}
      <div className="p-4 sm:p-5 rounded-md bg-surface-elevated border border-border space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-brand-ink" aria-hidden="true" />
            <span className="text-xs font-bold text-brand-ink uppercase tracking-wider">
              Operating Service Radius
            </span>
          </div>
          <span className="font-mono text-xs sm:text-sm font-bold text-brand-ink bg-card px-3 py-1 rounded-sm border border-border self-start sm:self-auto tabular-nums">
            {radius} km from {city}, {state}
          </span>
        </div>

        <Slider
          value={[radius]}
          min={5}
          max={100}
          step={5}
          onValueChange={(vals: number[]) => setRadius(vals[0])}
          aria-label="Service radius in kilometers"
          className="py-2"
        />

        <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
          <span>5 km (Local)</span>
          <span>50 km (Metro)</span>
          <span>100 km (Regional)</span>
        </div>
      </div>
    </div>
  );
}
