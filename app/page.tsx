import {
  catalogueWebsiteJsonLd,
  safeJsonLd,
  socialMetadata,
} from "@/lib/catalogue-sharing";
import type { Metadata } from "next";
import Image from "next/image";
import { buildCatalogue } from "@/lib/catalogue-build";
import HowToCite from "@/components/catalogue/HowToCite";
import Explorer from "./database/Explorer";
import PageHeader from "@/components/PageHeader";
import styles from "./database/database.module.css";
import { CatalogueEvidence } from "@/components/catalogue/CatalogueEvidence";
import { CatalogueDownloads } from "@/components/catalogue/CatalogueDownloads";
import { BROWSE_PAGE_SIZE } from "@/lib/omics-browse";
import AgentConnect from "@/components/AgentConnect";
import { contestedList } from "@/lib/discrepancies";
import { HOME_NOTICE } from "@/lib/home-notice";
import contested from "@/components/catalogue/Contested.module.css";
import { releaseBoardsFile } from "@/lib/use-case-boards";
import { boardLeaders, homeReach, reachFromBoardsFile } from "@/lib/model-reach";
import { ModelReachMatrix } from "@/components/catalogue/ModelReach";

const HERO = "Which model for which job, ordered across every published study that compared them. Every number links to its source.";

const pageMetadata = {
  title: "Independent Benchmarks for Biological Models | rewirebio.io",
  description: HERO,
  alternates: { canonical: "https://benchmarks.rewirebio.io/" },
};
export const metadata: Metadata = {
  ...pageMetadata,
  ...socialMetadata({
    title: pageMetadata.title,
    description: pageMetadata.description,
    path: pageMetadata.alternates.canonical,
  }),
};

const HOME_PILLARS = [
  {
    src: "/images/pillars/use-case-rankings.png",
    title: "Per-Use-Case Rankings",
    description: "No composite score: models are ranked per use case from the side-by-side comparisons inside each study.",
  },
  {
    src: "/images/pillars/protocol-baselines.png",
    title: "Protocol Baselines",
    description: "A baseline appears only where the same study scores it on the same protocol.",
  },
  {
    src: "/images/pillars/pareto-efficiency.png",
    title: "Independence and Coverage",
    description: "Each rank shows who produced the result and how many of the use case's comparisons score the model.",
  },
  {
    src: "/images/pillars/source-evidence.png",
    title: "Source Evidence",
    description: "Every value links to its result record, its source and any open discrepancy.",
  },
] as const;

export default function BenchmarksPage() {
  const { catalogue, query } = buildCatalogue();
  const useCases = (catalogue.coverage.use_cases as { use_cases?: number } | undefined)?.use_cases ?? 0;
  const disagreements = contestedList({})?.totals;

  const boardsFile = releaseBoardsFile(catalogue.release_id);
  const fullReach = reachFromBoardsFile(boardsFile, (id) => query.record(id)?.kind ?? null);
  const topReach = homeReach(fullReach.rows, fullReach.columns, 8);
  const leaders = boardLeaders(boardsFile);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(catalogueWebsiteJsonLd) }}
      />
      <PageHeader
        eyebrow={[
          "The Independent Standard for Biological AI",
          `Release ${catalogue.released_at.slice(0, 10)}`,
        ]}
        title="Independent Benchmarks for Biological Models"
        intro={HERO}
      >
        <nav className={styles.journeys} aria-label="Ways to start">
          {useCases > 0 && (
            <a className={styles.primaryJourney} href="/use-cases/">
              <strong>Start from a biological question</strong>{" "}
              <span>{useCases} {useCases === 1 ? "use case" : "use cases"}</span>
            </a>
          )}
          <span className={styles.journeyJoiner}>
            {useCases > 0 ? "or from" : "Or start from"}
          </span>
          <a href="/models/">
            <strong>A model you know</strong> <span>Models</span>
          </a>
          <a href="/benchmarks/">
            <strong>A benchmark</strong> <span>Benchmarks</span>
          </a>
        </nav>

        {disagreements && (
          <div className={styles.heroFooter}>
            <div className={`${contested.notice} ${styles.compactNotice}`}>
              <p>
                <a href="/contested/?status=open">
                  {disagreements.open} open {disagreements.open === 1 ? "disagreement" : "disagreements"} between studies
                </a>
                {disagreements.settled > 0 && <>, {disagreements.settled} settled</>} in this release.
                {HOME_NOTICE && (
                  <>
                    {" "}
                    <a href={HOME_NOTICE.href}>{HOME_NOTICE.link}</a>
                  </>
                )}
              </p>
            </div>
          </div>
        )}
      </PageHeader>

      <div className="wrap content">
        {topReach.rows.length > 0 && <section className={styles.leaderboardSection} aria-labelledby="reach-heading">
          <div className={styles.sectionHeaderRow}>
            <div className={styles.sectionHeader}>
              <span className={styles.sectionKicker}>Cross-task coverage</span>
              <h2 id="reach-heading">Models across use cases</h2>
              <p className={styles.sectionIntro}>
                The top row shows who leads each use case across every published study; the rows below show how the most widely tested models place across those boards, with first on the left.
              </p>
            </div>
            <a className={styles.sectionActionLink} href="/models/reach/">
              All {fullReach.rows.length} models
            </a>
          </div>
          <ModelReachMatrix rows={topReach.rows} columns={topReach.columns} groups={fullReach.groups} leaders={leaders} />
          <p className={`${styles.sectionFooter} ${styles.inlineLinks}`}>
            <a href="/models/reach/">See all {fullReach.rows.length} models across use cases</a>
            {useCases > 0 && (
              <>
                {" · "}
                <a href="/use-cases/">Browse all {useCases} {useCases === 1 ? "use case" : "use cases"}</a>{" "}
                <span className={styles.muted}>(including somatic, RNA fusion, RNA structure and single-cell)</span>
              </>
            )}
          </p>
          <HowToCite title="Use-case leaderboards" path="/" releaseId={catalogue.release_id} className={`${styles.muted} ${styles.inlineLinks}`} compact />
        </section>}

        <section className={styles.methodologySection} aria-labelledby="methodology-heading">
          <div className={styles.sectionHeader}>
            <span className={styles.sectionKicker}>Methodology</span>
            <h2 id="methodology-heading">How rankings work</h2>
            <p className={styles.sectionIntro}>
              Every ranking comes from head-to-head comparisons inside published studies, with direct links back to each source record and protocol.
            </p>
          </div>
          <div className={styles.valueProps}>
            {HOME_PILLARS.map((pillar) => (
              <div key={pillar.title} className={styles.valuePropCard}>
                <Image
                  src={pillar.src}
                  alt=""
                  width={48}
                  height={48}
                  decoding="async"
                  unoptimized
                  className={styles.valuePropImg}
                />
                <div>
                  <strong className={styles.valuePropTitle}>{pillar.title}</strong>
                  <p className={styles.valuePropDesc}>{pillar.description}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Database Search & Supporting Content Wrapped in Explorer */}
        <Explorer
          initial={query.list({ kind: "model", limit: BROWSE_PAGE_SIZE })}
          release={query.release()}
        >
          <CatalogueEvidence query={query} compact />

          <section
            className={styles.workflowSection}
            aria-label="Agent integration and database downloads"
          >
            <AgentConnect />
            <CatalogueDownloads
              compact
              releaseId={catalogue.release_id}
              releasedAt={catalogue.released_at}
            />
          </section>
        </Explorer>
      </div>
    </>
  );
}
