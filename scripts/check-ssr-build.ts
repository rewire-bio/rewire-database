import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { createCatalogueQuery, type CatalogueSnapshot } from "../shared/omics/catalogue-query";
import { getLiterature } from "../lib/benchmark-literature";
import { DOMAINS } from "../lib/benchmark-catalog";
import { recordHref, recordRouteKinds, type OmicsRecord } from "../lib/omics";
import { recordIsIndexable, recordSearchMetadata } from "../lib/catalogue-seo";
import { recordBreadcrumbs } from "../lib/catalogue-sharing";
import { catalogueIndexPaths, withoutVerifiedAliases } from "../lib/catalogue-index";
import { recordPageMetadata } from "../lib/record-page";
import { localRecordPage } from "../lib/record-page-local";
import { resultPageTitle } from "../lib/result-labels";
import { liveRecordPageSource, type ResultRecordPage } from "../lib/record-pages";
import { getResearch } from "../shared/omics/research";
import { contestedPaths } from "../lib/discrepancies";
import { PRIMARY_USE_CASE_PATHS } from "../lib/sitemap";
import { downloadLocations, downloadUrls } from "./download-locations.mjs";
import { checkPageMetadata, checkSitemap, checkSitemapIndex, checkSocialImage } from "./seo/check-page-metadata";
import { utilityPageMetadataContracts } from "./seo/utility-page-metadata";
import { verifyContributionExport } from "./omics/contribution-export";
import { verifyReleaseData } from "./check-release-data";
import { cacheableRequest, storableResponse } from "../cloudflare/page-cache.mjs";

/**
 * Production check of the assembled frontend, run the way Cloud Run runs it:
 * the container entrypoint reading the prepared release file. Expected
 * metadata comes from the release's catalogue.json, independently of the
 * prepared file the server reads. By default it renders a bounded representative sample: one page
 * per kind and alias segment, index, utility, private, download, failure and
 * SEO cases, plus the release data checks. --full renders every record page
 * as an optional audit; it is not part of publication.
 */
const full = process.argv.includes("--full");
// scripts/build-web.mjs OUTPUT and ENTRYPOINT (that module has top-level await).
const OUTPUT = "build/web", ENTRYPOINT = "runtime/scripts/server-entry.mjs";
const SERVER_NODE_FLAGS = ["--max-old-space-size=768"];
const MAX_USE_CASE_HTML_BYTES = 3_000_000;
const PORT = 8793;
const ORIGIN = "https://benchmarks.rewirebio.io";
export const SSR_ORIGIN = `http://127.0.0.1:${PORT}`;
const FRONTEND = "0".repeat(40);
export const fetchLocal = (pathname: string, headers: Record<string, string> = {}) =>
  fetch(new URL(pathname, SSR_ORIGIN), { headers, redirect: "manual", signal: AbortSignal.timeout(60_000) });
const origin = SSR_ORIGIN;
const get = fetchLocal;

/** Starts the built standalone server on SSR_ORIGIN, waits for readiness, and stops it afterward. */
export async function withBuiltServer<T>(run: (baseOrigin: string) => Promise<T>): Promise<T> {
  // The Dockerfile's heap cap, so the check renders under production memory limits.
  const server = spawn(process.execPath, [...SERVER_NODE_FLAGS, path.join(OUTPUT, ENTRYPOINT)], {
    stdio: ["ignore", "inherit", "inherit"], detached: process.platform !== "win32",
    // The checks run long synchronous steps (the sitemap inventory) between requests. Keep idle
    // connections open past them, so the next request does not race the server closing its socket.
    // NODE_OPTIONS is cleared so the runner's large heap does not override the cap above.
    env: { ...process.env, NODE_OPTIONS: "", NODE_ENV: "production", PORT: String(PORT), HOSTNAME: "127.0.0.1", REWIRE_DATA_ROOT: "",
      REWIRE_FRONTEND_VERSION: FRONTEND, KEEP_ALIVE_TIMEOUT: "120000" },
  });
  try {
    const deadline = Date.now() + 120_000;
    for (;;) {
      if (server.exitCode !== null) throw new Error(`Frontend server exited (${server.exitCode})`);
      try { if ((await get("/release-manifest.json")).status === 200) break; } catch { /* starting */ }
      if (Date.now() > deadline) throw new Error("Frontend server did not start");
      await sleep(250);
    }
    return await run(origin);
  } finally {
    try { process.kill(-server.pid!, "SIGTERM"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
  }
}

async function main() {
  const release = verifyReleaseData();
  console.log(JSON.stringify({ release_data: release.summary }));
  const catalogue = release.catalogue as CatalogueSnapshot;
  const live = catalogue.records.filter((record) => record.status !== "excluded");
  const firstOf = (kind: string) => live.find((record) => record.kind === kind)!;
  await withBuiltServer(async () => {
    await checkUseCaseIndexTime();
    await checkContracts(catalogue.release_id, firstOf);
    const sitemap = await readSitemap();
    checkSitemapInventory(catalogue, sitemap.urls);
    assert.deepEqual(checkSocialImage("public"), []);
    const failures: string[] = [];
    let rendered = 0;
    const html = async (pathname: string) => {
      const response = await get(pathname);
      assert.equal(response.status, 200, `${pathname}: HTTP ${response.status}`);
      rendered++;
      return response.text();
    };
    // Record pages: every kind and every alias segment, with full SEO contracts.
    const byId = new Map(live.map((record) => [record.id, record]));
    const samples = new Map<string, OmicsRecord>();
    for (const record of live)
      for (const kind of recordRouteKinds(record)) {
        const key = `${kind}:${kind === record.kind ? "canonical" : "alias"}`;
        if (full || !samples.has(key)) samples.set(full ? `${kind}:${record.id}` : key, record);
      }
    const queue = [...samples.entries()];
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const [key, record] = item;
        const kind = key.split(":")[0];
        const pathname = kind === record.kind ? recordHref(record) : `/database/${kind}/${record.id}/`;
        const prepared = kind === "result" || kind === "evaluation" ? localRecordPage(kind, record.id)! : null;
        const metadata = prepared ? recordPageMetadata(prepared) : recordSearchMetadata(byId.get(record.id)!, live);
        // Result pages name the measurement (metric, tool, dataset) rather than the record's slug.
        const crumb = prepared?.route_kind === "result" ? resultPageTitle(prepared as ResultRecordPage) : undefined;
        const page = await html(pathname);
        failures.push(...checkPageMetadata(page, {
          path: pathname, canonical: String(metadata.alternates!.canonical), title: String(metadata.title), description: String(metadata.description),
          indexable: recordIsIndexable(record), inSitemap: kind === record.kind && recordIsIndexable(record), social: true, breadcrumbs: recordBreadcrumbs(record, crumb),
        }, sitemap.urls));
        if (!page.includes('id="evidence"')) failures.push(`Missing evidence table: ${pathname}`);
      }
    }));
    // Index, curated and utility pages.
    for (const contract of utilityPageMetadataContracts) failures.push(...checkPageMetadata(await html(contract.path), contract, sitemap.urls));
    const home = await html("/");
    failures.push(...checkPageMetadata(home, { path: "/", canonical: `${ORIGIN}/`, indexable: true, inSitemap: true, social: true, website: true }, sitemap.urls));
    assert.ok(home.includes('id="mfass-v1"') && home.includes('href="/use-cases/"'), "Home navigation");
    for (const pathname of ["/models/", "/models/page/2/", "/models/reach/", "/benchmarks/", "/evidence/", "/coverage/", "/use-cases/",
      "/investigations/", "/contested/", "/runs/mfass-v2/", "/updates/", "/agents/", "/agents/api/", "/licence/", "/independence/",
      ...contestedPaths().slice(0, 1),
      ...getResearch(catalogue).investigations.slice(0, 1).map((report) => `/investigations/${report.id}/`)])
      assert.match(await html(pathname), new RegExp(`<link rel="canonical" href="https://benchmarks\\.rewirebio\\.io${pathname}"`), pathname);
    // Every use-case page and primary alias must render within the HTML ceiling.
    const useCasePaths = [...new Set([...useCaseSlugs(catalogue).map((slug) => `/use-cases/${slug}/`), ...PRIMARY_USE_CASE_PATHS])];
    const useCaseSizes: { path: string; bytes: number }[] = [];
    for (const pathname of useCasePaths) {
      const page = await html(pathname);
      assert.match(page, new RegExp(`<link rel="canonical" href="https://benchmarks\\.rewirebio\\.io${pathname}"`), pathname);
      const bytes = Buffer.byteLength(page);
      useCaseSizes.push({ path: pathname, bytes });
      if (bytes > MAX_USE_CASE_HTML_BYTES)
        failures.push(`Use-case page exceeds ${MAX_USE_CASE_HTML_BYTES} bytes: ${pathname} (${bytes} bytes)`);
    }
    useCaseSizes.sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path));
    if (useCaseSizes.length) {
      console.log(JSON.stringify({ use_case_pages: useCaseSizes.length, max_use_case_html_bytes: useCaseSizes[0] }));
      for (const entry of useCaseSizes) console.log(`  ${entry.bytes}\t${entry.path}`);
    }
    for (const pathname of ["/literature/", `/${DOMAINS[0].id}/`, `/literature/papers/${getLiterature().papers[0].id}/`])
      assert.match(await html(pathname), /<link rel="canonical" href="https:\/\/benchmarks\.rewirebio\.io\//, pathname);
    assert.match(await (await get("/updates/feed.xml")).text(), /<feed/);
    // Discrepancies between studies come from the prepared file alone (contract 3.3); older files have none.
    if (!contestedPaths().length) assert.match(await html("/contested/"), /No discrepancy data in this release/);
    verifyContributionExport(await html("/contribute/"), process.env.NEXT_PUBLIC_OMICS_CONTRIBUTIONS_ENABLED);
    assert.deepEqual(failures, [], "Rendered pages must meet their search and evidence contracts");
    console.log(`SSR checks passed: ${rendered} pages rendered (${full ? "full corpus" : "representative sample"}).`);
  });
}

/** Identity, cache opt-in, failure semantics, downloads, receipts and private routes. */
async function checkContracts(release: string, firstOf: (kind: string) => OmicsRecord) {
  const home = await get("/");
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("x-rewire-frontend"), FRONTEND);
  assert.equal(home.headers.get("x-rewire-data-release"), release);
  assert.equal(home.headers.get("x-rewire-edge-cache"), "public");
  const chunk = (await home.text()).match(/(?:src|href)="([^"\s]*\/_next\/static\/[^"\s]+\.js)"/);
  assert.ok(chunk, "Home must reference a JavaScript chunk");
  const asset = await get(chunk[1].replaceAll("&amp;", "&"));
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get("content-type") || "", /javascript/);
  assert.equal(asset.headers.get("x-rewire-data-release"), release);
  assert.equal((await get("/", { cookie: "a=1" })).headers.get("x-rewire-edge-cache"), null, "Cookie requests are never cache-eligible");
  for (const kind of ["result", "evaluation"] as const) {
    const pathname = `/database/${kind}/${firstOf(kind).id}/`;
    const page = await get(pathname);
    assert.equal(page.status, 200, pathname);
    assert.ok((await page.text()).includes(release), `${pathname}: release identity`);
    // Next removes RSC headers before middleware, so the origin cannot tell these
    // apart. The Worker refuses them by request headers and by this content type.
    const rsc = await get(pathname, { RSC: "1" });
    assert.match(rsc.headers.get("content-type") || "", /text\/x-component/);
    assert.equal(storableResponse(rsc, { frontend: FRONTEND, release }), false, "RSC payloads are never stored at the edge");
    assert.equal(cacheableRequest(new Request(`https://benchmarks.rewirebio.io${pathname}`, { headers: { RSC: "1" } })), false);
  }
  assert.equal((await get("/database/result/no-such-record-anywhere/")).status, 404);
  assert.equal((await get(`/database/evaluation/${firstOf("result").id}/`)).status, 404, "Wrong kind is a 404");
  assert.equal((await get("/database/model/no-such-record-anywhere/")).status, 404);
  const urls = downloadUrls(downloadLocations(JSON.parse(fs.readFileSync("benchmark-data.lock.json", "utf8")),
    fs.readFileSync("workbench/benchmark-data/website/manifest.json")));
  for (const download of [`/omics/releases/${release}/records.jsonl`, "/benchmark-literature/results.csv"]) {
    const redirect = await get(download);
    assert.equal(redirect.status, 307, download);
    assert.equal(redirect.headers.get("location"), urls.get(download));
  }
  assert.equal((await get("/omics/releases/invented/records.jsonl")).status, 404);
  assert.deepEqual(Buffer.from(await (await get("/release-manifest.json")).arrayBuffer()), fs.readFileSync("public/omics/manifest.json"));
  assert.equal((await get("/deployment.json")).status, 404, "Unpublished builds carry no receipt");
  // Agent entry points: the setup page, the plain-text guides and the knowledge-graph alias.
  assert.equal((await get("/agents/")).status, 200, "Agent setup page");
  for (const guide of ["/llms.txt", "/agents.md"]) {
    const response = await get(guide);
    assert.equal(response.status, 200, guide);
    assert.match(await response.text(), /plugin install bio-model-benchmarks/, guide);
  }
  await checkPublicApi(release);
  const kg = await get("/agents/kg.tar.gz");
  assert.equal(kg.status, 302, "Knowledge-graph alias redirects");
  assert.match(kg.headers.get("location") || "", /\/releases\/download\/kg\/\d{4}-\d{2}-\d{2}-[a-f0-9]{12}\/kg-\d{4}-\d{2}-\d{2}-[a-f0-9]{12}\.tar\.gz$/);
  const contribute = await get("/contribute/");
  assert.match(contribute.headers.get("cache-control") || "", /no-store/);
  assert.equal(contribute.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.equal(contribute.headers.get("x-rewire-edge-cache"), null);
}

/**
 * The read-only JSON API over HTTP, as the Worker reaches it: the routing Next does itself (the
 * slash redirect), the headers the edge cache depends on, and one answer of each endpoint.
 */
async function checkPublicApi(release: string) {
  const identity = { frontend: FRONTEND, release };
  const read = async (pathname: string) => {
    const response = await get(pathname);
    assert.equal(response.status, 200, pathname);
    assert.match(response.headers.get("content-type") || "", /^application\/json/, pathname);
    assert.equal(response.headers.get("access-control-allow-origin"), "*", pathname);
    assert.equal(response.headers.get("cache-control"), "public, max-age=300", pathname);
    assert.equal(response.headers.get("x-rewire-data-release"), release, pathname);
    assert.equal(storableResponse(response, identity, pathname.split("?")[0]), true, `${pathname}: stored at the edge under the release`);
    return await response.json() as unknown;
  };
  const answer = async <T>(pathname: string) => {
    const body = await read(pathname) as { release: { id: string }; licence: { statement: string }; citation: string; data: T };
    assert.equal(body.release.id, release, pathname);
    assert.ok(body.licence.statement && body.citation.includes(release), `${pathname}: licence and citation`);
    return body.data;
  };
  const slashless = await get("/api/v1/models");
  assert.equal(slashless.status, 308, "An address without the slash is redirected");
  assert.equal(new URL(slashless.headers.get("location")!, origin).pathname, "/api/v1/models/");
  const index = await answer<{ endpoints: { path: string }[] }>("/api/v1/");
  const spec = await read("/api/v1/openapi.json") as { openapi: string; paths: Record<string, unknown> };
  assert.equal(spec.openapi, "3.1.0");
  assert.deepEqual(index.endpoints.map((e) => e.path).sort(), Object.keys(spec.paths).filter((p) => p !== "/openapi.json").map((p) => `/api/v1${p}`).sort());
  const models = await answer<{ id: string }[]>("/api/v1/models/?limit=2");
  assert.equal(models.length, 2);
  assert.equal((await answer<{ id: string }>(`/api/v1/models/${models[0].id}/`)).id, models[0].id);
  assert.ok(Array.isArray((await answer<{ results: unknown[] }>(`/api/v1/models/${models[0].id}/results/?limit=2`)).results));
  assert.ok((await answer<unknown[]>("/api/v1/benchmarks/?limit=2")).length > 0);
  const useCases = await answer<{ slug: string }[]>("/api/v1/use-cases/");
  assert.ok(useCases.length > 0);
  const board = await answer<{ use_case_slug: string }>(`/api/v1/use-cases/${useCases[0].slug}/board/`);
  assert.equal(board.use_case_slug, useCases[0].slug);
  const contested = await answer<{ findings: { id: string }[] }>("/api/v1/contested/?limit=1");
  for (const finding of contested.findings)
    assert.equal((await answer<{ finding: { id: string } }>(`/api/v1/contested/${finding.id}/`)).finding.id, finding.id);
  for (const [pathname, status] of [["/api/v1/models/?unknown=1", 400], ["/api/v1/models/no-such-model/", 404], ["/api/v1/nothing/", 404],
    ["/api/v1/models/?release_id=2000-01-01-000000000000", 404]] as const) {
    const response = await get(pathname);
    assert.equal(response.status, status, pathname);
    assert.equal(response.headers.get("cache-control"), "no-store", pathname);
    assert.equal(storableResponse(response, identity, pathname.split("?")[0]), false, `${pathname}: errors are never stored`);
  }
  assert.equal((await fetch(new URL("/api/v1/models/", origin), { method: "POST", redirect: "manual" })).status, 405, "The API is read-only");
}

/** /use-cases/ summarises every use case. A cold server builds that once; every later
 * request must reuse it. Measured first, before other pages warm the use-case data.
 * The bounds leave room for a slower CI runner; locally the two requests take about
 * 1.3 s and 0.02 s. */
async function checkUseCaseIndexTime() {
  for (const [label, limit] of [["cold", 20_000], ["warm", 2_000]] as const) {
    const started = Date.now();
    const response = await get("/use-cases/");
    assert.equal(response.status, 200, `/use-cases/ (${label})`);
    await response.arrayBuffer();
    const elapsed = Date.now() - started;
    console.log(JSON.stringify({ use_case_index_ms: { [label]: elapsed } }));
    assert.ok(elapsed <= limit, `/use-cases/ (${label}) took ${elapsed} ms; the limit is ${limit} ms`);
  }
}

/** Follows the index at /sitemap.xml and gathers every file's URLs; no URL may appear twice. */
async function readSitemap() {
  const index = checkSitemapIndex(await (await get("/sitemap.xml")).text());
  assert.deepEqual(index.failures, []);
  const urls = new Set<string>();
  for (const file of index.files) {
    const response = await get(file);
    assert.equal(response.status, 200, file);
    const part = checkSitemap(await response.text());
    assert.deepEqual(part.failures, [], file);
    for (const url of part.urls) {
      assert.ok(!urls.has(url), `Sitemap lists ${url} twice`);
      urls.add(url);
    }
  }
  assert.equal((await get(`/sitemap/${index.files.length}.xml`)).status, 404, "Sitemap files past the index");
  return { urls };
}

/** Use-case slugs from the release's published use-case file, independent of the prepared file the server reads. */
function useCaseSlugs(catalogue: CatalogueSnapshot): string[] {
  if (!catalogue.coverage.use_cases) return [];
  const file = JSON.parse(fs.readFileSync(`public/omics/releases/${catalogue.release_id}/use-cases.json`, "utf8")) as { use_cases: { slug: string }[] };
  return file.use_cases.map((entry) => entry.slug).sort();
}

/** The sitemap lists exactly the indexable canonical pages of the pinned release. */
function checkSitemapInventory(catalogue: CatalogueSnapshot, urls: Set<string>) {
  const verified = liveRecordPageSource(createCatalogueQuery(catalogue)).verifiedAssociation;
  const nonExcludedModels = catalogue.records.filter((record) => record.kind === "model" && record.status !== "excluded");
  const nonAliasModels = withoutVerifiedAliases(nonExcludedModels, verified);
  const keptModelIds = new Set(nonAliasModels.map((record) => record.id));
  const aliasModelIds = new Set(
    nonExcludedModels.filter((record) => !keptModelIds.has(record.id)).map((record) => record.id),
  );
  const expected = new Set([
    "/", "/runs/mfass-v2/", "/evidence/", "/evidence/intake/", "/agents/", "/agents/api/", "/coverage/", "/updates/", "/licence/", "/independence/", "/use-cases/", "/models/reach/",
    ...PRIMARY_USE_CASE_PATHS,
    "/investigations/",
    ...getResearch(catalogue).investigations.map((report) => `/investigations/${report.id}/`),
    "/contested/", ...contestedPaths(),
    ...useCaseSlugs(catalogue).map((slug) => `/use-cases/${slug}/`),
    ...catalogueIndexPaths(nonAliasModels),
    ...catalogue.records.filter((record) => recordIsIndexable(record) && !aliasModelIds.has(record.id)).map(recordHref),
  ].map((pathname) => ORIGIN + pathname));
  assert.deepEqual([...urls].filter((url) => !expected.has(url)), [], "Unexpected sitemap URLs");
  assert.deepEqual([...expected].filter((url) => !urls.has(url)), [], "Missing sitemap URLs");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error); process.exitCode = 1; });
}
