import { PlanningAssistant } from "@/ui/planning-assistant";
import { canEditPlanningSettings } from "@/ui/planning-view";
import { Section } from "@/ui/layout";
import type { PlanningCtx } from "./context";

/** AssistantSection: moved out of the audit planning page unchanged (UX slice 5, step 1: a pure move). */
export function AssistantSection({ c }: { c: PlanningCtx }) {
  const { id, base, session, planned } = c;
  return (
    <Section title="Planning assistant" description="What the trial balance suggests for materiality, significant areas and indicators. It saves nothing." id="planning-assistant">
      <PlanningAssistant derivation={planned!.derivation} engagementId={id} questionnaireHref={`${base}/audit/questionnaire`} customised={planned!.settings.customised} settingsHref={canEditPlanningSettings(session.role) ? "/firm/planning" : null} />
    </Section>
  );
}
