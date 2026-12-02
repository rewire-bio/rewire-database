import React from "react";
import type { CollapsedListNoticeData } from "@/lib/use-case-collapse";

/** One-sentence notice shown directly under any collapsed ranking, comparison or list. */
export function CollapsedListNotice({
  notice,
  as = "div",
  className,
  testId,
}: {
  notice: CollapsedListNoticeData;
  as?: "div" | "p";
  className?: string;
  testId?: string;
}) {
  const total = notice.totalCount.toLocaleString("en-US");
  const shown = notice.shownCount.toLocaleString("en-US");
  const top = notice.topCount.toLocaleString("en-US");
  const restCount = notice.totalCount - notice.shownCount;
  const rest = restCount.toLocaleString("en-US");
  const lead = notice.includesLinkedModels
    ? notice.shownCount === notice.topCount
      ? `Showing the ${notice.ranked ? "top" : "first"} ${top} of ${total} entries, and any that are a model in this database.`
      : `Showing ${shown} of ${total} entries: the ${notice.ranked ? "top" : "first"} ${top} and any that are a model in this database.`
    : `Showing the first ${top} of ${total} entries.`;

  const tail = notice.href ? (
    <>
      {" "}
      See all {total} on <a href={notice.href}>the test&apos;s page</a>.
    </>
  ) : (
    <>
      {" "}
      {rest} more {restCount === 1 ? "is" : "are"} not listed here.
    </>
  );

  if (as === "p") {
    return (
      <p className={className} data-testid={testId}>
        {lead}
        {tail}
      </p>
    );
  }
  return (
    <div className={className} data-testid={testId}>
      <p>
        {lead}
        {tail}
      </p>
    </div>
  );
}
