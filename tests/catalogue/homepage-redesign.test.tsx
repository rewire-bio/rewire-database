import React from "react";
import { describe, expect, it, vi } from "vitest";

import { renderToStaticMarkup } from "react-dom/server";
import BenchmarksPage from "@/app/page";
import { homeReach, reachFromBoardsFile } from "@/lib/model-reach";
import { releaseBoardsFile } from "@/lib/use-case-boards";
import { buildCatalogue } from "@/lib/catalogue-build";

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe("Homepage Redesign (TC-HP-01 to TC-HP-08)", () => {
  it("TC-HP-01: Renders hero positioning headline and subhead without legacy category pills", () => {
    const html = renderToStaticMarkup(<BenchmarksPage />);

    expect(html).toContain("Independent Benchmarks for Biological Models");
    expect(html).not.toMatch(/Artificial Analysis/i);
    expect(html).toContain("The Independent Standard for Biological AI");
    expect(html).toContain("Which model for which job, ordered across every published study that compared them. Every number links to its source.");
    expect(html).not.toContain("one protocol at a time");
    expect(html).not.toMatch(/<nav[^>]*aria-label="Biological use cases"[^>]*>/);
    expect(html).not.toContain("noise ceilings");
  });

  it("TC-HP-02: Leads with Cross-task coverage / Models across use cases and pinned Top ranked row without legacy tables", () => {
    const html = renderToStaticMarkup(<BenchmarksPage />);

    expect(html).toContain('id="reach-heading"');
    expect(html).toContain("Cross-task coverage");
    expect(html).toContain("Models across use cases");
    expect(html).toContain('data-testid="reach-leaders-row"');
    expect(html).toContain("Top ranked");
    expect(html).toContain("ESCOTT");
    expect(html).toContain("CADD");
    expect(html).toContain('href="/models/reach/"');
    expect(html).not.toContain('data-testid="home-geo-takeaway"');
    expect(html).not.toContain("One test at a time");
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('role="tab"');
    expect(html).not.toContain('data-testid="leaderboard-stats"');
    expect(html).not.toContain("Capability Index");
  });

  it("TC-HP-03: Renders the 4 methodology diagram cards under How rankings work after Models across use cases", () => {
    const html = renderToStaticMarkup(<BenchmarksPage />);

    expect(html).toContain('id="methodology-heading"');
    expect(html).toContain("How rankings work");
    expect(html).toContain("Per-Use-Case Rankings");
    expect(html).toContain("Protocol Baselines");
    expect(html).toContain("Independence and Coverage");
    expect(html).toContain("Source Evidence");
    expect(html).toContain("images/pillars/");
    expect(html.indexOf('id="reach-heading"')).toBeLessThan(html.indexOf('id="methodology-heading"'));
  });

  it("TC-HP-03b: Shows the pinned release and links matrix columns to their use-case boards", () => {
    const html = renderToStaticMarkup(<BenchmarksPage />).replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
    const { catalogue, query } = buildCatalogue();
    const fullReach = reachFromBoardsFile(releaseBoardsFile(catalogue.release_id), (id) => query.record(id)?.kind ?? null);
    const topReach = homeReach(fullReach.rows, fullReach.columns, 8);

    expect(catalogue.release_id).toMatch(/^\d{4}-\d{2}-\d{2}-[a-f0-9]{12}$/);
    expect(html).toContain(`Release ${catalogue.released_at.slice(0, 10)}`);
    expect(html).toContain(catalogue.release_id);
    for (const column of topReach.columns) {
      expect(html).toContain(`href="/use-cases/${column.slug}/#order"`);
    }
    expect(query.release().release_id).toBe(catalogue.release_id);
  });

  it("TC-HP-04: Retains backward-compatible 'Ways to start' navigation", () => {
    const html = renderToStaticMarkup(<BenchmarksPage />);

    const navMatch = html.match(/<nav[^>]*aria-label="Ways to start"[^>]*>([\s\S]*?)<\/nav>/);
    expect(navMatch).not.toBeNull();
    const navContent = navMatch![1];
    expect(navContent).toContain('href="/use-cases/"');
    expect(navContent).toContain('href="/models/"');
    expect(navContent).toContain('href="/benchmarks/"');
  });

  it("TC-HP-05: Declutters database search under secondary section with #browse and Search the database", () => {
    const html = renderToStaticMarkup(<BenchmarksPage />);

    expect(html).toContain('id="browse"');
    expect(html).toContain("Search the database");
  });

  it("TC-HP-06: Includes Schema.org JSON-LD structured website metadata", () => {
    const html = renderToStaticMarkup(<BenchmarksPage />);

    expect(html).toContain('<script type="application/ld+json">');
    expect(html).toContain('"@type":"WebSite"');
    expect(html).toContain("rewirebio.io");
  });

  it("TC-HP-07: Renders compact provenance and agent/download footer without low-value homepage bloat", () => {
    const html = renderToStaticMarkup(<BenchmarksPage />);

    expect(html).toContain("Audit the evidence");
    expect(html).toContain('id="mfass-v1"');
    expect(html).toContain("Agent integration and database downloads");
    expect(html).toContain('id="downloads"');
    expect(html).toContain("Connect your agent");

    expect(html).not.toContain("Benchmark evidence coverage");
    expect(html).not.toContain("Collection coverage and remaining gaps");
    expect(html).not.toContain("Coverage: entries and evaluations");
    expect(html).not.toContain("What this platform is for");
    expect(html).not.toContain("Database freshness");
    expect(html).not.toContain("Original literature downloads");
  });

  it("TC-HP-08: Defensively renders without throwing even when useCases is 0 or discrepancies are absent", () => {
    expect(() => renderToStaticMarkup(<BenchmarksPage />)).not.toThrow();
  });
});
