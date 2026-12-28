"use client";

import * as React from "react";
import { WifiOff, Wifi, RefreshCw } from "lucide-react";

const APP_RELEASE = process.env.NEXT_PUBLIC_APP_RELEASE || "v2-p20";

export function PwaRegister() {
  const [isOffline, setIsOffline] = React.useState(false);
  const [justReconnected, setJustReconnected] = React.useState(false);
  const [updateWaiting, setUpdateWaiting] = React.useState<ServiceWorker | null>(null);
  const reconnectTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (typeof window === "undefined") return;

    // 1. Track online/offline transitions cleanly for mobile & slow-network resilience
    setIsOffline(navigator.onLine === false);

    const handleOffline = () => {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      setJustReconnected(false);
      setIsOffline(true);
    };

    const handleOnline = () => {
      setIsOffline(false);
      setJustReconnected(true);
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      reconnectTimerRef.current = window.setTimeout(() => {
        setJustReconnected(false);
      }, 4500);
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    // 2. Register release-aware Service Worker in production builds
    let registrationCleanup = () => {};
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      const registerWorker = () => {
        const swUrl = `/sw.js?v=${encodeURIComponent(APP_RELEASE)}`;
        navigator.serviceWorker
          .register(swUrl, { scope: "/", updateViaCache: "none" })
          .then((reg) => {
            if (reg.waiting && navigator.serviceWorker.controller) {
              setUpdateWaiting(reg.waiting);
            }
            reg.addEventListener("updatefound", () => {
              const installing = reg.installing;
              if (!installing) return;
              installing.addEventListener("statechange", () => {
                if (
                  installing.state === "installed" &&
                  navigator.serviceWorker.controller
                ) {
                  setUpdateWaiting(installing);
                }
              });
            });
          })
          .catch(() => {
            // Silent fallback when SW is blocked by strict private browsing policies
          });
      };

      if (document.readyState === "complete") {
        registerWorker();
      } else {
        window.addEventListener("load", registerWorker, { once: true });
        registrationCleanup = () => window.removeEventListener("load", registerWorker);
      }
    }

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      registrationCleanup();
    };
  }, []);

  const applyUpdate = () => {
    if (updateWaiting) {
      updateWaiting.postMessage({ type: "SKIP_WAITING" });
    }
    window.location.reload();
  };

  if (!isOffline && !justReconnected && !updateWaiting) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="pwa-network-status"
      className="fixed bottom-16 md:bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm z-40"
    >
      {isOffline && (
        <div className="rounded-sm border border-status-warning/40 bg-card text-foreground px-3.5 py-2.5 shadow-sovereign-md flex items-start gap-2.5 text-xs">
          <WifiOff className="w-4 h-4 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-bold text-brand-ink">You are offline</p>
            <p className="text-muted-foreground leading-snug">
              Saved drafts stay on this device. Actions will not be duplicated when you reconnect.
            </p>
          </div>
        </div>
      )}

      {!isOffline && justReconnected && (
        <div className="rounded-sm border border-status-success/40 bg-card text-foreground px-3.5 py-2.5 shadow-sovereign-md flex items-center gap-2.5 text-xs">
          <Wifi className="w-4 h-4 text-status-success shrink-0" aria-hidden="true" />
          <p className="font-semibold text-status-success">
            Back online. You can safely continue or retry pending actions.
          </p>
        </div>
      )}

      {!isOffline && !justReconnected && updateWaiting && (
        <div className="rounded-sm border border-border-strong bg-card text-foreground px-3.5 py-2.5 shadow-sovereign-md flex items-center justify-between gap-3 text-xs">
          <span className="font-medium text-brand-ink">
            A newer version of KAAMSETU is ready.
          </span>
          <button
            type="button"
            onClick={applyUpdate}
            className="min-h-[44px] px-3 rounded-sm bg-primary text-primary-foreground font-semibold inline-flex items-center gap-1.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Reload
          </button>
        </div>
      )}
    </div>
  );
}
