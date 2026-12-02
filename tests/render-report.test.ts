import { describe, expect, it } from "vitest";
import {
  buildReports,
  COMMENT_MARKER,
  compareHeadings,
  comparePage,
  extractPage,
  fitForComment,
  MAX_BLOCK_CHARS,
  MAX_BLOCKS_PER_LIST,
  truncateBlock,
  upsertPrComment,
} from "../scripts/render-report-lib";

function wrapHtml(body: string, headExtra = ""): string {
  return `<!doctype html><html><head><title>Test Page</title><meta name="description" content="Page summary">${headExtra}</head><body>${body}</body></html>`;
}

describe("extractPage", () => {
  it("excludes script and style text while keeping details text", () => {
    const html = wrapHtml(
      `<h1>Main Title</h1>
       <style>.hidden { color: red; }</style>
       <script>window.__secret = "secret script text";</script>
       <script type="application/ld+json">{"@type":"WebSite","name":"Hidden JSON-LD"}</script>
       <p>Visible intro paragraph.</p>
       <details><summary>Evidence sources</summary><p>Detailed source note inside details.</p></details>`,
    );
    const extracted = extractPage(html);
    const joined = extracted.blocks.join("\n");
    expect(extracted.title).toBe("Test Page");
    expect(extracted.metaDescription).toBe("Page summary");
    expect(extracted.h1).toBe("Main Title");
    expect(joined).toContain("Visible intro paragraph.");
    expect(joined).toContain("Evidence sources");
    expect(joined).toContain("Detailed source note inside details.");
    expect(joined).not.toContain("secret script text");
    expect(joined).not.toContain("color: red");
    expect(joined).not.toContain("Hidden JSON-LD");
  });

  it("summarises an ItemList JSON-LD block and flags invalid JSON-LD", () => {
    const validLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "Splicing Rankings",
      numberOfItems: 15,
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "SpliceAI" },
        { "@type": "ListItem", position: 2, name: "Pangolin" },
        { "@type": "ListItem", position: 3, item: { name: "CADD" } },
        { "@type": "ListItem", position: 4, name: "Evo 2" },
      ],
    });
    const html = wrapHtml(
      "<h1>Rankings</h1><p>Content.</p>",
      `<script type="application/ld+json">${validLd}</script><script type="application/ld+json">{not valid json</script>`,
    );
    const extracted = extractPage(html);
    expect(extracted.jsonLd).toEqual([
      {
        index: 0,
        parses: true,
        type: "ItemList",
        itemList: {
          name: "Splicing Rankings",
          numberOfItems: 15,
          firstItems: ["SpliceAI", "Pangolin", "CADD"],
        },
      },
      {
        index: 1,
        parses: false,
        error: expect.any(String),
      },
    ]);
  });

  it("detects broken tokens, empty tables, and empty headings without flagging parent-child headings", () => {
    const html = wrapHtml(`
      <h1>Page</h1>
      <h2>Section with child</h2>
      <h3>Child section</h3>
      <p>Valid text here.</p>
      <h2>Empty section</h2>
      <h2>Broken section</h2>
      <p>Value is undefined and NaN and [object Object] and null.</p>
      <h2>Empty table section</h2>
      <table><thead><tr><th>Model</th></tr></thead><tbody></tbody></table>
    `);
    const extracted = extractPage(html);
    const kinds = extracted.broken.map((b) => b.token ?? b.kind);
    expect(kinds).toContain("empty-heading");
    expect(kinds).toContain("empty-table");
    expect(kinds).toContain("undefined");
    expect(kinds).toContain("NaN");
    expect(kinds).toContain("[object Object]");
    expect(kinds).toContain("null");
    expect(extracted.broken.some((b) => b.detail.includes("Section with child"))).toBe(false);
  });
});

describe("comparePage", () => {
  it("does not mark a moved block as removed, while reporting a removed paragraph", () => {
    const liveHtml = wrapHtml(`
      <h1>Doc</h1>
      <p>First moved paragraph.</p>
      <p>Second paragraph kept.</p>
      <p>Paragraph that disappears.</p>
    `);
    const prHtml = wrapHtml(`
      <h1>Doc</h1>
      <p>Second paragraph kept.</p>
      <p>First moved paragraph.</p>
      <p>Brand new paragraph.</p>
    `);
    const diff = comparePage({
      path: "/example/",
      prStatus: 200,
      prBody: prHtml,
      liveStatus: 200,
      liveBody: liveHtml,
    });
    expect(diff.removedBlocks).toEqual(["Paragraph that disappears."]);
    expect(diff.addedBlocks).toEqual(["Brand new paragraph."]);
    expect(diff.hasChanges).toBe(true);
  });

  it("reports a table that lost rows by its nearest preceding heading", () => {
    const liveHtml = wrapHtml(`
      <h1>Benchmarks</h1>
      <h2>Leaderboard</h2>
      <table>
        <thead><tr><th>Rank</th><th>Model</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>SpliceAI</td></tr>
          <tr><td>2</td><td>Pangolin</td></tr>
          <tr><td>3</td><td>CADD</td></tr>
        </tbody>
      </table>
    `);
    const prHtml = wrapHtml(`
      <h1>Benchmarks</h1>
      <h2>Leaderboard</h2>
      <table>
        <thead><tr><th>Rank</th><th>Model</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>SpliceAI</td></tr>
        </tbody>
      </table>
    `);
    const diff = comparePage({
      path: "/example/",
      prStatus: 200,
      prBody: prHtml,
      liveStatus: 200,
      liveBody: liveHtml,
    });
    expect(diff.tablesChanged).toBe(true);
    expect(diff.tableDiff).toEqual([
      { label: "Leaderboard", prRows: 1, liveRows: 3, delta: -2, status: "changed" },
    ]);
  });

  it("marks added, removed, and moved headings in order", () => {
    const diff = compareHeadings(
      [
        { level: 2, text: "Alpha" },
        { level: 2, text: "Gamma" },
        { level: 2, text: "Beta" },
        { level: 3, text: "Delta" },
      ],
      [
        { level: 2, text: "Alpha" },
        { level: 2, text: "Beta" },
        { level: 2, text: "Gamma" },
        { level: 3, text: "Old" },
      ],
    );
    expect(diff).toEqual([
      { level: 2, text: "Alpha", status: "unchanged" },
      { level: 2, text: "Gamma", status: "unchanged" },
      { level: 2, text: "Beta", status: "moved" },
      { level: 3, text: "Delta", status: "added" },
      { level: 3, text: "Old", status: "removed" },
    ]);
  });

  it("ignores broken text tokens already present identically on live", () => {
    const html = wrapHtml("<h1>Stats</h1><p>Constant predictions have undefined Spearman; we track a null control.</p>");
    const diff = comparePage({
      path: "/stats/",
      prStatus: 200,
      prBody: html,
      liveStatus: 200,
      liveBody: html,
    });
    expect(diff.newBroken).toEqual([]);
    expect(diff.hasChanges).toBe(false);
  });

  it("compares non-HTML text files line by line", () => {
    const diff = comparePage({
      path: "/llms.txt",
      prStatus: 200,
      prBody: "# Title\n- Line A\n- Line C\n",
      prContentType: "text/markdown; charset=utf-8",
      liveStatus: 200,
      liveBody: "# Title\n- Line A\n- Line B\n",
      liveContentType: "text/markdown; charset=utf-8",
    });
    expect(diff.removedBlocks).toEqual(["- Line B"]);
    expect(diff.addedBlocks).toEqual(["- Line C"]);
  });
});

describe("report formatting and PR comments", () => {
  it("caps block diffs at 40 with remainder count, truncates at 300 chars, and notes release mismatch", () => {
    const livePs = Array.from({ length: 45 }, (_, i) => `<p>Removed block ${i}</p>`).join("");
    const longAdded = `Added ${"x".repeat(350)}`;
    const page = comparePage({
      path: "/many/",
      prStatus: 200,
      prBody: wrapHtml(`<h1>Many</h1><p>${longAdded}</p>`),
      liveStatus: 200,
      liveBody: wrapHtml(`<h1>Many</h1>${livePs}`),
    });
    const unchanged = comparePage({
      path: "/same/",
      prStatus: 200,
      prBody: wrapHtml("<h1>Same</h1><p>No diff.</p>"),
      liveStatus: 200,
      liveBody: wrapHtml("<h1>Same</h1><p>No diff.</p>"),
    });
    const bundle = buildReports({
      liveOrigin: "https://benchmarks.rewirebio.io",
      prReleaseId: "2026-12-03-aaaaaaaaaaaa",
      liveReleaseId: "2026-12-02-bbbbbbbbbbbb",
      liveReachable: true,
      pages: [page, unchanged],
    });
    expect(bundle.summaryMarkdown).toContain(COMMENT_MARKER);
    expect(bundle.summaryMarkdown).toContain("Data release differs");
    expect(bundle.summaryMarkdown).toContain(`...and ${45 - MAX_BLOCKS_PER_LIST} more removed blocks`);
    expect(truncateBlock(longAdded)).toHaveLength(MAX_BLOCK_CHARS);
    expect(bundle.summaryMarkdown).toContain("| `/same/` | 200 / 200 |");
    expect(bundle.summaryMarkdown).not.toContain("### `/same/`");
    expect(bundle.fullMarkdown).toContain("### `/same/`");
  });

  it("reports PR side alone when live is unreachable and truncates oversized comments cleanly", () => {
    const page = comparePage({
      path: "/",
      prStatus: 200,
      prBody: wrapHtml("<h1>Home</h1><p>Hello.</p>"),
      liveStatus: null,
      liveBody: null,
    });
    const bundle = buildReports({
      liveOrigin: "https://benchmarks.rewirebio.io",
      prReleaseId: "2026-12-02-e4fe0553a6bf",
      liveReleaseId: null,
      liveReachable: false,
      liveReachableError: "fetch failed",
      pages: [page],
    });
    expect(bundle.summaryMarkdown).toContain("could not be reached");
    expect(bundle.summaryMarkdown).toContain("PR only");
    expect(fitForComment("a\n".repeat(40000), 1000).length).toBeLessThanOrEqual(1000);
  });

  it("creates or updates a single PR comment using the hidden marker", async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined });
      if (method === "GET") {
        return new Response(
          JSON.stringify([{ id: 42, body: `${COMMENT_MARKER}\nold body` }]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ id: 42 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const updated = await upsertPrComment({
      repository: "rewire-bio/rewire-database",
      prNumber: 123,
      token: "test-token",
      body: "new report",
      fetchImpl: mockFetch,
    });
    expect(updated).toEqual({ action: "updated", id: 42 });
    expect(calls[1].method).toBe("PATCH");
    expect(calls[1].url).toContain("/issues/comments/42");
    expect(calls[1].body).toContain(COMMENT_MARKER);
  });
});
