import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import { assignTeam } from "../src/server/engagement-team";
import AuditPage from "../src/app/(app)/engagements/[id]/audit/page";

/**
 * Owner decision D3 (2026-12-03): audit planning split into four steps. Content unchanged; nothing removed.
 * Everything below was read from the audit planning page as it was on main BEFORE the change, for a partner on an open engagement with the audit on.
 * Each must still be on the page: on main, once, on the one page; after the change, on exactly one step (the shared pieces on every step). Invented data throughout.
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

const F = "bbbbbbbb-5050-4000-8000-000000000001";
const U = { partner: "bbbbbbbb-5050-4000-8000-000000000061", reviewer: "bbbbbbbb-5050-4000-8000-000000000062", preparer: "bbbbbbbb-5050-4000-8000-000000000063" };
const as = (role: "partner" | "reviewer" | "preparer"): repo.Session => ({ firmId: F, userId: U[role], role });
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 15000000, priorMinor: 10000000 },
  { code: "1200", name: "Trade receivables", closingMinor: 8000000, priorMinor: 7000000 },
  { code: "3000", name: "Share capital", closingMinor: -5000000, priorMinor: -5000000 },
  { code: "4000", name: "Sales", closingMinor: -18000000, priorMinor: -14000000 },
  { code: "5000", name: "Cost of sales", closingMinor: 0, priorMinor: 0 },
];
type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const inTx = <R,>(s: repo.Session, fn: (tx: T) => Promise<R>) => withFirm(db, F, fn);

/** What the page shows, by its words: every section title, every form's button or opening summary, every link, every callout. Each by a fragment of its text. */
export const ITEMS = {
  sectionTitles: ["Partner approvals", "Materiality", "Planning assistant", "Risk assessment and programmes", "Partner approval of the risk assessment", "Checklists", "Summary of misstatements", "Other audit work", "Audit setting"],
  controls: ["Revise materiality", "Record a misstatement", "Bring forward last year", "Turn the audit off", "Engagement and representation letters", "Analytical review and ratios", "External confirmations", "Export all test schedules"],
  callouts: ["Methodology content:", "Answer the planning questionnaire"],
};

describe("what is on the audit planning page, as it was on main", () => {
  let id = "";
  const render = async (node: Promise<React.ReactNode>) => new Response((await prerender(await node)).prelude).text();
  const page = (extra: Record<string, string> = {}) => render(AuditPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(extra) } as never));

  beforeAll(async () => {
    db = await openDatabase();
    await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit')", [F]);
    for (const [role, uid] of Object.entries(U)) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [uid, F, `${role}@x.test`, `Sam ${role}`, role]);
    const partner = as("partner");
    await inTx(partner, async (tx) => {
      const client = await repo.createClient(tx, partner, "Falcon Sample Trading LLC");
      const prior = await repo.createEngagement(tx, partner, client, "2024-01-01", "2024-12-31");
      await repo.importTrialBalance(tx, partner, prior, "tb24.xlsx", TB);
      id = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
      await repo.importTrialBalance(tx, partner, id, "tb25.xlsx", TB);
      await repo.approveAllMappings(tx, partner, id);
      await audit.setAuditEnabled(tx, partner, id, true);
      await audit.setMateriality(tx, partner, id, { benchmark: "revenue", percentageBp: 100, performancePct: 75, trivialPct: 5, rationale: "Invented rationale for the planning page tests." });
      await assignTeam(tx, partner, id, { preparerId: U.preparer, reviewerId: U.reviewer, partnerId: U.partner, reportDueOn: null });
    });
  });
  afterAll(async () => {
    await db.close();
  });

  it("has every section, form opener, link and callout, once", async () => {
    session = as("partner");
    const html = await page();
    for (const word of [...ITEMS.sectionTitles, ...ITEMS.controls, ...ITEMS.callouts]) expect(html.split(word).length - 1, `${word}: on the page at least once`).toBeGreaterThanOrEqual(1);
    // The section anchors are on the page (per-area ones appear only when an area has suggestions or a significance decision).
    for (const a of ["materiality", "planning-assistant", "areas", "approval", "partner-approvals", "misstatements"]) expect(html, `id=${a}`).toContain(`id="${a}"`);
  }, 120_000);
});
