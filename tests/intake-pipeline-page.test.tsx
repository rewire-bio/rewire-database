import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import IntakePipelinePage from "../app/evidence/intake/page";

describe("/evidence/intake/ product page", () => {
  it("renders the accessible target-state diagram, status badges, and literature citations cleanly", () => {
    const html = renderToStaticMarkup(<IntakePipelinePage />);
    expect(html).toContain('role="img"');
    expect(html).toContain("STAGE 01");
    expect(html).toContain("STAGE 06");
    expect(html).toContain("Live today");
    expect(html).toContain("Rolling out");
    expect(html).toContain("Coming soon");
    for (const cite of [
      "Brown",
      "Nuijten",
      "Marie",
      "Dehghani",
      "Bouthillier",
      "Liao",
      "Kapoor",
    ]) {
      expect(html).toContain(cite);
    }
    expect(html).toContain("How the pipeline is measured");
    expect(html).toContain("Canonical linking");
    expect(html).toContain("Contamination");
    expect(html).not.toMatch(/[—–→]/);
    expect(html).not.toContain("-&gt;");
    for (const internalToken of [
      "paper_compilation",
      "same_data_as",
      "evaluates_task",
      "configuration_of",
      "method_role",
      "needs_review",
      "split_isolation",
      "needs_parent",
    ]) {
      expect(html).not.toContain(internalToken);
    }
  });
});
