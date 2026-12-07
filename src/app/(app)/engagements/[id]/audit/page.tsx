import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import * as repo from "@/server/repo";
import * as audit from "@/server/audit";
import { ASSERTIONS, computeMateriality, LIBRARY_STATUS, RISK_LEVELS } from "@/domain/audit";
import { guideRangesOf } from "@/domain/planning-settings";
import { getAnsweredDerivation, getAreaSignificance, getRevenuePresumption } from "@/server/planning-answers";
import { AREA_BY_CODE } from "@/domain/audit";
import { ActionForm } from "@/app/action-form";
import { setAuditEnabledAction } from "@/app/audit-actions";
import { Badge } from "@/ui/badge";
import { Button, LinkButton } from "@/ui/button";
import { ctl } from "@/ui/controls";
import { Callout, EmptyState } from "@/ui/feedback";
import { Card, PageHeader, EngagementFacts } from "@/ui/layout";
import { getApprovals } from "@/server/partner-approvals";
import { PartnerApprovalsSection } from "@/ui/partner-approvals-section";
import { canLock } from "@/domain/signoff";
import { approvalView, mayDo, planningSentence, planningSteps } from "@/ui/audit-view";
import { count } from "@/ui/text";
import { getAdoption } from "@/server/methodology-adoption";
import { adoptionLine } from "@/domain/methodology-adoption";
import { MethodologyLabel } from "@/ui/methodology-label";
import { EngagementNav } from "../nav";
import { listAreaAssignments } from "@/server/area-assignments";
import { getEngagementTeam } from "@/server/engagement-team";
import { ProgrammesSection } from "@/ui/planning-sections/programmes-section";
import { PlanningNav, PlanningNext } from "@/ui/planning-nav";
import { PlanningAnchorFallback } from "@/ui/planning-anchor-fallback";
import { defaultPlanningStep, parseStep, planningHref, planningNavItems, showsPlanningSteps } from "@/ui/planning-steps";
import { isCurrent } from "@/domain/partner-approvals";
import { MaterialitySection } from "@/ui/planning-sections/materiality-section";
import { AssistantSection } from "@/ui/planning-sections/assistant-section";
import { AreasSection } from "@/ui/planning-sections/areas-section";
import { ApprovalSection } from "@/ui/planning-sections/approval-section";
import { ChecklistsSection } from "@/ui/planning-sections/checklists-section";
import { MisstatementsSection } from "@/ui/planning-sections/misstatements-section";
import { OtherWorkSection } from "@/ui/planning-sections/other-work-section";
import { AuditSettingSection } from "@/ui/planning-sections/audit-setting-section";
import type { PlanningCtx } from "@/ui/planning-sections/context";

export const dynamic = "force-dynamic";

export default async function AuditPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const session = await getSession();
  const { engagement, overview, planned, revenue, significance, adoption, areaTeams, team, approvals } = await withFirm(await getDb(), session.firmId, async (tx) => ({
    engagement: await repo.getEngagement(tx, id),
    overview: await audit.getAuditOverview(tx, id),
    planned: await getAnsweredDerivation(tx, id),
    significance: await getAreaSignificance(tx, id, [...AREA_BY_CODE.values()]),
    revenue: await getRevenuePresumption(tx, id),
    adoption: (await getAdoption(tx)).state,
    areaTeams: await listAreaAssignments(tx, id),
    team: await getEngagementTeam(tx, id),
    approvals: await getApprovals(tx, id),
  }));
  if (!engagement || !overview) notFound();

  const open = engagement.status === "open";
  const reviewer = mayDo(session.role, "reviewer");
  const approval = overview.approval;
  const m = overview.materiality;
  const guide = guideRangesOf(planned!.settings.settings);
  const guideWarnings = m ? computeMateriality(m, guide).warnings : [];
  const assertionLabel = new Map(ASSERTIONS.map((a) => [a.code, a.label]));
  const levelLabel = new Map(RISK_LEVELS.map((l) => [l.code, l.label]));
  const base = `/engagements/${id}`;
  const areasAssessed = overview.areas.filter((a) => a.assessed).length;
  const sigBadge = (code: string, fixed: boolean) => {
    const s = significance.get(code);
    if (!s || fixed) return null;
    const decided = s.stored?.value ?? null;
    if (decided) return <Badge tone={decided === "yes" ? "warning" : "neutral"}>{decided === "yes" ? "Significant area (confirmed)" : "Not significant (confirmed)"}</Badge>;
    if (s.suggested) return <Badge tone={s.suggested === "yes" ? "warning" : "neutral"}>{s.suggested === "yes" ? "Suggested significant" : "Suggested not significant"}</Badge>;
    return null;
  };
  const planning = {
    role: session.role,
    open,
    materialitySet: m !== null,
    materialityStale: overview.materialityStale,
    areasAssessed,
    areasTotal: overview.areas.length,
    approval: approval.state,
    approvalNotReady: approval.notReady,
  };
  const approvalShown = approvalView({ state: approval.state, notReady: approval.notReady, open, role: session.role });
  const inputCls = `${ctl}`;
  // The page shows one of four steps, named in the address. A bare address or an unknown step is sent to the step the person should be on (never
  // resolved in place: a save on the bare address would otherwise re-draw on the next step and lose its own message).
  const showSteps = showsPlanningSteps(overview.areas.length, overview.enabled);
  const steps = planningSteps(planning);
  const step = parseStep(sp.step);
  if (showSteps && !step) redirect(`${base}/audit?step=${defaultPlanningStep(steps)}`);
  const partnerApprovals = (variant: "acceptance" | "planning") => (
    <PartnerApprovalsSection
      variant={variant}
      engagementId={id}
      approvals={approvals}
      partnerAssigned={!!team?.partner}
      isPartner={team?.partner?.id === session.userId && canLock(session.role)}
      open={open}
    />
  );
  const navItems = planningNavItems({
    steps,
    checklistsDone: overview.checklists.reduce((n, x) => n + x.completed, 0),
    checklistsTotal: overview.checklists.reduce((n, x) => n + x.steps, 0),
    riskApprovalCurrent: approval.state === "current",
    approvalsCurrent: isCurrent(approvals.planning) ? 1 : 0,
    approvalsTotal: 1,
    acceptancePending: !isCurrent(approvals.acceptance),
  });
  const c: PlanningCtx = { id, base, session, engagement, overview, planned, significance, revenue, areaTeams, team, approvals, open, reviewer, approval, m, guide, guideWarnings, assertionLabel, levelLabel, areasAssessed, sigBadge, planning, approvalShown, inputCls };

  return (
    <div className="py-8 text-ink">
      <PageHeader
        breadcrumb={[{ label: "All engagements", href: "/" }]}
        title="Audit planning"
        meta={<EngagementFacts client={engagement.clientName} periodStart={engagement.periodStart} periodEnd={engagement.periodEnd} />}
        subtitle={planningSentence({ enabled: overview.enabled, materialitySet: m !== null, materialityStale: overview.materialityStale, areasAssessed, areasTotal: overview.areas.length, approval: approval.state })}
      />
      <EngagementNav id={id} current="audit" status={engagement.status} archived={engagement.archivedAt !== null} />

      <div className="mt-6 space-y-8">
        <MethodologyLabel
          state={adoption}
          draft={
            <Callout variant="draft" title={`Methodology content: ${LIBRARY_STATUS}`}>
              The procedures loaded here come from the draft library in the repository&apos;s docs folder. Do not rely on them for a real audit until a qualified person has reviewed and approved that library.
              <span className="mt-1 block font-medium">{adoptionLine(adoption)}</span>
            </Callout>
          }
        />

        {overview.areas.length === 0 ? (
          <EmptyState
            title="Nothing to plan yet"
            description="Import a trial balance and map its accounts before planning the audit."
            action={
              <LinkButton href={`${base}/trial-balance`} variant="primary">
                Go to the trial balance
              </LinkButton>
            }
          />
        ) : !overview.enabled ? (
          <Card
            title="This engagement is not being audited"
            description={open ? "Turning the audit on lets you set materiality, assess risk and load audit programmes. Accounts-preparation engagements can leave it off." : "The audit was not turned on for this engagement before it was locked."}
          >
            {open ? (
              reviewer ? (
                <ActionForm action={setAuditEnabledAction} fields={{ engagementId: id, on: "true" }}>
                  <Button variant="primary">Turn the audit on</Button>
                </ActionForm>
              ) : (
                <Badge tone="neutral">Waiting for a reviewer or partner to turn the audit on</Badge>
              )
            ) : undefined}
          </Card>
        ) : (
          <>
            {overview.selfReviewed > 0 && (
              <Callout variant="warning" title="Reviewed by the person who did the work">
                {count(overview.selfReviewed, "procedure or checklist step", "procedures and checklist steps")} {overview.selfReviewed === 1 ? "was" : "were"} reviewed by the person who did the work, because the firm has no other reviewer. They had no second person. This is shown for the partner&apos;s attention and does not hold up the lock.
              </Callout>
            )}

            <PlanningNav base={base} items={navItems} current={step ?? "materiality"} />
            <PlanningAnchorFallback />

            {step === "materiality" && (
              <>
                {partnerApprovals("acceptance")}
                <MaterialitySection c={c} />
                <AssistantSection c={c} />
              </>
            )}

            {step === "risks" && (
              <>
                <AreasSection c={c} />
                <p className="text-sm text-ink-muted">
                  The{" "}
                  <Link href={planningHref(base, "planning-assistant")} className="font-medium text-accent underline underline-offset-2">
                    planning assistant
                  </Link>{" "}
                  is on the Materiality step, with the figures behind its suggestions. A suggestion for an area&apos;s ratings is also under that area&apos;s ratings.
                </p>
              </>
            )}

            {step === "programmes" && (
              <>
                <ChecklistsSection c={c} />
                <ProgrammesSection c={c} />
              </>
            )}

            {step === "approval" && (
              <>
                {partnerApprovals("planning")}
                <ApprovalSection c={c} />
                <MisstatementsSection c={c} />
                <OtherWorkSection c={c} />
                <AuditSettingSection c={c} />
              </>
            )}

            {step && <PlanningNext base={base} current={step} />}
          </>
        )}

        <p className="text-sm text-ink-muted">Not yet in the product: the auditor&apos;s report as a Word document.</p>
      </div>
    </div>
  );
}