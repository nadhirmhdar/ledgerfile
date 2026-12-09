import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { canLock, type Role } from "../src/domain/signoff";
import { eqWord, type EqReview } from "../src/domain/eq-review";
import type { FirmDefaults } from "../src/server/statement-defaults";
import type { EngagementTeam } from "../src/server/engagement-team";
import { StatementDefaultsSection } from "../src/ui/statement-defaults-section";
import { TeamPanel } from "../src/ui/team-panel";
import { TeamSummaryCard } from "../src/ui/team-summary-card";
import { teamSummary } from "../src/ui/team-summary";
import { PartnerApprovalsSection } from "../src/ui/partner-approvals-section";
import { IndependenceSection } from "../src/ui/independence-section";

const ID = "44444444-4444-4444-8444-444444444444";
const person = (id: string, name: string, role: Role) => ({ id, name, role });
const TEAM: EngagementTeam = { preparer: person("p1", "Pia Preparer", "preparer"), reviewer: person("r1", "Rana Reviewer", "reviewer"), partner: person("t1", "Tariq Partner", "partner"), reportDueOn: "2026-03-20" };
const EMPTY: EngagementTeam = { preparer: null, reviewer: null, partner: null, reportDueOn: null };
const eq = (o: Partial<EqReview> = {}): EqReview => ({ required: false, reviewer: null, reviewerOnTeam: false, signed: null, ...o });
const sum = (o: Partial<Parameters<typeof teamSummary>[0]> = {}) => teamSummary({ team: TEAM, areaCount: 0, eq: eq(), userId: "someone", open: true, today: "2026-03-01", ...o });

describe("the overview's team summary", () => {
  it("names each role in order, or says Not assigned", () => {
    expect(sum().roles.map((r) => [r.label, r.value])).toEqual([["Partner", "Tariq Partner"], ["Reviewer", "Rana Reviewer"], ["Preparer", "Pia Preparer"]]);
    const none = sum({ team: EMPTY });
    expect(none.roles.map((r) => r.value)).toEqual(["Not assigned", "Not assigned", "Not assigned"]);
    expect(none.due).toBe("No date");
    expect(none.dueWords).toBeNull();
  });
  it("gives the due date and its words", () => {
    expect(sum().due).toBe("2026-03-20");
    expect(sum().dueWords).toBe("Due in 19 days");
    expect(sum({ today: "2026-03-25" }).dueWords).toBe("Overdue by 5 days");
  });
  it("counts the areas with their own team", () => {
    expect(sum({ areaCount: 0 }).areaTeamsText).toMatch(/^None/);
    expect(sum({ areaCount: 1 }).areaTeamsText).toBe("1 area");
    expect(sum({ areaCount: 3 }).areaTeamsText).toBe("3 areas");
  });
  it("says Off, Waiting or Signed, as the quality review section does", () => {
    const reviewer = { id: "q1", name: "Quinn Quality" };
    const signed = { by: "Quinn Quality", at: "2026-03-02", note: null };
    expect(sum().eq).toBe("Off");
    expect(sum({ eq: eq({ required: true, reviewer }) }).eq).toBe("Waiting");
    expect(sum({ eq: eq({ required: true, reviewer, signed }) }).eq).toBe("Signed");
    expect(eqWord(eq({ required: true, reviewer, signed, reviewerOnTeam: true }))).toBe("Waiting");
  });
  it("offers 'Sign the quality review' only when it waits on this person", () => {
    const reviewer = { id: "q1", name: "Quinn Quality" };
    const on = eq({ required: true, reviewer });
    expect(sum({ eq: on, userId: "q1" }).signLink).toBe(true);
    expect(sum({ eq: on, userId: "t1" }).signLink).toBe(false);
    expect(sum({ eq: eq(), userId: "q1" }).signLink).toBe(false);
    expect(sum({ eq: eq({ ...on, signed: { by: "Quinn Quality", at: "2026-03-02", note: null } }), userId: "q1" }).signLink).toBe(false);
    expect(sum({ eq: on, userId: "q1", open: false }).signLink).toBe(false);
  });
  it("renders the card with one link to Team and settings, and the sign link to its anchor", () => {
    const reviewer = { id: "q1", name: "Quinn Quality" };
    const html = renderToStaticMarkup(<TeamSummaryCard engagementId={ID} summary={sum({ eq: eq({ required: true, reviewer }), userId: "q1", areaCount: 2 })} />);
    expect(html).toContain(`href="/engagements/${ID}/team"`);
    expect(html).toContain(`href="/engagements/${ID}/team#quality-review"`);
    expect(html).toContain("Tariq Partner");
    expect(html).toContain("2 areas");
    expect(html).toContain("Waiting");
    expect(html).not.toContain("<form");
    const plain = renderToStaticMarkup(<TeamSummaryCard engagementId={ID} summary={sum({ team: EMPTY })} />);
    expect(plain).not.toContain("Sign the quality review");
    expect(plain).toContain("Not assigned");
  });
});

describe("permission parity on Team and settings", () => {
  // The page passes canAssign = canLock(role) && open, exactly as the overview did.
  const panel = (role: Role, open = true) => renderToStaticMarkup(<TeamPanel engagementId={ID} team={TEAM} people={[]} canAssign={canLock(role) && open} today="2026-03-01" areaAssignments={[]} />);
  it("gives a preparer, a reviewer and a locked file a read-only team panel", () => {
    for (const html of [panel("preparer"), panel("reviewer"), panel("partner", false)]) {
      expect(html).toContain("A partner assigns the team.");
      expect(html).not.toContain("<form");
      expect(html).toContain("Pia Preparer");
    }
  });
  it("gives a partner and an administrator the form on an open file", () => {
    for (const role of ["partner", "admin"] as Role[]) {
      const html = panel(role);
      expect(html).toContain("<form");
      expect(html).not.toContain("A partner assigns the team.");
    }
  });
});

describe("the firm's statement defaults page", () => {
  const defaults: FirmDefaults = { currency: "AED", unit: "whole", notes: new Map(), history: new Map() };
  const section = (role: Role) => renderToStaticMarkup(<StatementDefaultsSection defaults={defaults} mayEdit={canLock(role)} />);
  it("is read-only for a preparer and editable for a partner, as the firm page decided", () => {
    expect(section("preparer")).not.toContain("<form");
    expect(section("preparer")).toContain("AED");
    expect(section("partner")).toContain("<form");
  });
});

describe("wording that pointed at the overview", () => {
  it("links to Team and settings from the partner approvals and the independence section", () => {
    const approvals = renderToStaticMarkup(
      <PartnerApprovalsSection engagementId={ID} approvals={{ acceptance: null, planning: null } as never} partnerAssigned={false} isPartner={false} open />,
    );
    expect(approvals).toContain(`href="/engagements/${ID}/team"`);
    expect(approvals).not.toContain("Team panel");
    const independence = renderToStaticMarkup(<IndependenceSection engagementId={ID} data={{ members: [], latest: new Map(), threats: [], conclusions: [], partnerId: null } as never} userId="x" role="preparer" open />);
    expect(independence).toContain(`href="/engagements/${ID}/team"`);
    expect(independence).not.toContain("team above");
  });
});
