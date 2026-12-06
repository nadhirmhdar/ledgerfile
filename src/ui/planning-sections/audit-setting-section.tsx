import { ActionForm } from "@/app/action-form";
import { setAuditEnabledAction } from "@/app/audit-actions";
import { Button } from "@/ui/button";
import { Disclosure } from "@/ui/controls";
import { Card } from "@/ui/layout";
import type { PlanningCtx } from "./context";

/** Turning the audit off is rare, so it is folded (closed by default). It stays the danger button, with the same condition as before. */
export function AuditSettingSection({ c }: { c: PlanningCtx }) {
  const { id, open, reviewer } = c;
  return (
    <>
      {open && reviewer && (
        <Card title="Audit setting" description="The audit can be turned off only while no work has been recorded on any procedure.">
          <Disclosure summary="Turn the audit off">
            <ActionForm action={setAuditEnabledAction} fields={{ engagementId: id, on: "false" }}>
              <Button variant="danger">Turn the audit off</Button>
            </ActionForm>
          </Disclosure>
        </Card>
      )}
    </>
  );
}
