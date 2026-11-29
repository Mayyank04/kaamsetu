"use client";

import { useEffect } from "react";

export function WebVitalsReporter() {
  useEffect(() => {
    if (typeof window === "undefined" || !("PerformanceObserver" in window)) {
      return;
    }

    try {
      // Observe Largest Contentful Paint (LCP)
      const lcpObserver = new PerformanceObserver((entryList) => {
        const entries = entryList.getEntries();
        const lastEntry = entries[entries.length - 1];
        if (lastEntry && process.env.NODE_ENV === "development") {
          console.debug("[Web-Vitals] LCP:", Math.round(lastEntry.startTime), "ms");
        }
      });
      lcpObserver.observe({ type: "largest-contentful-paint", buffered: true });

      // Observe First Input Delay / INP
      const fidObserver = new PerformanceObserver((entryList) => {
        for (const entry of entryList.getEntries()) {
          const fidEntry = entry as PerformanceEventTiming;
          if (fidEntry.processingStart && process.env.NODE_ENV === "development") {
            const delay = Math.round(fidEntry.processingStart - fidEntry.startTime);
            console.debug("[Web-Vitals] FID/Input Delay:", delay, "ms");
          }
        }
      });
      fidObserver.observe({ type: "first-input", buffered: true });

      // Observe Cumulative Layout Shift (CLS)
      let clsScore = 0;
      const clsObserver = new PerformanceObserver((entryList) => {
        for (const entry of entryList.getEntries()) {
          const layoutShift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
          if (!layoutShift.hadRecentInput && layoutShift.value) {
            clsScore += layoutShift.value;
          }
        }
        if (process.env.NODE_ENV === "development") {
          console.debug("[Web-Vitals] CLS Score:", Number(clsScore.toFixed(4)));
        }
      });
      clsObserver.observe({ type: "layout-shift", buffered: true });

      return () => {
        lcpObserver.disconnect();
        fidObserver.disconnect();
        clsObserver.disconnect();
      };
    } catch {
      // Browsers that don't support specific observer types fail silently
    }
  }, []);

  return null;
}
