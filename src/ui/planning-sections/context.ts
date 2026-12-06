import type { ReactNode } from "react";
import type * as audit from "@/server/audit";
import type { getApprovals } from "@/server/partner-approvals";
import type { getAnsweredDerivation, getAreaSignificance, getRevenuePresumption } from "@/server/planning-answers";
import type { listAreaAssignments } from "@/server/area-assignments";
import type { getEngagementTeam } from "@/server/engagement-team";
import type * as repo from "@/server/repo";
import type { computeMateriality, RiskLevel } from "@/domain/audit";
import type { guideRangesOf } from "@/domain/planning-settings";
import type { approvalView, planningSteps } from "@/ui/audit-view";

type Awaited1<T extends (...a: never[]) => Promise<unknown>> = Awaited<ReturnType<T>>;

/**
 * Everything the audit planning page works out once and its sections read: the engagement, the audit overview, the planning answers,
 * who may do what, and the page's own address. The page builds it; each section takes it and draws one part of the page.
 */
export interface PlanningCtx {
  id: string;
  base: string;
  session: repo.Session;
  engagement: NonNullable<Awaited1<typeof repo.getEngagement>>;
  overview: NonNullable<Awaited1<typeof audit.getAuditOverview>>;
  planned: Awaited1<typeof getAnsweredDerivation>;
  significance: Awaited1<typeof getAreaSignificance>;
  revenue: Awaited1<typeof getRevenuePresumption>;
  areaTeams: Awaited1<typeof listAreaAssignments>;
  team: Awaited1<typeof getEngagementTeam>;
  approvals: Awaited1<typeof getApprovals>;
  open: boolean;
  reviewer: boolean;
  approval: NonNullable<Awaited1<typeof audit.getAuditOverview>>["approval"];
  m: NonNullable<Awaited1<typeof audit.getAuditOverview>>["materiality"];
  guide: ReturnType<typeof guideRangesOf>;
  guideWarnings: ReturnType<typeof computeMateriality>["warnings"];
  assertionLabel: Map<string, string>;
  levelLabel: Map<RiskLevel, string>;
  areasAssessed: number;
  sigBadge: (code: string, fixed: boolean) => ReactNode;
  planning: Parameters<typeof planningSteps>[0];
  approvalShown: ReturnType<typeof approvalView>;
  inputCls: string;
}
