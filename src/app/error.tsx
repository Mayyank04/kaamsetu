"use client";

import * as React from "react";
import Link from "next/link";
import { Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";

export default function RouteErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    console.error("KAAMSETU Route Error:", error.digest || "unexpected");
  }, [error]);

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-16 bg-background">
      <div className="w-full max-w-xl">
        <ErrorState
          title="Something went wrong while loading this page"
          description="Your account session and saved drafts remain intact. Try reloading this section or return to the homepage."
          errorCode={error.digest}
          onRetry={() => reset()}
          retryLabel="Try again"
          secondaryAction={
            <Button variant="default" asChild className="min-h-[44px]">
              <Link href="/">
                <Home className="mr-2 h-4 w-4" aria-hidden="true" />
                Return Home
              </Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}
