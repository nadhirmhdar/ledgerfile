import { Badge } from "@/ui/badge";
import { ListRow, ListRows, Section } from "@/ui/layout";
import { planningSteps, stepTone } from "@/ui/audit-view";
import { plainCount } from "@/ui/text";
import type { PlanningCtx } from "./context";

/** PlanningStepsSection: moved out of the audit planning page unchanged (UX slice 5, step 1: a pure move). */
export function PlanningStepsSection({ c }: { c: PlanningCtx }) {
  const { planning } = c;
  return (
    <Section title="Planning steps" description="Unfinished audit work holds up the lock.">
      <ListRows>
        {planningSteps(planning).map((s) => (
          <ListRow
            key={s.key}
            title={s.title}
            href={s.anchor}
            subtitle={s.waiting ?? (s.detail ? plainCount(s.detail) : undefined)}
            meta={<Badge tone={stepTone(s)}>{s.label}</Badge>}
          />
        ))}
      </ListRows>
    </Section>
  );
}
