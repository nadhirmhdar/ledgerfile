import { ActionForm } from "@/app/action-form";
import { approveRiskAssessmentAction } from "@/app/audit-actions";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Card, Section } from "@/ui/layout";
import { waitingFor } from "@/ui/audit-view";
import { plainCount } from "@/ui/text";
import type { PlanningCtx } from "./context";

/** ApprovalSection: moved out of the audit planning page unchanged (UX slice 5, step 1: a pure move). */
export function ApprovalSection({ c }: { c: PlanningCtx }) {
  const { id, open, approval, approvalShown } = c;
  return (
    <Section title="Partner approval of the risk assessment" id="approval">
      <Card>
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone={approvalShown.tone}>{approvalShown.label}</Badge>
          <span className="text-sm">
            {approval.state === "current" && `Approved by ${approval.approvedBy} on ${approval.approvedAt}.`}
            {approval.state === "lapsed" && `Approved by ${approval.approvedBy} on ${approval.approvedAt}, but materiality, a risk rating or the areas in scope have changed since.`}
            {approval.state === "none" && (open ? "The methodology expects approval before fieldwork starts; the engagement cannot be locked without it." : "No approval was recorded before this engagement was locked.")}
          </span>
        </p>
        <p className="mt-2 text-sm text-ink-muted">The approval covers materiality and the risk ratings above, as recorded here. It lapses by itself if any of them changes. It also lapses when a partner rebuts the presumed revenue risk or puts it back, because that changes the risk assessment the approval was given for.</p>
        {approvalShown.note && <p className="mt-2 text-sm">{plainCount(approvalShown.note)}</p>}
        {approvalShown.action === "approve" && (
          <ActionForm action={approveRiskAssessmentAction} fields={{ engagementId: id }} className="mt-3">
            <Button variant="primary">{approval.state === "lapsed" ? "Approve again" : "Approve risk assessment"}</Button>
          </ActionForm>
        )}
        {approvalShown.action === "waiting" && <p className="mt-3"><Badge tone="neutral">{waitingFor("partner")}</Badge></p>}
      </Card>
    </Section>
  );
}
