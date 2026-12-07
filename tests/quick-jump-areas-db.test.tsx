import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import { quickJump } from "../src/server/quick-jump";
import { PLANNING_STEP_KEYS, planningStepHref } from "../src/ui/planning-steps";
import { GROUP_CAP } from "../src/ui/quick-jump";
import { AREAS } from "../src/domain/audit";
import { ASSIGNABLE_AREAS } from "../src/domain/area-assignments";
import PlanningPage from "../src/app/(app)/engagements/[id]/audit/page";

/** Follow-up 3 of the UX round: quick jump also finds the open engagement's audit areas, checklists and planning steps. Invented data only. */

let db: Db;
let session: repo.Session;
vi.mock("../src/server/session", () => ({ getSession: async () => session, getOptionalSession: async () => session }));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));

const F = "dddddddd-1313-4000-8000-000000000001";
const OTHER = "dddddddd-1313-4000-8000-000000000002";
const PARTNER = "dddddddd-1313-4000-8000-000000000061";
const partner: repo.Session = { firmId: F, userId: PARTNER, role: "partner" };
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 15000000, priorMinor: 10000000 },
  { code: "4000", name: "Sales", closingMinor: -15000000, priorMinor: -10000000 },
];
const ids = { on: "", off: "", noTb: "" };

async function make(name: string, o: { tb: boolean; audit: boolean }) {
  return withFirm(db, F, async (tx) => {
    const client = await repo.createClient(tx, partner, name);
    const id = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
    if (o.tb) {
      await repo.importTrialBalance(tx, partner, id, "tb.xlsx", TB);
      await repo.approveAllMappings(tx, partner, id);
    }
    if (o.audit) await audit.setAuditEnabled(tx, partner, id, true);
    return id;
  });
}

beforeAll(async () => {
  db = await openDatabase();
  await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit'), ($2, 'Other Sample Audit')", [F, OTHER]);
  await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, 'partner@x.test', 'Sam partner', 'partner')", [PARTNER, F]);
  ids.on = await make("Alpha Sample LLC", { tb: true, audit: true });
  ids.off = await make("Bravo Sample LLC", { tb: true, audit: false });
  ids.noTb = await make("Charlie Sample LLC", { tb: false, audit: true });
}, 120_000);
afterAll(async () => {
  await db.close();
});

const find = async (text: string, id: string, firm = F) => (await withFirm(db, firm, (tx) => quickJump(tx, partner, text, id))).pages;
const places = async (text: string, id: string, firm = F) => (await find(text, id, firm)).filter((p) => p.description !== "Page in this engagement");
const overviewOf = async (id: string) => (await withFirm(db, F, (tx) => audit.getAuditOverview(tx, id)))!;

/** Every area and checklist page quick jump will offer: one search for each page in the whole library, in scope or not. */
async function everything(id: string) {
  const seen = new Set<string>();
  for (const a of ASSIGNABLE_AREAS) for (const p of await places(`${a.code} ${a.title}`, id)) seen.add(p.href);
  return seen;
}

/** The area and checklist addresses the planning page itself links to on one step. */
async function pageLinks(id: string, step: string) {
  session = partner;
  const node = await PlanningPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({ step }) });
  const html = await new Response((await prerender(node)).prelude).text();
  return { html, hrefs: [...html.matchAll(new RegExp(`href="(/engagements/${id}/audit/[A-E]\\d+)"`, "g"))].map((m) => m[1]) };
}

describe("areas and checklists", () => {
  it("are found by code or title, with their own address", async () => {
    const revenue = (await overviewOf(ids.on)).areas.find((a) => a.title.toLowerCase().includes("revenue"))!;
    for (const text of ["rev", revenue.code.toLowerCase(), "revenue"]) {
      expect(await places(text, ids.on)).toContainEqual({ label: `${revenue.code} ${revenue.title}`, description: "Audit area", href: `/engagements/${ids.on}/audit/${revenue.code}` });
    }
    const list = (await overviewOf(ids.on)).checklists[0];
    expect(await places(list.title, ids.on)).toContainEqual({ label: `${list.code} ${list.title}`, description: "Checklist", href: `/engagements/${ids.on}/audit/${list.code}` });
  });

  it("are exactly the pages the planning page's programmes step links to", async () => {
    const linked = new Set((await pageLinks(ids.on, "programmes")).hrefs);
    expect(linked.size).toBeGreaterThan(GROUP_CAP);
    // The library has areas this trial balance does not bring into scope, so an extra offer would show here.
    expect(AREAS.length).toBeGreaterThan((await overviewOf(ids.on)).areas.length);
    expect(await everything(ids.on)).toEqual(linked);
  }, 120_000);

  it("are at most GROUP_CAP for one search", async () => {
    const r = await places("a", ids.on);
    expect(r.filter((p) => !p.description.startsWith("Planning step"))).toHaveLength(GROUP_CAP);
  });
});

describe("planning steps", () => {
  it("are found by name, with the step's own address", async () => {
    expect(await places("risks and", ids.on)).toEqual([{ label: "Risks and significant areas", description: "Planning step 2 of 4", href: planningStepHref(`/engagements/${ids.on}`, "risks") }]);
  });

  it("are offered exactly when the page shows them, and nothing else is offered when it does not", async () => {
    for (const id of Object.values(ids)) {
      const shown = (await pageLinks(id, "programmes")).html.includes('id="area-programmes"');
      expect(shown).toBe(id === ids.on);
      const steps = (await places("a", id)).filter((p) => p.description.startsWith("Planning step"));
      expect(steps.length > 0).toBe(shown);
      if (!shown) for (const text of ["a", "rev", "risk", "materiality", "B2"]) expect(await places(text, id)).toEqual([]);
    }
    for (const k of PLANNING_STEP_KEYS) expect((await places("a", ids.off)).map((p) => p.href)).not.toContain(planningStepHref(`/engagements/${ids.off}`, k));
  }, 120_000);

  it("stay on a locked engagement, as the page's links do", async () => {
    await db.query("update engagements set status = 'locked', locked_by = $2, locked_at = now() where id = $1", [ids.on, PARTNER]);
    expect((await places("rev", ids.on)).length).toBeGreaterThan(0);
    expect((await pageLinks(ids.on, "programmes")).hrefs.length).toBeGreaterThan(0);
  }, 120_000);
});

describe("firm isolation", () => {
  it("another firm's engagement id gives no areas, no steps and no error", async () => {
    for (const text of ["rev", "risk", "a"]) expect(await find(text, ids.on, OTHER)).toEqual([]);
  });
});
