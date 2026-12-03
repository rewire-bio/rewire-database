import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import EvidencePage from "../app/evidence/page";
import IntakePipelinePage from "../app/evidence/intake/page";
import AgentsPage from "../app/agents/page";
import ApiDocsPage from "../app/agents/api/page";
import LicencePage from "../app/licence/page";
import IndependencePage from "../app/independence/page";
import CoveragePage from "../app/coverage/page";
import UpdatesPage from "../app/updates/page";
import InvestigationsPage from "../app/investigations/page";
import ModelsReachPage from "../app/models/reach/page";
import MfassV1Page from "../app/runs/mfass-v1/page";
import MfassV2Page from "../app/runs/mfass-v2/page";
import ContributePage from "../app/contribute/page";
import { checkPageMetadata } from "../scripts/seo/check-page-metadata";
import { utilityPageMetadataContracts } from "../scripts/seo/utility-page-metadata";

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const readFileSync = ((path: Parameters<typeof actual.readFileSync>[0], ...rest: unknown[]) => {
    if (String(path).endsWith("/public/omics/coverage/utility-metadata-test.json")) {
      return JSON.stringify({
        release_id: "utility-metadata-test",
        released_at: "2026-09-25T00:00:00Z",
        scope: "Test",
        summary: {},
        pages: [],
      });
    }
    if (String(path).endsWith("/public/omics/refresh.json")) {
      const err = new Error("ENOENT") as NodeJS.ErrnoException;
      err.code = "ENOENT";
      throw err;
    }
    return (actual.readFileSync as (...args: unknown[]) => unknown)(path, ...rest);
  }) as typeof actual.readFileSync;
  return {
    ...actual,
    default: { ...actual, readFileSync },
    readFileSync,
  };
});

// The real pages and Breadcrumbs render normally; catalogue rows are irrelevant
// to their navigation, and the fixture release has no audit files on disk.
vi.mock("../lib/catalogue-build", async () => {
  const { preparedFromSnapshot } = await import("./helpers/prepared");
  const catalogue = { schema_version: "1.1", release_id: "utility-metadata-test", released_at: "2026-09-25T00:00:00Z", coverage: {}, records: [] };
  return { buildCatalogue: () => ({ catalogue, query: preparedFromSnapshot(catalogue) }) };
});

const origin = "https://benchmarks.rewirebio.io";
const cases = [
  {
    path: "/evidence/", Page: EvidencePage, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Evidence and sources", "/evidence/"],
    ],
  },
  {
    path: "/evidence/intake/", Page: IntakePipelinePage, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Evidence and sources", "/evidence/"],
      ["Literature intake and quality checks", "/evidence/intake/"],
    ],
  },
  {
    path: "/agents/", Page: AgentsPage, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Connect your agent", "/agents/"],
    ],
  },
  {
    path: "/agents/api/", Page: ApiDocsPage, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Connect your agent", "/agents/"],
      ["JSON API", "/agents/api/"],
    ],
  },
  {
    path: "/licence/", Page: LicencePage, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Data licence", "/licence/"],
    ],
  },
  {
    path: "/independence/", Page: IndependencePage, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Independence policy", "/independence/"],
    ],
  },
  {
    path: "/coverage/", Page: CoveragePage, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Collection coverage", "/coverage/"],
    ],
  },
  {
    path: "/updates/", Page: UpdatesPage, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Updates", "/updates/"],
    ],
  },
  {
    path: "/investigations/", Page: InvestigationsPage, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Investigations", "/investigations/"],
    ],
  },
  {
    path: "/models/reach/", Page: ModelsReachPage, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Models", "/models/"],
      ["Across use cases", "/models/reach/"],
    ],
  },
  {
    path: "/runs/mfass-v1/", Page: MfassV1Page, indexable: false,
    hierarchy: [
      ["Database", "/"],
      ["Rewire evaluations", "/?kind=result&origin=rewire#browse"],
      ["MFASS v1 archive", "/runs/mfass-v1/"],
    ],
  },
  {
    path: "/runs/mfass-v2/", Page: MfassV2Page, indexable: true,
    hierarchy: [
      ["Database", "/"],
      ["Rewire evaluations", "/?kind=result&origin=rewire#browse"],
      ["MFASS v2", "/runs/mfass-v2/"],
    ],
  },
  {
    path: "/contribute/", Page: ContributePage, indexable: false,
    hierarchy: [["Database", "/"], ["Contribute", "/contribute/"]],
  },
];
const sitemap = new Set(cases.filter((page) => page.indexable).map((page) => origin + page.path));
const jsonLd = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;

function rendered(page: (typeof cases)[number]) {
  // Use a minimal head to isolate navigation. Full exported Next.js head tags
  // and social metadata are checked by check:build against the production server.
  return renderToStaticMarkup(
    <html>
      <head>
        <title>Utility page</title>
        <meta name="description" content="Utility page navigation test" />
        <link rel="canonical" href={origin + page.path} />
        <meta name="robots" content={`${page.indexable ? "index" : "noindex"}, follow`} />
      </head>
      <body>{createElement(page.Page)}</body>
    </html>,
  );
}

function contractFor(path: string) {
  const contract = utilityPageMetadataContracts.find((page) => page.path === path);
  expect(contract).toBeDefined();
  return contract!;
}

describe("utility-page export contracts", () => {
  it("covers all five utility pages exactly once", () => {
    expect(utilityPageMetadataContracts.map((page) => page.path)).toEqual(cases.map((page) => page.path));
  });

  it.each(cases)("accepts the actual $path page hierarchy and preserves indexing policy", (page) => {
    const html = rendered(page);
    const contract = contractFor(page.path);
    expect(contract.indexable).toBe(page.indexable);
    expect(contract.inSitemap).toBe(page.indexable);
    expect(contract.social).toBe(page.path !== "/contribute/");
    expect(checkPageMetadata(html, { ...contract, social: false }, sitemap)).toEqual([]);

    const structured = [...html.matchAll(jsonLd)].map((match) => JSON.parse(match[1]));
    expect(structured).toEqual(page.hierarchy.length ? [{
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: page.hierarchy.map(([name, path], index) => ({
        "@type": "ListItem", position: index + 1, name, item: origin + path,
      })),
    }] : []);
  });

  it.each(cases.filter((page) => page.hierarchy.length))(
    "rejects the stale $path contract and missing or duplicate structured navigation",
    (page) => {
      const html = rendered(page);
      const contract = { ...contractFor(page.path), social: false };
      expect(checkPageMetadata(html, { ...contract, breadcrumbs: undefined }, sitemap))
        .toContain(`${page.path}: structured data count mismatch`);
      expect(checkPageMetadata(html.replace(jsonLd, ""), contract, sitemap))
        .toContain(`${page.path}: structured data count mismatch`);
      const duplicate = html.replace("</body>", `${[...html.matchAll(jsonLd)][0][0]}</body>`);
      expect(checkPageMetadata(duplicate, contract, sitemap))
        .toContain(`${page.path}: structured data count mismatch`);
    },
  );

  it("requires the complete MFASS filter and fragment in both JSON-LD and visible links", () => {
    const page = cases.find((page) => page.path === "/runs/mfass-v2/")!;
    const html = rendered(page);
    const contract = { ...contractFor(page.path), social: false };
    expect(checkPageMetadata(html.replace("/?kind=result&origin=rewire#browse", "/?kind=result"), contract, sitemap))
      .toContain(`${page.path}: BreadcrumbList does not match the page hierarchy`);
    expect(checkPageMetadata(html.replace("/?kind=result&amp;origin=rewire#browse", "/?kind=result"), contract, sitemap))
      .toContain(`${page.path}: visible breadcrumb links disagree with JSON-LD`);
  });

});
