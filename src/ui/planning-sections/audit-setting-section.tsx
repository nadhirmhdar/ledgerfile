import { ActionForm } from "@/app/action-form";
import { setAuditEnabledAction } from "@/app/audit-actions";
import { Button } from "@/ui/button";
import { Card } from "@/ui/layout";
import type { PlanningCtx } from "./context";

/** AuditSettingSection: moved out of the audit planning page unchanged (UX slice 5, step 1: a pure move). */
export function AuditSettingSection({ c }: { c: PlanningCtx }) {
  const { id, open, reviewer } = c;
  return (
    <>
      {open && reviewer && (
        <Card title="Audit setting" description="The audit can be turned off only while no work has been recorded on any procedure.">
          <ActionForm action={setAuditEnabledAction} fields={{ engagementId: id, on: "false" }}>
            <Button variant="danger">Turn the audit off</Button>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
