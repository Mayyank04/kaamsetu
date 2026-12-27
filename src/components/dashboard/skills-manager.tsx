"use client";

import * as React from "react";
import {
  ShieldCheck,
  Award,
  Mic,
  Users,
  Plus,
  Trash2,
  CheckCircle2,
  Info,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DashboardSkill, SkillVerificationType } from "@/types/dashboard";
import {
  isInstitutionallyVerifiedSkill,
  isPeerVerifiedSkill,
} from "@/lib/worker/trust-tier";

interface SkillsManagerProps {
  skills: DashboardSkill[];
  onAddSkill: (name: string, category: string, years: number) => Promise<void>;
  onRemoveSkill: (skillId: string) => Promise<void>;
}

export function SkillsManager({
  skills,
  onAddSkill,
  onRemoveSkill,
}: SkillsManagerProps) {
  const [newSkillName, setNewSkillName] = React.useState("");
  const [newSkillCategory, setNewSkillCategory] = React.useState(
    "Trade Specialization"
  );
  const [newSkillYears, setNewSkillYears] = React.useState("3");
  const [isAdding, setIsAdding] = React.useState(false);
  const [showAddForm, setShowAddForm] = React.useState(false);

  // Strictly separate genuine institutional/peer verified evidence from self-declared worker assertions
  const verifiedSkills = skills.filter(
    (s) =>
      isInstitutionallyVerifiedSkill(s.verificationType) ||
      isPeerVerifiedSkill(s.verificationType)
  );
  const selfDeclaredSkills = skills.filter(
    (s) =>
      !isInstitutionallyVerifiedSkill(s.verificationType) &&
      !isPeerVerifiedSkill(s.verificationType)
  );

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSkillName.trim()) return;

    setIsAdding(true);
    try {
      await onAddSkill(
        newSkillName.trim(),
        newSkillCategory.trim() || "Trade Specialization",
        Math.max(1, parseInt(newSkillYears, 10) || 1)
      );
      setNewSkillName("");
      setShowAddForm(false);
    } finally {
      setIsAdding(false);
    }
  };

  const renderBadge = (type: SkillVerificationType, count?: number) => {
    switch (type) {
      case "official_government_verified":
      case "digilocker_verified":
        return (
          <Badge variant="verified" className="text-[10px] font-mono gap-1">
            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
            INSTITUTION / DIGILOCKER VERIFIED
          </Badge>
        );
      case "third_party_verified":
        return (
          <Badge variant="verified" className="text-[10px] font-mono gap-1">
            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
            THIRD-PARTY VERIFIED
          </Badge>
        );
      case "peer_confirmed":
      case "peer_endorsed":
      case "customer_confirmed":
        return (
          <Badge variant="sand" className="text-[10px] font-mono gap-1">
            <Users className="w-3 h-3" aria-hidden="true" />
            PEER / CLIENT CONFIRMED{count ? ` (${count})` : ""}
          </Badge>
        );
      case "voice_attested":
        return (
          <Badge variant="outline" className="text-[10px] font-mono gap-1">
            <Mic className="w-3 h-3" aria-hidden="true" />
            VOICE SELF-ATTESTED
          </Badge>
        );
      case "self_declared":
      default:
        return (
          <Badge variant="outline" className="text-[10px] font-mono gap-1">
            <Clock className="w-3 h-3" aria-hidden="true" />
            SELF-DECLARED
          </Badge>
        );
    }
  };

  return (
    <div className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-divider">
        <div>
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-brand-ink" aria-hidden="true" />
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
              Craft &amp; Technical Skills
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Self-declared skills are always clearly marked separately from peer or institutional verifications.
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => setShowAddForm(!showAddForm)}
          className="min-h-[44px] text-xs px-4 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
          Add Self-Declared Skill
        </Button>
      </div>

      {/* Add Skill Form Drawer */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="p-4 rounded-md bg-surface-elevated border border-border space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-brand-ink uppercase tracking-wider">
              Declare New Trade Skill
            </span>
            <span className="text-[11px] text-muted-foreground font-mono">
              Saved strictly as [Self-Declared]
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="new-skill-name" className="sr-only">
                Skill name
              </label>
              <Input
                id="new-skill-name"
                placeholder="e.g. Concealed 3-Phase Wiring or Teak Joinery"
                value={newSkillName}
                onChange={(e) => setNewSkillName(e.target.value)}
                required
                minLength={2}
              />
            </div>
            <div>
              <label htmlFor="new-skill-category" className="sr-only">
                Skill category
              </label>
              <Input
                id="new-skill-category"
                placeholder="Category"
                value={newSkillCategory}
                onChange={(e) => setNewSkillCategory(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="new-skill-years" className="sr-only">
                Years practiced
              </label>
              <Input
                id="new-skill-years"
                type="number"
                min={1}
                max={60}
                placeholder="Years"
                value={newSkillYears}
                onChange={(e) => setNewSkillYears(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowAddForm(false)}
              className="min-h-[44px] text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isAdding || !newSkillName.trim()}
              className="min-h-[44px] text-xs px-4"
            >
              {isAdding ? "Saving..." : "Save Self-Declared Skill"}
            </Button>
          </div>
        </form>
      )}

      {/* 2-Column Grid: Verified Evidence vs Self-Declared */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Column 1: Verified / Peer-Endorsed Evidence */}
        <div className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-divider">
            <div className="flex items-center gap-1.5 text-xs font-bold text-status-success uppercase tracking-wide">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Verified &amp; Endorsed ({verifiedSkills.length})</span>
            </div>
            <span className="text-[11px] text-muted-foreground font-mono">
              External Proof
            </span>
          </div>

          {verifiedSkills.length === 0 ? (
            <div className="p-5 rounded-md bg-surface-elevated border border-border text-xs text-muted-foreground leading-relaxed">
              No institution-verified or peer-confirmed skills yet. Complete client bookings or link an accredited training certificate to graduate skills into this column.
            </div>
          ) : (
            <div className="space-y-2.5">
              {verifiedSkills.map((skill) => (
                <div
                  key={skill.id}
                  className="p-3.5 rounded-md bg-surface-elevated border border-border flex items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="font-semibold text-sm text-brand-ink">
                      {skill.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {renderBadge(skill.verificationType, skill.verifiedCount)}
                      {skill.yearsPracticed ? (
                        <span className="text-[11px] text-muted-foreground font-mono">
                          {skill.yearsPracticed} yrs practiced
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Column 2: Self-Declared Skills */}
        <div className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-divider">
            <div className="flex items-center gap-1.5 text-xs font-bold text-brand-ink uppercase tracking-wide">
              <Clock className="w-4 h-4" aria-hidden="true" />
              <span>Self-Declared ({selfDeclaredSkills.length})</span>
            </div>
            <span className="text-[11px] text-muted-foreground font-mono">
              Worker Asserted
            </span>
          </div>

          {selfDeclaredSkills.length === 0 ? (
            <div className="p-5 text-center rounded-md bg-surface-elevated border border-border text-xs text-muted-foreground">
              No self-declared skills yet. Use &ldquo;Add Self-Declared Skill&rdquo; above to list your hands-on trade techniques.
            </div>
          ) : (
            <div className="space-y-2.5">
              {selfDeclaredSkills.map((skill) => (
                <div
                  key={skill.id}
                  className="p-3.5 rounded-md bg-surface-elevated border border-border flex items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="font-semibold text-sm text-brand-ink">
                      {skill.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {renderBadge(skill.verificationType)}
                      {skill.yearsPracticed ? (
                        <span className="text-[11px] text-muted-foreground font-mono">
                          {skill.yearsPracticed} yrs
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onRemoveSkill(skill.id)}
                    className="text-destructive hover:bg-destructive/10 min-w-[44px] min-h-[44px] shrink-0"
                    aria-label={`Remove ${skill.name}`}
                    title="Remove self-declared skill"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div className="p-3.5 rounded-sm bg-surface-subtle border border-border flex items-start gap-2.5 text-xs text-muted-foreground leading-relaxed">
            <Info
              className="w-4 h-4 text-brand-ink shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>
              Self-declared skills are always labeled honestly as worker-stated. They are never presented as government or institution-verified credentials without separate issuer evidence.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
