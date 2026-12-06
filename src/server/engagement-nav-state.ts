import type { Tx } from "./db";
import { isEnabled } from "./audit";
import { canReview, type Role } from "../domain/signoff";
import type { EngagementTab, NavState } from "../ui/engagement-nav";

/**
 * What the engagement menu needs to decide which sections to list, worked out in ONE place so the menu and the quick-jump box can never differ.
 * "Turn the audit on" is offered only where the planning page offers its button: an open, un-archived engagement and a person who may review
 * (a locked or archived one has no button). The audit setting is read inside the caller's own firm transaction.
 */
export async function engagementNavState(tx: Tx, session: { role: Role }, engagementId: string, status: string, archived: boolean, current: EngagementTab): Promise<NavState> {
  const locked = status !== "open";
  return { auditOn: await isEnabled(tx, engagementId), canTurnAuditOn: canReview(session.role) && !locked && !archived, current };
}
