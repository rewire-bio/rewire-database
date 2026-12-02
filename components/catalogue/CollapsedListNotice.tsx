import React from "react";
import type { CollapsedListNoticeData, NotModelCollapseNotice } from "@/lib/use-case-collapse";

/** One-sentence notice shown directly under any collapsed ranking or comparison table. */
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
      See all {total} in <a href="#evidence">the comparisons below</a>.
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

/** One-sentence notice shown under a list whose "not a model record" entries are collapsed. */
export function CollapsedNotModelsNotice({
  notice,
  className,
  testId,
}: {
  notice: NotModelCollapseNotice;
  className?: string;
  testId?: string;
}) {
  const count = notice.count.toLocaleString("en-US");
  const links = notice.protocolLinks;
  return (
    <p className={className} data-testid={testId}>
      {count}{" "}
      {notice.count === 1
        ? "entry that is not a model in this database is"
        : "entries that are not models in this database are"}{" "}
      not listed.{" "}
      {links.length === 1 ? (
        <>
          See them on <a href={links[0].href}>the test&apos;s page</a>.
        </>
      ) : links.length > 1 ? (
        <>
          See them on the test pages:{" "}
          {links.map((link, i) => (
            <React.Fragment key={link.href}>
              {i > 0 && ", "}
              <a href={link.href}>{link.label}</a>
            </React.Fragment>
          ))}
          .
        </>
      ) : (
        <>
          See them in <a href="#evidence">the comparisons below</a>.
        </>
      )}
    </p>
  );
}
