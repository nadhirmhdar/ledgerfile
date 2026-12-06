import { AREA_BY_CODE, CHECKLIST_BY_CODE } from "../domain/audit";
import { canLock, canReview, type Role } from "../domain/signoff";
import type { Tone } from "./status";

/**
 * How one audit procedure is shown: its work and review pills, which of the programme's filters it falls under, and which
 * controls the viewer is offered. Pure; the server still refuses anything the rules do not allow.
 */

export interface ProcedureLike {
  status: "open" | "done" | "na";
  reviewedAt: string | null;
  reviewedByName: string | null;
  selfReviewed: boolean;
  partnerStep: boolean;
  /** The viewer did the work (from the server's own check). Optional: a caller with no viewer leaves it out. */
  viewerWorkedOnIt?: boolean;
}

export type ProcedureShow = "all" | "open" | "waiting" | "done";

/** Completed or not applicable, and a reviewer still has to sign it off. A partner's own sign-off needs no review. */
export const isWaiting = (p: ProcedureLike): boolean => p.status !== "open" && !p.reviewedAt && !p.partnerStep;

export function parseProcedureShow(v: string | string[] | undefined): ProcedureShow {
  const one = Array.isArray(v) ? v[0] : v;
  return one === "open" || one === "waiting" || one === "done" ? one : "all";
}

export interface ProcedureCounts {
  all: number;
  open: number;
  waiting: number;
  done: number;
}

export function countProcedures(rows: ProcedureLike[]): ProcedureCounts {
  const c: ProcedureCounts = { all: rows.length, open: 0, waiting: 0, done: 0 };
  for (const p of rows) {
    if (p.status === "open") c.open++;
    else if (isWaiting(p)) c.waiting++;
    else c.done++;
  }
  return c;
}

/** The procedures a filter leaves, in their own order. */
export function filterProcedures<T extends ProcedureLike>(rows: T[], show: ProcedureShow): { rows: T[]; shown: number; total: number; counts: ProcedureCounts } {
  const kept = rows.filter((p) => show === "all" || (show === "open" ? p.status === "open" : show === "waiting" ? isWaiting(p) : p.status !== "open" && !isWaiting(p)));
  return { rows: kept, shown: kept.length, total: rows.length, counts: countProcedures(rows) };
}

export const procedureResults = (shown: number, total: number, noun: string): string => `Showing ${shown} of ${total} ${noun}.`;

// --- Pills -----------------------------------------------------------------------------------------------------------------

export const WORK_LABEL: Record<ProcedureLike["status"], string> = { open: "Open", done: "Completed", na: "Not applicable" };

export function workPill(p: ProcedureLike): { tone: Tone; label: string } {
  return { tone: p.status === "open" ? "neutral" : p.status === "done" ? "success" : "muted", label: WORK_LABEL[p.status] };
}

/** The review pill; none for an open procedure, which has nothing to review yet. */
export function reviewPill(p: ProcedureLike): { tone: Tone; label: string } | null {
  if (p.status === "open") return null;
  if (p.partnerStep) return { tone: "neutral", label: "Partner sign-off" };
  if (p.reviewedAt) return p.selfReviewed ? { tone: "warning", label: `Self-reviewed by ${p.reviewedByName} on ${p.reviewedAt}` } : { tone: "success", label: `Reviewed by ${p.reviewedByName} on ${p.reviewedAt}` };
  return { tone: "warning", label: "Waiting for review" };
}

// --- Controls --------------------------------------------------------------------------------------------------------------

export interface ControlsInput {
  /** The engagement is open. */
  open: boolean;
  /** The audit is on for the engagement. */
  auditOn: boolean;
  role: Role;
  userId: string;
  /** The firm may let a reviewer review work they did themselves (a sole practitioner). Default false. */
  selfReviewAllowed?: boolean;
}

export interface Controls {
  /** The work-done and conclusion fields and their buttons. */
  edit: boolean;
  /** A reviewed procedure cannot be changed until the review is withdrawn. */
  lockedByReview: boolean;
  review: "review" | "withdraw" | null;
  /** Only for a reviewer who did the work on a procedure waiting for review: "waiting" (another reviewer signs it) or "self" (the button stays, recorded as self-reviewed). */
  workedOnIt?: "waiting" | "self";
  attach: boolean;
  /** Whether this viewer may remove an attached file uploaded by `uploadedBy`. */
  canRemove: (uploadedBy: string) => boolean;
}

export function procedureControls(p: ProcedureLike, c: ControlsInput): Controls {
  const live = c.open && c.auditOn;
  const reviewable = live && canReview(c.role) && p.status !== "open" && !p.partnerStep;
  // A reviewer who did the work is not offered the review where the firm has another reviewer: the server would refuse it. Where the firm may
  // self-review the button stays, with a note. Withdrawing a review is unchanged.
  const mine = reviewable && !p.reviewedAt && !!p.viewerWorkedOnIt;
  return {
    edit: live && !p.reviewedAt,
    lockedByReview: live && !!p.reviewedAt,
    review: reviewable ? (p.reviewedAt ? "withdraw" : mine && !c.selfReviewAllowed ? null : "review") : null,
    ...(mine ? { workedOnIt: c.selfReviewAllowed ? ("self" as const) : ("waiting" as const) } : {}),
    attach: live,
    canRemove: (uploadedBy) => live && (uploadedBy === c.userId || canReview(c.role)),
  };
}

/**
 * Whether this role is offered "Mark completed" on a procedure. The server (updateProcedure) refuses a Partner sign-off step to anyone who is not
 * a partner (needsPartner and canLock), whatever else is true; every other procedure may be completed by anyone.
 */
export const mayComplete = (p: { partnerStep: boolean }, role: Role): boolean => !p.partnerStep || canLock(role);

/**
 * Whether this role is offered "Not applicable" on a procedure. The server refuses a preparer for a significant-risk procedure (its tier, or an
 * area whose risk is fixed at significant) and for a step of a required checklist (one that is not optional); a reviewer or partner may set any aside.
 */
export function mayMarkNotApplicable(p: { tier: string; areaCode: string }, role: Role): boolean {
  if (canReview(role)) return true;
  const significant = p.tier === "significant" || AREA_BY_CODE.get(p.areaCode)?.fixedRisk === "significant";
  const checklist = CHECKLIST_BY_CODE.get(p.areaCode);
  return !significant && !(checklist && !checklist.optional);
}
