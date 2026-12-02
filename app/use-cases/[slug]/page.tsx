import { downloadHref } from "@/lib/downloads";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { UseCaseCitations, UseCaseReview } from "@/components/catalogue/UseCaseEvidence";
import UseCaseComparison from "@/components/catalogue/UseCaseComparison";
import UseCaseCollectionPlan from "@/components/catalogue/UseCaseCollectionPlan";
import UseCaseArticles from "@/components/catalogue/UseCaseArticles";
import { relatedUseCaseArticles } from "@/lib/use-case-articles";
import { UseCaseReturn } from "@/components/catalogue/UseCaseNavigation";
import SectionNavigation from "@/components/catalogue/SectionNavigation";
import { fullUseCaseDetail } from "@/lib/use-cases-build";
import { researchAreaLabel } from "@/lib/omics-browse";
import { socialMetadata } from "@/lib/catalogue-sharing";
import { evidenceCheckedLabel, evidenceCountParts, summariseUseCaseEvidence, summaryParagraphs } from "@/lib/use-case-summary";
import { buildCatalogue } from "@/lib/catalogue-build";
import { contestedResults, contestingFindings } from "@/lib/discrepancies";
import { baselineComparisons, buildComparisons, heldJudgements, methodTypeLabel, toolsCompared } from "@/lib/use-case-comparisons";
import { leaderboardForDetail } from "@/lib/release-leaderboard";
import { UnifiedLeaderboard } from "@/components/catalogue/UnifiedLeaderboard";
import { UseCaseBoard } from "@/components/catalogue/UseCaseBoard";
import { releaseBoards } from "@/lib/use-case-boards";
import { ORDER_HEADING, SINGLE_TEST_HEADING, placeOfText, headlineForUseCase } from "@/lib/use-case-headline";
import { recordHref } from "@/lib/omics";
import { singleTestStudyCount } from "@/lib/single-test-studies";
import {
  COLLAPSE_THRESHOLD,
  COLLAPSE_TOP_COUNT,
  collapseComparisonRows,
  collapseLeaderboardForPage,
  prepareComparisonForClient,
  prepareLeaderboardForClient,
} from "@/lib/use-case-collapse";
import { safeJsonLd } from "@/lib/catalogue-sharing";
import {
  generateLeaderboardItemListJsonLd,
  generateBenchmarkDatasetJsonLd,
  CATEGORY_SLUG_MAP,
  resolveUseCaseTargetSlug,
} from "@/lib/catalogue-seo";
import { GeoTakeaway } from "@/components/catalogue/GeoTakeaway";
import HowToCite from "@/components/catalogue/HowToCite";
import styles from "@/components/catalogue/UseCases.module.css";

type Params = { slug: string };
export function generateMetadata({ params }: { params: Params }): Metadata {
  const targetSlug = resolveUseCaseTargetSlug(params.slug);
  const detail = fullUseCaseDetail(targetSlug);
  if (!detail) return {};
  const isCategory = params.slug in CATEGORY_SLUG_MAP;
  const title = isCategory
    ? `${detail.use_case.title} Rankings & Protocol Baselines | rewirebio.io`
    : `${detail.use_case.title} | rewirebio.io`;
  const description = detail.use_case.question;
  const path = `/use-cases/${params.slug}/`;
  return {
    title,
    description,
    alternates: { canonical: `https://benchmarks.rewirebio.io${path}` },
    ...socialMetadata({ title, description, path }),
  };
}

export default function UseCasePage({ params }: { params: Params }) {
  const targetSlug = resolveUseCaseTargetSlug(params.slug);
  const detail = fullUseCaseDetail(targetSlug);
  if (!detail) notFound();
  const entry = detail.use_case;
  const path = `/use-cases/${params.slug}/`;
  const clinical = entry.contexts.includes("clinical_research");
  const summary = summariseUseCaseEvidence(detail.mappings, entry.evidence_gaps.length);
  const comparisons = buildComparisons(detail.mappings);
  // One protocol of this use case, ranked from the same comparisons (lib/use-case-ranking.ts).
  const leaderboard = leaderboardForDetail(detail, comparisons);
  // The ranked comparison leads the comparisons section, so the page names one primary protocol.
  const rankedId = leaderboard.protocol?.comparison_id;
  const held = heldJudgements(detail.mappings);
  const { query } = buildCatalogue();
  const lookup = (id: string) => query.record?.(id) ?? null;
  // Verdicts within studies, combined across every test of the use case. It leads when it ranks two or
  // more models; otherwise the single-test ranking does (lib/use-case-headline.ts).
  const headline = headlineForUseCase({
    leaderboard,
    board: releaseBoards(detail.release_id)?.get(entry.slug),
    singleTestStudies: singleTestStudyCount(leaderboard, lookup),
  });
  const board = headline.board;
  // The established pre-machine-learning method newer methods must beat (a reviewed claim; older releases have none).
  const baseline = entry.baseline;
  const baselineIds = baseline?.method_ids ?? [];
  const displayComparisons = comparisons.map((c) => collapseComparisonRows(c, { lookup, returnTo: path }));
  const orderedComparisons = [...displayComparisons].sort((a, b) =>
    Number(b.id === rankedId) - Number(a.id === rankedId) || Number(b.rows.length > 1) - Number(a.rows.length > 1));
  const rankedProtocol = orderedComparisons.find((c) => c.id === rankedId)?.protocols[0];
  const pageLeaderboard = collapseLeaderboardForPage(leaderboard, {
    lookup,
    protocolHref: rankedProtocol ? `${recordHref(rankedProtocol)}?return_to=${encodeURIComponent(path)}` : null,
    boardNotRanked: board?.not_ranked,
    comparisons,
    returnTo: path,
  });
  const contested = contestedResults(comparisons.flatMap((c) => c.rows.flatMap((r) => r.resultIds)));
  const anyContested = comparisons.some((c) => c.rows.some((r) => contestingFindings(r.resultIds, contested).length > 0));
  const primaryComparison = orderedComparisons[0] ? prepareComparisonForClient(orderedComparisons[0], contested) : null;
  const tools = toolsCompared(displayComparisons, lookup);
  const versusBaseline = baseline ? baselineComparisons(comparisons, baselineIds) : [];
  const baselineSet = new Set(baselineIds);
  const configurations = new Set(comparisons.flatMap((c) => c.rows.map((r) => r.id))).size;
  // A plain-language summary of the evidence, reviewed like any other claim (older releases have none).
  const evidenceSummary = (entry as typeof entry & { summary?: { text: string; status: "reviewed" | "draft" } }).summary;
  const sections = [
    ...(evidenceSummary ? [{ id: "summary", label: "What the evidence shows" }] : []),
    ...(board ? [{ id: "order", label: ORDER_HEADING }] : []),
    ...(leaderboard.rows.length ? [{ id: "ranking", label: SINGLE_TEST_HEADING }] : []),
    ...(baseline ? [{ id: "baseline", label: "Baseline" }] : []),
    ...(tools.length ? [{ id: "tools", label: "Tools compared" }] : []),
    { id: "evidence", label: "Comparisons" },
    ...(held.length ? [{ id: "held", label: "Held for review" }] : []),
    { id: "gaps", label: "Not covered yet" },
    // With no comparison yet, the collection plan is the main content, so it gets its own section.
    ...(entry.collection_plan && !comparisons.length ? [{ id: "collection-plan", label: "Evidence collection plan" }] : []),
    { id: "cite", label: "How to cite" },
    { id: "details", label: "Question, sources and review" },
  ];
  // After the summary, so the answer comes first on a phone; the index shows the same inputs as a list.
  const cards = <dl className={styles.cardsRow}>
    <div><dt>You bring</dt><dd><ul className={styles.bringList}>{entry.inputs.map((input) => <li key={input}>{input}</li>)}</ul></dd></div>
    <div><dt>You want</dt><dd>{entry.output}</dd></div>
    <div><dt>Evidence in this release</dt><dd>
      {/* The same counts as the index cards, plus configurations when tools have several. */}
      {[...evidenceCountParts(summary), ...(configurations > tools.length ? [`${configurations} configurations`] : [])].join(" · ")}
    </dd></div>
    <div><dt>Kept up to date</dt><dd>{evidenceCheckedLabel(entry.evidence_checked)}</dd></div>
  </dl>;
  const heading = (id: string) => sections.find((section) => section.id === id)!.label;

  // The list follows the ranking that leads. Across studies, a position is the row number and the
  // range the studies support goes in each item's description, so no item claims a rank the data does not.
  const listRows = board
    ? board.rows.map((row, i) => {
      const found = lookup(row.model_id);
      return {
        model_id: row.model_id,
        model_name: row.name,
        model_href: found ? recordHref(found) : undefined,
        rank: i + 1,
        primary_metric_name: "Position across studies",
        display_value: placeOfText(row, board.rows.length),
      };
    })
    : leaderboard.rows;
  const itemListJsonLd = generateLeaderboardItemListJsonLd({
    name: board ? `${entry.title} - ${ORDER_HEADING}` : `${entry.title} - Biological Model Rankings`,
    description: board
      ? `${entry.question} Models ranked across ${board.counts.studies} published studies that compared them. A position such as 1 to 3 means the studies support any of those places.`
      : entry.question,
    url: `https://benchmarks.rewirebio.io${path}`,
    rows: listRows.length > COLLAPSE_THRESHOLD ? listRows.slice(0, COLLAPSE_TOP_COUNT) : listRows,
    totalItems: listRows.length,
  });

  const datasetCitations = detail.sources
    .map((s) => (s.attributes.doi ? `https://doi.org/${s.attributes.doi}` : (s.attributes.url as string) || s.name))
    .filter(Boolean);

  const datasetJsonLd = generateBenchmarkDatasetJsonLd({
    name: `${entry.title} Benchmark Dataset Evidence`,
    description: `Benchmark datasets and evaluated protocols for ${entry.title}. ${entry.question}`,
    url: `https://benchmarks.rewirebio.io${path}`,
    variableMeasured: leaderboard.protocol?.metric_label || entry.output,
    creator: {
      name: "rewirebio.io / Community Benchmark Contributors",
      url: "https://benchmarks.rewirebio.io",
    },
    citation: datasetCitations.length > 0 ? datasetCitations : undefined,
  });

  return <>
    {listRows.length > 0 && <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJsonLd(itemListJsonLd) }}
    />}
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJsonLd(datasetJsonLd) }}
    />
    <PageHeader
      breadcrumbs={[{ name: "Database", path: "/" }, { name: "Use cases", path: "/use-cases/" }, { name: entry.title, path }]}
      breadcrumbLinks={{ "/use-cases/": <UseCaseReturn label="Use cases" /> }}
      eyebrow={["Use case", researchAreaLabel(entry.area), clinical ? "Research and clinical research" : "Research only"]}
      title={entry.title}
      intro={entry.question}
    />
    <div className="wrap">
      <SectionNavigation sections={sections} />
      <div className={`content ${styles.detail}`}>
        {evidenceSummary && <section id="summary" className={styles.section}>
          <h2>{heading("summary")} {evidenceSummary.status === "draft" && <span className={styles.draftBadge}>Draft summary, pending review</span>}</h2>
          <div className={styles.summaryBox}>{summaryParagraphs(evidenceSummary.text).map((paragraph, i) => <p key={i} className={i === 0 ? styles.summaryLead : undefined}>{paragraph}</p>)}</div>
        </section>}
        {cards}
        {/* Generative Engine Optimization (GEO) Takeaway, from the ranking that leads below */}
        <GeoTakeaway
          data={headline.takeaway}
          testId="use-case-geo-takeaway"
        />
        {headline.noOrder && <p data-testid="use-case-no-order">{headline.noOrder}</p>}
        {board && <section id="order" className={styles.section}>
          <h2>{heading("order")}</h2>
          <UseCaseBoard board={board} record={lookup} returnTo={path} comparisons={comparisons} />
        </section>}
        {leaderboard.rows.length > 0 && <section id="ranking" className={styles.section}>
          <h2>{heading("ranking")}</h2>
          {headline.singleTest && <GeoTakeaway data={headline.singleTest} testId="use-case-single-test-takeaway" />}
          <UnifiedLeaderboard
            boards={[prepareLeaderboardForClient(pageLeaderboard)]}
            showCategorySwitcher={false}
            emitJsonLd={false}
            testId="use-case-leaderboard"
          />
        </section>}
        {baseline && <section id="baseline" className={styles.section}>
          <h2>{heading("baseline")}</h2>
          <p><strong>{baseline.name}</strong>. {baseline.rationale}</p>
          <p>{versusBaseline.length
            ? <>Machine-learning methods are compared with the baseline on the same data in {versusBaseline.length === 1 ? "one table" : `${versusBaseline.length} tables`}: {versusBaseline.map((c, i) => <span key={c.id}>{i ? ", " : ""}<a href={`#comparison-${c.id}`}>{c.title}</a></span>)}. Baseline rows are marked in each table.</>
            : <>No linked comparison scores a machine-learning method against the baseline on the same data yet, so this evidence cannot say whether machine learning beats it.</>}</p>
        </section>}
        {tools.length > 0 && <section id="tools" className={styles.section}>
          <h2>{heading("tools")}</h2>
          <ul className={styles.toolList}>
            {tools.map((tool) => <li key={tool.id}>
              <a href={`${tool.href}?return_to=${encodeURIComponent(path)}`}>{tool.name}</a>
              {baselineSet.has(tool.id) && <span className={styles.baselineBadge}>Baseline</span>}
              <span className={styles.srOnly}>, </span>
              <span className={styles.toolMeta}>
                {tool.methodTypes.length ? tool.methodTypes.map(methodTypeLabel).join(", ") : "type not recorded"}
                {tool.configurations > 1 && `, ${tool.configurations} configurations`}
              </span>
            </li>)}
          </ul>
        </section>}
        <section id="evidence" className={styles.section}>
          <h2>{heading("evidence")}</h2>
          <p>
            {orderedComparisons.length > 1
              ? "Unified model comparison for this use case. Compare tools against protocol baselines in a single view."
              : "Each table is one study or protocol with its own truth set and scoring. Compare tools within a table, not across tables."}
          </p>
          {anyContested && <p>Rows marked Contested rest on results that other studies disagree with. The results are still shown. See <a href={`/contested/?use_case=${encodeURIComponent(entry.slug)}`}>the disagreements that involve this use case</a> for what disagrees and what we are doing about it.</p>}
          {primaryComparison ? (
            <>
              <UseCaseComparison
                comparison={primaryComparison}
                useCasePath={path}
                baselineIds={baselineIds}
              />
              {orderedComparisons.length > 1 && (
                <div className={styles.additionalProtocolsNotice}>
                  <p className={styles.muted}>
                    Primary benchmark evaluation shown ({orderedComparisons[0].title}). {orderedComparisons.length - 1} additional study protocols ({orderedComparisons.slice(1, 4).map((c) => c.title).join(", ")}{orderedComparisons.length > 4 ? " and others" : ""}) are cited in individual tool drawer rows and under <a href="#details">Question, sources and review</a>.
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className={styles.notice}>
              <p>No model comparison has been collected for this question yet.</p>
              <p>Relevant methods and studies may exist outside this collection.</p>
            </div>
          )}
        </section>
        {held.length > 0 && <section id="held" className={styles.section}>
          <h2>{heading("held")}</h2>
          <p>Recorded but not shown as evidence until the reason below is resolved.</p>
          <div className={styles.heldGrid}>
            {held.map((h) => <article key={h.id}><h3>{h.title}</h3><p className={styles.muted}>{h.reason}</p></article>)}
          </div>
        </section>}
        <section id="gaps" className={styles.section}>
          <h2>{heading("gaps")}</h2>
          {entry.evidence_gaps.length ? <ul>{entry.evidence_gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul> : <p>No gaps are recorded. This does not establish complete validation.</p>}
          {entry.planned_work.length > 0 && <ul>{entry.planned_work.map((work) => <li key={work.url}><a href={work.url}>{work.title} ↗</a> ({work.status === "blocked" ? "blocked" : "planned"})</li>)}</ul>}
          <p><a href="/contribute/">Contribute evidence or propose a correction</a></p>
        </section>
        {entry.collection_plan && !comparisons.length && <UseCaseCollectionPlan plan={entry.collection_plan} summary={summary} />}
        {/* Before the details section: its nested sections carry no h2, and the page's section navigation is checked against h2 order. */}
        {/* A category alias cites the use case's own address, so one board has one citation. */}
        <HowToCite title={entry.title} path={`/use-cases/${entry.slug}/`} releaseId={detail.release_id} className={styles.section} />
        <section id="details" className={styles.section}>
          <h2>{heading("details")}</h2>
          <details>
            <summary>Who this is for, setting and exclusions</summary>
            <p className={styles.lead}>{entry.decision}</p>
            <dl className={styles.facts}>
              <div><dt>Who this is for</dt><dd><ul>{entry.intended_users.map((user) => <li key={user}>{user}</li>)}</ul></dd></div>
              <div><dt>Biological setting</dt><dd>{entry.setting}</dd></div>
              <div id="clinical-scope" className={styles.wide}><dt>{clinical ? "Clinical research scope" : "Research setting"}</dt><dd>{entry.clinical_scope}</dd></div>
            </dl>
            {entry.exclusions.length > 0 && <><h3>Outside this use case</h3><ul>{entry.exclusions.map((exclusion) => <li key={exclusion}>{exclusion}</li>)}</ul></>}
          </details>
          {entry.collection_plan && comparisons.length > 0 && <details><summary>Evidence collection plan</summary><UseCaseCollectionPlan plan={entry.collection_plan} summary={summary} embedded /></details>}
          {relatedUseCaseArticles(entry.slug).length > 0 && <details><summary>Related articles</summary><UseCaseArticles slug={entry.slug} /></details>}
          <details>
            <summary>Sources, review and downloads</summary>
            <UseCaseReview review={entry.review} />
            <UseCaseCitations citations={entry.citations} sources={detail.sources} useCasePath={path} />
            <p>Release <code>{detail.release_id}</code> · question <code>{entry.id}</code></p>
            <p>Use-case input digest <code>{detail.input_sha256}</code></p>
            <p><a href={downloadHref(`/omics/releases/${detail.release_id}/use-cases.json`)}>Download questions and review metadata (JSON) (gzip)</a> · <a href={downloadHref(`/omics/releases/${detail.release_id}/manifest.json`)}>Verify release checksums (gzip)</a></p>
          </details>
        </section>
      </div>
    </div>
  </>;
}
