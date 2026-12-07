import type { Tx } from "./db";
import { areaCodesInScope, isEnabled } from "./audit";
import { CHECKLIST_BY_CODE, CHECKLISTS } from "../domain/audit";
import { areaTitle, ASSIGNABLE_AREAS } from "../domain/area-assignments";
import { PLANNING_STEP_KEYS, PLANNING_STEP_LABEL, planningStepHref, showsPlanningSteps } from "../ui/planning-steps";
import { sectionHref } from "../ui/engagement-nav";
import { containsFold, GROUP_CAP, type JumpItem } from "../ui/quick-jump";

/**
 * The planning steps and the audit area and checklist pages of one engagement that match the text: only what the planning page links to in the
 * engagement's present state. The page shows its steps when showsPlanningSteps holds; its programmes step then lists every area in scope, and every
 * checklist of a stage that has steps loaded. The caller has already checked the engagement belongs to the person's firm. Reads only.
 * The rows are the ones getAuditOverview builds these lists from, read without the rest of the overview.
 */
export async function auditPlaces(tx: Tx, engagementId: string, text: string): Promise<JumpItem[]> {
  const matches = (code: string) => containsFold(`${code} ${areaTitle(code)}`, text);
  const steps = PLANNING_STEP_KEYS.filter((k) => containsFold(PLANNING_STEP_LABEL[k], text));
  // Nothing in the library or the step names matches: no read at all.
  if (steps.length === 0 && !ASSIGNABLE_AREAS.some((a) => matches(a.code))) return [];

  if (!(await isEnabled(tx, engagementId))) return [];
  const inScope = await areaCodesInScope(tx, engagementId);
  if (!showsPlanningSteps(inScope.size, true)) return [];

  const out: JumpItem[] = steps.map((k) => ({
    label: PLANNING_STEP_LABEL[k],
    description: `Planning step ${PLANNING_STEP_KEYS.indexOf(k) + 1} of ${PLANNING_STEP_KEYS.length}`,
    href: planningStepHref(`/engagements/${engagementId}`, k),
  }));

  const loaded = await tx.query<{ code: string }>('select distinct area_code as code from audit_procedures where engagement_id = $1', [engagementId]);
  const stages = new Set(loaded.rows.map((r) => CHECKLIST_BY_CODE.get(r.code)?.stage));
  const linked = [
    ...[...inScope].map((code) => ({ code, kind: "Audit area" })),
    ...CHECKLISTS.filter((c) => stages.has(c.stage)).map((c) => ({ code: c.code, kind: "Checklist" })),
  ];
  out.push(
    ...linked
      .filter((p) => matches(p.code))
      .slice(0, GROUP_CAP)
      .map((p) => ({ label: `${p.code} ${areaTitle(p.code)}`, description: p.kind, href: sectionHref(engagementId, `/audit/${p.code}`) })),
  );
  return out;
}
