import type { ReactNode } from "react";
import { buttonClass } from "./button";

/** Class names for form controls that sit inside existing forms (a plain element keeps its name, value and label as they are). */
export const ctl =
  "min-h-10 max-w-full rounded-md border border-border-input bg-surface px-3 py-1.5 text-sm text-ink transition-colors hover:border-border-strong focus-visible:border-accent disabled:bg-surface-muted disabled:text-ink-muted";
export const ctlWarn = "min-h-10 max-w-full rounded-md border border-warning bg-warning-soft px-3 py-1.5 text-sm text-ink transition-colors hover:border-border-strong";
export const fieldLabel = "flex min-w-0 max-w-full flex-col gap-1 text-sm font-medium text-ink";

/**
 * A closed section that opens in place. The summary looks like a secondary button, so it reads as an action. Where it is the one thing a page is for
 * (`primary`), the summary is the filled button only while the section is closed: once it is open, the form inside holds the page's primary button.
 */
export function Disclosure({ summary, open = false, primary = false, id, children, className = "" }: { summary: string; open?: boolean; primary?: boolean; id?: string; children: ReactNode; className?: string }) {
  const opened = "group-open/disclosure:border-border-control group-open/disclosure:bg-surface group-open/disclosure:text-ink group-open/disclosure:shadow-none group-open/disclosure:hover:bg-surface-muted group-open/disclosure:hover:text-accent";
  return (
    <details id={id} open={open} className={`${primary ? "group/disclosure " : ""}rounded-lg border border-border bg-surface shadow-card ${className}`}>
      <summary className={`${buttonClass(primary ? "primary" : "secondary")} ${primary ? opened : ""} m-3 w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{summary}</summary>
      <div className="border-t border-border px-4 py-4 sm:px-5">{children}</div>
    </details>
  );
}
