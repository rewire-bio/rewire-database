import { createElement } from "react";
import { act, create, ReactTestRenderer } from "react-test-renderer";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ANALYTICS_FRAME_ORIGIN, ANALYTICS_ORIGIN, CLIENT_KEY, CONSENT_KEY } from "../lib/analytics/privacy";

const navigation = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.path }));
let SiteAnalytics: typeof import("../components/SiteAnalytics").default;
let HUMAN_DELAY_MS = 0;
let Footer: typeof import("../components/Footer").default;
let rendered: ReactTestRenderer | undefined;
let listeners: Map<string, Set<(event: any) => void>>;
let storage: Map<string, string>;
let frames: { contentWindow: { postMessage: ReturnType<typeof vi.fn> } }[];
let focused = true;
const sent = (frame: { contentWindow: { postMessage: ReturnType<typeof vi.fn> } }, type: string) =>
  frame.contentWindow.postMessage.mock.calls.filter(([payload]) => payload.type === type);
let location: { origin: string; pathname: string; search: string; hash: string };
const stored = (choice: string) => JSON.stringify({ choice, at: Date.now() });
const emit = (name: string, event: unknown) => act(() => listeners.get(name)?.forEach(fn => fn(event)));
const iframe = () => rendered!.root.findAllByType("iframe");
function mount() {
  act(() => {
    rendered = create(createElement(SiteAnalytics), {
      createNodeMock: element => {
        if (element.type !== "iframe") return null;
        const frame = { contentWindow: { postMessage: vi.fn() } };
        frames.push(frame);
        return frame;
      },
    });
  });
  act(() => { vi.advanceTimersByTime(HUMAN_DELAY_MS); });
}
beforeAll(async () => {
  // Renderer and React are already loaded in test mode; only the site config
  // reads this environment. No browser or Google endpoint is contacted.
  await import("react/jsx-dev-runtime");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_GA_ID", "G-P0CLMZMKF8");
  ({ default: SiteAnalytics, HUMAN_DELAY_MS } = await import("../components/SiteAnalytics"));
  Footer = (await import("../components/Footer")).default;
  vi.stubEnv("NODE_ENV", "test");
});
afterAll(() => { vi.unstubAllEnvs(); });
beforeEach(() => {
  vi.useFakeTimers();
  navigation.path = "/";
  listeners = new Map(); storage = new Map(); frames = [];
  location = { origin: ANALYTICS_ORIGIN, pathname: "/", search: "?q=private", hash: "#private" };
  vi.stubGlobal("window", {
    location,
    addEventListener: (name: string, fn: (event: any) => void) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
    },
    removeEventListener: (name: string, fn: (event: any) => void) => listeners.get(name)?.delete(fn),
  });
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("document", {
    title: "Benchmark database", referrer: ANALYTICS_ORIGIN + "/contribute/?email=private",
    visibilityState: "visible", hasFocus: () => focused,
    addEventListener: (name: string, fn: (event: any) => void) => {
      if (!listeners.has("document:" + name)) listeners.set("document:" + name, new Set());
      listeners.get("document:" + name)!.add(fn);
    },
    removeEventListener: (name: string, fn: (event: any) => void) => listeners.get("document:" + name)?.delete(fn),
  });
  focused = true;
});
afterEach(() => {
  act(() => rendered?.unmount());
  rendered = undefined;
  vi.useRealTimers(); vi.unstubAllGlobals();
});

describe("always-on analytics and React navigation", () => {
  it("shows no notice or preferences control, in the component or the footer", () => {
    mount();
    expect(rendered!.root.findAllByType("button")).toHaveLength(0);
    expect(rendered!.root.findAllByType("section")).toHaveLength(0);
    act(() => rendered!.unmount());
    act(() => { rendered = create(createElement(Footer)); });
    expect(rendered!.root.findAllByType("button").map(button => button.props.children)).not.toContain("Analytics preferences");
  });
  it("loads nothing until the page has been visible for the human delay", () => {
    (document as { visibilityState: string }).visibilityState = "hidden";
    act(() => {
      rendered = create(createElement(SiteAnalytics), { createNodeMock: () => ({ contentWindow: { postMessage: vi.fn() } }) });
    });
    act(() => { vi.advanceTimersByTime(5000); });
    expect(iframe()).toHaveLength(0);
    (document as { visibilityState: string }).visibilityState = "visible"; emit("document:visibilitychange", {});
    act(() => { vi.advanceTimersByTime(HUMAN_DELAY_MS - 1); });
    expect(iframe()).toHaveLength(0);
    act(() => { vi.advanceTimersByTime(1); });
    expect(iframe()).toHaveLength(1);
  });
  it("counts a first visit and passes only public page data", () => {
    mount();
    expect(iframe()).toHaveLength(1);
    expect(iframe()[0].props.src).toBe(ANALYTICS_FRAME_ORIGIN + "/_analytics/");
    expect(iframe()[0].props.referrerPolicy).toBe("no-referrer");
    act(() => iframe()[0].props.onLoad());
    const [payload, target] = sent(frames.at(-1)!, "rewire-public-page").at(-1)!;
    expect(target).toBe(ANALYTICS_FRAME_ORIGIN);
    expect(payload).toMatchObject({ page: { location: ANALYTICS_ORIGIN + "/" }, referrer: "" });
    expect(JSON.stringify(payload)).not.toContain("private");
    expect(storage.get(CLIENT_KEY)).toBe(payload.clientId);
  });
  it("tells the frame only whether the page is visible and focused, and stops after a stored refusal", () => {
    mount();
    const frame = frames.at(-1)!;
    act(() => iframe()[0].props.onLoad());
    expect(sent(frame, "rewire-foreground").at(-1)).toEqual([{ type: "rewire-foreground", foreground: true }, ANALYTICS_FRAME_ORIGIN]);
    focused = false; emit("blur", {});
    expect(sent(frame, "rewire-foreground").at(-1)![0]).toEqual({ type: "rewire-foreground", foreground: false });
    focused = true; emit("focus", {});
    expect(sent(frame, "rewire-foreground").at(-1)![0].foreground).toBe(true);
    (document as { visibilityState: string }).visibilityState = "hidden"; emit("document:visibilitychange", {});
    expect(sent(frame, "rewire-foreground").at(-1)![0].foreground).toBe(false);
    const before = sent(frame, "rewire-foreground").length;
    emit("storage", { key: CONSENT_KEY, newValue: stored("denied") });
    emit("focus", {}); emit("document:visibilitychange", {});
    expect(sent(frame, "rewire-foreground")).toHaveLength(before);
  });
  it("sends a stop before teardown, deletes identity and waits for a trusted acknowledgement", () => {
    mount();
    const frame = frames.at(-1)!;
    emit("storage", { key: CONSENT_KEY, newValue: stored("denied") });
    expect(frame.contentWindow.postMessage).toHaveBeenCalledWith({ type: "rewire-stop" }, ANALYTICS_FRAME_ORIGIN);
    expect(storage.has(CLIENT_KEY)).toBe(false);
    expect(iframe()).toHaveLength(1);
    emit("message", { origin: "https://evil.example", source: frame.contentWindow, data: { type: "rewire-stopped" } });
    expect(iframe()).toHaveLength(1);
    emit("message", { origin: ANALYTICS_FRAME_ORIGIN, source: frame.contentWindow, data: { type: "rewire-stopped" } });
    expect(iframe()).toHaveLength(0);
  });
  it("tears down on timeout when a blocked frame cannot acknowledge", () => {
    mount(); emit("storage", { key: CONSENT_KEY, newValue: stored("denied") });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(iframe()).toHaveLength(0);
  });
  it("replaces a stopped frame when another tab's stored refusal is cleared again", () => {
    mount(); const oldFrame = frames.at(-1)!;
    emit("storage", { key: CONSENT_KEY, newValue: stored("denied") });
    emit("storage", { key: CONSENT_KEY, newValue: null });
    expect(frames.at(-1)).not.toBe(oldFrame);
    emit("message", { origin: ANALYTICS_FRAME_ORIGIN, source: oldFrame.contentWindow, data: { type: "rewire-stopped" } });
    expect(iframe()).toHaveLength(1);
  });
  it("remounts after BFCache and does not reuse an identity withdrawn while cached", () => {
    mount(); const oldId = storage.get(CLIENT_KEY); const oldFrame = frames.at(-1);
    emit("pageshow", { persisted: true });
    expect(frames.at(-1)).not.toBe(oldFrame);
    storage.set(CONSENT_KEY, stored("denied")); storage.delete(CLIENT_KEY);
    emit("pageshow", { persisted: true });
    expect(iframe()).toHaveLength(0);
    storage.delete(CONSENT_KEY);
    emit("pageshow", { persisted: true });
    expect(iframe()).toHaveLength(1);
    act(() => iframe()[0].props.onLoad());
    expect(storage.get(CLIENT_KEY)).not.toBe(oldId);
  });
  it("removes analytics on private navigation", () => {
    mount();
    navigation.path = "/contribute/"; location.pathname = navigation.path;
    act(() => rendered!.update(createElement(SiteAnalytics)));
    expect(rendered!.toJSON()).toBeNull();
  });
  it("still respects a refusal saved under the old opt-in banner", () => {
    storage.set(CONSENT_KEY, stored("denied")); mount();
    expect(iframe()).toHaveLength(0); expect(storage.has(CLIENT_KEY)).toBe(false);
  });
  it("does not mount on the contribution landing page, preview hosts, or under browser privacy signals", () => {
    navigation.path = "/contribute/"; location.pathname = navigation.path; mount();
    expect(rendered!.toJSON()).toBeNull();
    act(() => rendered!.unmount()); rendered = undefined;
    navigation.path = "/"; location.pathname = "/"; location.origin = "https://preview.example"; mount();
    expect(rendered!.toJSON()).toBeNull();
    act(() => rendered!.unmount()); rendered = undefined;
    location.origin = ANALYTICS_ORIGIN; vi.stubGlobal("navigator", { globalPrivacyControl: true }); mount();
    expect(iframe()).toHaveLength(0);
  });
});
