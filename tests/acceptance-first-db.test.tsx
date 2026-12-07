import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import { assignTeam } from "../src/server/engagement-team";
import { approve, withdrawApproval } from "../src/server/partner-approvals";
import { getMyWork } from "../src/server/my-work";
import { explainBlocker } from "../src/ui/engagement-home";
import { LOCK_CHECK_LABEL } from "../src/domain/partner-approvals";
import { planningHref, planningNavItems, stepOfAnchor, PLANNING_STEP_KEYS } from "../src/ui/planning-steps";
import type { PlanningStep } from "../src/ui/audit-view";
import AuditPage from "../src/app/(app)/engagements/[id]/audit/page";

/** Owner decision (2026-12-07, choice B): client acceptance is shown first, at the top of planning step 1; the planning approval stays on step 4. Invented data only. */

let db: Db;
let session: repo.Session;
vi.mock("../src/server/session", () => ({ getSession: async () => session, getOptionalSession: async () => session }));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));

const F = "dddddddd-1111-4000-8000-000000000001";
const U = { partner: "dddddddd-1111-4000-8000-000000000061", reviewer: "dddddddd-1111-4000-8000-000000000062", preparer: "dddddddd-1111-4000-8000-000000000063" };
type Who = keyof typeof U;
const as = (role: Who): repo.Session => ({ firmId: F, userId: U[role], role });
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 15000000, priorMinor: 10000000 },
  { code: "4000", name: "Sales", closingMinor: -15000000, priorMinor: -10000000 },
];
let id = "";

beforeAll(async () => {
  db = await openDatabase();
  await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit')", [F]);
  for (const [role, uid] of Object.entries(U)) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [uid, F, `${role}@x.test`, `Sam ${role}`, role]);
  const partner = as("partner");
  await withFirm(db, F, async (tx) => {
    const client = await repo.createClient(tx, partner, "Falcon Sample Trading LLC");
    id = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
    await repo.importTrialBalance(tx, partner, id, "tb.xlsx", TB);
    await repo.approveAllMappings(tx, partner, id);
    await audit.setAuditEnabled(tx, partner, id, true);
    await assignTeam(tx, partner, id, { preparerId: U.preparer, reviewerId: U.reviewer, partnerId: U.partner, reportDueOn: null });
  });
});
afterAll(async () => {
  await db.close();
});

const page = async (step: string) => new Response((await prerender(await AuditPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({ step }) } as never))).prelude).text();
const buttons = (html: string) => [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]*>/g, "").trim());
const section = (html: string, anchor: string) => html.slice(html.indexOf(`id="${anchor}"`)).split("</section>")[0].replace(/<!-- -->/g, "");

describe("where each approval is shown", () => {
  it("step 1 starts with the acceptance, above materiality, with its button for the engagement partner", async () => {
    session = as("partner");
    const html = await page("materiality");
    expect(html).toContain("First: partner accepts the client");
    expect(html.indexOf('id="acceptance-approval"')).toBeGreaterThan(-1);
    expect(html.indexOf('id="acceptance-approval"')).toBeLessThan(html.indexOf('id="materiality"'));
    expect(buttons(section(html, "acceptance-approval"))).toEqual(["Approve acceptance"]);
    expect(buttons(html)).not.toContain("Approve planning");
  });

  it("step 4 shows the planning approval with its button, and the acceptance in words with a link and no button", async () => {
    session = as("partner");
    const html = await page("approval");
    const s = section(html, "partner-approvals");
    expect(buttons(s)).toEqual(["Approve planning"]);
    expect(s).toContain("Acceptance: not approved yet.");
    expect(s).toContain(`href="/engagements/${id}/audit?step=materiality#acceptance-approval"`);
    expect(buttons(html)).not.toContain("Approve acceptance");
  });

  it("each approval's button is on exactly one step", async () => {
    session = as("partner");
    const pages = await Promise.all(PLANNING_STEP_KEYS.map(page));
    for (const word of ["Approve acceptance", "Approve planning"]) expect(pages.filter((h) => buttons(h).includes(word))).toHaveLength(1);
  });

  for (const who of ["preparer", "reviewer"] as const) {
    it(`a ${who} sees both approvals and no button for either`, async () => {
      session = as(who);
      const one = await page("materiality");
      const four = await page("approval");
      expect(buttons(section(one, "acceptance-approval"))).toEqual([]);
      expect(buttons(section(four, "partner-approvals"))).toEqual([]);
      expect(section(four, "partner-approvals")).toContain("Acceptance: not approved yet.");
    });
  }

  it("once accepted, step 4's line names who and when, and step 1 offers Withdraw", async () => {
    await withFirm(db, F, (tx) => approve(tx, as("partner"), id, "acceptance"));
    session = as("partner");
    expect(section(await page("approval"), "partner-approvals")).toMatch(/Acceptance: approved by Sam partner on \d{4}-\d{2}-\d{2}\./);
    const one = await page("materiality");
    expect(buttons(section(one, "acceptance-approval"))).toEqual(["Withdraw"]);
    expect(one).not.toContain("Client acceptance not approved");
  });
});

describe("links that mean acceptance", () => {
  const base = "/engagements/e1";
  it("maps the new anchor to step 1 and keeps the old one on step 4", () => {
    expect(stepOfAnchor("acceptance-approval")).toBe("materiality");
    expect(stepOfAnchor("partner-approvals")).toBe("approval");
    expect(planningHref(base, "acceptance-approval")).toBe(`${base}/audit?step=materiality#acceptance-approval`);
  });

  it("the lock blocker goes to step 1 while acceptance is missing, and to step 4 otherwise", () => {
    const at = (words: string) => explainBlocker(`${LOCK_CHECK_LABEL}: ${words}.`, "e1").href;
    expect(at("acceptance is not approved; planning is not approved")).toBe(`${base}/audit?step=materiality#acceptance-approval`);
    expect(at("acceptance is not approved")).toBe(`${base}/audit?step=materiality#acceptance-approval`);
    expect(at("planning is not approved")).toBe(`${base}/audit?step=approval#partner-approvals`);
    expect(at("Materiality revised since planning was approved on 2026-01-05")).toBe(`${base}/audit?step=approval#partner-approvals`);
  });

  it("My work: the acceptance line goes to step 1 and the planning line to step 4", async () => {
    await withFirm(db, F, (tx) => withdrawApproval(tx, as("partner"), id, "acceptance"));
    const text = JSON.stringify(await withFirm(db, F, (tx) => getMyWork(tx, as("partner"), "2026-01-01")));
    expect(text).toContain(`"href":"/engagements/${id}/audit?step=materiality#acceptance-approval"`);
    expect(text).toContain(`"href":"/engagements/${id}/audit?step=approval#partner-approvals"`);
  });
});

describe("the step nav", () => {
  const steps: PlanningStep[] = (["materiality", "risk", "approval"] as const).map((key) => ({ key, title: key, state: "todo", label: "x", detail: null, who: "reviewer", waiting: null, anchorName: key }));
  const items = (acceptancePending: boolean) => planningNavItems({ steps, checklistsDone: 0, checklistsTotal: 0, riskApprovalCurrent: true, approvalsCurrent: 1, approvalsTotal: 1, acceptancePending });
  it("step 4 counts the risk and planning approvals only; step 1 says when acceptance is missing", () => {
    expect(items(true)[3]).toMatchObject({ state: "done", text: "2 of 2 approved" });
    expect(items(true)[0].note).toBe("Client acceptance not approved");
    expect(items(false)[0].note).toBeNull();
  });
});
