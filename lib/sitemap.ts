import { recordIsIndexable } from "./catalogue-seo";
import { recordHref } from "./omics";
import { catalogueIndexPaths, indexSource } from "./catalogue-index";
import { buildCatalogue } from "./catalogue-build";
import { contestedPaths } from "./discrepancies";

export const SITEMAP_ORIGIN = "https://benchmarks.rewirebio.io";
/** URLs per sitemap file; the protocol allows 50,000. */
export const SITEMAP_CHUNK_SIZE = 10_000;

export type SitemapEntry = { path: string; lastModified?: string };

export const PRIMARY_USE_CASE_PATHS = [
  "/use-cases/structure-prediction/",
  "/use-cases/variant-effect/",
  "/use-cases/protein-design/",
  "/use-cases/transcriptomics/",
  "/use-cases/genomic-grammar/",
] as const;

/** Every indexable canonical page of the pinned release, in a stable order. Reads
 * record IDs and the few use-case records only: never the use-case evidence blob,
 * which takes more than 1 GB once parsed. */
export function sitemapEntries(): SitemapEntry[] {
  const { catalogue, query } = buildCatalogue();
  const releaseDate = catalogue.release_id.slice(0, 10);
  const useCases = catalogue.coverage.use_cases
    ? query.recordsOfKind("use_case").filter((record) => record.status !== "excluded").map((record) => String(record.attributes.slug)).sort()
    : [];
  const nonAliasModels = indexSource(query, "model");
  const keptModelIds = new Set(nonAliasModels.map((record) => record.id));
  const aliasModelIds = new Set(
    (query.recordsOfKind("model") as { id: string; status: string }[])
      .filter((record) => record.status !== "excluded" && !keptModelIds.has(record.id))
      .map((record) => record.id),
  );
  const paths: string[] = [
    "/",
    "/runs/mfass-v2/",
    "/evidence/",
    "/evidence/intake/",
    "/agents/",
    "/agents/api/",
    "/coverage/",
    "/updates/",
    "/licence/",
    "/independence/",
    "/use-cases/",
    "/models/reach/",
    ...PRIMARY_USE_CASE_PATHS,
    ...useCases.map((slug) => `/use-cases/${slug}/`),
    ...catalogueIndexPaths(nonAliasModels),
    ...query.recordIds().filter((record) => recordIsIndexable(record) && !aliasModelIds.has(record.id)).map(recordHref),
    "/investigations/",
    ...query.research().investigations.map((report) => `/investigations/${report.id}/`),
    "/contested/",
    ...contestedPaths(query),
  ];
  return paths.map((path) => ({ path, lastModified: releaseDate }));
}

export const sitemapChunkPath = (index: number) => `/sitemap/${index}.xml`;
export const sitemapChunkCount = (entries: readonly unknown[]) => Math.max(1, Math.ceil(entries.length / SITEMAP_CHUNK_SIZE));

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function sitemapIndexXml(chunks: number): string {
  const items = Array.from({ length: chunks }, (_, index) => `<sitemap><loc>${SITEMAP_ORIGIN}${sitemapChunkPath(index)}</loc></sitemap>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join("\n")}\n</sitemapindex>\n`;
}

/** One sitemap file, or null when the chunk does not exist. */
export function sitemapChunkXml(entries: readonly SitemapEntry[], index: number): string | null {
  if (!Number.isSafeInteger(index) || index < 0 || index >= sitemapChunkCount(entries)) return null;
  const items = entries.slice(index * SITEMAP_CHUNK_SIZE, (index + 1) * SITEMAP_CHUNK_SIZE).map((entry) =>
    `<url><loc>${escape(SITEMAP_ORIGIN + entry.path)}</loc>${entry.lastModified ? `<lastmod>${escape(entry.lastModified)}</lastmod>` : ""}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join("\n")}\n</urlset>\n`;
}

export const xmlResponse = (body: string) => new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
