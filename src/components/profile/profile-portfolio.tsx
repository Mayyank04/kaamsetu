"use client";

import * as React from "react";
import Image from "next/image";
import { Briefcase, Calendar, ExternalLink, X, Quote } from "lucide-react";
import { DashboardPortfolioItem } from "@/types/dashboard";
import { useTranslation } from "@/lib/i18n/i18n-context";
import { useModalFocusTrap } from "@/lib/a11y/use-modal-focus";

interface ProfilePortfolioProps {
  portfolio: DashboardPortfolioItem[];
}

export function ProfilePortfolio({ portfolio }: ProfilePortfolioProps) {
  const { t } = useTranslation();
  const [activeItem, setActiveItem] =
    React.useState<DashboardPortfolioItem | null>(null);
  const lightboxRef = useModalFocusTrap<HTMLDivElement>(Boolean(activeItem), () =>
    setActiveItem(null)
  );

  return (
    <div className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
      <div className="pb-4 border-b border-divider flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-brand-ink" aria-hidden="true" />
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
              {t.profile?.portfolio || "Craft Project Showcase"}
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Photographs of completed work uploaded by the craftsperson.
          </p>
        </div>
        <span className="font-mono text-xs text-brand-ink font-semibold bg-surface-subtle px-2.5 py-1 rounded-xs border border-border">
          {portfolio.length} Project{portfolio.length === 1 ? "" : "s"}
        </span>
      </div>

      {portfolio.length === 0 ? (
        <div className="text-center py-8 text-xs text-muted-foreground bg-surface-elevated rounded-md border border-border">
          {t.profile?.noPortfolio || "No portfolio photos uploaded yet."}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {portfolio.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveItem(item)}
              className="group text-left rounded-md overflow-hidden border border-border bg-surface-elevated hover:border-border-strong shadow-sovereign-xs transition-colors flex flex-col justify-between"
            >
              <div className="relative h-48 w-full bg-forest overflow-hidden">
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
              </div>

              <div className="p-4 space-y-2 flex-1 flex flex-col justify-between w-full">
                <div>
                  <h3 className="font-serif font-bold text-sm text-brand-ink line-clamp-1">
                    {item.title}
                  </h3>

                  {item.projectDate && (
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground font-mono mt-1">
                      <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                      {item.projectDate}
                    </div>
                  )}

                  {item.description && (
                    <p className="text-xs text-muted-foreground line-clamp-2 mt-1.5 leading-relaxed">
                      {item.description}
                    </p>
                  )}
                </div>

                <div className="pt-2 border-t border-divider flex items-center justify-between text-xs text-brand-ink font-semibold">
                  <span>Inspect Project</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Project Lightbox Preview Modal */}
      {activeItem && (
        <div
          ref={lightboxRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="portfolio-preview-title"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setActiveItem(null)}
        >
          <div
            className="bg-card w-full max-w-2xl rounded-md border border-border-strong shadow-sovereign-lg overflow-hidden my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-divider">
              <h3
                id="portfolio-preview-title"
                className="font-serif font-bold text-base text-brand-ink truncate pr-4"
              >
                {activeItem.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveItem(null)}
                aria-label="Close project preview"
                className="text-muted-foreground hover:text-brand-ink p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-sm"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="relative h-72 sm:h-96 w-full bg-forest">
              <Image
                src={activeItem.imageUrl}
                alt={activeItem.title}
                fill
                unoptimized={activeItem.imageUrl.startsWith("data:")}
                className="object-contain"
              />
            </div>
            <div className="p-5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-mono text-muted-foreground">
                <span>{activeItem.category || "Craft Project"}</span>
                {activeItem.projectDate && <span>· {activeItem.projectDate}</span>}
              </div>
              {activeItem.description && (
                <p className="text-sm text-foreground leading-relaxed">
                  {activeItem.description}
                </p>
              )}
              {activeItem.clientTestimony && (
                <div className="p-3 rounded-sm bg-surface-subtle border border-border flex items-start gap-2 italic text-foreground">
                  <Quote className="w-4 h-4 text-brand-ink shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{activeItem.clientTestimony}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
