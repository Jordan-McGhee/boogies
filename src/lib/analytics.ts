declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

export function trackEvent(name: string, params?: Record<string, string>): void {
  try {
    if (import.meta.env.DEV && !import.meta.env.VITE_ANALYTICS_DEBUG) return;
    if (typeof window.gtag !== "function") return;
    window.gtag("event", name, params);
  } catch {
    // analytics must never break the app
  }
}
