import { describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { checkPrepared, checkReceipt } from "../scripts/server-entry.mjs";
import { renderFiles } from "../scripts/build-web.mjs";
import { fetchServingData, verifyExtracted, verifyServing } from "../scripts/fetch-serving-data.mjs";
import { middleware } from "../middleware";
import { downloadRedirect } from "../lib/download-map";
import { GET as receiptRoute } from "../app/deployment.json/route";
import { assetUrl, usesReleaseAssets } from "../scripts/release-assets.mjs";
import lock from "../benchmark-data.lock.json";

const sha = (bytes: Buffer | string) => crypto.createHash("sha256").update(bytes).digest("hex");
const FRONTEND = "c".repeat(40);

describe("frontend origin identity, downloads and receipts", () => {
  const pin = { ...lock };
  const call = (url: string, init: RequestInit = {}) => {
    vi.stubEnv("REWIRE_FRONTEND_VERSION", FRONTEND);
    vi.stubEnv("REWIRE_DATA_RELEASE", pin.release_id);
    try { return middleware(new NextRequest(new URL(url, "https://origin.test"), init as never)); }
    finally { vi.unstubAllEnvs(); }
  };

  it("stamps every response with the image and runtime data identity", () => {
    const response = call("/database/result/x/");
    expect(response.headers.get("x-rewire-frontend")).toBe(FRONTEND);
    expect(response.headers.get("x-rewire-data-release")).toBe(pin.release_id);
    expect(response.headers.get("x-rewire-edge-cache")).toBe("public");
  });
  // RSC headers never reach middleware in a running server; the Worker refuses those requests.
  it.each([
    ["a cookie", { headers: { cookie: "a=1" } }],
    ["an authorization header", { headers: { authorization: "Bearer x" } }],
    ["a POST", { method: "POST" }],
  ])("does not opt %s into the edge cache", (_name, init) => {
    expect(call("/models/", init).headers.get("x-rewire-edge-cache")).toBeNull();
  });
  it("never opts private paths in", () => {
    for (const url of ["/contribute/", "/_analytics/", "/models/?_rsc=1", "/deployment.json", "/omics/manifest.json"])
      expect(call(url).headers.get("x-rewire-edge-cache")).toBeNull();
  });
  it("redirects listed downloads to the exact pinned source and 404s anything else", () => {
    const path = `/omics/releases/${pin.release_id}/records.jsonl`;
    const found = downloadRedirect(path, new Request(`https://origin.test${path}?download=1`));
    expect(found.status).toBe(307);
    const source = usesReleaseAssets(pin) ? assetUrl(pin, `public${path}`)
      : `https://raw.githubusercontent.com/${pin.repository}/${pin.revision}/data/omics/releases/${pin.release_id}/records.jsonl.gz`;
    expect(found.headers.get("location")).toBe(`${source}?download=1`);
    expect(found.headers.get("cache-control")).toBe("no-store");
    for (const missing of [`${path}.gz`, "/omics/releases/invented/records.jsonl"])
      expect(downloadRedirect(missing, new Request(`https://origin.test${missing}`)).status).toBe(404);
  });
  it("serves its publication receipt uncached, and none without one", async () => {
    vi.stubEnv("REWIRE_DEPLOYMENT_RECEIPT", JSON.stringify({ release_id: pin.release_id }));
    const response = receiptRoute();
    vi.unstubAllEnvs();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).release_id).toBe(pin.release_id);
    expect(receiptRoute().status).toBe(404);
  });
  it("refuses a deployment receipt for another image or data pin", () => {
    const manifest = Buffer.from("{}");
    const receipt = { frontend_version: FRONTEND, release_id: pin.release_id, producer_repository: pin.repository, producer_revision: pin.revision,
      producer_manifest_sha256: pin.manifest_sha256, manifest_sha256: sha(manifest) };
    expect(checkReceipt(receipt, pin, FRONTEND, manifest)).toBe(receipt);
    expect(() => checkReceipt({ ...receipt, frontend_version: "d".repeat(40) }, pin, FRONTEND, manifest)).toThrow();
    expect(() => checkReceipt({ ...receipt, producer_revision: "e".repeat(40) }, pin, FRONTEND, manifest)).toThrow();
    expect(() => checkReceipt(receipt, pin, FRONTEND, Buffer.from("changed"))).toThrow();
  });
});

describe("embedded prepared release", () => {
  const serving = verifyServing(lock);
  it("starts only with the pinned release in a supported contract", () => {
    const file = path.join("serving", serving.file);
    expect(checkPrepared(file, lock).release_id).toBe(lock.release_id);
    expect(() => checkPrepared(file, { ...lock, release_id: "2000-01-01-000000000000" })).toThrow("not the pinned");
  });
  it("accepts contract majors 2 and 3 and refuses any other", () => {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "rewire-contract-"));
    try {
      for (const [version, accepted] of [["2.0", true], ["3.0", true], ["3.1", true], ["1.0", false], ["4.0", false]] as const) {
        const file = path.join(root, `${version}.sqlite`);
        const db = new DatabaseSync(file);
        db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)");
        db.prepare("INSERT INTO meta VALUES (?, ?), (?, ?)").run("release_id", lock.release_id, "serving_contract_version", version);
        db.close();
        if (accepted) expect(checkPrepared(file, lock).serving_contract_version).toBe(version);
        else expect(() => checkPrepared(file, lock)).toThrow("Unsupported prepared contract");
      }
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it("refuses a lock without a serving pin for its own release", () => {
    expect(() => verifyServing({ ...lock, serving: undefined })).toThrow("serving");
    expect(() => verifyServing({ ...lock, serving: { ...serving, tag: "serving/2000-01-01-000000000000" } })).toThrow("serving");
  });
  it("downloads the pinned file once and refuses altered bytes", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "rewire-serving-"));
    try {
      const body = Buffer.from("prepared release bytes");
      const pinned = { ...lock, serving: { ...serving, sha256: sha(body) }, extracted: undefined };
      fs.writeFileSync(path.join(root, "benchmark-data.lock.json"), JSON.stringify(pinned));
      const fetchImpl = vi.fn(async () => new Response(body));
      const file = await fetchServingData({ root, fetchImpl: fetchImpl as never });
      expect(fs.readFileSync(file)).toEqual(body);
      expect(String((fetchImpl.mock.calls[0] as unknown[])[0])).toBe(`https://github.com/${lock.repository}/releases/download/${serving.tag}/${serving.file}`);
      await fetchServingData({ root, fetchImpl: fetchImpl as never });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      fs.rmSync(file);
      await expect(fetchServingData({ root, fetchImpl: (async () => new Response("altered")) as never })).rejects.toThrow("differs from the lock");
      expect(fs.readdirSync(path.join(root, "serving"))).toEqual([]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it("takes an extracted-data pin of its own shape only, and none at all is fine", () => {
    const extracted = { tag: "extracted/2026-12-25-aaaaaaaaaaaa", file: "extracted-2026-12-25-aaaaaaaaaaaa.sqlite", sha256: "e".repeat(64) };
    const bare = { ...lock, extracted: undefined };
    expect(verifyExtracted(bare)).toBeNull();
    expect(verifyExtracted(lock)).toEqual((lock as { extracted?: unknown }).extracted ?? null);
    expect(verifyExtracted({ ...lock, extracted })).toEqual(extracted);
    for (const wrong of [null, { ...extracted, tag: "serving/2026-12-25-aaaaaaaaaaaa" }, { ...extracted, file: "catalogue-2026-12-25-aaaaaaaaaaaa.sqlite" },
      { ...extracted, sha256: "e" }, { ...extracted, tag: "extracted/latest", file: "extracted-latest.sqlite" }, { ...extracted, url: "https://elsewhere.test/x" }])
      expect(() => verifyExtracted({ ...lock, extracted: wrong })).toThrow("extracted");
    expect(renderFiles({ ...lock, extracted }, os.tmpdir())).toContain(`extracted/${extracted.file}`);
    expect(renderFiles(bare, os.tmpdir()).some((name: string) => name.startsWith("extracted/"))).toBe(false);
  });
  it("downloads the pinned extracted data beside the prepared file, and drops it when the pin goes", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "rewire-extracted-"));
    try {
      const prepared = Buffer.from("prepared release bytes");
      const data = Buffer.from("extracted data bytes");
      const extracted = { tag: "extracted/2026-12-25-aaaaaaaaaaaa", file: "extracted-2026-12-25-aaaaaaaaaaaa.sqlite", sha256: sha(data) };
      const pinned = { ...lock, serving: { ...serving, sha256: sha(prepared) }, extracted };
      fs.writeFileSync(path.join(root, "benchmark-data.lock.json"), JSON.stringify(pinned));
      fs.mkdirSync(path.join(root, "extracted"));
      fs.writeFileSync(path.join(root, "extracted", "extracted-2026-12-01-bbbbbbbbbbbb.sqlite"), "an earlier pin");
      const fetchImpl = vi.fn(async (url: string) => new Response(String(url).includes("/extracted/") ? data : prepared));
      await fetchServingData({ root, fetchImpl: fetchImpl as never });
      expect(fetchImpl.mock.calls.map((c) => String(c[0]))).toContain(`https://github.com/${lock.repository}/releases/download/${extracted.tag}/${extracted.file}`);
      expect(fs.readdirSync(path.join(root, "extracted"))).toEqual([extracted.file]);
      expect(fs.readFileSync(path.join(root, "extracted", extracted.file))).toEqual(data);
      await fetchServingData({ root, fetchImpl: fetchImpl as never });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      fs.writeFileSync(path.join(root, "benchmark-data.lock.json"), JSON.stringify({ ...pinned, extracted: { ...extracted, sha256: "0".repeat(64) } }));
      await expect(fetchServingData({ root, fetchImpl: fetchImpl as never })).rejects.toThrow("differs from the lock");
      fs.writeFileSync(path.join(root, "benchmark-data.lock.json"), JSON.stringify({ ...pinned, extracted: undefined }));
      await fetchServingData({ root, fetchImpl: fetchImpl as never });
      expect(fs.readdirSync(path.join(root, "extracted"))).toEqual([]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
