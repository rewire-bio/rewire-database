"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ANALYTICS_ORIGIN, CONSENT_KEY, Consent, isPublicAnalyticsPath, privacySignal, readConsent } from "@/lib/analytics/privacy";

const measurementId = process.env.NEXT_PUBLIC_GA_ID || "";
export const HUMAN_DELAY_MS = 500;
const configured = process.env.NODE_ENV === "production" && /^G-[A-Z0-9]+$/.test(measurementId);

type AnalyticsWindow = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void } & Record<string, unknown>;

export const HUMAN_SIGNALS = ["mousemove", "pointerdown", "click", "scroll", "wheel", "keydown", "touchstart"];
export const HUMAN_FALLBACK_MS = 2000;

/**
 * Sends human_visit (a GA key event) on the first mouse move, click, scroll or key press, or after
 * HUMAN_FALLBACK_MS with none (Tim, 18 Dec 2026). Crawlers that load a page and wait 0.5 s without
 * moving send nothing unless they stay for the fallback.
 */
export function sendHumanVisit(win: Pick<Window, "addEventListener" | "removeEventListener"> & { gtag?: (...args: unknown[]) => void }, id: string) {
  let sent = false;
  const send = () => {
    if (sent) return;
    sent = true;
    clearTimeout(timer);
    for (const name of HUMAN_SIGNALS) win.removeEventListener(name, send, true);
    win.gtag?.("event", "human_visit", { send_to: id });
  };
  for (const name of HUMAN_SIGNALS) win.addEventListener(name, send, { capture: true, passive: true });
  const timer = setTimeout(send, HUMAN_FALLBACK_MS);
}

/** Loads Google's tag on this page, configures it and arranges human_visit. Runs once per page load. */
export function loadAnalytics(win: AnalyticsWindow, doc: Document, id: string) {
  if (win.gtag) return;
  win.dataLayer = win.dataLayer || [];
  // gtag needs the arguments object itself, not an array.
  // eslint-disable-next-line prefer-rest-params
  win.gtag = function gtag() { win.dataLayer!.push(arguments); };
  win.gtag("js", new Date());
  win.gtag("config", id, { allow_google_signals: false, allow_ad_personalization_signals: false });
  sendHumanVisit(win, id);
  const script = doc.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
  doc.head.appendChild(script);
}

const clip = (value: string | null | undefined) => (value || "").replace(/\s+/g, " ").trim().slice(0, 100);

function section(element: Element) {
  const labelled = element.closest("[aria-label]");
  if (labelled && labelled !== element) return clip(labelled.getAttribute("aria-label"));
  return clip(element.closest("section")?.querySelector("h1, h2, h3")?.textContent);
}

/**
 * What visitors use on the page, beyond GA's own scroll, outbound-click, download and site-search
 * events: ui_click for buttons, tabs, disclosures and links within the site, and ui_change for
 * selects, checkboxes and radio buttons. Text typed into fields is never sent.
 */
export function interactionEvent(target: EventTarget | null, kind: "click" | "change"): [string, Record<string, string>] | null {
  if (!target || typeof (target as Element).closest !== "function") return null;
  const start = target as Element;
  if (kind === "click") {
    const element = start.closest("a[href], button, summary, [role=tab], [role=button]");
    if (!element) return null;
    const href = element.getAttribute("href");
    let path = "";
    if (href) {
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return null;
      path = url.pathname;
    }
    const label = clip(element.getAttribute("aria-label") || element.textContent || element.getAttribute("title"));
    return ["ui_click", { ui_type: element.getAttribute("role") || element.tagName.toLowerCase(), ui_label: label, ui_section: section(element), ...(path ? { link_path: path } : {}) }];
  }
  const control = start as HTMLInputElement | HTMLSelectElement;
  const type = control.tagName === "SELECT" ? "select" : control.tagName === "INPUT" && ["checkbox", "radio"].includes(control.type) ? control.type : "";
  if (!type) return null;
  const label = clip(control.getAttribute("aria-label") || (control.id && document.querySelector(`label[for="${CSS.escape(control.id)}"]`)?.textContent) || control.closest("label")?.textContent || control.name);
  const value = control.tagName === "SELECT"
    ? clip((control as HTMLSelectElement).selectedOptions?.[0]?.textContent || control.value)
    : (control as HTMLInputElement).checked ? "on" : "off";
  return ["ui_change", { ui_type: type, ui_label: label, ui_value: value, ui_section: section(control) }];
}

// Analytics is always on (Tim, 16 Dec 2026): there is no notice or opt-out control. Browser privacy
// signals (Do Not Track, Global Privacy Control) and a "No thanks" saved under the old opt-in banner,
// until it expires, still keep it off. It loads only on public pages; contribution and other private
// routes never load it, and if a visitor moves to one after it has loaded, collection is paused there.
export default function SiteAnalytics() {
  const pathname = usePathname() || "/";
  const [allowed, setAllowed] = useState(false);
  const [human, setHuman] = useState(false);
  const publicPath = isPublicAnalyticsPath(pathname);

  useEffect(() => {
    if (!configured || window.location.origin !== ANALYTICS_ORIGIN || privacySignal(navigator)) return;
    let saved: Consent | null = null;
    try { saved = readConsent(localStorage.getItem(CONSENT_KEY)); } catch { /* Storage can be unavailable. */ }
    if (saved !== "denied") setAllowed(true);
  }, []);

  // Bots that load a page and leave at once are never counted.
  useEffect(() => {
    if (!allowed || human) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") timer = setTimeout(() => setHuman(true), HUMAN_DELAY_MS);
    };
    document.addEventListener("visibilitychange", check);
    check();
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", check); };
  }, [allowed, human]);

  useEffect(() => {
    if (!allowed || !human) return;
    const win = window as unknown as AnalyticsWindow;
    if (!win.gtag && !publicPath) return;
    win["ga-disable-" + measurementId] = !publicPath;
    if (publicPath) loadAnalytics(win, document, measurementId);
  }, [allowed, human, publicPath]);

  useEffect(() => {
    if (!allowed || !human) return;
    const send = (kind: "click" | "change") => (event: Event) => {
      const win = window as unknown as AnalyticsWindow;
      if (!win.gtag || win["ga-disable-" + measurementId]) return;
      try {
        const found = interactionEvent(event.target, kind);
        if (found) win.gtag("event", found[0], { ...found[1], send_to: measurementId });
      } catch { /* Measurement never breaks the page. */ }
    };
    const click = send("click");
    const change = send("change");
    document.addEventListener("click", click, true);
    document.addEventListener("change", change, true);
    return () => { document.removeEventListener("click", click, true); document.removeEventListener("change", change, true); };
  }, [allowed, human]);

  return null;
}
