import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import { quickJump } from "../src/server/quick-jump";
import { quickJumpAction } from "../src/app/quick-jump-actions";
import { engagementNavState } from "../src/server/engagement-nav-state";
import { sectionHref, visibleNavGroups } from "../src/ui/engagement-nav";
import { firmPages } from "../src/ui/quick-jump";

/**
 * Proposal idea 10, quick jump (program approved 2026-12-03): the "Go to…" search. Invented data. Two firms with similar names to see that nothing crosses.
 */
let db: Db;
let session: repo.Session;
vi.mock("../src/server/session", () => ({ getSession: async () => session, getOptionalSession: async () => session }));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});

type R = "preparer" | "reviewer" | "partner" | "admin";
const ROLES: R[] = ["preparer", "reviewer", "partner", "admin"];
const firmId = (n: number) => `eeeeeeee-9090-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const userId = (n: number, role: R) => `eeeeeeee-9090-4000-9000-${String(n * 10 + ROLES.indexOf(role) + 1).padStart(12, "0")}`;
const as = (n: number, role: R): repo.Session => ({ firmId: firmId(n), userId: userId(n, role), role });
const inFirm = <X,>(n: number, fn: (tx: Parameters<Parameters<typeof withFirm>[2]>[0]) => Promise<X>) => withFirm(db, firmId(n), fn);

async function makeFirm(n: number) {
  await db.query("insert into firms (id, name) values ($1, $2)", [firmId(n), `Quick Jump Audit ${n}`]);
  for (const role of ROLES) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [userId(n, role), firmId(n), `${role}${n}@qj.test`, `Sam ${role}`, role]);
}

/** A client of firm n with one engagement per year given. Returns the client id and the engagement ids by year. */
async function addClient(n: number, name: string, years: number[]) {
  return inFirm(n, async (tx) => {
    const clientId = await repo.createClient(tx, as(n, "partner"), name);
    const ids: Record<number, string> = {};
    for (const y of years) ids[y] = await repo.createEngagement(tx, as(n, "partner"), clientId, `${y}-01-01`, `${y}-12-31`);
    return { clientId, ids };
  });
}

const search = (n: number, role: R, text: unknown, engagementId?: unknown) => inFirm(n, (tx) => quickJump(tx, as(n, role), text, engagementId));
const labels = (items: { label: string }[]) => items.map((i) => i.label);

let falconA: Awaited<ReturnType<typeof addClient>>;
let falconB: Awaited<ReturnType<typeof addClient>>;

beforeAll(async () => {
  db = await openDatabase();
  for (let n = 1; n <= 4; n++) await makeFirm(n);
  falconA = await addClient(1, "Falcon Trading LLC", [2023, 2024, 2025]);
  falconB = await addClient(2, "Falcon Trading FZE", [2025]);
  await addClient(1, "Harbour Stores LLC", [2025]);
});
afterAll(async () => {
  await db.close();
});

describe("firm isolation", () => {
  it("a person of firm 1 finds only firm 1's clients and engagements, not the similarly named ones of firm 2", async () => {
    const r = await search(1, "partner", "falcon");
    expect(labels(r.clients)).toEqual(["Falcon Trading LLC"]);
    expect(r.clients[0].href).toBe(`/clients/${falconA.clientId}`);
    expect(r.engagements.every((e) => e.label.startsWith("Falcon Trading LLC"))).toBe(true);
    expect(r.engagements.map((e) => e.href).sort()).toEqual(Object.values(falconA.ids).map((id) => `/engagements/${id}`).sort());
    const r2 = await search(2, "partner", "falcon");
    expect(labels(r2.clients)).toEqual(["Falcon Trading FZE"]);
    expect(r2.engagements.map((e) => e.href)).toEqual([`/engagements/${falconB.ids[2025]}`]);
  });
  it("an engagement id of another firm gives no pages, no error, and the same answer as an id that does not exist", async () => {
    const other = await search(1, "partner", "home", falconB.ids[2025]);
    expect(other.pages).toEqual([]);
    const missing = await search(1, "partner", "home", "11111111-2222-4333-8444-555555555555");
    expect(missing.pages).toEqual([]);
    expect(other).toEqual(missing);
    expect(JSON.stringify(other)).not.toContain(falconB.ids[2025]);
    // its own id does find the page
    expect(labels((await search(1, "partner", "home", falconA.ids[2025])).pages)).toEqual(["Home"]);
  });
});

describe("the search rules", () => {
  it("under two characters finds no clients and no engagements, but pages match from one", async () => {
    const r = await search(1, "partner", "f", falconA.ids[2025]);
    expect(r.clients).toEqual([]);
    expect(r.engagements).toEqual([]);
    expect(labels(r.pages)).toContain("Financial statements");
  });
  it("is case-insensitive and ignores spaces round the text", async () => {
    expect(labels((await search(1, "partner", "  HARBOUR  ")).clients)).toEqual(["Harbour Stores LLC"]);
    expect(labels((await search(1, "partner", "harbour")).clients)).toEqual(["Harbour Stores LLC"]);
  });
  it("finds an engagement by its period, newest first, with its state in words", async () => {
    const r = await search(1, "partner", "falcon");
    expect(r.engagements.map((e) => e.label)).toEqual(["Falcon Trading LLC, 2025-01-01 to 2025-12-31", "Falcon Trading LLC, 2024-01-01 to 2024-12-31", "Falcon Trading LLC, 2023-01-01 to 2023-12-31"]);
    expect(r.engagements.map((e) => e.description)).toEqual(["Engagement 2025, open", "Engagement 2024, open", "Engagement 2023, open"]);
    const byYear = await search(1, "partner", "2024");
    expect(byYear.engagements.map((e) => e.description)).toEqual(["Engagement 2024, open"]);
    expect(byYear.clients).toEqual([]);
  });
  it("shows locked and archived engagements, with the state", async () => {
    await db.query("update engagements set status = 'locked' where id = $1", [falconA.ids[2024]]);
    await db.query("update engagements set status = 'locked', archived_at = now() where id = $1", [falconA.ids[2023]]);
    const r = await search(1, "partner", "falcon");
    expect(r.engagements.map((e) => e.description)).toEqual(["Engagement 2025, open", "Engagement 2024, locked", "Engagement 2023, archived"]);
  });
  it("caps each group at eight", async () => {
    for (let i = 0; i < 10; i++) await addClient(3, `Cap Client ${String(i).padStart(2, "0")}`, [2025]);
    const r = await search(3, "partner", "cap client");
    expect(r.clients).toHaveLength(8);
    expect(r.engagements).toHaveLength(8);
    expect(labels(r.clients)).toEqual(["Cap Client 00", "Cap Client 01", "Cap Client 02", "Cap Client 03", "Cap Client 04", "Cap Client 05", "Cap Client 06", "Cap Client 07"]);
  });
  it("matches % and _ literally, not as wildcards", async () => {
    await addClient(4, "Fifty% Holdings", [2025]);
    await addClient(4, "Fifty Percent Holdings", [2025]);
    await addClient(4, "Under_score Co", [2025]);
    await addClient(4, "Underxscore Co", [2025]);
    expect(labels((await search(4, "partner", "fifty%")).clients)).toEqual(["Fifty% Holdings"]);
    expect(labels((await search(4, "partner", "%")).clients)).toEqual([]);
    expect(labels((await search(4, "partner", "under_score")).clients)).toEqual(["Under_score Co"]);
    expect(labels((await search(4, "partner", "__")).clients)).toEqual([]);
  });
  it("cuts the text at 100 characters", async () => {
    const r = await search(1, "partner", `falcon${" ".repeat(10)}${"x".repeat(200)}`);
    expect(r.clients).toEqual([]);
  });
});

describe("what each role can find: the firm pages", () => {
  it("equal the top bar and the account menu for each role", async () => {
    for (const role of ROLES) {
      const found = labels((await search(1, role, "a")).firm);
      expect(found).toEqual(labels(firmPages(role)).filter((l) => l.toLowerCase().includes("a")));
    }
    expect(labels((await search(1, "preparer", "firm")).firm)).toEqual([]);
    expect(labels((await search(1, "preparer", "audit log")).firm)).toEqual([]);
    expect(labels((await search(1, "preparer", "methodology")).firm)).toEqual([]);
    expect(labels((await search(1, "reviewer", "audit log")).firm)).toEqual([]);
    expect(labels((await search(1, "partner", "audit log")).firm)).toEqual(["Audit log"]);
    expect(labels((await search(1, "partner", "methodology")).firm)).toEqual(["Methodology"]);
    expect(labels((await search(1, "partner", "firm")).firm)).toEqual([]);
    expect(labels((await search(1, "admin", "firm")).firm)).toEqual(["Firm"]);
    expect(labels((await search(1, "preparer", "clients")).firm)).toEqual(["Clients"]);
  });
});

describe("menu parity: the pages found are the menu's items", () => {
  const every = async (n: number, role: R, id: string) => (await search(n, role, "a", id)).pages; // all labels with an "a"
  const menu = async (n: number, role: R, id: string) => {
    const e = (await inFirm(n, (tx) => repo.getEngagement(tx, id)))!;
    const state = await inFirm(n, (tx) => engagementNavState(tx, as(n, role), id, e.status, e.archivedAt !== null, "home"));
    return visibleNavGroups(state).flatMap((g) => g.items).map((i) => ({ label: i.label, href: sectionHref(id, i.path) }));
  };
  const withA = (items: { label: string }[]) => items.filter((i) => i.label.toLowerCase().includes("a"));

  it("an open audit-OFF engagement: no Confirmations, Journal testing, Letters or Auditor's report, and a reviewer is offered Turn the audit on", async () => {
    const id = falconA.ids[2025];
    await db.query("update engagements set audit_enabled = false where id = $1", [id]);
    const reviewer = await every(1, "reviewer", id);
    expect(reviewer.map((p) => ({ label: p.label, href: p.href }))).toEqual(withA(await menu(1, "reviewer", id)));
    expect(labels(reviewer)).toContain("Turn the audit on");
    expect(labels((await search(1, "reviewer", "confirmations", id)).pages)).toEqual([]);
    expect(labels((await search(1, "reviewer", "letters", id)).pages)).toEqual([]);
    expect(labels((await search(1, "reviewer", "journal testing", id)).pages)).toEqual([]);
    expect(labels((await search(1, "reviewer", "report", id)).pages)).toEqual([]);
    expect(labels((await search(1, "reviewer", "planning", id)).pages)).toEqual(["Planning questionnaire"]);
    // a preparer cannot turn it on, so the entry stays Planning
    const preparer = await every(1, "preparer", id);
    expect(labels(preparer)).not.toContain("Turn the audit on");
    expect(labels((await search(1, "preparer", "planning", id)).pages)).toEqual(["Planning", "Planning questionnaire"]);
    expect(preparer.map((p) => ({ label: p.label, href: p.href }))).toEqual(withA(await menu(1, "preparer", id)));
  });
  it("a LOCKED audit-OFF engagement: a reviewer finds Planning, never Turn the audit on", async () => {
    const id = falconA.ids[2024];
    await db.query("update engagements set audit_enabled = false where id = $1", [id]);
    const found = await search(1, "reviewer", "planning", id);
    expect(labels(found.pages)).toEqual(["Planning", "Planning questionnaire"]);
    expect(labels((await search(1, "reviewer", "turn the audit", id)).pages)).toEqual([]);
    const all = await every(1, "reviewer", id);
    expect(all.map((p) => ({ label: p.label, href: p.href }))).toEqual(withA(await menu(1, "reviewer", id)));
  });
  it("an ARCHIVED audit-OFF engagement behaves the same", async () => {
    const id = falconA.ids[2023];
    await db.query("update engagements set audit_enabled = false where id = $1", [id]);
    expect(labels((await search(1, "partner", "planning", id)).pages)).toEqual(["Planning", "Planning questionnaire"]);
    expect(labels((await search(1, "partner", "turn the audit", id)).pages)).toEqual([]);
  });
  it("an audit-ON engagement lists every section, as the menu does, with each address", async () => {
    const id = falconA.ids[2025];
    await db.query("update engagements set audit_enabled = true where id = $1", [id]);
    const found = await search(1, "partner", "a", id);
    expect(found.pages.map((p) => ({ label: p.label, href: p.href }))).toEqual(withA(await menu(1, "partner", id)));
    expect(labels((await search(1, "partner", "confirmations", id)).pages)).toEqual(["Confirmations"]);
    expect(found.pages.every((p) => p.description === "Page in this engagement")).toBe(true);
    expect((await search(1, "partner", "lead", id)).pages[0].href).toBe(`/engagements/${id}/lead-sheets`);
  });
  it("returns nothing but label, description and href", async () => {
    const r = await search(1, "partner", "falcon", falconA.ids[2025]);
    for (const i of [...r.pages, ...r.engagements, ...r.clients, ...r.firm]) expect(Object.keys(i).sort()).toEqual(["description", "href", "label"]);
    expect(Object.keys(r).sort()).toEqual(["clients", "engagements", "firm", "pages"]);
  });
});

describe("it records nothing", () => {
  it("the audit log has the same number of rows after searching", async () => {
    const count = async () => Number((await db.query<{ n: string }>("select count(*) as n from audit_log")).rows[0].n);
    const before = await count();
    await search(1, "partner", "falcon", falconA.ids[2025]);
    session = as(1, "partner");
    await quickJumpAction("falcon", falconA.ids[2025]);
    await quickJumpAction("zzz-nothing");
    expect(await count()).toBe(before);
  });
});

describe("bad input never throws", () => {
  it("a text that is not a string finds nothing", async () => {
    for (const bad of [undefined, null, 5, {}, ["falcon"], true]) {
      const r = await search(1, "partner", bad, falconA.ids[2025]);
      expect(r).toEqual({ pages: [], engagements: [], clients: [], firm: [] });
    }
  });
  it("an empty or blank text finds nothing", async () => {
    expect(await search(1, "partner", "   ")).toEqual({ pages: [], engagements: [], clients: [], firm: [] });
  });
  it("an engagement id that is not a uuid, such as roll-forward, gives no pages and no error, and the rest still answers", async () => {
    for (const bad of ["roll-forward", "", "not-a-uuid", "1; drop table engagements", 7, null, {}, [falconA.ids[2025]]]) {
      const r = await search(1, "partner", "falcon", bad);
      expect(r.pages).toEqual([]);
      expect(labels(r.clients)).toEqual(["Falcon Trading LLC"]);
    }
  });
  it("the action answers the same way for bad input", async () => {
    session = as(1, "partner");
    const bad = quickJumpAction as unknown as (q: unknown, e?: unknown) => Promise<unknown>;
    expect(await bad(42, "roll-forward")).toEqual({ pages: [], engagements: [], clients: [], firm: [] });
    const ok = (await quickJumpAction("falcon", "roll-forward")) as Awaited<ReturnType<typeof quickJumpAction>>;
    expect(labels(ok.clients)).toEqual(["Falcon Trading LLC"]);
  });
  it("the action uses the signed-in person's own firm, whatever is asked", async () => {
    session = as(2, "partner");
    const r = await quickJumpAction("falcon", falconA.ids[2025]);
    expect(labels(r.clients)).toEqual(["Falcon Trading FZE"]);
    expect(r.pages).toEqual([]);
  });
});
