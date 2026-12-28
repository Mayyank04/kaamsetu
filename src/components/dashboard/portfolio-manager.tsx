"use client";

import * as React from "react";
import Image from "next/image";
import {
  Briefcase,
  Upload,
  Plus,
  Trash2,
  Calendar,
  Quote,
  AlertCircle,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DashboardPortfolioItem } from "@/types/dashboard";
import { useModalFocusTrap } from "@/lib/a11y/use-modal-focus";

interface PortfolioManagerProps {
  portfolio: DashboardPortfolioItem[];
  workerProfileId: string;
  onAddPortfolioItem: (item: {
    title: string;
    description: string;
    imageUrl: string;
    category: string;
    projectDate: string;
    clientTestimony: string;
  }) => Promise<void>;
  onDeletePortfolioItem: (id: string) => Promise<void>;
}

export function PortfolioManager({
  portfolio,
  workerProfileId,
  onAddPortfolioItem,
  onDeletePortfolioItem,
}: PortfolioManagerProps) {
  const [showAddModal, setShowAddModal] = React.useState(false);
  const addModalRef = useModalFocusTrap<HTMLDivElement>(showAddModal, () =>
    setShowAddModal(false)
  );
  const [uploadingImage, setUploadingImage] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);

  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState("Craft Project");
  const [projectDate, setProjectDate] = React.useState(
    new Date().toISOString().split("T")[0]
  );
  const [description, setDescription] = React.useState("");
  const [clientTestimony, setClientTestimony] = React.useState("");
  const [imageUrl, setImageUrl] = React.useState("");

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    setUploadError(null);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("workerProfileId", workerProfileId);
    formData.append("kind", "portfolio");

    try {
      const res = await fetch("/api/worker/portfolio/upload", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || json.message || "Failed to upload image."
        );
      }

      setImageUrl(json.data.publicUrl);
    } catch (err: unknown) {
      setUploadError(
        err instanceof Error ? err.message : "Error uploading image."
      );
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !imageUrl) return;

    setIsSubmitting(true);
    setUploadError(null);
    try {
      await onAddPortfolioItem({
        title: title.trim(),
        category: category.trim() || "Craft Project",
        projectDate,
        description: description.trim(),
        clientTestimony: clientTestimony.trim(),
        imageUrl,
      });

      setTitle("");
      setDescription("");
      setClientTestimony("");
      setImageUrl("");
      setShowAddModal(false);
    } catch (err: unknown) {
      setUploadError(
        err instanceof Error ? err.message : "Could not save portfolio project."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-divider">
        <div>
          <div className="flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-brand-ink" aria-hidden="true" />
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
              Craft Project Portfolio
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Upload work-sample photographs (JPG, PNG, or WEBP up to 5MB) to show customers real craftsmanship.
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => setShowAddModal(true)}
          className="min-h-[44px] text-xs px-4 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
          Add Project to Portfolio
        </Button>
      </div>

      {/* Add Project Modal */}
      {showAddModal && (
        <div
          ref={addModalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-portfolio-title"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-card w-full max-w-xl rounded-md border border-border-strong shadow-sovereign-lg p-5 sm:p-6 space-y-4 my-auto max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-divider">
              <div className="flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-brand-ink" aria-hidden="true" />
                <h3
                  id="add-portfolio-title"
                  className="font-serif text-lg font-bold text-brand-ink"
                >
                  Add Completed Craft Project
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close add project dialog"
                className="text-muted-foreground hover:text-brand-ink p-2 rounded-sm min-w-[44px] min-h-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Image Upload Area */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-brand-ink uppercase tracking-wider block">
                  Project Photograph *
                </label>

                {imageUrl ? (
                  <div className="relative h-44 w-full rounded-sm overflow-hidden border border-border bg-surface-subtle">
                    <Image
                      src={imageUrl}
                      alt="Uploaded work sample preview"
                      fill
                      unoptimized={imageUrl.startsWith("data:")}
                      className="object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setImageUrl("")}
                      className="absolute top-2 right-2 bg-black/75 text-white rounded-sm p-2 min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-black"
                      aria-label="Replace uploaded image"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-36 w-full rounded-sm border-2 border-dashed border-border-strong hover:border-brand-ink bg-surface-elevated flex flex-col items-center justify-center cursor-pointer transition-colors p-4 text-center"
                  >
                    <Upload
                      className="w-6 h-6 text-brand-ink mb-2"
                      aria-hidden="true"
                    />
                    <span className="text-xs font-semibold text-brand-ink">
                      {uploadingImage
                        ? "Validating & uploading photo..."
                        : "Select a craft photo from your device"}
                    </span>
                    <span className="text-[11px] text-muted-foreground mt-1">
                      JPG, PNG, or WEBP up to 5MB (content-header checked)
                    </span>
                  </button>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleImageFileChange}
                  className="hidden"
                  aria-label="Upload project image"
                />

                {uploadError && (
                  <p
                    role="alert"
                    className="text-xs text-destructive flex items-center gap-1.5 pt-1"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{uploadError}</span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="portfolio-title"
                    className="text-xs font-semibold text-brand-ink block"
                  >
                    Project Title *
                  </label>
                  <Input
                    id="portfolio-title"
                    placeholder="e.g. Residential 3-Phase Rewiring"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    minLength={3}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="portfolio-category"
                    className="text-xs font-semibold text-brand-ink block"
                  >
                    Trade Category
                  </label>
                  <Input
                    id="portfolio-category"
                    placeholder="e.g. Electrical / Carpentry"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="portfolio-date"
                  className="text-xs font-semibold text-brand-ink block"
                >
                  Completion Date
                </label>
                <Input
                  id="portfolio-date"
                  type="date"
                  value={projectDate}
                  onChange={(e) => setProjectDate(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="portfolio-desc"
                  className="text-xs font-semibold text-brand-ink block"
                >
                  Work Execution Summary
                </label>
                <Textarea
                  id="portfolio-desc"
                  placeholder="Describe tools used, materials fitted, or safety checks completed..."
                  value={description}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    setDescription(e.target.value)
                  }
                  className="min-h-[76px]"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="portfolio-quote"
                  className="text-xs font-semibold text-brand-ink block"
                >
                  Client Note (Optional)
                </label>
                <Input
                  id="portfolio-quote"
                  placeholder="Optional feedback shared by the client"
                  value={clientTestimony}
                  onChange={(e) => setClientTestimony(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2 border-t border-divider">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAddModal(false)}
                  className="min-h-[44px] text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting || !title.trim() || !imageUrl}
                  className="min-h-[44px] text-xs px-5 font-semibold"
                >
                  {isSubmitting ? "Saving..." : "Save to Portfolio"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Projects Grid or Honest Empty State */}
      {portfolio.length === 0 ? (
        <div className="p-8 rounded-md bg-surface-elevated border border-border text-center space-y-2.5">
          <Briefcase
            className="w-7 h-7 text-muted-foreground mx-auto"
            aria-hidden="true"
          />
          <h3 className="font-semibold text-sm text-brand-ink">
            No portfolio photos uploaded yet
          </h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
            Upload photos of your real completed jobs so customers can see the quality of your workmanship before booking.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {portfolio.map((item) => (
            <div
              key={item.id}
              className="group rounded-md overflow-hidden border border-border bg-surface-elevated shadow-sovereign-xs flex flex-col justify-between"
            >
              <div className="relative h-44 w-full bg-forest overflow-hidden">
                <Image
                  src={item.imageUrl}
                  alt={item.title}
                  fill
                  unoptimized={item.imageUrl.startsWith("data:")}
                  className="object-cover"
                  sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                />
                <div className="absolute top-2.5 left-2.5 bg-forest/90 text-sand px-2.5 py-0.5 rounded-xs text-[10px] font-mono border border-sand/30">
                  {item.category || "Craft Project"}
                </div>

                <button
                  type="button"
                  onClick={() => onDeletePortfolioItem(item.id)}
                  className="absolute top-2 right-2 bg-destructive text-white p-2 rounded-sm min-w-[36px] min-h-[36px] flex items-center justify-center shadow-xs hover:opacity-90"
                  aria-label={`Delete ${item.title}`}
                  title="Delete portfolio project"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                <div>
                  <h4 className="font-serif font-bold text-sm text-brand-ink line-clamp-1">
                    {item.title}
                  </h4>

                  {item.projectDate && (
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground font-mono mt-0.5">
                      <Calendar className="w-3 h-3" aria-hidden="true" />
                      <span>
                        {new Date(item.projectDate).toLocaleDateString("en-IN", {
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                  )}

                  {item.description && (
                    <p className="text-xs text-muted-foreground mt-2 line-clamp-2 leading-relaxed">
                      {item.description}
                    </p>
                  )}
                </div>

                {item.clientTestimony && (
                  <div className="mt-3 p-2.5 rounded-sm bg-surface-subtle border border-border flex items-start gap-2 text-[11px] text-foreground italic">
                    <Quote
                      className="w-3.5 h-3.5 text-brand-ink shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span className="line-clamp-2">{item.clientTestimony}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
