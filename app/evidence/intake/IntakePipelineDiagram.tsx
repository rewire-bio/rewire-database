import styles from "./pipeline.module.css";

interface Stage {
  step: string;
  title: string;
  x: number;
  accent?: boolean;
  bullets: readonly string[];
  tag: string;
}

const STAGES: readonly Stage[] = [
  {
    step: "01",
    title: "Submit a paper",
    x: 16,
    bullets: [
      "DOI, PMCID, preprint URL",
      "Attach CSV / XLSX / XML",
      "Optional use case target",
      "Shared bot & user inbox",
    ],
    tag: "Live today",
  },
  {
    step: "02",
    title: "Archive & locate",
    x: 222,
    bullets: [
      "XML, HTML, then tables",
      "PDF kept as fallback",
      "SHA-256 hash & licence",
      "Exact cell spans & refs",
    ],
    tag: "Live today",
  },
  {
    step: "03",
    title: "Link to graph",
    x: 428,
    accent: true,
    bullets: [
      "Models & checkpoints",
      "Shared tasks & splits",
      "Spot copied tables",
      "Tag oracle & null rows",
    ],
    tag: "Target state",
  },
  {
    step: "04",
    title: "Two-reader verify",
    x: 634,
    bullets: [
      "Deterministic grid pass",
      "Model verifier pass",
      "Checks units & direction",
      "Pinned to raw bytes",
    ],
    tag: "Live today",
  },
  {
    step: "05",
    title: "Automated QC",
    x: 840,
    accent: true,
    bullets: [
      "CI & domain bounds",
      "GRIM sample-size check",
      "Stale copied baselines",
      "Cross-study drift check",
    ],
    tag: "Live + rollout",
  },
  {
    step: "06",
    title: "Synthesize & route",
    x: 1046,
    bullets: [
      "Update use-case boards",
      "Open Contested leads",
      "Surface audit checklists",
      "Route code bugs to runner",
    ],
    tag: "Live + rollout",
  },
];

export default function IntakePipelineDiagram() {
  return (
    <div
      className={styles.diagramFrame}
      tabIndex={0}
      role="region"
      aria-label="Target-state benchmark paper ingestion and automated quality-control architecture"
    >
      <svg
        className={styles.diagramSvg}
        viewBox="0 0 1248 390"
        role="img"
        aria-labelledby="intake-diagram-title intake-diagram-desc"
      >
        <title id="intake-diagram-title">
          Target-state paper ingestion, graph linking, and automated quality-control pipeline
        </title>
        <desc id="intake-diagram-desc">
          Six sequential stages connect submitted benchmark papers to archived source bytes, canonical models, checkpoints, tasks, and dataset splits, two-reader verification, automated literature quality checks, and public use-case boards, contested leads, or runnable code probes.
        </desc>

        <rect
          x="1"
          y="1"
          width="1246"
          height="388"
          rx="12"
          fill="var(--bg-subtle)"
          stroke="var(--line)"
          strokeWidth="1.5"
        />

        <text
          x="24"
          y="30"
          fill="var(--ink-3)"
          fontFamily="var(--mono)"
          fontSize="11"
          fontWeight="600"
          letterSpacing="0.08em"
        >
          SIX-STAGE REPRODUCIBLE INGESTION AND AUTOMATED QUALITY CONTROL (TARGET ARCHITECTURE)
        </text>

        {STAGES.map((stage, idx) => {
          const cardWidth = 186;
          const cardY = 48;
          const cardHeight = 194;
          const arrowStartX = stage.x + cardWidth;
          const arrowEndX = stage.x + cardWidth + 20;
          const arrowY = cardY + cardHeight / 2;
          return (
            <g key={stage.step}>
              <rect
                x={stage.x}
                y={cardY}
                width={cardWidth}
                height={cardHeight}
                rx="8"
                fill={stage.accent ? "var(--accent-soft)" : "var(--card)"}
                stroke={stage.accent ? "var(--accent)" : "var(--line-2)"}
                strokeWidth={stage.accent ? "1.8" : "1.2"}
              />
              <text
                x={stage.x + 14}
                y={cardY + 24}
                fill="var(--accent-ink)"
                fontFamily="var(--mono)"
                fontSize="11"
                fontWeight="700"
              >
                STAGE {stage.step}
              </text>
              <text
                x={stage.x + 14}
                y={cardY + 46}
                fill="var(--ink)"
                fontFamily="var(--sans)"
                fontSize="14"
                fontWeight="700"
              >
                {stage.title}
              </text>
              <line
                x1={stage.x + 14}
                y1={cardY + 58}
                x2={stage.x + cardWidth - 14}
                y2={cardY + 58}
                stroke={stage.accent ? "var(--accent)" : "var(--line)"}
                strokeWidth="1"
              />
              {stage.bullets.map((line, lineIdx) => (
                <text
                  key={line}
                  x={stage.x + 14}
                  y={cardY + 80 + lineIdx * 24}
                  fill="var(--ink-2)"
                  fontFamily="var(--sans)"
                  fontSize="11.5"
                >
                  {line}
                </text>
              ))}
              <rect
                x={stage.x + 14}
                y={cardY + cardHeight - 32}
                width={cardWidth - 28}
                height="20"
                rx="4"
                fill={stage.accent ? "var(--card)" : "var(--bg-subtle)"}
                stroke="var(--line)"
                strokeWidth="1"
              />
              <text
                x={stage.x + cardWidth / 2}
                y={cardY + cardHeight - 18}
                textAnchor="middle"
                fill="var(--accent-ink)"
                fontFamily="var(--mono)"
                fontSize="10"
                fontWeight="600"
              >
                {stage.tag}
              </text>

              {idx < STAGES.length - 1 && (
                <g>
                  <line
                    x1={arrowStartX + 2}
                    y1={arrowY}
                    x2={arrowEndX - 5}
                    y2={arrowY}
                    stroke="var(--accent-ink)"
                    strokeWidth="2"
                  />
                  <polygon
                    points={`${arrowEndX - 6},${arrowY - 4} ${arrowEndX - 1},${arrowY} ${arrowEndX - 6},${arrowY + 4}`}
                    fill="var(--accent-ink)"
                  />
                </g>
              )}
            </g>
          );
        })}

        {/* Bottom feedback & boundary strip */}
        <line
          x1="428"
          y1="242"
          x2="428"
          y2="278"
          stroke="var(--line-2)"
          strokeWidth="1.4"
          strokeDasharray="4 3"
        />
        <line
          x1="840"
          y1="242"
          x2="840"
          y2="278"
          stroke="var(--accent)"
          strokeWidth="1.4"
          strokeDasharray="4 3"
        />
        <line
          x1="1139"
          y1="242"
          x2="1139"
          y2="278"
          stroke="var(--line-2)"
          strokeWidth="1.4"
          strokeDasharray="4 3"
        />

        <rect
          x="16"
          y="278"
          width="588"
          height="92"
          rx="8"
          fill="var(--card)"
          stroke="var(--line)"
          strokeWidth="1.2"
        />
        <text
          x="32"
          y="302"
          fill="var(--ink)"
          fontFamily="var(--sans)"
          fontSize="13"
          fontWeight="700"
        >
          Why early graph linking governs downstream quality control
        </text>
        <text
          x="32"
          y="324"
          fill="var(--ink-2)"
          fontFamily="var(--sans)"
          fontSize="11"
        >
          1. Paper-local entities starve cross-study comparisons even when numbers match.
        </text>
        <text
          x="32"
          y="343"
          fill="var(--ink-2)"
          fontFamily="var(--sans)"
          fontSize="11"
        >
          2. Linking models, checkpoints, tasks, and splits avoids conflating cohorts.
        </text>
        <text
          x="32"
          y="362"
          fill="var(--ink-2)"
          fontFamily="var(--sans)"
          fontSize="11"
        >
          3. Detecting copied tables and oracle upper bounds keeps public boards clean.
        </text>

        <rect
          x="624"
          y="278"
          width="608"
          height="92"
          rx="8"
          fill="var(--card)"
          stroke="var(--line)"
          strokeWidth="1.2"
        />
        <text
          x="640"
          y="302"
          fill="var(--ink)"
          fontFamily="var(--sans)"
          fontSize="13"
          fontWeight="700"
        >
          Observability boundary: published tables versus runnable code
        </text>
        <text
          x="640"
          y="324"
          fill="var(--ink-2)"
          fontFamily="var(--sans)"
          fontSize="11"
        >
          Observable in literature: copied tables, stale baselines, missing intervals, bounds,
        </text>
        <text
          x="640"
          y="343"
          fill="var(--ink-2)"
          fontFamily="var(--sans)"
          fontSize="11"
        >
          GRIM checks, oracle upper bounds, regime reversals, and cross-study score drift.
        </text>
        <text
          x="640"
          y="362"
          fill="var(--accent-ink)"
          fontFamily="var(--sans)"
          fontSize="11"
          fontWeight="600"
        >
          Requires runnable code (rewirebench): batch coupling, shortcuts, pretraining overlap.
        </text>
      </svg>
    </div>
  );
}
