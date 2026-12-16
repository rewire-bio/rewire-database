import type { Metadata } from "next";
import Link from "next/link";
import Breadcrumbs from "@/components/catalogue/Breadcrumbs";
import { socialMetadata } from "@/lib/catalogue-sharing";
import dbStyles from "@/app/database/database.module.css";
import IntakePipelineDiagram from "./IntakePipelineDiagram";
import styles from "./pipeline.module.css";

const pageMetadata = {
  title: "Literature intake and automated quality checks",
  description:
    "How submitted benchmark papers are archived, linked to shared models, checkpoints and tasks, checked by two independent readers, and screened for statistical and cross-study discrepancies.",
  alternates: { canonical: "https://benchmarks.rewirebio.io/evidence/intake/" },
};

export const metadata: Metadata = {
  ...pageMetadata,
  ...socialMetadata({
    title: pageMetadata.title,
    description: pageMetadata.description,
    path: pageMetadata.alternates.canonical,
  }),
};

interface QualityCheckRow {
  name: string;
  status: "Live today" | "Rolling out" | "Coming soon";
  whatItTests: string;
  intakeNeeded: string;
  whereSurfaced: string;
  researchBasis: string;
}

const QUALITY_CHECKS: readonly QualityCheckRow[] = [
  {
    name: "Cross-study ordering reversals and two-study conflicts",
    status: "Live today",
    whatItTests:
      "Flags when one study reverses a model pair ranking agreed upon by multiple independent studies, or when two studies disagree cleanly.",
    intakeNeeded:
      "Consistent model and task links, plus one vote per study inside each task setting so multi-slice papers cannot dominate.",
    whereSurfaced: "Public Contested results pages and maintainer leads.",
    researchBasis:
      "Dehghani et al. (2021) on benchmark lottery aggregation and Bouthillier et al. (2021) on variance across comparison slices.",
  },
  {
    name: "Undeclared copied baseline tables",
    status: "Live today",
    whatItTests:
      "Detects when a paper copies multiple prior rows verbatim across shared systems and metrics without marking them as literature copies.",
    intakeNeeded:
      "Normalized system identities, metrics, and precision-preserving numeric values linked to existing store studies.",
    whereSurfaced: "Automated intake report and repository quality checks.",
    researchBasis:
      "Marie et al. (2021) across 769 NLP papers showing copied comparison tables hide incompatible preprocessing.",
  },
  {
    name: "Unmarked oracle, upper-bound, and null controls",
    status: "Live today",
    whatItTests:
      "Blocks ground-truth-assisted upper bounds, leaked variants, and random or shuffled controls from winning blind model rankings.",
    intakeNeeded:
      "Structured baseline control tags extracted alongside table labels and evaluation descriptions.",
    whereSurfaced: "Blocking pull-request check and automatic board exclusion.",
    researchBasis:
      "Kapoor & Narayanan (2023) taxonomy of feature, proxy, and evaluation leakage in ML-based science.",
  },
  {
    name: "Interval containment, domain bounds, and top-k monotonicity",
    status: "Live today",
    whatItTests:
      "Flags point estimates falling outside their own reported confidence bounds, out-of-range metrics, and inverted Top-1 to Top-20 curves.",
    intakeNeeded:
      "Parsed uncertainty intervals, normalized metric scales and units, and matched scoring parameters across top-k slices.",
    whereSurfaced: "Intake receipt and repository quality baseline.",
    researchBasis:
      "Nuijten et al. (2016) on automated internal consistency auditing of published test statistics.",
  },
  {
    name: "Split-isolation tiers and domain pitfall checklists",
    status: "Live today",
    whatItTests:
      "Separates random splits from deduplicated, homology-disjoint, chemical-scaffold, and donor or cohort holdouts using per-use-case checklists.",
    intakeNeeded:
      "Dataset split metadata and methods-section extraction keyed to the target biological use case.",
    whereSurfaced: "Dataset metadata, use-case checklists, and intake reports.",
    researchBasis:
      "Kapoor & Narayanan (2023) on non-independent splits inflating apparent biological generalization.",
  },
  {
    name: "Sample-size granularity check (GRIM for proportions)",
    status: "Rolling out",
    whatItTests:
      "Checks whether a reported accuracy or recall percentage can equal an integer numerator divided by the stated evaluation sample size N.",
    intakeNeeded:
      "Linked test set sample size N alongside reported decimal precision on exact count-based proportion metrics.",
    whereSurfaced: "Automated paper intake summary (store-wide sweep next).",
    researchBasis:
      "Brown & Heathers (2017) GRIM test for mathematically impossible summary proportions.",
  },
  {
    name: "Stale or superseded baseline propagation",
    status: "Rolling out",
    whatItTests:
      "Alerts when a newly copied baseline table matches an older preprint or deprecated evaluation later marked flawed or superseded.",
    intakeNeeded:
      "Copied-row provenance back-links matched to prior evaluations carrying concern or supersession records.",
    whereSurfaced: "Automated paper intake summary and developer outreach queue.",
    researchBasis:
      "Marie et al. (2021) on error propagation through unverified copied comparison rows.",
  },
  {
    name: "Checkpoint- and parameter-matched cross-study drift",
    status: "Coming soon",
    whatItTests:
      "Surfaces large score divergence when two independent papers evaluate the exact same released checkpoint under matching split and metric settings.",
    intakeNeeded:
      "First-class released checkpoint links, adaptation mode tags, and typed metric parameters replacing free-text notes.",
    whereSurfaced: "Contested results and neutral developer inquiry drafts.",
    researchBasis:
      "Liao et al. (2021) and Bouthillier et al. (2021) on silent benchmark drift across re-implementations.",
  },
  {
    name: "Regime-stratified cross-study verdicts",
    status: "Coming soon",
    whatItTests:
      "Computes independent study verdicts per input or aggregation regime so opposing behaviors across two sub-tasks do not cancel out.",
    intakeNeeded:
      "Structured protocol settings separation (for example zero-shot vs. linear probe, or per-item vs. consensus pooling).",
    whereSurfaced: "Expanded cross-study discrepancy engine and Contested pages.",
    researchBasis:
      "Dehghani et al. (2021) on aggregation artifacts when pooling heterogeneous benchmark protocols.",
  },
  {
    name: "Standard-error and confidence-interval width plausibility",
    status: "Coming soon",
    whatItTests:
      "Screens reported standard errors and confidence-interval widths against binomial or sampling bounds implied by sample size N.",
    intakeNeeded:
      "Linked test sample sizes paired with structured uncertainty types (SE, SD, or confidence bounds).",
    whereSurfaced: "Automated paper intake quality report.",
    researchBasis:
      "Nuijten et al. (2016) internal consistency checks adapted for empirical benchmark intervals.",
  },
];

function badgeClass(status: QualityCheckRow["status"]) {
  if (status === "Live today") return styles.statusLive;
  if (status === "Rolling out") return styles.statusRollout;
  return styles.statusSoon;
}

// Figures from the intake benchmark run on main after the sheet promotion change (all 40 papers).
const BENCHMARK_SNAPSHOT = {
  date: "4 December 2026",
  papers: "40",
  curated: "9,101",
  found: "2,374",
  promoted: "928",
  metricAgreement: "99.4%",
  unitAgreement: "97.4%",
} as const;

interface BenchmarkFamilyRow {
  family: string;
  question: string;
  ifLow: string;
  coverage: string;
}

const BENCHMARK_FAMILIES: readonly BenchmarkFamilyRow[] = [
  {
    family: "Gathering",
    question: "Did we collect every file the publication offers, including supplements?",
    ifLow: "Results are missing and nobody knows.",
    coverage: "Partly measured",
  },
  {
    family: "Reading",
    question: "Did we read the tables and place each number on the right row and column?",
    ifLow: "Numbers are missing or sit on the wrong row.",
    coverage: "Measured",
  },
  {
    family: "Interpretation",
    question: "Is each number given the right metric, unit and direction?",
    ifLow: "A right number carries the wrong meaning, such as a percentage read as a fraction.",
    coverage: "Measured for metric, unit and direction; not yet for dataset and split",
  },
  {
    family: "Canonical linking",
    question: "Is the result attached to the right model, dataset and benchmark records?",
    ifLow: "Results cannot be compared, and one model appears under several names.",
    coverage: "Model links measured on existing records; dataset and benchmark links not yet",
  },
  {
    family: "Comparability",
    question: "Do leaderboards rebuilt from pipeline output match the curated ones?",
    ifLow: "Boards are empty or ordered wrongly even when the numbers are right.",
    coverage: "Not yet measured",
  },
  {
    family: "Quality checks",
    question: "Do automatic checks flag known problems and stay quiet on clean papers?",
    ifLow: "Errors reach the site, or reviewers are buried in false flags.",
    coverage: "Measured; none of 11 known problems caught yet, and the test for false alarms is still weak",
  },
  {
    family: "Contamination",
    question: "Was a model trained on the data it is tested on?",
    ifLow: "A model tops a board on data it has already seen.",
    coverage: "Not yet measured",
  },
  {
    family: "Provenance",
    question: "Can every number be traced to a file, table, row and column?",
    ifLow: "A developer cannot check a number and a dispute cannot be settled.",
    coverage: "Partly measured",
  },
  {
    family: "Repeatability and cost",
    question: "Does the same paper give the same result, and what does a paper cost to process?",
    ifLow: "A rebuild of the catalogue is not repeatable or not affordable.",
    coverage: "Repeatability measured (40 of 40 papers); cost partly",
  },
];

export default function IntakePipelinePage() {
  return (
    <>
      <header className="page-head">
        <div className="wrap">
          <Breadcrumbs
            items={[
              { name: "Database", path: "/" },
              { name: "Evidence and sources", path: "/evidence/" },
              {
                name: "Literature intake and quality checks",
                path: "/evidence/intake/",
              },
            ]}
          />
          <span className="kick">Target architecture and quality control</span>
          <h1>From submitted paper to machine-checked evidence</h1>
          <p className="intro">
            How a submitted paper moves from raw DOI, preprint, or table bytes
            into a reproducible, graph-linked batch with automated statistical
            and cross-study quality checks surfaced before review.
          </p>
        </div>
      </header>

      <section className="block first">
        <div className="wrap">
          <nav className={dbStyles.nav} aria-label="Evidence navigation">
            <Link href="/evidence/">Evidence and sources</Link>
            <Link href="/contested/">Contested results</Link>
            <Link href="/investigations/">Discrepancy investigations</Link>
            <Link href="/contribute/">Contribute evidence</Link>
          </nav>

          <section className={dbStyles.section}>
            <h2>Intake and quality-control architecture</h2>
            <p>
              Rewire&apos;s intake pipeline separates deterministic archival,
              entity resolution, independent two-reader verification, and
              automated quality control into auditable, repeatable stages. Stages
              tagged <strong>Live today</strong> already run automatically on
              the public repository; stages tagged{" "}
              <strong>Target state</strong> and <strong>Live + rollout</strong>{" "}
              show the automated linking and screening roadmap currently being
              shipped across all biological domains.
            </p>
            <IntakePipelineDiagram />
            <p className={styles.caption}>
              Figure: Target-state literature intake pipeline. Running the
              pipeline twice on the same source bytes produces identical
              normalized table candidates, graph-link proposals, SHA-256
              receipts, and quality-check reports.
            </p>
          </section>

          <section className={dbStyles.section}>
            <h2>Submit a paper in one step</h2>
            <p>
              Researchers and curators can submit any published benchmark paper
              or preprint without writing JSON records by hand. Automated
              workflows archive the highest-priority machine-readable copy,
              promote deterministic table cells, attempt graph links against the
              existing catalogue, and post an inspection summary directly back to
              the submission thread.
            </p>
            <div className={styles.submitBox}>
              <article className={styles.actionCard}>
                <span className="tag">AUTOMATIC PAPER WORKFLOW</span>
                <h3>Submit a DOI, PMCID, preprint URL, or spreadsheet</h3>
                <p>
                  Open a tagged paper submission in the public data repository.
                  Automated tooling archives exact bytes, links unambiguous
                  models, datasets, and tasks, detects copied baseline tables,
                  and posts automated mathematical and cross-study checks as a
                  reproducible receipt.
                </p>
                <div className={styles.actionLinks}>
                  <a href="https://github.com/rewire-bio/rewire-benchmark-data/issues/new?template=submit-paper.yml">
                    Submit a paper on GitHub
                  </a>
                </div>
              </article>
              <article className={styles.actionCard}>
                <span className="tag">CURATED FORM WORKFLOW</span>
                <h3>Suggest a specific model, result, or correction</h3>
                <p>
                  Use the web contribution form when reporting an individual
                  model weight link, correcting an existing table transcription,
                  or annotating evaluation context on an existing record page.
                </p>
                <div className={styles.actionLinks}>
                  <Link href="/contribute/">Open contribution form</Link>
                  <Link href="/evidence/">Inspection standards</Link>
                </div>
              </article>
            </div>
          </section>

          <section className={dbStyles.section}>
            <h2>Why intake design governs downstream quality checks</h2>
            <p>
              Accurate optical or table parsing alone is not enough for
              cross-paper quality control. Even with zero numeric transcription
              errors, automated checkers stay blind whenever extracted numbers
              sit on isolated paper-local nodes or omit critical evaluation
              context.
            </p>
            <div className={styles.principleGrid}>
              <article className={styles.principleCard}>
                <h3>1. Link shared models and exact checkpoints</h3>
                <p>
                  Attaching every table column or row to its canonical model
                  family and, wherever known, its specific released checkpoint
                  and adaptation regime prevents comparing a frozen probe against
                  a full fine-tune or a pretraining revision under one generic
                  label.
                </p>
              </article>
              <article className={styles.principleCard}>
                <h3>2. Join canonical tasks and compatible splits</h3>
                <p>
                  Connecting protocols to shared tasks and dataset splits
                  multiplies cross-study coverage immediately, while split-tier
                  tags keep homology, chemical-scaffold, and clinical-cohort
                  holdouts distinct from random splits.
                </p>
              </article>
              <article className={styles.principleCard}>
                <h3>3. Separate fresh runs from copied tables</h3>
                <p>
                  Many ML papers copy baseline rows verbatim from prior tables.
                  Identifying copied rows at intake prevents stale or
                  incompatible numbers from masquerading as independent
                  replications and flags copied baselines later shown to be
                  flawed.
                </p>
              </article>
              <article className={styles.principleCard}>
                <h3>4. Quarantine oracle and null controls early</h3>
                <p>
                  Oracle upper bounds, leaked variants, and shuffled or random
                  controls belong in structured baseline metadata so automated
                  leaderboards never select an unblinded upper bound as a
                  model&apos;s best score.
                </p>
              </article>
            </div>
          </section>

          <section className={dbStyles.section}>
            <h2>Automated quality checks over published literature</h2>
            <p>
              The catalogue combines deterministic sanity checks from meta-science
              literature with graph-level cross-study comparisons. Automated
              flags are diagnostic leads rather than proof of wrongdoing, and
              unverified extraction batches never bypass two-reader review onto
              public pages.
            </p>
            <div
              className={dbStyles.tableScroll}
              tabIndex={0}
              role="region"
              aria-label="Automated literature quality checks"
            >
              <table className={dbStyles.resultTable}>
                <caption>
                  Automated checks organized by readiness status, required intake
                  structure, and meta-science motivation
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Check</th>
                    <th scope="col">Status</th>
                    <th scope="col">What it detects</th>
                    <th scope="col">Intake structure required</th>
                    <th scope="col">Research basis</th>
                  </tr>
                </thead>
                <tbody>
                  {QUALITY_CHECKS.map((row) => (
                    <tr key={row.name}>
                      <th scope="row">
                        <div>{row.name}</div>
                        <div className={dbStyles.muted}>{row.whereSurfaced}</div>
                      </th>
                      <td>
                        <span className={badgeClass(row.status)}>
                          {row.status}
                        </span>
                      </td>
                      <td>{row.whatItTests}</td>
                      <td>{row.intakeNeeded}</td>
                      <td>{row.researchBasis}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className={dbStyles.section}>
            <h2>How the pipeline is measured</h2>
            <p>
              The intake pipeline is scored against the catalogue&apos;s own
              hand-curated records. A fixed set of papers is run through the
              pipeline with no human help, and the output is compared with what
              curators recorded from the same papers. Half of the papers are
              held back: the pipeline is not tuned on them, and their
              per-paper results are kept out of the record the work is steered
              by. The benchmark runs on changes to the
              pipeline and every night.
            </p>
            <p>
              On {BENCHMARK_SNAPSHOT.date}, across {BENCHMARK_SNAPSHOT.papers}{" "}
              benchmark papers holding {BENCHMARK_SNAPSHOT.curated} hand-curated
              results, the pipeline working unaided located{" "}
              {BENCHMARK_SNAPSHOT.found} of them in a table it had read, and
              turned {BENCHMARK_SNAPSHOT.promoted} into results of its own.
              Those results agreed with the curated record on the metric for{" "}
              {BENCHMARK_SNAPSHOT.metricAgreement} and on the unit for{" "}
              {BENCHMARK_SNAPSHOT.unitAgreement}. Agreement on the model, dataset
              and benchmark each result belongs to is not yet scored, so this
              is not a count of leaderboard-ready results. These numbers are low because
              most published tables are still out of the pipeline&apos;s reach,
              and they are published so that progress can be checked. Results
              produced by the pipeline stay off public pages until verified.
            </p>
            <div
              className={dbStyles.tableScroll}
              tabIndex={0}
              role="region"
              aria-label="Measures the intake pipeline is held to"
            >
              <table className={dbStyles.resultTable}>
                <caption>
                  The nine families of measures and whether the benchmark
                  covers each today
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Family</th>
                    <th scope="col">The question it answers</th>
                    <th scope="col">Why it matters</th>
                    <th scope="col">Benchmark coverage</th>
                  </tr>
                </thead>
                <tbody>
                  {BENCHMARK_FAMILIES.map((row) => (
                    <tr key={row.family}>
                      <th scope="row">{row.family}</th>
                      <td>{row.question}</td>
                      <td>{row.ifLow}</td>
                      <td>{row.coverage}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              The full list of measures, their definitions and current values
              is in the{" "}
              <a href="https://github.com/rewire-bio/rewire-benchmark-data/blob/main/docs/intake-benchmark-measures.md">
                benchmark documentation
              </a>
              .
            </p>
          </section>

          <section className={dbStyles.section}>
            <h2>The published-literature boundary</h2>
            <p>
              Summary tables alone cannot diagnose implementation bugs hidden
              inside a single codebase when no independent group has re-executed
              that model. For example, inference batch-size coupling, label or
              string-canonicalization shortcuts, and undocumented external
              pretraining overlap are unobservable from table numbers alone.
            </p>
            <p>
              Rewire therefore pairs literature quality checks with executable
              benchmark suites: once a paper or model raises a discrepancy lead
              or unverified anomaly, runnable adapters verify invariance under
              single-sample versus batched inference, input perturbations, and
              randomized baselines under the{" "}
              <Link href="/independence/#rewire-runs">independence policy</Link>.
            </p>
          </section>

          <section className={dbStyles.section}>
            <h2>Methodological references</h2>
            <ol className={styles.references}>
              <li>
                Brown, N. J. L., &amp; Heathers, J. A. J. (2017). The GRIM test:
                a simple technique detects numerous anomalies in the reporting
                of results in psychology.{" "}
                <em>Social Psychological and Personality Science</em>, 8(4),
                363 to 369.
              </li>
              <li>
                Nuijten, M. B., Hartgerink, C. H. J., van Assen, M. A. L. M.,
                Epskamp, S., &amp; Wicherts, J. M. (2016). The prevalence of
                statistical reporting errors in psychology (1985 to 2013).{" "}
                <em>Behavior Research Methods</em>, 48(4), 1205 to 1226.
              </li>
              <li>
                Marie, B., Fujita, A., &amp; Rubino, R. (2021). Scientific
                credibility of machine translation research: a meta-evaluation
                of 769 papers. <em>Proceedings of ACL-IJCNLP 2021</em>, 7297 to
                7306.
              </li>
              <li>
                Dehghani, M., Tay, Y., Gritsenko, A. A., Zhao, Z., Houlsby, N.,
                Diaz, F., Metzler, D., &amp; Vinyals, O. (2021). The benchmark
                lottery. <em>arXiv:2107.07002</em>.
              </li>
              <li>
                Bouthillier, X., Delaunay, P., Bronzi, M., Trofimov, A.,
                Nichyporuk, B., Szeto, J., Sepahvand, N., Raff, E., Madan, K.,
                Voleti, V., Kahou, S. E., Michalski, V., Arbel, T., Pal, C.,
                Varoquaux, G., &amp; Vincent, P. (2021). Accounting for variance
                in machine learning benchmarks. <em>Proceedings of MLSys 2021</em>.
              </li>
              <li>
                Liao, T., Taori, R., Raji, I. D., &amp; Schmidt, L. (2021). Are
                we making much progress? A worrying analysis of recent
                neural recommendation and classification benchmarks.{" "}
                <em>NeurIPS Datasets and Benchmarks Track</em>.
              </li>
              <li>
                Kapoor, S., &amp; Narayanan, A. (2023). Leakage and the
                reproducibility crisis in machine-learning-based science.{" "}
                <em>Patterns</em>, 4(9), 100804.
              </li>
            </ol>
          </section>
        </div>
      </section>
    </>
  );
}
