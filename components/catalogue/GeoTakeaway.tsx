import React from "react";
import styles from "./GeoTakeaway.module.css";
import type { GeoTakeawayData } from "../../lib/geo-takeaway";

export interface GeoTakeawayProps {
  data?: Partial<GeoTakeawayData>;
  title?: string;
  primaryStatement?: string;
  secondaryStatement?: string;
  className?: string;
  testId?: string;
  variant?: "banner" | "card" | "inline";
}

export function GeoTakeaway({
  data,
  title = data?.title || "Executive Takeaway",
  primaryStatement = data?.primaryStatement || "",
  secondaryStatement = data?.secondaryStatement,
  className = "",
  testId = "geo-takeaway",
  variant = "banner",
}: GeoTakeawayProps) {
  if (!primaryStatement) return null;

  const highlights = data?.highlights;
  const statements = data?.statements;
  const primary = statements?.length
    ? <ul className={`${styles.primaryStatement} ${highlights ? styles.srOnly : ""}`}>{statements.map((s) => <li key={s}>{s}</li>)}</ul>
    : null;

  return (
    <section
      className={`${styles.geoTakeaway} ${styles[variant]} ${className} geo-takeaway`}
      data-geo-takeaway="true"
      aria-label={title}
    >
      <div className={styles.header} data-testid={testId}>
        <span className={styles.dot} aria-hidden="true" />
        <strong className={styles.title}>{title}</strong>
      </div>
      {highlights ? (
        <>
          {primary ?? <p className={styles.srOnly}>{primaryStatement}</p>}
          <div className={styles.highlightsGrid}>
            {highlights.map((item) => (
              <div key={item.label} className={styles.highlightCard} data-testid={item.rows ? "order-card" : undefined}>
                <span className={styles.highlightLabel}>{item.href ? <a href={item.href}>{item.label}</a> : item.label}</span>
                <strong className={styles.highlightValue}>{item.value}</strong>
                {item.rows && (
                  <ol className={styles.highlightRows}>
                    {item.rows.map((row) => (
                      <li key={row.name}>
                        <span className={styles.highlightPosition}>{row.position}</span> {row.name}
                      </li>
                    ))}
                  </ol>
                )}
                <span className={styles.highlightSub}>{item.subtext}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        primary ?? <p className={styles.primaryStatement}>{primaryStatement}</p>
      )}
      {secondaryStatement && (
        <p className={styles.secondaryStatement}>
          {secondaryStatement}
        </p>
      )}
    </section>
  );
}

export default GeoTakeaway;
