import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import { assignTeam } from "../src/server/engagement-team";
import { getMyWork } from "../src/server/my-work";
import { getNextStepInput } from "../src/server/home-input";
import { nextStepFor } from "../src/ui/engagement-home";
import { ASSERTIONS, RISK_LEVELS } from "../src/domain/audit";
import type { WorkGroup } from "../src/domain/my-work";

/** Item 2 of the shortlist: an area that drops out of scope stops counting on My work, as it does for the next step. Invented data only. */

const F = "cccccccc-1919-4000-8000-000000000001";
const user = (n: number, role: repo.Session["role"]): repo.Session => ({ firmId: F, userId: `cccccccc-1919-4000-8000-0000000000${n}`, role });
const partner = user(61, "partner");
const prep = user(62, "preparer");
const rev = user(63, "reviewer");

const tb = (bank: number, stock: number) => [
  { code: "1000", name: "Bank - current account", closingMinor: bank, priorMinor: bank },
  { code: "1200", name: "Inventory", closingMinor: stock, priorMinor: stock },
  { code: "4000", name: "Sales", closingMinor: -20000000, priorMinor: -20000000 },
];
const WITH = tb(15000000, 5000000);
/** The stock account at nil in both years: its area has no balance left. */
const WITHOUT = tb(20000000, 0);

let db: Db;
type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(s: repo.Session, fn: (tx: T) => Promise<R>) => withFirm(db, F, fn);
const group = async (s: repo.Session, id: string): Promise<WorkGroup | undefined> => (await as(s, (tx) => getMyWork(tx, s, "2026-01-15"))).find((g) => g.engagementId === id);
const line = (g: WorkGroup | undefined, slug: string) => g?.lines.find((l) => l.key.endsWith(`:${slug}`));
const table = async (id: string) => (await db.query("select * from audit_procedures where engagement_id = $1 order by template_id", [id])).rows;
const importTb = (id: string, rows: typeof WITH) =>
  as(partner, async (tx) => {
    await repo.importTrialBalance(tx, partner, id, "tb.xlsx", rows);
    await repo.approveAllMappings(tx, partner, id);
  });
/** What the next step is worked out from, and the codes of the areas in scope. */
const nextCounts = async (id: string) => {
  const input = (await as(prep, (tx) => getNextStepInput(tx, id, "preparer")))!;
  const areas = input.audit!.areas;
  return { input, open: areas.reduce((t, a) => t + a.procedures - a.completed, 0), unreviewed: areas.reduce((t, a) => t + a.unreviewed, 0), codes: (await as(prep, (tx) => audit.getAuditOverview(tx, id)))!.areas.map((a) => a.code) };
};

let id = "";
let dropped = "";

beforeAll(async () => {
  db = await openDatabase();
  await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit')", [F]);
  for (const u of [partner, prep, rev]) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [u.userId, F, `${u.userId}@x.test`, `Sam ${u.role}`, u.role]);
  id = await as(partner, async (tx) => {
    const e = await repo.createEngagement(tx, partner, await repo.createClient(tx, partner, "Scope Sample LLC"), "2025-01-01", "2025-12-31");
    await repo.importTrialBalance(tx, partner, e, "tb.xlsx", WITH);
    await repo.approveAllMappings(tx, partner, e);
    await audit.setAuditEnabled(tx, partner, e, true);
    const levels = Object.fromEntries(ASSERTIONS.map((a) => [a.code, RISK_LEVELS[0].code]));
    for (const a of (await audit.getAuditOverview(tx, e))!.areas) await audit.setAreaRisks(tx, partner, e, a.code, levels);
    return e;
  });
  await as(partner, (tx) => assignTeam(tx, partner, id, { preparerId: prep.userId, reviewerId: rev.userId, partnerId: partner.userId, reportDueOn: null }));
  const before = (await nextCounts(id)).codes;
  await importTb(id, WITHOUT);
  const after = (await nextCounts(id)).codes;
  const gone = before.filter((c) => !after.includes(c));
  expect(gone).toHaveLength(1);
  dropped = gone[0];
  await importTb(id, WITH);
}, 240_000);
afterAll(async () => {
  await db.close();
});

describe("an area that drops out of scope", () => {
  it("stops counting as open work, matching the next step, keeps its rows, and counts again when it comes back", async () => {
    const full = (await nextCounts(id)).open;
    const list = line(await group(prep, id), "prep-check")!.count;
    expect(line(await group(prep, id), "prep-proc")!.count).toBe(full);
    const rowsBefore = await table(id);

    await importTb(id, WITHOUT);
    const now = await nextCounts(id);
    expect(now.open).toBeLessThan(full);
    const g = await group(prep, id);
    expect(line(g, "prep-proc")).toMatchObject({ count: now.open, label: `${now.open} procedures still open` });
    expect(nextStepFor(now.input)).toMatchObject({ title: `Complete ${now.open} audit procedures` });
    expect(line(g, "prep-check")!.count).toBe(list);
    expect(await table(id)).toEqual(rowsBefore);

    await importTb(id, WITH);
    expect(line(await group(prep, id), "prep-proc")!.count).toBe(full);
  }, 120_000);

  it("stops counting as work to review, and the row never links to it", async () => {
    const kept = (await nextCounts(id)).codes.find((c) => c !== dropped)!;
    await db.query("update audit_procedures set status = 'done', performed_by = $2, performed_at = now() where engagement_id = $1 and area_code = any($3::text[]) and evidence !~* '^Partner sign-off'", [id, prep.userId, [kept, dropped]]);
    expect(line(await group(rev, id), "rev-proc")).toMatchObject({ href: `/engagements/${id}/audit`, count: (await nextCounts(id)).unreviewed });
    await importTb(id, WITHOUT);
    const now = await nextCounts(id);
    expect(now.unreviewed).toBeGreaterThan(0);
    expect(line(await group(rev, id), "rev-proc")).toMatchObject({ count: now.unreviewed, href: `/engagements/${id}/audit/${kept}` });
    await importTb(id, WITH);
  }, 120_000);

  it("takes its test schedules off My work too, as the next step does", async () => {
    await db.query("insert into test_schedules (firm_id, engagement_id, area_code, seq, reference, title, created_by) values ($1, $2, $3, 1, 'X-1', 'Invented count sheet', $4)", [F, id, dropped, prep.userId]);
    expect(line(await group(prep, id), "prep-sched")).toMatchObject({ count: 1 });
    await importTb(id, WITHOUT);
    expect(line(await group(prep, id), "prep-sched")).toBeUndefined();
    expect((await nextCounts(id)).input.audit!.areas.reduce((t, a) => t + a.schedulesToFinish, 0)).toBe(0);
  }, 120_000);
});
