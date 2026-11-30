"use client";

import { useEffect } from "react";

export function WebVitalsReporter() {
  useEffect(() => {
    if (typeof window === "undefined" || !("PerformanceObserver" in window)) {
      return;
    }

    try {
      // 1. Observe TTFB (Time to First Byte)
      const navEntries = performance.getEntriesByType("navigation");
      if (navEntries.length > 0) {
        const nav = navEntries[0] as PerformanceNavigationTiming;
        if (process.env.NODE_ENV === "development") {
          console.debug("[Web-Vitals] TTFB (Time to First Byte):", Math.round(nav.responseStart), "ms");
        }
      }

      // 2. Observe Largest Contentful Paint (LCP)
      const lcpObserver = new PerformanceObserver((entryList) => {
        const entries = entryList.getEntries();
        const lastEntry = entries[entries.length - 1];
        if (lastEntry && process.env.NODE_ENV === "development") {
          console.debug("[Web-Vitals] LCP (Largest Contentful Paint):", Math.round(lastEntry.startTime), "ms");
        }
      });
      lcpObserver.observe({ type: "largest-contentful-paint", buffered: true });

      // 3. Observe INP (Interaction to Next Paint) — official Core Web Vital replacing obsolete FID
      let maxInteractionDuration = 0;
      const inpObserver = new PerformanceObserver((entryList) => {
        for (const entry of entryList.getEntries()) {
          const eventEntry = entry as PerformanceEventTiming & { interactionId?: number };
          if (eventEntry.interactionId) {
            const duration = eventEntry.duration;
            if (duration > maxInteractionDuration) {
              maxInteractionDuration = duration;
              if (process.env.NODE_ENV === "development") {
                console.debug("[Web-Vitals] INP (Interaction to Next Paint):", Math.round(duration), "ms");
              }
            }
          }
        }
      });

      try {
        // Modern browsers support 'event' with durationThreshold
        (inpObserver as any).observe({ type: "event", buffered: true, durationThreshold: 16 });
      } catch {
        // Fallback for legacy browsers
        inpObserver.observe({ type: "first-input", buffered: true });
      }

      // 4. Observe Cumulative Layout Shift (CLS)
      let clsScore = 0;
      const clsObserver = new PerformanceObserver((entryList) => {
        for (const entry of entryList.getEntries()) {
          const layoutShift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
          if (!layoutShift.hadRecentInput && layoutShift.value) {
            clsScore += layoutShift.value;
          }
        }
        if (process.env.NODE_ENV === "development") {
          console.debug("[Web-Vitals] CLS (Cumulative Layout Shift):", Number(clsScore.toFixed(4)));
        }
      });
      clsObserver.observe({ type: "layout-shift", buffered: true });

      return () => {
        lcpObserver.disconnect();
        inpObserver.disconnect();
        clsObserver.disconnect();
      };
    } catch {
      // Gracefully handle unsupported observer types in legacy WebViews
    }
  }, []);

  return null;
}
