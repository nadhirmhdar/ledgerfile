import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import * as conf from "../src/server/confirmations";
import { assignTeam } from "../src/server/engagement-team";
import { canReview } from "../src/domain/signoff";
import { AREA_BY_CODE, assertionsOf, CHECKLIST_BY_CODE, needsPartner } from "../src/domain/audit";
import { mayComplete, mayMarkNotApplicable } from "../src/ui/procedure-view";
import { mayWithdrawPreparation } from "../src/ui/confirmation-view";

/**
 * Owner decision D4 (2026-12-03): controls a role cannot use are hidden, and pages for features that are off are hidden from the menu. Display only; server rules unchanged.
 * Invented data. Three things are checked against the real server functions: for every role, the page shows a control if and only if the server accepts it.
 */

let db: Db;
let session: repo.Session;
vi.mock("../src/server/session", () => ({ getSession: async () => session, getOptionalSession: async () => session }));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));

const F = "cccccccc-6060-4000-8000-000000000001";
const ROLES = ["preparer", "reviewer", "partner", "admin"] as const;
type R = (typeof ROLES)[number];
const U: Record<R | "preparer2", string> = {
  preparer: "cccccccc-6060-4000-8000-000000000061",
  reviewer: "cccccccc-6060-4000-8000-000000000062",
  partner: "cccccccc-6060-4000-8000-000000000063",
  admin: "cccccccc-6060-4000-8000-000000000064",
  preparer2: "cccccccc-6060-4000-8000-000000000065",
};
const as = (role: R | "preparer2"): repo.Session => ({ firmId: F, userId: U[role], role: role === "preparer2" ? "preparer" : role });
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 15000000, priorMinor: 10000000 },
  { code: "1200", name: "Trade receivables", closingMinor: 8000000, priorMinor: 7000000 },
  { code: "3000", name: "Share capital", closingMinor: -5000000, priorMinor: -5000000 },
  { code: "4000", name: "Sales", closingMinor: -18000000, priorMinor: -14000000 },
  { code: "5000", name: "Cost of sales", closingMinor: 0, priorMinor: 0 },
];
type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const inTx = <X,>(fn: (tx: T) => Promise<X>) => withFirm(db, F, fn);
const render = async (node: Promise<React.ReactNode> | React.ReactNode) => new Response((await prerender(await node)).prelude).text();

describe("role-aware screens", () => {
  let on = "";
  let off = "";
  let partnerStep: { id: string; area: string };
  let significant: { id: string; area: string; tier: string };
  let required: { id: string; area: string; tier: string };
  let ordinary: { id: string; area: string; tier: string };

  async function engagement(auditOn: boolean): Promise<string> {
    const p = as("partner");
    return inTx(async (tx) => {
      const client = await repo.createClient(tx, p, `Role Sample ${Math.random().toString(36).slice(2, 7)} LLC`);
      const e = await repo.createEngagement(tx, p, client, "2025-01-01", "2025-12-31");
      await repo.importTrialBalance(tx, p, e, "tb.xlsx", TB);
      await repo.approveAllMappings(tx, p, e);
      if (auditOn) {
        await audit.setAuditEnabled(tx, p, e, true);
        await assignTeam(tx, p, e, { preparerId: U.preparer, reviewerId: U.reviewer, partnerId: U.partner, reportDueOn: null });
      }
      return e;
    });
  }

  beforeAll(async () => {
    db = await openDatabase();
    await db.query("insert into firms (id, name) values ($1, 'Role Sample Audit')", [F]);
    for (const [role, uid] of Object.entries(U)) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [uid, F, `${role}@x.test`, `Sam ${role}`, role === "preparer2" ? "preparer" : role]);
    on = await engagement(true);
    off = await engagement(false);
    const p = as("partner");
    await inTx(async (tx) => {
      const codes = [...(await audit.areaCodesInScope(tx, on))].filter((c) => AREA_BY_CODE.get(c) && !AREA_BY_CODE.get(c)!.fixedRisk);
      const rate = (code: string, level: string) => Object.fromEntries(assertionsOf(AREA_BY_CODE.get(code)!).map((a) => [a, level]));
      await audit.setAreaRisks(tx, p, on, codes[0], rate(codes[0], "significant"));
      await audit.setAreaRisks(tx, p, on, codes[1], rate(codes[1], "low"));
    });
    const rows = (await db.query<{ id: string; area: string; tier: string; evidence: string; template: string }>("select id, area_code as area, tier, evidence, template_id as template from audit_procedures where engagement_id = $1 order by template_id", [on])).rows;
    const pick = (f: (r: (typeof rows)[number]) => boolean) => {
      const r = rows.find(f);
      if (!r) throw new Error("no procedure of that kind in the sample programme");
      return { id: r.id, area: r.area, tier: r.tier };
    };
    partnerStep = pick((r) => needsPartner(r.evidence) && !/risk/i.test(r.template));
    significant = pick((r) => r.tier === "significant" && !CHECKLIST_BY_CODE.has(r.area) && !needsPartner(r.evidence));
    required = pick((r) => !!CHECKLIST_BY_CODE.get(r.area) && !CHECKLIST_BY_CODE.get(r.area)!.optional && !needsPartner(r.evidence) && r.tier !== "significant");
    ordinary = pick((r) => !CHECKLIST_BY_CODE.has(r.area) && r.tier !== "significant" && AREA_BY_CODE.get(r.area)?.fixedRisk !== "significant" && !needsPartner(r.evidence));
  });
  afterAll(async () => {
    await db.close();
  });

  const WORK = { workDone: "Invented work done for the role tests.", conclusion: "Invented conclusion for the role tests." };
  /** Whether the server accepts this role doing this to the procedure; the change is put back so the next role starts from the same state. */
  async function serverAccepts(role: R, procedureId: string, status: "done" | "na"): Promise<boolean> {
    try {
      await inTx((tx) => audit.updateProcedure(tx, as(role), procedureId, { status, ...WORK }));
    } catch {
      return false;
    }
    await inTx((tx) => audit.updateProcedure(tx, as("partner"), procedureId, { status: "open", workDone: "", conclusion: "" }));
    return true;
  }

  describe("the page offers a procedure button if and only if the server accepts it", () => {
    it("Mark completed on a partner sign-off step: partners only", async () => {
      for (const role of ROLES) expect(mayComplete({ partnerStep: true }, role), role).toBe(await serverAccepts(role, partnerStep.id, "done"));
      expect(ROLES.filter((r) => mayComplete({ partnerStep: true }, r))).toEqual(["partner", "admin"]);
    });
    it("Mark completed on any other step: everyone", async () => {
      for (const role of ROLES) expect(mayComplete({ partnerStep: false }, role), role).toBe(await serverAccepts(role, ordinary.id, "done"));
    });
    it("Not applicable on a significant-risk procedure: reviewers and partners", async () => {
      for (const role of ROLES) expect(mayMarkNotApplicable({ tier: significant.tier, areaCode: significant.area }, role), role).toBe(await serverAccepts(role, significant.id, "na"));
      expect(ROLES.filter((r) => mayMarkNotApplicable({ tier: significant.tier, areaCode: significant.area }, r))).toEqual(["reviewer", "partner", "admin"]);
    });
    it("Not applicable on a step of a required checklist: reviewers and partners", async () => {
      for (const role of ROLES) expect(mayMarkNotApplicable({ tier: required.tier, areaCode: required.area }, role), role).toBe(await serverAccepts(role, required.id, "na"));
      expect(ROLES.filter((r) => mayMarkNotApplicable({ tier: required.tier, areaCode: required.area }, r))).toEqual(["reviewer", "partner", "admin"]);
    });
    it("Not applicable on an ordinary procedure: everyone", async () => {
      for (const role of ROLES) expect(mayMarkNotApplicable({ tier: ordinary.tier, areaCode: ordinary.area }, role), role).toBe(await serverAccepts(role, ordinary.id, "na"));
    });
  });

  describe("Withdraw preparation on a confirmation", () => {
    let confirmation = "";
    beforeAll(async () => {
      const prep = as("preparer");
      confirmation = await inTx((tx) => conf.addConfirmation(tx, prep, on, { kind: "bank", partyName: "Sample Bank Ltd", bookMinor: 5_000 }));
      await inTx((tx) => conf.markSent(tx, prep, confirmation, "2025-06-01", "2025-06-15"));
      await inTx((tx) => conf.recordReply(tx, prep, confirmation, { reply: "agreed", confirmedMinor: 5_000, repliedOn: "2025-06-02" }, "2025-06-15"));
      await inTx((tx) => conf.prepareConfirmation(tx, prep, confirmation));
    });
    const prepare = () => inTx((tx) => conf.prepareConfirmation(tx, as("preparer"), confirmation));
    async function accepts(who: R | "preparer2"): Promise<boolean> {
      try {
        await inTx((tx) => conf.unprepareConfirmation(tx, as(who), confirmation));
      } catch {
        return false;
      }
      await prepare();
      return true;
    }
    it("is shown to the preparer, reviewers and partners, and not to another preparer who did not work on it", async () => {
      // viewerWorkedOnIt: true only for the preparer here.
      const shown = { preparer: mayWithdrawPreparation("preparer", true), preparer2: mayWithdrawPreparation("preparer", false), reviewer: mayWithdrawPreparation("reviewer", false), partner: mayWithdrawPreparation("partner", false), admin: mayWithdrawPreparation("admin", false) };
      for (const who of ["preparer", "preparer2", "reviewer", "partner", "admin"] as const) expect(shown[who], who).toBe(await accepts(who));
      expect(canReview("preparer")).toBe(false);
    });
    it("a contributor who is not the preparer is not offered it and the server refuses them; the preparer and every reviewer are (slice 21)", async () => {
      // preparer2 changes it (becoming a contributor, which clears the preparation), then the preparer prepares it again.
      await inTx((tx) => conf.addReminder(tx, as("preparer2"), confirmation, "2025-06-10", "2025-06-15"));
      await prepare();
      const seen = async (who: R | "preparer2") => (await inTx((tx) => conf.listConfirmations(tx, on, U[who]))).find((c) => c.id === confirmation)!;
      expect(await seen("preparer2")).toMatchObject({ viewerWorkedOnIt: true, viewerPrepared: false });
      expect(await seen("preparer")).toMatchObject({ viewerWorkedOnIt: true, viewerPrepared: true });
      expect(await seen("reviewer")).toMatchObject({ viewerWorkedOnIt: false, viewerPrepared: false });
      expect(Object.keys(await seen("preparer"))).not.toContain("preparedBy");
      for (const who of ["preparer", "preparer2", "reviewer", "partner", "admin"] as const) {
        const offered = mayWithdrawPreparation(as(who).role, (await seen(who)).viewerPrepared);
        expect(offered, `server, ${who}`).toBe(await accepts(who));
      }
    });
  });

  describe("the pages", () => {
    const area = async (role: R | "preparer2", id: string, code: string) => {
      session = as(role);
      return render((await import("../src/app/(app)/engagements/[id]/audit/[area]/page")).default({ params: Promise.resolve({ id, area: code }), searchParams: Promise.resolve({}) } as never));
    };
    it("a preparer is not offered Mark completed on the partner's sign-off step; a partner is", async () => {
      const mine = await area("preparer", on, partnerStep.area);
      const theirs = await area("partner", on, partnerStep.area);
      expect(mine).toContain("A partner completes this step.");
      expect(theirs).not.toContain("A partner completes this step.");
      expect((theirs.match(/Mark completed/g) ?? []).length).toBeGreaterThan(0);
      // Every other step still has its button for the preparer.
      expect((mine.match(/Mark completed/g) ?? []).length).toBeGreaterThan(0);
    });
    it("a preparer is not offered Not applicable on a required checklist; a reviewer is", async () => {
      const count = (html: string) => (html.match(/Not applicable/g) ?? []).length;
      const prep = await area("preparer", on, required.area);
      const rev = await area("reviewer", on, required.area);
      expect(count(prep)).toBeLessThan(count(rev));
    });
    it("a one-person firm: an administrator is offered everything the server accepts", async () => {
      for (const code of [partnerStep.area, required.area]) {
        const html = await area("admin", on, code);
        expect(html).not.toContain("A partner completes this step.");
        expect((html.match(/Not applicable/g) ?? []).length).toBeGreaterThan(0);
      }
    });
  });

  describe("the engagement menu", () => {
    const menu = async (role: R, id: string, current: "audit" | "confirmations" | "letters" | "home", status = "open") => {
      session = as(role);
      return render((await import("../src/app/(app)/engagements/[id]/nav")).EngagementNav({ id, current, status }));
    };
    const linksTo = (html: string, id: string, path: string) => html.includes(`href="/engagements/${id}${path}"`);
    it("audit on: every page is listed, as before", async () => {
      const html = await menu("preparer", on, "home");
      for (const p of ["/audit", "/audit/questionnaire", "/audit/confirmations", "/audit/journals", "/audit/analytics", "/requests", "/audit/letters", "/audit/report"]) expect(linksTo(html, on, p), p).toBe(true);
    });
    it("audit off: the pages that show only a notice are left out, the useful ones stay", async () => {
      const html = await menu("preparer", off, "home");
      for (const p of ["/audit/confirmations", "/audit/journals", "/audit/letters", "/audit/report"]) expect(linksTo(html, off, p), p).toBe(false);
      for (const p of ["/audit", "/audit/questionnaire", "/audit/analytics", "/requests", "/papers", "/statements", "/review", "/team"]) expect(linksTo(html, off, p), p).toBe(true);
    });
    it("audit off: the Planning entry says Turn the audit on to someone who may, and Planning to anyone else", async () => {
      expect(await menu("reviewer", off, "home")).toContain("Turn the audit on");
      expect(await menu("partner", off, "home")).toContain("Turn the audit on");
      expect(await menu("admin", off, "home")).toContain("Turn the audit on");
      expect(await menu("preparer", off, "home")).not.toContain("Turn the audit on");
    });
    it("audit off and locked: the entry says Planning to everyone, because the planning page has no button on a locked engagement", async () => {
      const locked = await engagement(false);
      await inTx((tx) => tx.query("update engagements set status = 'locked' where id = $1", [locked]));
      for (const role of ROLES) {
        const html = await menu(role, locked, "home", "locked");
        expect(html, role).not.toContain("Turn the audit on");
        expect(linksTo(html, locked, "/audit"), role).toBe(true);
      }
      expect(await menu("reviewer", off, "home")).toContain("Turn the audit on");
    });
    it("audit off: the page you are on stays listed, and the hidden pages still open at their address", async () => {
      expect(linksTo(await menu("preparer", off, "letters"), off, "/audit/letters")).toBe(true);
      session = as("preparer");
      const html = await render((await import("../src/app/(app)/engagements/[id]/audit/letters/page")).default({ params: Promise.resolve({ id: off }), searchParams: Promise.resolve({}) } as never));
      expect(html).toContain("Letters are for audited engagements");
    });
  });
});
