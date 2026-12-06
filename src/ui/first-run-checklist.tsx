import Link from "next/link";
import { hideFirstRunAction, showFirstRunAction } from "@/app/first-run-actions";
import { SampleButton } from "@/app/sample-button";
import { Button } from "./button";
import { firstRunItems, SAMPLE_STAYS, type FirstRunState } from "./first-run";

/**
 * The getting-started checklist, above the engagement list. Each step says in words whether it is done, with a mark that does not rely on colour.
 * A step is a link only for someone who can do it; anyone else reads who does. The only button is the secondary one that adds the sample.
 */
export function FirstRunChecklist({ state }: { state: FirstRunState }) {
  const items = firstRunItems(state);
  return (
    <section aria-label="Getting started" className="mt-6 rounded-lg border border-border bg-surface px-4 py-4 shadow-card sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">Getting started</h2>
        <form action={hideFirstRunAction}>
          <Button variant="ghost" size="sm">
            Hide this checklist
          </Button>
        </form>
      </div>
      <ol className="mt-3 space-y-3">
        {items.map((item) => (
          <li key={item.key} className="flex gap-3">
            <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${item.done ? "border-success bg-success-soft text-success-strong" : "border-border-control text-ink-muted"}`}>
              {item.done ? "✓" : ""}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium">
                {item.href ? (
                  <Link href={item.href} className="rounded-sm text-accent hover:underline">
                    {item.title}
                  </Link>
                ) : (
                  item.title
                )}
                {item.optional && <span className="ml-2 font-normal text-ink-muted">(optional)</span>}
                <span className="ml-2 font-normal text-ink-muted">{item.done ? "Done" : "Not done yet"}</span>
              </p>
              <p className="text-sm text-ink-muted">{item.note}</p>
              {item.button === "sample" && (
                <div className="mt-2">
                  <SampleButton warning={SAMPLE_STAYS} />
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The small link that brings a hidden checklist back. */
export function BringBackChecklist() {
  return (
    <form action={showFirstRunAction} className="mt-4">
      <Button variant="ghost" size="sm">
        Show the getting-started checklist
      </Button>
    </form>
  );
}
