import { afterEach, describe, expect, it, vi } from "vitest";
import { isPublicAnalyticsPath, privacySignal, readConsent } from "../lib/analytics/privacy";
import { HUMAN_SIGNALS, interactionEvent, loadAnalytics, sendHumanVisit } from "../components/SiteAnalytics";

type Fake = {
  tagName: string; type?: string; name?: string; id?: string; value?: string; checked?: boolean;
  textContent?: string; attrs?: Record<string, string>; parent?: Fake; matches?: string[];
  selectedOptions?: { textContent: string }[]; heading?: string;
};
function element(spec: Fake): Element {
  const el: any = {
    ...spec,
    getAttribute: (name: string) => spec.attrs?.[name] ?? null,
    closest: (selector: string) => {
      for (let node: Fake | undefined = spec; node; node = node.parent) {
        const tag = node.tagName.toLowerCase();
        const parts = selector.split(",").map(part => part.trim());
        const hit = parts.some(part =>
          part === tag || (part === "a[href]" && tag === "a" && node!.attrs?.href) ||
          (part === "[aria-label]" && node!.attrs?.["aria-label"]) ||
          (part.startsWith("[role=") && node!.attrs?.role === part.slice(6, -1)));
        if (hit) return node === spec ? el : element(node);
      }
      return null;
    },
    querySelector: () => (spec.heading ? { textContent: spec.heading } : null),
  };
  return el;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("which pages are measured", () => {
  it("measures every catalogue page and leaves out private routes", () => {
    for (const path of ["/", "/models/", "/benchmarks/", "/use-cases/splicing/", "/database/model/esm-2/", "/evidence/", "/coverage/"])
      expect(isPublicAnalyticsPath(path)).toBe(true);
    for (const path of ["/contribute/", "/contribute", "/auth/callback/", "/api/v1/", "/mcp", "/omics/releases/x/records.jsonl", "/benchmark-literature/papers.json", "/__/auth/handler"])
      expect(isPublicAnalyticsPath(path)).toBe(false);
  });
  it("honours browser privacy preferences and reads a refusal saved under the old banner", () => {
    expect(privacySignal({ doNotTrack: "1" })).toBe(true);
    expect(privacySignal({ globalPrivacyControl: true })).toBe(true);
    expect(privacySignal({})).toBe(false);
    const at = 100;
    for (const choice of ["granted", "denied"]) expect(readConsent(JSON.stringify({ choice, at }), 101)).toBe(choice);
    expect(readConsent(JSON.stringify({ choice: "granted", at }), 181 * 86400000)).toBeNull();
    expect(readConsent(JSON.stringify({ choice: "granted", at }), 99)).toBeNull();
    expect(readConsent("garbage")).toBeNull();
    expect(readConsent('{"choice":"granted"}')).toBeNull();
  });
});

describe("loading Google's tag on the page", () => {
  it("configures GA once and adds the script", () => {
    const scripts: any[] = [];
    const doc = { createElement: () => ({}), head: { appendChild: (script: unknown) => scripts.push(script) } } as unknown as Document;
    const win: any = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    loadAnalytics(win, doc, "G-P0CLMZMKF8");
    loadAnalytics(win, doc, "G-P0CLMZMKF8");
    const rows = win.dataLayer.map((args: IArguments) => Array.from(args));
    expect(rows.map((row: unknown[]) => row[0])).toEqual(["js", "config"]);
    expect(rows[1]).toEqual(["config", "G-P0CLMZMKF8", { allow_google_signals: false, allow_ad_personalization_signals: false }]);
    expect(scripts).toEqual([{ async: true, src: "https://www.googletagmanager.com/gtag/js?id=G-P0CLMZMKF8" }]);
    expect(win.addEventListener).toHaveBeenCalledTimes(HUMAN_SIGNALS.length);
  });
  it("keeps an existing dataLayer", () => {
    const doc = { createElement: () => ({}), head: { appendChild: () => undefined } } as unknown as Document;
    const win: any = { dataLayer: ["earlier"], addEventListener: vi.fn(), removeEventListener: vi.fn() };
    loadAnalytics(win, doc, "G-P0CLMZMKF8");
    expect(win.dataLayer[0]).toBe("earlier");
  });
});

describe("human_visit", () => {
  function fakeWindow() {
    const listeners = new Map<string, () => void>();
    const gtag = vi.fn();
    const win = {
      gtag,
      addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
      removeEventListener: (name: string) => listeners.delete(name),
    } as any;
    return { win, gtag, listeners };
  }
  it("is sent once, on the first mouse move, click, scroll or key press", () => {
    vi.useFakeTimers();
    for (const signal of HUMAN_SIGNALS) {
      const { win, gtag, listeners } = fakeWindow();
      sendHumanVisit(win, "G-P0CLMZMKF8");
      expect(gtag).not.toHaveBeenCalled();
      listeners.get(signal)!();
      expect(gtag).toHaveBeenCalledWith("event", "human_visit", { send_to: "G-P0CLMZMKF8" });
      expect(listeners.size).toBe(0);
      listeners.get(signal)?.();
      expect(gtag).toHaveBeenCalledTimes(1);
    }
    vi.useRealTimers();
  });
  it("is never sent when the visitor does nothing", () => {
    vi.useFakeTimers();
    const { win, gtag, listeners } = fakeWindow();
    sendHumanVisit(win, "G-P0CLMZMKF8");
    vi.advanceTimersByTime(60_000);
    expect(gtag).not.toHaveBeenCalled();
    expect(listeners.size).toBe(HUMAN_SIGNALS.length);
    vi.useRealTimers();
  });
  it("ignores a second signal fired before its listener is removed", () => {
    const { win, gtag, listeners } = fakeWindow();
    sendHumanVisit(win, "G-P0CLMZMKF8");
    const send = listeners.get("click")!;
    send();
    send();
    expect(gtag).toHaveBeenCalledTimes(1);
  });
});

describe("interaction events", () => {
  const origin = "https://benchmarks.rewirebio.io";
  const page = () => vi.stubGlobal("window", { location: { origin, href: origin + "/models/" } });
  it("reports clicks on buttons, tabs and internal links with their section", () => {
    page();
    const panel: Fake = { tagName: "DIV", attrs: { "aria-label": "Model filters" } };
    const button: Fake = { tagName: "BUTTON", textContent: "  Show   all\n models ", parent: panel };
    const icon: Fake = { tagName: "SPAN", parent: button };
    expect(interactionEvent(element(icon), "click")).toEqual(["ui_click", { ui_type: "button", ui_label: "Show all models", ui_section: "Model filters" }]);
    const section: Fake = { tagName: "SECTION", heading: " Results " };
    const link: Fake = { tagName: "A", textContent: "ESM-2", attrs: { href: "/database/model/esm-2/?return_to=/models/" }, parent: section };
    expect(interactionEvent(element(link), "click")).toEqual(["ui_click", { ui_type: "a", ui_label: "ESM-2", ui_section: "Results", link_path: "/database/model/esm-2/" }]);
    const tab: Fake = { tagName: "DIV", attrs: { role: "tab", title: "Scores" } };
    expect(interactionEvent(element(tab), "click")).toEqual(["ui_click", { ui_type: "tab", ui_label: "Scores", ui_section: "" }]);
    const labelled: Fake = { tagName: "BUTTON", textContent: "×", attrs: { "aria-label": "Close" } };
    expect(interactionEvent(element(labelled), "click")?.[1].ui_label).toBe("Close");
  });
  it("leaves outbound links to GA's own outbound-click event and ignores plain text", () => {
    page();
    expect(interactionEvent(element({ tagName: "A", textContent: "GitHub", attrs: { href: "https://github.com/rewire-bio" } }), "click")).toBeNull();
    expect(interactionEvent(element({ tagName: "P", textContent: "text" }), "click")).toBeNull();
    expect(interactionEvent(null, "click")).toBeNull();
    expect(interactionEvent({} as EventTarget, "click")).toBeNull();
  });
  it("reports selects, checkboxes and radios but never typed text", () => {
    page();
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    vi.stubGlobal("document", { querySelector: (selector: string) => (selector === 'label[for="sort"]' ? { textContent: "Sort by" } : null) });
    const select: Fake = { tagName: "SELECT", id: "sort", value: "auroc", selectedOptions: [{ textContent: "AUROC" }] };
    expect(interactionEvent(element(select), "change")).toEqual(["ui_change", { ui_type: "select", ui_label: "Sort by", ui_value: "AUROC", ui_section: "" }]);
    const bare: Fake = { tagName: "SELECT", name: "kind", value: "model", selectedOptions: [] };
    expect(interactionEvent(element(bare), "change")?.[1]).toMatchObject({ ui_label: "kind", ui_value: "model" });
    const label: Fake = { tagName: "LABEL", textContent: "Open weights only" };
    const box: Fake = { tagName: "INPUT", type: "checkbox", checked: true, parent: label };
    expect(interactionEvent(element(box), "change")).toEqual(["ui_change", { ui_type: "checkbox", ui_label: "Open weights only", ui_value: "on", ui_section: "" }]);
    const radio: Fake = { tagName: "INPUT", type: "radio", checked: false, attrs: { "aria-label": "Proteins" } };
    expect(interactionEvent(element(radio), "change")?.[1]).toMatchObject({ ui_type: "radio", ui_value: "off", ui_label: "Proteins" });
    expect(interactionEvent(element({ tagName: "INPUT", type: "search", value: "my sequence" }), "change")).toBeNull();
    expect(interactionEvent(element({ tagName: "TEXTAREA", value: "notes" }), "change")).toBeNull();
  });
});
