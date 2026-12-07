import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import { assignTeam } from "../src/server/engagement-team";
import { setAreaAssignment } from "../src/server/area-assignments";
import { getMyWork } from "../src/server/my-work";
import { getNextStepInput } from "../src/server/home-input";
import { nextStepFor } from "../src/ui/engagement-home";
import { ASSERTIONS, CHECKLIST_BY_CODE, RISK_LEVELS } from "../src/domain/audit";
import type { WorkGroup } from "../src/domain/my-work";
import { groupTotal } from "../src/domain/my-work";
import { planningHref } from "../src/ui/planning-steps";

/** Follow-up 7 of the UX round: checklist steps have their own row on My work, so "procedures" means what the next step counts. Invented data only. */

const F = "cccccccc-1515-4000-8000-000000000001";
const user = (n: number, role: repo.Session["role"]): repo.Session => ({ firmId: F, userId: `cccccccc-1515-4000-8000-0000000000${n}`, role });
const partner = user(61, "partner");
const prep = user(62, "preparer");
const prep2 = user(63, "preparer");
const rev = user(64, "reviewer");
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 15000000, priorMinor: 10000000 },
  { code: "4000", name: "Sales", closingMinor: -15000000, priorMinor: -10000000 },
];

let db: Db;
let n = 0;
type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(s: repo.Session, fn: (tx: T) => Promise<R>) => withFirm(db, F, fn);
const group = async (s: repo.Session, id: string): Promise<WorkGroup | undefined> => (await as(s, (tx) => getMyWork(tx, s, "2026-01-15"))).find((g) => g.engagementId === id);
const line = (g: WorkGroup | undefined, slug: string) => g?.lines.find((l) => l.key.endsWith(`:${slug}`));
const slugs = (g: WorkGroup | undefined) => (g?.lines ?? []).map((l) => l.key.split(":")[1]);
const rows = async (id: string, where: string) =>
  (await db.query<{ code: string; n: number }>(`select area_code as code, count(*)::int as n from audit_procedures where engagement_id = $1 and ${where} group by area_code order by area_code`, [id])).rows;
const sum = (r: { code: string; n: number }[], checklists: boolean) => r.filter((x) => CHECKLIST_BY_CODE.has(x.code) === checklists).reduce((t, x) => t + x.n, 0);

/** An audited engagement (checklists loaded); with `programmes`, every area in scope that needs a rating has one, so area procedures are loaded too. */
async function make(programmes: boolean) {
  const id = await as(partner, async (tx) => {
    const client = await repo.createClient(tx, partner, `Split Sample ${++n} LLC`);
    const e = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
    await repo.importTrialBalance(tx, partner, e, "tb.xlsx", TB);
    await repo.approveAllMappings(tx, partner, e);
    await audit.setAuditEnabled(tx, partner, e, true);
    if (programmes) {
      const levels = Object.fromEntries(ASSERTIONS.map((a) => [a.code, RISK_LEVELS[0].code]));
      for (const a of (await audit.getAuditOverview(tx, e))!.areas) await audit.setAreaRisks(tx, partner, e, a.code, levels);
    }
    return e;
  });
  await as(partner, (tx) => assignTeam(tx, partner, id, { preparerId: prep.userId, reviewerId: rev.userId, partnerId: partner.userId, reportDueOn: null }));
  return id;
}
const finish = (id: string, codes: string[]) =>
  db.query("update audit_procedures set status = 'done', performed_by = $2, performed_at = now() where engagement_id = $1 and area_code = any($3::text[]) and evidence !~* '^Partner sign-off'", [id, prep.userId, codes]);

beforeAll(async () => {
  db = await openDatabase();
  await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit')", [F]);
  for (const u of [partner, prep, prep2, rev]) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [u.userId, F, `${u.userId}@x.test`, `Sam ${u.role}`, u.role]);
}, 120_000);
afterAll(async () => {
  await db.close();
});

describe("open work", () => {
  it("is split: procedures count the areas only, checklist steps their own row right after, and the total is unchanged", async () => {
    const id = await make(true);
    const open = await rows(id, "status = 'open'");
    const areas = sum(open, false);
    const lists = sum(open, true);
    expect(areas).toBeGreaterThan(0);
    expect(lists).toBeGreaterThan(0);
    const g = (await group(prep, id))!;
    expect(line(g, "prep-proc")).toMatchObject({ count: areas, label: `${areas} procedures still open`, kind: "prepare" });
    expect(line(g, "prep-check")).toMatchObject({ count: lists, label: `${lists} checklist steps still open`, kind: "prepare", href: planningHref(`/engagements/${id}`, "checklists") });
    expect(slugs(g).indexOf("prep-check")).toBe(slugs(g).indexOf("prep-proc") + 1);
    const independence = line(g, "independence")?.count ?? 0;
    expect(groupTotal(g)).toBe(areas + lists + independence);
    // The same number the next step is worked out from.
    const input = (await as(prep, (tx) => getNextStepInput(tx, id, "preparer")))!;
    expect(input.audit!.areas.reduce((t, a) => t + a.procedures - a.completed, 0)).toBe(areas);
    expect(nextStepFor(input)).toMatchObject({ kind: "action", title: `Complete ${areas} audit procedures`, href: `/engagements/${id}/audit` });
  }, 120_000);

  it("with checklists only, there is no procedures row, and the next step is what it was", async () => {
    const id = await make(false);
    const g = (await group(prep, id))!;
    expect(line(g, "prep-proc")).toBeUndefined();
    expect(line(g, "prep-check")!.count).toBe(sum(await rows(id, "status = 'open'"), true));
    const input = (await as(prep, (tx) => getNextStepInput(tx, id, "preparer")))!;
    expect(input.audit!.areas.reduce((t, a) => t + a.procedures, 0)).toBe(0);
    // Pinned: what the next step said for this state before the split.
    expect(nextStepFor(input)).toMatchObject({ kind: "action", title: "Sign 2 lead sheets as prepared", href: `/engagements/${id}/review` });
  }, 120_000);

  it("follows each section's own preparer, and one checklist links to its page", async () => {
    const id = await make(true);
    const open = await rows(id, "status = 'open'");
    const area = open.find((r) => !CHECKLIST_BY_CODE.has(r.code))!;
    const list = open.find((r) => CHECKLIST_BY_CODE.has(r.code))!;
    await as(partner, (tx) => setAreaAssignment(tx, partner, id, { areaCode: area.code, preparerId: prep2.userId, reviewerId: null }));
    let g = await group(prep2, id);
    expect(line(g, "prep-proc")?.count).toBe(area.n);
    expect(line(g, "prep-check")).toBeUndefined();
    await as(partner, (tx) => setAreaAssignment(tx, partner, id, { areaCode: list.code, preparerId: prep2.userId, reviewerId: null }));
    g = await group(prep2, id);
    expect(line(g, "prep-check")).toMatchObject({ count: list.n, href: `/engagements/${id}/audit/${list.code}` });
    expect(line(await group(prep, id), "prep-check")?.count).toBe(sum(open, true) - list.n);
  }, 120_000);
});

describe("work waiting for review", () => {
  it("is split the same way for the reviewer and the partner", async () => {
    const id = await make(true);
    const open = await rows(id, "status = 'open'");
    const area = open.find((r) => !CHECKLIST_BY_CODE.has(r.code))!.code;
    const [one, two] = open.filter((r) => CHECKLIST_BY_CODE.has(r.code)).map((r) => r.code);
    await finish(id, [area, one]);
    const awaiting = await rows(id, audit.PROCEDURE_AWAITING_REVIEW);
    for (const who of [rev, partner]) {
      const g = (await group(who, id))!;
      expect(line(g, "rev-proc")).toMatchObject({ count: sum(awaiting, false), kind: "review", href: `/engagements/${id}/audit/${area}` });
      expect(line(g, "rev-check")).toMatchObject({ count: sum(awaiting, true), kind: "review", href: `/engagements/${id}/audit/${one}` });
      expect(line(g, "rev-check")!.label).toContain("checklist step");
      expect(slugs(g).indexOf("rev-check")).toBe(slugs(g).indexOf("rev-proc") + 1);
    }
    await finish(id, [two]);
    expect(line(await group(rev, id), "rev-check")?.href).toBe(planningHref(`/engagements/${id}`, "checklists"));
  }, 120_000);
});
