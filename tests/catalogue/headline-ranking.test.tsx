import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import BenchmarksPage from "@/app/page";
import ModelPage from "@/app/database/model/[id]/page";
import MethodPage from "@/app/database/method/[id]/page";
import { buildCatalogue } from "@/lib/catalogue-build";
import { allUseCaseLeaderboards } from "@/lib/release-leaderboard";
import { boardsForRecord, releaseBoards } from "@/lib/use-case-boards";
import { generateAgentsMd, generateLlmsFullText, generateLlmsTxt } from "@/lib/llm-discoverability";
import { ORDER_HEADING, SINGLE_TEST_HEADING, placesText, headlineForUseCase } from "@/lib/use-case-headline";

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string; [key: string]: unknown }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), usePathname: () => "/", notFound: () => { throw new Error("not found"); } }));

// Against the pinned release: the ranking across studies leads the homepage, model pages and the LLM files.
const { catalogue } = buildCatalogue();
const orders = releaseBoards(catalogue.release_id);
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

describe("the ranking across studies leads", () => {
  it("on the homepage: leads with Models across use cases and the pinned Top ranked leaders, without single-test tabs", () => {
    const html = renderToStaticMarkup(<BenchmarksPage />);
    expect(html).toContain('id="reach-heading"');
    expect(html).toContain("Models across use cases");
    expect(html).toContain('data-testid="reach-leaders-row"');
    const leaderRow = html.slice(html.indexOf('data-testid="reach-leaders-row"'), html.indexOf("</tr>", html.indexOf('data-testid="reach-leaders-row"')));
    expect(text(leaderRow)).toContain("Top ranked");
    expect(text(leaderRow)).toContain("ESCOTT");
    expect(text(leaderRow)).toContain("CADD");
    expect(leaderRow).toContain('href="/use-cases/protein-variant-effect-prediction/#order"');
    expect(html).not.toContain(SINGLE_TEST_HEADING);
    expect(html).not.toContain('role="tablist"');
    expect(html).toContain("Which model for which job, ordered across every published study that compared them. Every number links to its source.");
    expect(html).not.toContain("one protocol at a time");
  });

  it("on a model page: each use case the model is ranked in across studies, with its position range, above its single-test results", () => {
    const id = "discovery-model-alphafold-3";
    const found = boardsForRecord(catalogue.release_id, id);
    expect(found.length).toBeGreaterThan(0);
    const html = renderToStaticMarkup(<ModelPage params={{ id }} />);
    const section = html.slice(html.indexOf('data-testid="model-orders"'));
    expect(section).toContain(`<h2>${ORDER_HEADING}</h2>`);
    for (const { board, row } of found) {
      expect(section).toContain(`href="/use-cases/${board.use_case}/#order"`);
      expect(text(section)).toContain(`${placesText(row.positions)} of ${board.rows.length}, across ${board.counts.studies} studies`);
    }
    expect(html.indexOf('data-testid="model-orders"')).toBeLessThan(html.indexOf('data-testid="model-geo-takeaway"'));
    const single = 'data-testid="model-geo-takeaway">';
    expect(text(html.slice(html.indexOf(single) + single.length))).toMatch(/^Single-test results/);
  });

  it("on a method page too, when a ranking across studies includes the method", () => {
    const id = "somatic-oncogenicity-20261009-method-cadd";
    const found = boardsForRecord(catalogue.release_id, id);
    expect(found.some(({ board }) => board.use_case === "regulatory-variant-gene-follow-up")).toBe(true);
    const html = renderToStaticMarkup(<MethodPage params={{ id }} />);
    const marker = 'data-testid="model-orders">';
    const section = text(html.slice(html.indexOf(marker) + marker.length));
    expect(section).toMatch(/^Ranking across studies Where CADD places in each use case/);
    expect(html).not.toContain('data-testid="model-geo-takeaway"');
  });

  it("in llms.txt, llms-full.txt and agents.md: the ranking across studies first, then the single-test ranking, each labelled", () => {
    const boards = allUseCaseLeaderboards();
    const ordered = boards.filter((b) => headlineForUseCase({ leaderboard: b, board: orders?.get(b.use_case_slug) }).lead === "order");
    expect(ordered.length).toBeGreaterThan(0);
    const llms = generateLlmsTxt("r", boards, orders);
    const full = generateLlmsFullText("r", boards, orders);
    const agents = generateAgentsMd("r", boards, orders);
    for (const b of ordered) {
      const line = llms.split("\n").find((l) => l.startsWith(`- [${b.use_case_title}]`))!;
      expect(line.indexOf(`${ORDER_HEADING}:`), b.use_case_slug).toBeGreaterThan(-1);
      if (b.rows.length) expect(line.indexOf(`${ORDER_HEADING}:`)).toBeLessThan(line.indexOf(`${SINGLE_TEST_HEADING}:`));
      const block = full.slice(full.indexOf(`## Use Case: ${b.use_case_title}\n`));
      expect(block.indexOf(`### ${ORDER_HEADING}`)).toBeGreaterThan(-1);
      expect(block.indexOf(`### ${ORDER_HEADING}`)).toBeLessThan(block.indexOf(`### ${SINGLE_TEST_HEADING}`));
      expect(agents).toContain(`- \`${b.use_case_slug}\`: ${ORDER_HEADING}: `);
    }
    expect(llms).not.toContain("one protocol at a time");
    expect(full).not.toContain("knowledge graph");
  });
});
