import { createElement } from "react";
import { act, create, ReactTestRenderer } from "react-test-renderer";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ANALYTICS_ORIGIN, CONSENT_KEY } from "../lib/analytics/privacy";

const navigation = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.path }));
let SiteAnalytics: typeof import("../components/SiteAnalytics").default;
let HUMAN_DELAY_MS = 0;
let Footer: typeof import("../components/Footer").default;
let rendered: ReactTestRenderer | undefined;
let listeners: Map<string, Set<(event: any) => void>>;
let storage: Map<string, string>;
let scripts: { src: string }[];
let win: any;
let location: { origin: string; pathname: string; href: string };
const ID = "G-P0CLMZMKF8";
const stored = (choice: string) => JSON.stringify({ choice, at: Date.now() });
const emit = (name: string, event: unknown) => act(() => listeners.get(name)?.forEach(fn => fn(event)));
const events = (name?: string) => (win.dataLayer || []).map((args: IArguments) => Array.from(args))
  .filter((row: unknown[]) => row[0] === "event" && (!name || row[1] === name));
function render() {
  act(() => { rendered = create(createElement(SiteAnalytics)); });
}
function mount() {
  render();
  act(() => { vi.advanceTimersByTime(HUMAN_DELAY_MS); });
}
const button = (text: string) => ({
  tagName: "BUTTON", textContent: text, getAttribute: () => null,
  closest(selector: string) { return selector.includes("button") ? this : null; },
});

beforeAll(async () => {
  await import("react/jsx-dev-runtime");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_GA_ID", ID);
  ({ default: SiteAnalytics, HUMAN_DELAY_MS } = await import("../components/SiteAnalytics"));
  Footer = (await import("../components/Footer")).default;
  vi.stubEnv("NODE_ENV", "test");
});
afterAll(() => { vi.unstubAllEnvs(); });
beforeEach(() => {
  vi.useFakeTimers();
  navigation.path = "/";
  listeners = new Map(); storage = new Map(); scripts = [];
  location = { origin: ANALYTICS_ORIGIN, pathname: "/", href: ANALYTICS_ORIGIN + "/" };
  win = {
    location,
    addEventListener: (name: string, fn: (event: any) => void) => {
      if (!listeners.has("window:" + name)) listeners.set("window:" + name, new Set());
      listeners.get("window:" + name)!.add(fn);
    },
    removeEventListener: (name: string, fn: (event: any) => void) => listeners.get("window:" + name)?.delete(fn),
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("document", {
    visibilityState: "visible",
    createElement: () => ({}),
    head: { appendChild: (script: { src: string }) => scripts.push(script) },
    addEventListener: (name: string, fn: (event: any) => void) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
    },
    removeEventListener: (name: string, fn: (event: any) => void) => listeners.get(name)?.delete(fn),
  });
});
afterEach(() => {
  act(() => rendered?.unmount());
  rendered = undefined;
  vi.useRealTimers(); vi.unstubAllGlobals();
});

describe("always-on analytics on the page", () => {
  it("renders nothing and shows no notice, in the component or the footer", () => {
    mount();
    expect(rendered!.toJSON()).toBeNull();
    act(() => rendered!.unmount());
    act(() => { rendered = create(createElement(Footer)); });
    expect(rendered!.root.findAllByType("button").map(b => b.props.children)).not.toContain("Analytics preferences");
  });
  it("loads GA only after the page has been visible for the human delay", () => {
    (document as { visibilityState: string }).visibilityState = "hidden";
    render();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(scripts).toHaveLength(0);
    (document as { visibilityState: string }).visibilityState = "visible"; emit("visibilitychange", {});
    act(() => { vi.advanceTimersByTime(HUMAN_DELAY_MS - 1); });
    expect(scripts).toHaveLength(0);
    act(() => { vi.advanceTimersByTime(1); });
    expect(scripts.map(s => s.src)).toEqual(["https://www.googletagmanager.com/gtag/js?id=" + ID]);
    expect(events("human_visit")).toHaveLength(0);
    emit("window:mousemove", {});
    expect(events("human_visit")).toHaveLength(1);
  });
  it("sends interaction events and pauses collection on private routes", () => {
    mount();
    emit("click", { target: button("Compare models") });
    expect(events("ui_click").at(-1)[2]).toMatchObject({ ui_label: "Compare models", send_to: ID });
    emit("click", { target: null });
    emit("change", { target: { tagName: "TEXTAREA", closest: () => null } });
    expect(events()).toHaveLength(1);
    navigation.path = "/contribute/";
    act(() => rendered!.update(createElement(SiteAnalytics)));
    expect(win["ga-disable-" + ID]).toBe(true);
    emit("click", { target: button("Submit") });
    expect(events("ui_click")).toHaveLength(1);
    navigation.path = "/models/";
    act(() => rendered!.update(createElement(SiteAnalytics)));
    expect(win["ga-disable-" + ID]).toBe(false);
    expect(scripts).toHaveLength(1);
  });
  it("never lets measurement break the page", () => {
    mount();
    const broken = { closest: () => { throw new Error("detached"); } };
    expect(() => emit("click", { target: broken })).not.toThrow();
  });
  it("does not load on a private landing page, preview hosts, under privacy signals or an old refusal", () => {
    navigation.path = "/contribute/"; mount();
    expect(scripts).toHaveLength(0);
    act(() => rendered!.unmount()); rendered = undefined;
    navigation.path = "/"; location.origin = "https://preview.example"; mount();
    expect(scripts).toHaveLength(0);
    act(() => rendered!.unmount()); rendered = undefined;
    location.origin = ANALYTICS_ORIGIN; vi.stubGlobal("navigator", { globalPrivacyControl: true }); mount();
    expect(scripts).toHaveLength(0);
    act(() => rendered!.unmount()); rendered = undefined;
    vi.stubGlobal("navigator", {}); storage.set(CONSENT_KEY, stored("denied")); mount();
    expect(scripts).toHaveLength(0);
  });
  it("still loads when storage is unavailable", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); } });
    mount();
    expect(scripts).toHaveLength(1);
  });
});
