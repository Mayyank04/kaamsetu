import Link from "next/link";
import { FileQuestion, Search, Home, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-16 bg-background">
      <div className="w-full max-w-lg rounded-md border border-border bg-card p-8 shadow-sovereign-sm text-center space-y-6">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-sm bg-surface-subtle border border-border text-brand-ink">
          <FileQuestion className="h-7 w-7" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
            We could not find that page
          </h1>
          <p className="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
            The profile, skill card, or page you requested does not exist or may have been moved to private mode by its owner.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-1">
          <Button variant="default" asChild className="min-h-[44px]">
            <Link href="/">
              <Home className="mr-2 h-4 w-4" aria-hidden="true" />
              Return Home
            </Link>
          </Button>
          <Button variant="outline" asChild className="min-h-[44px]">
            <Link href="/find-professionals">
              <Search className="mr-2 h-4 w-4" aria-hidden="true" />
              Find Professionals
            </Link>
          </Button>
          <Button variant="ghost" asChild className="min-h-[44px] text-brand-ink">
            <Link href="/verify">
              <QrCode className="mr-2 h-4 w-4" aria-hidden="true" />
              Verify Card
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
