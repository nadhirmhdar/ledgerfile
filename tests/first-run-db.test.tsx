import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as auth from "../src/server/auth";
import * as planning from "../src/server/planning";
import { DEFAULT_PLANNING_SETTINGS } from "../src/domain/planning-settings";
import { addSampleEngagement } from "../src/server/sample-engagement";
import { SAMPLE_TB_2024, SAMPLE_TB_2025 } from "../src/server/sample-data";
import { SAMPLE_CLIENT_NAME } from "../src/server/sample-correction";
import { loadFirstRunState } from "../src/server/first-run";
import { firstRunItems, mayAddSample, SAMPLE_BANNER, showChecklist } from "../src/ui/first-run";

/**
 * Owner decision D7 (2026-12-03): a first-run checklist; the sample engagement is an opt-in step, never seeded automatically.
 * Invented data. Each test that adds the sample uses a firm of its own.
 */
let db: Db;
let session: repo.Session;
let cookieValue: string | undefined;
let failImport = false;
vi.mock("../src/server/session", () => ({ getSession: async () => session, getOptionalSession: async () => session }));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});
// The whole repo, except that the second year's import can be made to fail, to see that nothing is left behind.
vi.mock("../src/server/repo", async (original) => {
  const real = await original<typeof import("../src/server/repo")>();
  return { ...real, importTrialBalance: (...a: Parameters<typeof real.importTrialBalance>) => (failImport && a[3] === "falcon-tb-2025.xlsx" ? Promise.reject(new Error("forced failure")) : real.importTrialBalance(...a)) };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (n.startsWith("lf_firstrun_") && cookieValue ? { value: cookieValue } : undefined), set() {}, delete() {} }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));
vi.mock("next/cache", () => ({ revalidatePath() {} }));

type R = "preparer" | "reviewer" | "partner" | "admin";
const ROLES: R[] = ["preparer", "reviewer", "partner", "admin"];
const firmId = (n: number) => `dddddddd-7070-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const userId = (n: number, role: R) => `dddddddd-7070-4000-9000-${String(n * 10 + ROLES.indexOf(role) + 1).padStart(12, "0")}`;
const as = (n: number, role: R): repo.Session => ({ firmId: firmId(n), userId: userId(n, role), role });
const inFirm = <X,>(n: number, fn: (tx: Parameters<Parameters<typeof withFirm>[2]>[0]) => Promise<X>) => withFirm(db, firmId(n), fn);
const render = async (node: Promise<React.ReactNode> | React.ReactNode) => new Response((await prerender(await node)).prelude).text();

async function makeFirm(n: number) {
  await db.query("insert into firms (id, name) values ($1, $2)", [firmId(n), `First Run Audit ${n}`]);
  for (const role of ROLES) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [userId(n, role), firmId(n), `${role}${n}@x.test`, `Sam ${role}`, role]);
}

beforeAll(async () => {
  db = await openDatabase();
  for (let n = 1; n <= 12; n++) await makeFirm(n);
});
afterAll(async () => {
  await db.close();
});

describe("adding the sample", () => {
  it("as a partner: one client, two engagements for the right periods, both trial balances, 2024 mappings approved, in the partner's name", async () => {
    const result = await inFirm(1, (tx) => addSampleEngagement(tx, as(1, "partner")));
    expect(result.created).toBe(true);
    const clients = (await db.query<{ id: string; name: string }>("select id, name from clients where firm_id = $1", [firmId(1)])).rows;
    expect(clients.map((c) => c.name)).toEqual([SAMPLE_CLIENT_NAME]);
    const engagements = (await db.query<{ id: string; ps: string; pe: string; prior: string | null }>("select id, to_char(period_start, 'YYYY-MM-DD') as ps, to_char(period_end, 'YYYY-MM-DD') as pe, prior_engagement_id as prior from engagements where firm_id = $1 order by period_end", [firmId(1)])).rows;
    expect(engagements.map((e) => [e.ps, e.pe])).toEqual([["2024-01-01", "2024-12-31"], ["2025-01-01", "2025-12-31"]]);
    expect(engagements[1].prior).toBe(engagements[0].id);
    expect(result.engagementId).toBe(engagements[1].id);
    for (const [e, rows] of [[engagements[0], SAMPLE_TB_2024], [engagements[1], SAMPLE_TB_2025]] as const) {
      const accounts = (await db.query<{ n: string; total: string }>("select count(*) as n, coalesce(sum(closing_minor), 0) as total from accounts where engagement_id = $1", [e.id])).rows[0];
      expect(Number(accounts.n)).toBe(rows.length);
      expect(Number(accounts.total)).toBe(rows.reduce((t, r) => t + r.closingMinor, 0));
      expect(Number(accounts.total)).toBe(0);
    }
    const approved = (id: string) => db.query<{ approved: boolean }>("select m.approved from mappings m join accounts a on a.id = m.account_id where a.engagement_id = $1", [id]).then((r) => r.rows.map((x) => x.approved));
    const a2024 = await approved(engagements[0].id);
    expect(a2024.length).toBeGreaterThan(0);
    expect(a2024.every(Boolean)).toBe(true);
    expect((await approved(engagements[1].id)).every(Boolean)).toBe(false);
    const log = (await db.query<{ action: string; user_id: string }>("select action, user_id from audit_log where firm_id = $1 and action in ('create', 'import', 'approve_all')", [firmId(1)])).rows;
    expect(log.length).toBeGreaterThanOrEqual(6);
    expect(new Set(log.map((l) => l.user_id))).toEqual(new Set([userId(1, "partner")]));
  });

  it("running it again adds nothing and says so", async () => {
    const again = await inFirm(1, (tx) => addSampleEngagement(tx, as(1, "partner")));
    expect(again.created).toBe(false);
    expect(again.engagementId).not.toBeNull();
    expect(Number((await db.query<{ n: string }>("select count(*) as n from clients where firm_id = $1", [firmId(1)])).rows[0].n)).toBe(1);
    expect(Number((await db.query<{ n: string }>("select count(*) as n from engagements where firm_id = $1", [firmId(1)])).rows[0].n)).toBe(2);
  });

  it("is offered to a role if and only if the server accepts it, for every role", async () => {
    for (const [i, role] of ROLES.entries()) {
      const n = 2 + i;
      let accepted = true;
      try {
        await inFirm(n, (tx) => addSampleEngagement(tx, as(n, role)));
      } catch {
        accepted = false;
      }
      expect(accepted, role).toBe(mayAddSample(role));
      if (!accepted) expect(Number((await db.query<{ n: string }>("select count(*) as n from clients where firm_id = $1", [firmId(n)])).rows[0].n), `${role} left nothing`).toBe(0);
    }
  });

  it("another firm's data is untouched", async () => {
    expect(Number((await db.query<{ n: string }>("select count(*) as n from clients where firm_id = $1", [firmId(2)])).rows[0].n)).toBe(0);
    expect(Number((await db.query<{ n: string }>("select count(*) as n from clients where firm_id = $1", [firmId(1)])).rows[0].n)).toBe(1);
  });

  it("is atomic: a failure after the client was made leaves no sample client", async () => {
    failImport = true;
    await expect(inFirm(6, (tx) => addSampleEngagement(tx, as(6, "partner")))).rejects.toThrow("forced failure");
    failImport = false;
    expect(Number((await db.query<{ n: string }>("select count(*) as n from clients where firm_id = $1", [firmId(6)])).rows[0].n)).toBe(0);
    expect(Number((await db.query<{ n: string }>("select count(*) as n from engagements where firm_id = $1", [firmId(6)])).rows[0].n)).toBe(0);
  });

  it("nothing runs at sign-up: a new firm has no client, no engagement", async () => {
    const created = await auth.signUp(db, { firmName: "Brand New Audit", name: "Nia New", email: "nia@brandnew.test", password: "an-invented-passphrase-1" });
    expect(Number((await db.query<{ n: string }>("select count(*) as n from clients where firm_id = $1", [created.firmId])).rows[0].n)).toBe(0);
    expect(Number((await db.query<{ n: string }>("select count(*) as n from engagements where firm_id = $1", [created.firmId])).rows[0].n)).toBe(0);
  });
});

describe("the state the checklist reads", () => {
  it("a new firm: nothing done; the sample alone: the sample done and no client or engagement of the firm's own; a real client and engagement: done", async () => {
    const empty = await inFirm(7, (tx) => loadFirstRunState(tx, "admin"));
    expect(empty).toMatchObject({ activePeople: 4, defaultsSaved: false, realClients: 0, sampleExists: false, realEngagements: 0 });
    await inFirm(7, (tx) => addSampleEngagement(tx, as(7, "admin")));
    expect(await inFirm(7, (tx) => loadFirstRunState(tx, "admin"))).toMatchObject({ realClients: 0, sampleExists: true, realEngagements: 0 });
    const client = await inFirm(7, (tx) => repo.createClient(tx, as(7, "partner"), "Invented Real Client LLC"));
    await inFirm(7, (tx) => repo.createEngagement(tx, as(7, "reviewer"), client, "2025-01-01", "2025-12-31"));
    const state = await inFirm(7, (tx) => loadFirstRunState(tx, "admin"));
    expect(state).toMatchObject({ realClients: 1, realEngagements: 1 });
    expect(firstRunItems(state).filter((i) => i.done).map((i) => i.key)).toEqual(["team", "clients", "sample", "engagement"]);
    expect(showChecklist(state, false)).toBe(false);
  });

  it("saving the firm's details, or the planning settings, marks the defaults step done", async () => {
    expect((await inFirm(10, (tx) => loadFirstRunState(tx, "admin"))).defaultsSaved).toBe(false);
    await db.query("update firms set branding_updated_at = now() where id = $1", [firmId(10)]);
    expect((await inFirm(10, (tx) => loadFirstRunState(tx, "admin"))).defaultsSaved).toBe(true);
    expect((await inFirm(11, (tx) => loadFirstRunState(tx, "admin"))).defaultsSaved).toBe(false);
    await inFirm(11, (tx) => planning.updatePlanningSettings(tx, as(11, "partner"), { ...DEFAULT_PLANNING_SETTINGS, trivial: { ...DEFAULT_PLANNING_SETTINGS.trivial, pct: 4 } }));
    expect((await inFirm(11, (tx) => loadFirstRunState(tx, "admin"))).defaultsSaved).toBe(true);
  });
});

describe("the Engagements home", () => {
  const home = async (n: number, role: R, dismissed = false) => {
    session = as(n, role);
    cookieValue = dismissed ? "1" : undefined;
    const page = (await import("../src/app/(app)/page")).default;
    return render(page({ searchParams: Promise.resolve({}) }));
  };
  it("a new firm, as the administrator: the checklist with its five steps and the sample button", async () => {
    const html = await home(8, "admin");
    expect(html).toContain("Getting started");
    for (const t of ["Add your team", "Set your firm&#x27;s defaults", "Add or import your clients", "Add a sample engagement to practise on", "Start your first engagement"]) expect(html, t).toContain(t);
    expect(html).toContain("(optional)");
    expect(html).toContain("Not done yet");
    expect(html).toContain("Add the sample");
    expect(html).toContain("Hide this checklist");
  });
  it("as a preparer in the same firm: the steps as information, no sample button, no link to act", async () => {
    const html = await home(8, "preparer");
    expect(html).toContain("Getting started");
    expect(html).not.toContain("Add the sample");
    expect(html).toContain("A partner or the administrator can add it.");
    expect(html).not.toContain('href="/clients"');
  });
  it("a firm with only the sample still shows it, with the sample step done and no sample button", async () => {
    const html = await home(1, "admin");
    expect(html).toContain("Getting started");
    expect(html).toContain("The sample client is in your firm.");
    expect(html).not.toContain("Add the sample");
  });
  it("a firm with an engagement of its own never shows it", async () => {
    const html = await home(7, "admin");
    expect(html).not.toContain("Getting started");
    expect(html).not.toContain("Show the getting-started checklist");
    expect(await home(7, "admin", true)).not.toContain("Show the getting-started checklist");
  });
  it("hidden by the person: no checklist, and the link to bring it back", async () => {
    const html = await home(8, "admin", true);
    expect(html).not.toContain("Getting started");
    expect(html).toContain("Show the getting-started checklist");
  });
  it("the page keeps one filled primary button, New engagement", async () => {
    const html = await home(8, "admin");
    const filled = [...html.matchAll(/<button[^>]*class="[^"]*bg-accent [^"]*"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(filled).toEqual(["New engagement"]);
  });
});

describe("the sample banner", () => {
  const nav = async (firm: number, engagement: string) => {
    session = as(firm, "partner");
    return render((await import("../src/app/(app)/engagements/[id]/nav")).EngagementNav({ id: engagement, current: "home", status: "open" }));
  };
  const engagementOf = async (firm: number, clientName: string) => (await db.query<{ id: string }>("select e.id from engagements e join clients c on c.id = e.client_id where e.firm_id = $1 and c.name = $2 order by e.period_end desc", [firmId(firm), clientName])).rows[0].id;
  it("shows on a sample engagement, and not on any other", async () => {
    expect(await nav(1, await engagementOf(1, SAMPLE_CLIENT_NAME))).toContain(SAMPLE_BANNER);
    expect(await nav(7, await engagementOf(7, "Invented Real Client LLC"))).not.toContain(SAMPLE_BANNER);
  });
  it("is drawn by the engagement menu, which every page under an engagement uses", () => {
    const root = "src/app/(app)/engagements/[id]";
    const pages: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = path.join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (f === "page.tsx") pages.push(p);
      }
    };
    walk(root);
    expect(pages.length).toBeGreaterThan(15);
    // A page that does not draw it shows no banner. This list is every such page today; a new page that leaves it out has to be listed here on purpose.
    const without = pages.filter((p) => !readFileSync(p, "utf8").includes("EngagementNav")).map((p) => p.replaceAll("\\", "/"));
    expect(without).toEqual([]);
  });
  it("a renamed sample is still the sample: banner, added, not offered again, and not counted as a real client", async () => {
    await inFirm(9, (tx) => addSampleEngagement(tx, as(9, "partner")));
    const id = await engagementOf(9, SAMPLE_CLIENT_NAME);
    await db.query("update clients set name = $2 where firm_id = $1 and name = $3", [firmId(9), "Renamed Invented Trading LLC", SAMPLE_CLIENT_NAME]);
    expect(await nav(9, id)).toContain(SAMPLE_BANNER);
    const state = await inFirm(9, (tx) => loadFirstRunState(tx, "partner"));
    expect(state).toMatchObject({ sampleExists: true, realClients: 0, realEngagements: 0 });
    expect(firstRunItems(state).find((i) => i.key === "sample")!.button).toBeNull();
    expect(await inFirm(9, (tx) => addSampleEngagement(tx, as(9, "partner")))).toEqual({ created: false, engagementId: id });
  });
  it("a client typed with the sample's exact name is a real client, and the sample is then refused with the duplicate-name message", async () => {
    const client = await inFirm(12, (tx) => repo.createClient(tx, as(12, "partner"), SAMPLE_CLIENT_NAME));
    const id = await inFirm(12, (tx) => repo.createEngagement(tx, as(12, "partner"), client, "2025-01-01", "2025-12-31"));
    expect(await nav(12, id)).not.toContain(SAMPLE_BANNER);
    const state = await inFirm(12, (tx) => loadFirstRunState(tx, "partner"));
    expect(state).toMatchObject({ sampleExists: false, realClients: 1, realEngagements: 1 });
    expect(firstRunItems(state).find((i) => i.key === "sample")!.button).toBe("sample");
    await expect(inFirm(12, (tx) => addSampleEngagement(tx, as(12, "partner")))).rejects.toThrow(/already a client/);
  });
});
