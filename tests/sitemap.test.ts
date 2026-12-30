import { describe, expect, it, vi } from "vitest";
import lock from "../benchmark-data.lock.json";
import { checkSitemap, checkSitemapIndex } from "../scripts/seo/check-page-metadata";
import { SITEMAP_CHUNK_SIZE, sitemapChunkCount, sitemapChunkXml, sitemapEntries, sitemapIndexXml } from "../lib/sitemap";

vi.mock("../lib/use-cases-build", () => ({ buildUseCases: () => { throw new Error("The sitemap must not load use-case evidence"); } }));

const origin = "https://benchmarks.rewirebio.io";
// The pinned release's date: adopting a release changes it.
const releaseDate = lock.release_id.slice(0, 10);

describe("chunked sitemap", () => {
  it("splits the release's pages into consecutive files listed by one index, each URL exactly once", () => {
    const entries = sitemapEntries();
    const chunks = sitemapChunkCount(entries);
    expect(chunks).toBe(Math.ceil(entries.length / SITEMAP_CHUNK_SIZE));
    const index = checkSitemapIndex(sitemapIndexXml(chunks));
    expect(index.failures).toEqual([]);
    expect(index.files).toHaveLength(chunks);
    const urls: string[] = [];
    for (let file = 0; file < chunks; file++) {
      const part = checkSitemap(sitemapChunkXml(entries, file)!);
      expect(part.failures).toEqual([]);
      expect(part.urls.size).toBeLessThanOrEqual(SITEMAP_CHUNK_SIZE);
      urls.push(...part.urls);
    }
    expect(urls).toEqual(entries.map((entry) => origin + entry.path));
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toContain(`${origin}/use-cases/`);
    expect(urls).toContain(`${origin}/use-cases/structure-prediction/`);
    expect(urls).toContain(`${origin}/use-cases/variant-effect/`);
    expect(urls).toContain(`${origin}/use-cases/protein-design/`);
    expect(urls).toContain(`${origin}/use-cases/transcriptomics/`);
    expect(urls).toContain(`${origin}/use-cases/genomic-grammar/`);
    for (const entry of entries) {
      expect(entry.lastModified).toBe(releaseDate);
    }
  });
  it("excludes verified alias_of model records from the sitemap", async () => {
    const { buildCatalogue } = await import("../lib/catalogue-build");
    const { query } = buildCatalogue();
    const models = query.recordsOfKind("model").filter((record) => record.status !== "excluded");
    const verifiedAlias = models.find((record) =>
      record.links.some((link) => link.relation === "alias_of" && models.some((t) => t.id === link.target_id) && query.verifiedAssociation(record.id, "alias_of", link.target_id)));
    if (verifiedAlias) {
      const paths = new Set(sitemapEntries().map((entry) => entry.path));
      expect(paths.has(`/database/model/${encodeURIComponent(verifiedAlias.id)}/`)).toBe(false);
    }
  });
  it("lists only landing pages, never single results, evaluations, configurations or sources", () => {
    const kinds = new Set(sitemapEntries().flatMap(({ path }) => /^\/database\/([^/]+)\//.exec(path)?.[1] ?? []));
    for (const thin of ["result", "evaluation", "configuration", "source", "protocol", "dataset_subset", "baseline", "evaluator", "claim", "use_case"])
      expect(kinds.has(thin), thin).toBe(false);
    expect(kinds.has("model")).toBe(true);
    expect(kinds.has("benchmark")).toBe(true);
  });
  it("has no file past the last chunk and escapes XML", () => {
    expect(sitemapChunkXml([{ path: "/" }], 1)).toBeNull();
    expect(sitemapChunkXml([{ path: "/" }], -1)).toBeNull();
    expect(sitemapChunkXml([{ path: "/?a=1&b=2" }], 0)).toContain("/?a=1&amp;b=2");
    expect(sitemapChunkCount([])).toBe(1);
  });
  it("serves the index and the files as XML, and 404 for anything else", async () => {
    const { GET: index } = await import("../app/sitemap.xml/route");
    const { GET: file } = await import("../app/sitemap/[file]/route");
    const response = index();
    expect(response.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(checkSitemapIndex(await response.text()).failures).toEqual([]);
    expect((file(new Request(`${origin}/sitemap/0.xml`), { params: { file: "0.xml" } })).status).toBe(200);
    for (const bad of ["00.xml", "1.json", "-1.xml", "999.xml"])
      expect(file(new Request(`${origin}/sitemap/${bad}`), { params: { file: bad } }).status, bad).toBe(404);
  });
});
