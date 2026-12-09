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

/** The reads nextStepFor needs, shared by the full input and the light one. */
async function readCore(tx: Tx, engagementId: string) {
  const engagement = await repo.getEngagement(tx, engagementId);
  if (!engagement) return null;
  const accounts = await repo.listAccounts(tx, engagementId);
  const audit = await getAuditOverview(tx, engagementId);
  const overview = await review.getOverview(tx, engagementId);
  const requests = (await requestCounts(tx, engagementId)).overall;
  const confirmations = (await confirmationSummary(tx, engagementId)).overall;
  if (!audit || !overview) return null;
  return { engagement, accounts, audit, overview, requests, confirmations };
}

/** The one mapping from the reads to HomeInput. */
function toInput(core: NonNullable<Awaited<ReturnType<typeof readCore>>>, engagementId: string, role: Role, papers: HomeInput["papers"], priorYearAttention: string[]): HomeInput {
  const { engagement, accounts, audit, overview, requests, confirmations } = core;
  return {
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
      leadSheets: overview.leadSheets.filter((l) => l.needsSignOff).map((l) => ({ prepared: l.preparer !== null, reviewed: l.reviewer !== null })),
      openPoints: overview.points.filter((p) => p.status === "open").length,
      ready: overview.readiness.ready,
      blockers: overview.readiness.blockers,
    },
    papers,
    requests,
    confirmations: { ...confirmations, total: confirmations.count },
    priorYearAttention,
  };
}

/**
 * What the engagement home and the step line are worked out from: the reads the home has always made, gathered in one place so that both use the
 * same ones. The reads only the overview page needs (team, people, area assignments, independence, quality review) stay in that page.
 *
 * Returns null when the engagement is not in the firm, or when a part of the file cannot be read. The reads themselves are returned too, so the
 * overview does not read them a second time.
 */
export async function getHomeInput(tx: Tx, firmId: string, engagementId: string, role: Role) {
  const core = await readCore(tx, engagementId);
  if (!core) return null;
  const index = await buildWorkingPaperIndex(tx, engagementId);
  const priorYear = await getPriorYearChecks(tx, firmId, engagementId);
  if (!index) return null;
  const input = toInput(core, engagementId, role, { total: index.overall.total, reviewed: index.overall.reviewed }, priorYearAttention(priorYear).map((c) => c.label));
  return { input, engagement: core.engagement, audit: core.audit, overview: core.overview, index };
}

/**
 * The input for nextStepFor alone: the same reads and mapping as getHomeInput, without the working-paper index and the prior-year checks, which
 * cost about half of it. `papers` and `priorYearAttention` are neutral here: nextStepFor does not read them. Do not draw the home from this.
 */
export async function getNextStepInput(tx: Tx, engagementId: string, role: Role): Promise<HomeInput | null> {
  const core = await readCore(tx, engagementId);
  return core && toInput(core, engagementId, role, { total: 0, reviewed: 0 }, []);
}
