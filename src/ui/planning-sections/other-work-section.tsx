import { ActionForm } from "@/app/action-form";
import { bringForwardAction } from "@/app/schedule-actions";
import { Button, LinkButton, buttonClass } from "@/ui/button";
import { Section } from "@/ui/layout";
import type { PlanningCtx } from "./context";

/** OtherWorkSection: moved out of the audit planning page unchanged (UX slice 5, step 1: a pure move). */
export function OtherWorkSection({ c }: { c: PlanningCtx }) {
  const { id, base, open, engagement } = c;
  return (
    <Section title="Other audit work">
      <div className="flex flex-wrap gap-2">
        <LinkButton href={`${base}/audit/letters`}>Engagement and representation letters</LinkButton>
        <LinkButton href={`${base}/audit/analytics`}>Analytical review and ratios</LinkButton>
        <LinkButton href={`${base}/audit/confirmations`}>External confirmations</LinkButton>
        <a href={`${base}/audit/schedules-export`} className={buttonClass("secondary")}>
          Export all test schedules (Excel)
        </a>
      </div>
      {open && engagement.priorEngagementId && (
        <ActionForm action={bringForwardAction} fields={{ engagementId: id }} className="mt-4">
          <Button variant="secondary">Bring forward last year&apos;s schedules</Button>
          <p className="mt-1 text-sm text-ink-muted">Copies the prior-year engagement&apos;s test schedules that have not been brought forward yet, as a starting point.</p>
        </ActionForm>
      )}
    </Section>
  );
}
