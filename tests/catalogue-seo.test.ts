import fs, { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { recordSearchMetadata, recordIsIndexable } from "../lib/catalogue-seo";
import { parseCatalogue, recordHref, type OmicsRecord } from "../lib/omics";
import { sitemapEntries } from "../lib/sitemap";
import { buildCatalogue } from "../lib/catalogue-build";
import { indexSource } from "../lib/catalogue-index";
import robots, { AI_BOT_USER_AGENTS } from "../app/robots";

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});

const record = (
  id: string,
  kind: OmicsRecord["kind"],
  patch: Partial<OmicsRecord> = {},
): OmicsRecord => ({
  id,
  kind,
  name: id,
  description: "",
  status: "discovered",
  facets: {},
  source_ids: [],
  links: [],
  attributes: {},
  ...patch,
});
describe("record search metadata", () => {
  it("describes a result using its explicit evaluation links and display precision without inferring family identity", () => {
    const configuration = record("submission", "configuration", {
      name: "Team submission 12",
    });
    const unrelated = record("family", "model", {
      name: "Unverified model family",
    });
    const protocol = record("protocol", "protocol", {
      name: "Test protocol B",
    });
    const evaluation = record("evaluation", "evaluation", {
      links: [
        { relation: "model", target_id: configuration.id },
        { relation: "benchmark", target_id: protocol.id },
      ],
      attributes: { comparison: { split: "held-out test" } },
    });
    const result = record("result", "result", {
      name: "Submission measurement",
      status: "source_checked",
      links: [{ relation: "evaluation", target_id: evaluation.id }],
      attributes: {
        metric: "Pearson r",
        printed_value: "0.0000",
        numeric_value: 0,
        unit: "correlation",
        aggregation: "one assay",
      },
    });
    const records = [configuration, unrelated, protocol, evaluation, result];
    const frozen = JSON.stringify(records);
    const metadata = recordSearchMetadata(result, records);
    expect(metadata.description).toContain("Pearson r: 0");
    expect(metadata.description).toContain("Configuration: Team submission 12");
    expect(metadata.description).toContain("Protocol: Test protocol B");
    expect(metadata.description).toContain("Split: held-out test");
    expect(metadata.description).toContain(
      "Source checked; not independently reproduced.",
    );
    expect(metadata.description).not.toContain(unrelated.name);
    expect(metadata.title).toContain("0 correlation");
    expect(JSON.stringify(records)).toBe(frozen);
  });
  it("rounds only scalar display scores and avoids duplicated percent units and named scores", () => {
    const result = record("percent-result", "result", {
      name: "Accuracy: 78.5%",
      attributes: {
        metric: "Accuracy",
        printed_value: "78.5234%",
        unit: "percent",
      },
    });
    const metadata = recordSearchMetadata(result, [result]);
    expect(metadata.title).toBe("Accuracy: 78.5% | result");
    expect(metadata.description).toContain("Accuracy: 78.5%.");
    expect(metadata.description).not.toContain("% percent");
    expect(result.attributes.printed_value).toBe("78.5234%");
    const uncertain = {
      ...result,
      attributes: {
        metric: "Accuracy",
        printed_value: "0.12345 ± 0.00001",
        unit: "fraction",
      },
    };
    expect(recordSearchMetadata(uncertain, [uncertain]).description).toContain(
      "0.12345 ± 0.00001",
    );
  });
  it("does not invent missing metrics, checkpoints or review status", () => {
    const result = record("sparse-result", "result", {
      name: "Partial reported result",
    });
    const metadata = recordSearchMetadata(result, [result]);
    expect(metadata.description).toBe(
      "Partial reported result. Record status: discovered; independent reproduction is not established by this record.",
    );
    expect(metadata.title).not.toContain("=");
    expect(metadata.description).not.toContain("Source checked");
    const evaluation = record("sparse-evaluation", "evaluation", {
      attributes: { protocol: { hidden: "not text" } },
    });
    expect(
      recordSearchMetadata(evaluation, [evaluation]).description,
    ).not.toMatch(/\[object Object\]|hidden/);
  });
  it("distinguishes recorded versions while preserving distinct model canonicals", () => {
    const family = record("family", "model", {
      name: "ESM-2",
      description: "Protein sequence encoder.",
    });
    const variant = record("variant", "model", {
      ...family,
      id: "variant",
      attributes: { version: "8M" },
      links: [{ relation: "variant_of", target_id: family.id }],
    });
    const records = [family, variant];
    expect(recordSearchMetadata(variant, records).title).toContain("8M");
    expect(recordSearchMetadata(family, records).title).not.toContain("8M");
    expect(recordSearchMetadata(variant, records).alternates.canonical).toBe(
      `https://benchmarks.rewirebio.io${recordHref(variant)}`,
    );
  });
  it("keeps supporting claims and use_case stubs crawlable with noindex and self-canonical", () => {
    const claim = record("claim", "claim");
    const metadata = recordSearchMetadata(claim, [claim]);
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(metadata.alternates.canonical).toBe(
      "https://benchmarks.rewirebio.io/database/claim/claim/",
    );
    const useCaseRecord = record("uc-1", "use_case", {
      name: "Rank coding variants",
      description: "Rank coding variants by pathogenicity.",
    });
    const ucMetadata = recordSearchMetadata(useCaseRecord, [useCaseRecord]);
    expect(ucMetadata.robots).toEqual({ index: false, follow: true });
    expect(recordIsIndexable(useCaseRecord)).toBe(false);
    expect(ucMetadata.description).toContain("Rank coding variants by pathogenicity.");
    expect(ucMetadata.description).not.toContain(
      "Rank coding variants: Rank coding variants",
    );
    expect(robots().rules).toEqual([
      { userAgent: "*", allow: "/", disallow: ["/api/"] },
      {
        userAgent: [...AI_BOT_USER_AGENTS],
        allow: [
          "/",
          "/use-cases/",
          "/models/",
          "/benchmarks/",
          "/evidence/",
          "/agents/",
          "/coverage/",
          "/updates/",
          "/llms.txt",
          "/agents.md",
        ],
        disallow: ["/api/"],
      },
    ]);
    expect(robots().sitemap).toBe("https://benchmarks.rewirebio.io/sitemap.xml");
    expect(robots().host).toBe("https://benchmarks.rewirebio.io");
  });
  it("keeps thin record pages out of the index but crawlable, and indexes landing kinds", () => {
    for (const kind of ["result", "evaluation", "configuration", "source", "protocol", "dataset_subset", "baseline", "evaluator"] as const) {
      const item = record(`thin-${kind}`, kind);
      expect(recordIsIndexable(item), kind).toBe(false);
      const metadata = recordSearchMetadata(item, [item]);
      expect(metadata.robots, kind).toEqual({ index: false, follow: true });
      expect(metadata.alternates.canonical, kind).toBe(`https://benchmarks.rewirebio.io${recordHref(item)}`);
    }
    for (const kind of ["model", "method", "pipeline", "service", "benchmark", "task", "dataset"] as const)
      expect(recordIsIndexable(record(`landing-${kind}`, kind)), kind).toBe(true);
  });
  it("omits literal unitless and dimensionless from result titles and descriptions", () => {
    const result = record("unitless-result", "result", {
      name: "AUROC measurement",
      attributes: {
        metric: "AUROC",
        printed_value: "0.812",
        unit: "unitless",
      },
    });
    const metadata = recordSearchMetadata(result, [result]);
    expect(metadata.title).not.toContain("unitless");
    expect(metadata.description).toContain("AUROC: 0.812.");
    expect(metadata.description).not.toContain("unitless");
  });
  it("covers every released record and uses exactly the same sitemap eligibility without unsupported timestamps", () => {
    // Tests run before exports are generated in a clean checkout. Give the
    // sitemap the same committed release used for the metadata assertions.
    // The sitemap reads the same pinned release through the shared catalogue loader.
    const release = fs.readFileSync("public/omics/catalogue.json").toString("utf8");
    const catalogue = parseCatalogue(JSON.parse(release));
    const entries = sitemapEntries();
    const { query } = buildCatalogue();
    const keptModelIds = new Set(indexSource(query, "model").map((item) => item.id));
    const aliasModelIds = new Set(
      catalogue.records
        .filter((item) => item.kind === "model" && item.status !== "excluded" && !keptModelIds.has(item.id))
        .map((item) => item.id),
    );
    const paths = new Set(entries.map((entry) => `https://benchmarks.rewirebio.io${entry.path}`));
    for (const item of catalogue.records) {
      const metadata = recordSearchMetadata(item, catalogue.records);
      expect(metadata.description.trim(), item.id).not.toBe("");
      expect(`${metadata.title} ${metadata.description}`, item.id).not.toMatch(
        /\{"|\[object Object\]/,
      );
      expect(paths.has(metadata.alternates.canonical), item.id).toBe(
        recordIsIndexable(item) && !aliasModelIds.has(item.id),
      );
      expect(metadata.robots.index, item.id).toBe(
        ["model", "method", "pipeline", "service", "benchmark", "task", "dataset"].includes(item.kind),
      );
    }
    const expectedReleaseDate = catalogue.release_id.slice(0, 10);
    expect(entries.every((entry) => entry.lastModified === expectedReleaseDate)).toBe(
      true,
    );
  });
});
