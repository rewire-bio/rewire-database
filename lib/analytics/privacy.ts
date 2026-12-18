export const ANALYTICS_ORIGIN = "https://benchmarks.rewirebio.io";
export const CONSENT_KEY = "rewire-benchmarks-analytics-v1";
const CONSENT_LIFETIME = 180 * 24 * 60 * 60 * 1000;

/**
 * Every page is measured except contribution, sign-in callback, API and agent endpoints, and
 * download routes. Those may carry email-link codes, tokens or contributor data in the URL.
 */
export function isPublicAnalyticsPath(pathname: string) {
  return !/^\/(?:contribute|auth|api|mcp|omics|benchmark-literature|__)(?:\/|$)/.test(pathname);
}

export type Consent = "granted" | "denied";
export function readConsent(value: string | null, now = Date.now()): Consent | null {
  try {
    const stored = JSON.parse(value || "null");
    if (!stored || !["granted", "denied"].includes(stored.choice) ||
      !Number.isFinite(stored.at) || stored.at > now || now - stored.at > CONSENT_LIFETIME) return null;
    return stored.choice;
  } catch { return null; }
}

export function privacySignal(navigator: { doNotTrack?: string | null; globalPrivacyControl?: boolean }) {
  return navigator.doNotTrack === "1" || navigator.globalPrivacyControl === true;
}
