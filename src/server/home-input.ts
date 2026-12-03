import * as repo from "./repo";
import * as review from "./review";
import { getAuditOverview } from "./audit";
import { requestCounts } from "./client-requests";
import { confirmationSummary } from "./confirmations";
import { getPriorYearChecks } from "./prior-year-checks";
import { buildWorkingPaperIndex } from "./wp-index";
import { priorYearAttention } from "../ui/prior-year-view";
import type { Role } from "../domain/signoff";
import type { HomeInput } from "../ui/engagement-home";
import type { Tx } from "./db";

/**
 * What the engagement home and the step line are worked out from: the reads the home has always made, gathered in one place so that both use the
 * same ones. The reads only the overview page needs (team, people, area assignments, independence, quality review) stay in that page.
 *
 * Returns null when the engagement is not in the firm, or when a part of the file cannot be read. The reads themselves are returned too, so the
 * overview does not read them a second time.
 */
export async function getHomeInput(tx: Tx, firmId: string, engagementId: string, role: Role) {
  const engagement = await repo.getEngagement(tx, engagementId);
  if (!engagement) return null;
  const accounts = await repo.listAccounts(tx, engagementId);
  const audit = await getAuditOverview(tx, engagementId);
  const overview = await review.getOverview(tx, engagementId);
  const index = await buildWorkingPaperIndex(tx, engagementId);
  const requests = (await requestCounts(tx, engagementId)).overall;
  const confirmations = (await confirmationSummary(tx, engagementId)).overall;
  const priorYear = await getPriorYearChecks(tx, firmId, engagementId);
  if (!audit || !overview || !index) return null;

  const input: HomeInput = {
    engagementId,
    role,
    status: engagement.status,
    lockedByName: overview.lockedByName,
    lockedAt: overview.lockedAt,
    accounts: {
      total: accounts.length,
      unmapped: accounts.filter((a) => !a.groupCode).length,
      toAccept: accounts.filter((a) => a.groupCode && !a.approved).length,
    },
    audit: {
      enabled: audit.enabled,
      materialitySet: audit.materiality !== null,
      materialityStale: audit.materialityStale,
      areas: audit.areas.map((a) => ({
        assessed: a.assessed,
        procedures: a.procedures,
        completed: a.completed,
        unreviewed: a.unreviewed,
        schedules: a.schedules,
        schedulesToFinish: a.schedulesToFinish,
      })),
      approval: audit.approval.state,
      approvalNotReady: audit.approval.notReady,
    },
    review: {
      leadSheets: overview.leadSheets.map((l) => ({ prepared: l.preparer !== null, reviewed: l.reviewer !== null })),
      openPoints: overview.points.filter((p) => p.status === "open").length,
      ready: overview.readiness.ready,
      blockers: overview.readiness.blockers,
    },
    papers: { total: index.overall.total, reviewed: index.overall.reviewed },
    requests,
    confirmations: { ...confirmations, total: confirmations.count },
    priorYearAttention: priorYearAttention(priorYear).map((c) => c.label),
  };
  return { input, engagement, audit, overview, index };
}
