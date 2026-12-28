import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="container mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8"
    >
      <span className="sr-only">Loading page content...</span>
      <div className="rounded-md border border-border bg-card p-6 sm:p-8 space-y-4 shadow-sovereign-sm">
        <Skeleton className="h-8 w-2/3 max-w-md rounded-xs" />
        <Skeleton className="h-4 w-full max-w-2xl rounded-xs" />
        <Skeleton className="h-4 w-4/5 max-w-xl rounded-xs" />
        <div className="flex flex-wrap gap-3 pt-2">
          <Skeleton className="h-11 w-44 rounded-sm" />
          <Skeleton className="h-11 w-40 rounded-sm" />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-md border border-border bg-card p-6 space-y-3 shadow-sovereign-sm"
          >
            <Skeleton className="h-5 w-1/2 rounded-xs" />
            <Skeleton className="h-4 w-full rounded-xs" />
            <Skeleton className="h-4 w-5/6 rounded-xs" />
          </div>
        ))}
      </div>
    </div>
  );
}
