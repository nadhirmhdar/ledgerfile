import Link from "next/link";
import { nextPlanningStep, planningStepHref, PLANNING_STEP_LABEL, type PlanningNavItem, type PlanningStepKey } from "./planning-steps";

const MARK = { done: "✓", needs_attention: "!", todo: "○", waiting: "○", info: "–" } as const;
const STATE_WORD = { done: "Done", needs_attention: "Needs attention", todo: "Not done", waiting: "Waiting", info: "Progress" } as const;

/**
 * The four steps of audit planning, as an ordered list of links with what each stands at, in words and a mark (never colour alone). On a phone the
 * list scrolls inside its own box. The open step has aria-current="step". The third step shows checklist progress only: the checklists run to the
 * end of the audit, so it is never "done" here.
 */
export function PlanningNav({ base, items, current }: { base: string; items: PlanningNavItem[]; current: PlanningStepKey }) {
  return (
    <nav aria-label="Planning steps" className="rounded-lg border border-border bg-surface shadow-card">
      {/* relative: the screen-reader-only words inside are absolutely placed, and without a positioned ancestor they escape the scrolling box and widen the page on a phone */}
      <ol className="relative flex overflow-x-auto sm:grid sm:grid-cols-4 sm:overflow-visible">
        {items.map((it, i) => {
          const here = it.key === current;
          return (
            <li key={it.key} className="min-w-44 flex-1 border-border sm:min-w-0 [&:not(:first-child)]:border-l">
              <Link
                href={planningStepHref(base, it.key)}
                aria-current={here ? "step" : undefined}
                className={`block h-full px-3 py-2 transition-colors hover:bg-surface-muted focus-visible:outline-2 ${here ? "bg-accent-wash" : ""}`}
              >
                <span className="block text-xs text-ink-muted">{`Step ${i + 1}`}</span>
                <span className="block text-sm font-semibold text-ink">{it.label}</span>
                <span className="mt-1 flex items-start gap-1.5 text-sm text-ink">
                  <span aria-hidden="true" className="font-semibold">
                    {MARK[it.state]}
                  </span>
                  <span>
                    <span className="sr-only">{`${STATE_WORD[it.state]}: `}</span>
                    {it.text}
                  </span>
                </span>
                {it.note && <span className="mt-0.5 block text-xs text-ink-muted">{it.note}</span>}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** "Next: <step>" under a step's content; none after the last step. */
export function PlanningNext({ base, current }: { base: string; current: PlanningStepKey }) {
  const next = nextPlanningStep(current);
  if (!next) return null;
  return (
    <p className="text-sm">
      <span className="text-ink-muted">Next: </span>
      <Link href={planningStepHref(base, next)} className="font-medium text-accent underline underline-offset-2">
        {PLANNING_STEP_LABEL[next]}
      </Link>
    </p>
  );
}
