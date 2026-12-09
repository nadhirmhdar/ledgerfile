import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canReview, canLock, type Role } from "../src/domain/signoff";
import { canCreateClient, canCreateEngagement, canDeleteJournal, canEditNotes } from "../src/domain/permissions";
import { canEditMethodology } from "../src/ui/methodology-view";
import { canEditPlanningSettings } from "../src/ui/planning-view";
import { canManageFirm } from "../src/ui/branding-view";
import { mayAddSample } from "../src/ui/first-run";

/**
 * UX slice 6, owner decision D4: the inventory. Every control that calls a server action, the check the SERVER makes, the condition the PAGE uses
 * to show it today, and who therefore sees it. It is committed before anything is hidden, so it passes on main as it stands: a row marked
 * `gated: false` is a control the page shows to someone the server refuses. Three were, on main (the two buttons on a procedure and "Withdraw preparation"
 * on a confirmation); the slice gates them and this table now says so.
 *
 * `page` is a source file and `shows` a pattern that must be found in it (the table is tied to the code, not to memory). `sees` says which roles
 * see the control, worked out with the same pure function the server uses wherever there is one.
 */
const ROLES: Role[] = ["preparer", "reviewer", "partner", "admin"];
const E = "src/app/(app)/engagements/[id]";

interface Row {
  page: string;
  control: string;
  action: string;
  /** The server's rule, in words, with where it is. */
  server: string;
  /** Source file of the page or section, and what it must contain. */
  file: string;
  shows: RegExp;
  /** Roles that see the control when the engagement is open and the audit is on (the state inputs are named in `server`). */
  sees: (role: Role) => boolean;
  /** Does the page show it only to the roles the server accepts? */
  gated: boolean;
}

const anyone = () => true;
const rows: Row[] = [
  // Engagement overview, team
  { page: "Team and settings", control: "Team form", action: "assignTeamAction", server: "engagement-team.ts: canLock + open", file: `${E}/team/page.tsx`, shows: /canAssign=\{canLock\(session\.role\) && open\}/, sees: canLock, gated: true },
  { page: "Team and settings", control: "Quality review setting", action: "setEqReviewAction", server: "eq-review.ts: canLock + open", file: `${E}/team/page.tsx`, shows: /canSet=\{canLock\(session\.role\) && open\}/, sees: canLock, gated: true },
  { page: "Team and settings", control: "Remove this engagement", action: "discardEngagementAction", server: "repo.ts discardEngagement: canLock; discard_engagement(): open, nothing signed off, no files", file: `${E}/team/page.tsx`, shows: /removal: canLock\(session\.role\) && engagement\.status === "open"/, sees: canLock, gated: true },
  { page: "Client", control: "Remove this client", action: "removeClientAction", server: "clients.ts removeClient: canLock; no engagements", file: "src/app/(app)/clients/[id]/page.tsx", shows: /\{canLock\(session\.role\) && \(/, sees: canLock, gated: true },
  { page: "Overview", control: "Record the independence conclusion", action: "concludeIndependenceAction", server: "independence.ts: mayConcludeIndependence (the engagement partner, canLock)", file: "src/ui/independence-section.tsx", shows: /open && mayConclude/, sees: canLock, gated: true },
  // Planning
  { page: "Planning", control: "Turn the audit on / off", action: "setAuditEnabledAction", server: "audit.ts setAuditEnabled: canReview + open", file: "src/ui/planning-sections/audit-setting-section.tsx", shows: /open && reviewer/, sees: canReview, gated: true },
  { page: "Planning", control: "Set / revise materiality", action: "setMaterialityAction", server: "audit.ts setMateriality: canReview", file: "src/ui/planning-sections/materiality-section.tsx", shows: /open && reviewer/, sees: canReview, gated: true },
  { page: "Planning", control: "Approve the risk assessment", action: "approveRiskAssessmentAction", server: "audit.ts: canLock", file: "src/ui/audit-view.ts", shows: /canLock\(/, sees: canLock, gated: true },
  { page: "Planning", control: "Assess risk, load programme", action: "setAreaRisksAction", server: "audit.ts: canReview", file: "src/ui/planning-sections/areas-section.tsx", shows: /open && reviewer/, sees: canReview, gated: true },
  { page: "Planning", control: "Mark a misstatement corrected", action: "setMisstatementCorrectedAction", server: "audit.ts: canReview", file: "src/ui/planning-sections/misstatements-section.tsx", shows: /open && reviewer/, sees: canReview, gated: true },
  { page: "Planning", control: "Record a misstatement", action: "addMisstatementAction", server: "audit.ts: audit on only", file: "src/ui/planning-sections/misstatements-section.tsx", shows: /\{open &&/, sees: anyone, gated: true },
  { page: "Planning", control: "Approve acceptance / planning", action: "partnerApproveAction", server: "partner-approvals.ts: the engagement partner, canLock", file: "src/ui/partner-approvals-section.tsx", shows: /open && isPartner/, sees: canLock, gated: true },
  { page: "Questionnaire", control: "Rebut / reinstate the revenue presumption", action: "rebutRevenuePresumptionAction", server: "planning-answers.ts: canLock", file: `${E}/audit/questionnaire/page.tsx`, shows: /mayDo\(session\.role, "partner"\)/, sees: canLock, gated: true },
  // Area page
  { page: "Area", control: "Mark completed (a partner sign-off step)", action: "updateProcedureAction", server: "audit.ts updateProcedure: needsPartner(evidence) requires canLock", file: `${E}/audit/[area]/page.tsx`, shows: /mayComplete\(p, session\.role\)/, sees: canLock, gated: true },
  { page: "Area", control: "Not applicable (significant risk, required checklist step)", action: "updateProcedureAction", server: "audit.ts updateProcedure: needs canReview", file: `${E}/audit/[area]/page.tsx`, shows: /mayMarkNotApplicable\(/, sees: canReview, gated: true },
  { page: "Area", control: "Review / withdraw review", action: "reviewProcedureAction", server: "audit.ts assertMayReview: canReview, not own work unless self-review", file: "src/ui/procedure-view.ts", shows: /canReview\(c\.role\)/, sees: canReview, gated: true },
  { page: "Area", control: "Own preparer and reviewer", action: "setAreaAssignmentAction", server: "area-assignments.ts: canLock", file: `${E}/audit/[area]/page.tsx`, shows: /open && canLock\(session\.role\)/, sees: canLock, gated: true },
  // Confirmations
  { page: "Confirmations", control: "Withdraw preparation", action: "unprepareConfirmationAction", server: "confirmations.ts: the person who prepared it, or canReview", file: `${E}/audit/confirmations/page.tsx`, shows: /mayWithdrawPreparation\(session\.role/, sees: canReview, gated: true },
  { page: "Confirmations", control: "Withdraw review", action: "unreviewConfirmationAction", server: "confirmations.ts: canReview", file: `${E}/audit/confirmations/page.tsx`, shows: /reviewedByName && reviewer/, sees: canReview, gated: true },
  // Report, review
  { page: "Auditor's report", control: "Record / withdraw the opinion", action: "recordOpinionAction", server: "opinion.ts: canLock", file: "src/ui/opinion-view.ts", shows: /canLock\(/, sees: canLock, gated: true },
  { page: "Review", control: "Raise / clear a review point", action: "addReviewPointAction", server: "review.ts: canReview", file: "src/ui/review-view.ts", shows: /canReview\(/, sees: canReview, gated: true },
  { page: "Review", control: "Lock / unlock the file", action: "lockAction", server: "review.ts: canLock", file: "src/ui/review-view.ts", shows: /canLock\(/, sees: canLock, gated: true },
  { page: "Review", control: "Archive the file", action: "archiveAction", server: "archiving.ts: canLock", file: "src/ui/archive-view.ts", shows: /canLock\(f\.role\)/, sees: canLock, gated: true },
  // Other engagement pages
  { page: "Journal entries", control: "Delete an entry", action: "deleteJournalAction", server: "journals.ts: canDeleteJournal(role, author)", file: `${E}/journals/page.tsx`, shows: /canDeleteJournal\(session\.role/, sees: (r) => canDeleteJournal(r, false), gated: true },
  { page: "Working papers", control: "Remove a file", action: "removeWorkingPaperAction", server: "working-papers.ts: the uploader, or canReview", file: "src/ui/papers-view.ts", shows: /canReview\(/, sees: canReview, gated: true },
  { page: "Statements", control: "Edit a note passage", action: "saveNoteAction", server: "note-texts.ts: canEditNotes", file: `${E}/statements/page.tsx`, shows: /canEdit = canEditNotes\(/, sees: canEditNotes, gated: true },
  { page: "Statements", control: "Engagement currency", action: "setEngagementCurrencyAction", server: "statement-defaults.ts: canLock", file: `${E}/statements/page.tsx`, shows: /canLock\(session\.role\) && open/, sees: canLock, gated: true },
  // Firm level
  { page: "Engagements", control: "New engagement", action: "createEngagementAction", server: "repo.ts: canCreateEngagement", file: "src/app/(app)/page.tsx", shows: /canCreateEngagement\(/, sees: canCreateEngagement, gated: true },
  { page: "Engagements", control: "New client / Import clients", action: "createClientAction", server: "repo.ts: canCreateClient", file: "src/app/(app)/page.tsx", shows: /canCreateClient\(/, sees: canCreateClient, gated: true },
  { page: "Engagements", control: "Add a sample engagement (first-run checklist)", action: "addSampleEngagementAction", server: "repo.ts: createClient canCreateClient and createEngagement canCreateEngagement; the import and the mapping approval have no role test", file: "src/ui/first-run.ts", shows: /canCreateClient\(role\) && canCreateEngagement\(role\)/, sees: mayAddSample, gated: true },
  { page: "Clients", control: "Edit a client", action: "updateClientAction", server: "clients.ts: canCreateClient", file: "src/app/(app)/clients/[id]/page.tsx", shows: /canCreateClient\(/, sees: canCreateClient, gated: true },
  { page: "Firm", control: "Details, logo, retention period", action: "saveBrandingAction", server: "branding.ts / retention.ts: requireAdmin", file: "src/app/(app)/firm/page.tsx", shows: /admin = session\.role === "admin"/, sees: canManageFirm, gated: true },
  { page: "Planning settings", control: "Save / reset", action: "updatePlanningSettingsAction", server: "planning.ts: canLock", file: "src/app/(app)/firm/planning/page.tsx", shows: /canEditPlanningSettings\(/, sees: canEditPlanningSettings, gated: true },
  { page: "Methodology", control: "Edit, hide, add procedures", action: "editProcedureAction", server: "firm-methodology.ts: canLock", file: "src/app/(app)/firm/methodology/page.tsx", shows: /canEditMethodology\(/, sees: canEditMethodology, gated: true },
  { page: "Team (firm)", control: "Role, password, active, add a person", action: "setUserRoleAction", server: "auth.ts: requireAdmin", file: "src/ui/team-view.ts", shows: /admin/, sees: canManageFirm, gated: true },
];

const read = (f: string) => readFileSync(f, "utf8");

describe("the role inventory (what the pages show today)", () => {
  it("ties every row to the code: the page file holds the condition the table names", () => {
    const missing = rows.filter((r) => !r.shows.test(read(r.file))).map((r) => `${r.page}: ${r.control} (${r.file})`);
    expect(missing).toEqual([]);
  });

  it("names the roles that see each control, from the same function the server uses", () => {
    const seen = (r: Row) => ROLES.filter(r.sees);
    expect(seen(rows.find((r) => r.control === "Team form")!)).toEqual(["partner", "admin"]);
    expect(seen(rows.find((r) => r.control === "Set / revise materiality")!)).toEqual(["reviewer", "partner", "admin"]);
    expect(seen(rows.find((r) => r.control === "Edit a note passage")!)).toEqual(ROLES);
    expect(seen(rows.find((r) => r.control === "Details, logo, retention period")!)).toEqual(["admin"]);
    expect(seen(rows.find((r) => r.control === "New engagement")!)).toEqual(["reviewer", "partner", "admin"]);
  });

  it("has no control the page shows to a role the server refuses", () => {
    expect(rows.filter((r) => !r.gated).map((r) => `${r.page}: ${r.control}`)).toEqual([]);
  });
});
