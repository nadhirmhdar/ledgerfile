import { Badge } from "@/ui/badge";
import { ListRow, ListRows, Section } from "@/ui/layout";
import { programmeProgress } from "@/ui/audit-view";
import type { PlanningCtx } from "./context";

/** Step 3: each area's own page, where its programme is worked, with the progress the page already reads. Shows nothing new: no extra query, no form. */
export function ProgrammesSection({ c }: { c: PlanningCtx }) {
  const { base, overview } = c;
  return (
    <Section title="Area programmes" id="area-programmes" description="Each area's programme is worked on its own page. The ratings that load it are set in step 2.">
      <ListRows>
        {overview.areas.map((area) => {
          const prog = programmeProgress(area);
          return (
            <ListRow
              key={area.code}
              title={`${area.code} ${area.title}`}
              href={`${base}/audit/${area.code}`}
              meta={
                <span className="flex flex-wrap items-center justify-end gap-2">
                  <span className="whitespace-nowrap">{prog.loaded ? `${prog.done} of ${prog.total}` : prog.label}</span>
                  {prog.toReview && <Badge tone="warning">{prog.toReview}</Badge>}
                  {prog.toFinish && <Badge tone="warning">{prog.toFinish}</Badge>}
                </span>
              }
            />
          );
        })}
      </ListRows>
    </Section>
  );
}
