import type { Metadata } from "next";
import Link from "next/link";
import Breadcrumbs from "@/components/catalogue/Breadcrumbs";
import ContributionForm from "./ContributionForm";
import styles from "@/app/database/database.module.css";
export const metadata: Metadata = {
  title: "Contribute biological model evidence",
  description:
    "Submit a specialist biological model, benchmark, result or correction for review.",
  robots: { index: false, follow: true },
  referrer: "no-referrer",
  alternates: { canonical: "https://benchmarks.rewirebio.io/contribute/" },
};
export default function ContributePage() {
  return (
    <>
      <header className="page-head">
        <div className="wrap">
          <Breadcrumbs items={[{ name: "Database", path: "/" }, { name: "Contribute", path: "/contribute/" }]} />
          <span className="kick">Contribute evidence</span>
          <h1>Help improve the database</h1>
          <p className="intro">
            Suggest a specialist biological model, benchmark, published result
            or correction. Every contribution is reviewed before publication.
          </p>
        </div>
      </header>
      <section className="block first">
        <div className="wrap">
          <div className={styles.notice}>
            Submitting a full paper by DOI, PMCID, or preprint URL?{" "}
            <a href="https://github.com/rewire-bio/rewire-benchmark-data/issues/new?template=submit-paper.yml">
              Open an automated paper ingestion request
            </a>{" "}
            or read the{" "}
            <Link href="/evidence/intake/">
              literature intake and quality-check overview
            </Link>
            .
          </div>
          <ContributionForm />
        </div>
      </section>
    </>
  );
}
