import { STAGES } from "@/domain/audit";
import { Badge } from "@/ui/badge";
import { ListRow, ListRows, Section } from "@/ui/layout";
import { checklistPill } from "@/ui/audit-view";
import type { PlanningCtx } from "./context";

/** ChecklistsSection: moved out of the audit planning page unchanged (UX slice 5, step 1: a pure move). */
export function ChecklistsSection({ c }: { c: PlanningCtx }) {
  const { base, overview } = c;
  return (
    <Section
      title="Checklists"
      description="Every step applies to every audit, except in the checklists marked optional. Only a reviewer or partner can mark a required step not applicable, and only a partner can complete a partner's sign-off step."
    >
      <div className="space-y-3">
        {STAGES.map((stage) => {
          const items = overview.checklists.filter((c) => c.stage === stage.code);
          const steps = items.reduce((n, c) => n + c.steps, 0);
          const done = items.reduce((n, c) => n + c.completed, 0);
          const toReview = items.reduce((n, c) => n + c.unreviewed, 0);
          const stagePill = checklistPill({ steps, completed: done, unreviewed: toReview });
          // Open when something here needs attention: work to review, or steps started and not finished.
          const active = toReview > 0 || (done > 0 && done < steps);
          // A stage with no checklist loaded (the audit has not been turned on) is one line, not an empty "0 of 0" row.
          if (steps === 0) {
            return (
              <p key={stage.code} className="rounded-lg border border-dashed border-border-strong px-4 py-3 text-sm">
                <span className="font-semibold text-ink">{stage.label}</span>{" "}
                <span className="text-ink-muted">No checklist is loaded for this stage. Checklists load when the audit is turned on.</span>
              </p>
            );
          }
          return (
            <details key={stage.code} open={active} className="rounded-lg border border-border bg-surface shadow-card">
              <summary className="flex min-h-12 cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 font-semibold">
                <span>{stage.label}</span>
                <span className="text-sm font-normal text-ink-muted">
                  {done} of {steps}
                </span>
                {stagePill && <Badge tone={stagePill.tone}>{stagePill.label}</Badge>}
              </summary>
              <div className="border-t border-border">
                <ListRows className="rounded-none border-0">
                  {items.map((c) => {
                    const pill = checklistPill(c);
                    return (
                      <ListRow
                        key={c.code}
                        title={`${c.code} ${c.title}`}
                        href={`${base}/audit/${c.code}`}
                        meta={
                          <span className="flex flex-wrap items-center justify-end gap-2">
                            <span className="whitespace-nowrap">
                              {c.completed} of {c.steps}
                            </span>
                            {pill && <Badge tone={pill.tone}>{pill.label}</Badge>}
                          </span>
                        }
                      />
                    );
                  })}
                </ListRows>
              </div>
            </details>
          );
        })}
      </div>
    </Section>
  );
}
