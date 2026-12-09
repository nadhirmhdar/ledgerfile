import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import * as review from "../src/server/review";
import { assignTeam } from "../src/server/engagement-team";
import { getEqReview, setEqReview, signEqReview, withdrawEqReview } from "../src/server/eq-review";
import { getMyWork } from "../src/server/my-work";
import { ASSERTIONS, CHECKLISTS, countsTowardWork, RISK_LEVELS } from "../src/domain/audit";
import { EQ_ON_TEAM } from "../src/domain/eq-review";
import { EqReviewSection } from "../src/ui/eq-review-section";
import type { WorkGroup } from "../src/domain/my-work";

/**
 * Slice 22 (owner decision 2026-12-09, "Yes, skip them", option A): the lock check counts the procedures and test schedules of areas in scope, plus
 * checklist steps, as My work does. The rows of a dropped area stay in the file. Invented data only.
 */

const F = "cccccccc-2222-4000-8000-000000000001";
const user = (n: number, role: repo.Session["role"]): repo.Session => ({ firmId: F, userId: `cccccccc-2222-4000-8000-0000000000${n}`, role });
const partner = user(61, "partner");
const prep = user(62, "preparer");
const rev = user(63, "reviewer");
const eqr = user(64, "reviewer");

const tb = (bank: number, stock: number) => [
  { code: "1000", name: "Bank - current account", closingMinor: bank, priorMinor: bank },
  { code: "1200", name: "Inventory", closingMinor: stock, priorMinor: stock },
  { code: "4000", name: "Sales", closingMinor: -20000000, priorMinor: -20000000 },
];
const WITH = tb(15000000, 5000000);
const WITHOUT = tb(20000000, 0);

let db: Db;
type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(fn: (tx: T) => Promise<R>) => withFirm(db, F, fn);
const importTb = (id: string, rows: typeof WITH) =>
  as(async (tx) => {
    await repo.importTrialBalance(tx, partner, id, "tb.xlsx", rows);
    await repo.approveAllMappings(tx, partner, id);
  });
const blockers = async (id: string) => (await as((tx) => review.getOverview(tx, id)))!.readiness.blockers;
const procLines = async (id: string) => (await blockers(id)).filter((b) => /procedure|test schedule/.test(b));
const lockOpen = async (id: string) => Number(/Audit: (\d+) procedure\(s\) and checklist step\(s\) are not yet completed/.exec((await blockers(id)).join("\n"))?.[1] ?? 0);
const workOpen = async (id: string) => {
  const g: WorkGroup | undefined = (await as((tx) => getMyWork(tx, prep, "2026-01-15"))).find((x) => x.engagementId === id);
  const n = (slug: string) => g?.lines.find((l) => l.key.endsWith(`:${slug}`))?.count ?? 0;
  return n("prep-proc") + n("prep-check");
};
const rowsOf = async (id: string) => ({
  procedures: (await db.query("select * from audit_procedures where engagement_id = $1 order by id", [id])).rows,
  schedules: (await db.query("select * from test_schedules where engagement_id = $1 order by id", [id])).rows,
});

async function audited(): Promise<string> {
  const id = await as(async (tx) => {
    const e = await repo.createEngagement(tx, partner, await repo.createClient(tx, partner, `Lock Scope ${Math.random().toString(36).slice(2, 7)} LLC`), "2025-01-01", "2025-12-31");
    await repo.importTrialBalance(tx, partner, e, "tb.xlsx", WITH);
    await repo.approveAllMappings(tx, partner, e);
    await audit.setAuditEnabled(tx, partner, e, true);
    const levels = Object.fromEntries(ASSERTIONS.map((a) => [a.code, RISK_LEVELS[0].code]));
    for (const a of (await audit.getAuditOverview(tx, e))!.areas) await audit.setAreaRisks(tx, partner, e, a.code, levels);
    return e;
  });
  await as((tx) => assignTeam(tx, partner, id, { preparerId: prep.userId, reviewerId: rev.userId, partnerId: partner.userId, reportDueOn: null }));
  return id;
}

let id = "";
let dropped = "";
let kept = "";

beforeAll(async () => {
  db = await openDatabase();
  await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit')", [F]);
  for (const u of [partner, prep, rev, eqr]) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [u.userId, F, `${u.userId}@x.test`, `Sam ${u.role}`, u.role]);
  id = await audited();
  const codesOf = async () => (await as((tx) => audit.getAuditOverview(tx, id)))!.areas.map((a) => a.code);
  const before = await codesOf();
  await importTb(id, WITHOUT);
  const after = await codesOf();
  const gone = before.filter((c) => !after.includes(c));
  expect(gone).toHaveLength(1);
  dropped = gone[0];
  kept = after[0];
  await importTb(id, WITH);
  // One schedule with no conclusion in the area that will drop, one in an area that stays.
  for (const [code, n] of [[dropped, 1], [kept, 2]] as const) {
    await db.query("insert into test_schedules (firm_id, engagement_id, area_code, seq, reference, title, created_by) values ($1, $2, $3, $4, $5, 'Invented count sheet', $6)", [F, id, code, n, `X-${n}`, prep.userId]);
  }
}, 240_000);
afterAll(async () => {
  await db.close();
});

describe("the helper", () => {
  it("counts an area in scope and every checklist, and nothing else", () => {
    const scope = new Set(["C5"]);
    expect(countsTowardWork("C5", scope)).toBe(true);
    expect(countsTowardWork("C6", scope)).toBe(false);
    expect(countsTowardWork(CHECKLISTS[0].code, new Set())).toBe(true);
  });
});

describe("the lock check and an area that drops out of scope", () => {
  it("stops listing the dropped area's open procedures and schedules, still lists the area that stays, and counts them again when the area returns", async () => {
    const full = await lockOpen(id);
    const fullLines = await procLines(id);
    expect(fullLines.join(" ")).toContain("2 test schedule(s) have no conclusion");
    const rowsBefore = await rowsOf(id);

    await importTb(id, WITHOUT);
    const now = await lockOpen(id);
    expect(now).toBeGreaterThan(0); // the kept area's and the checklists' steps still block
    expect(now).toBeLessThan(full);
    expect((await procLines(id)).join(" ")).toContain("1 test schedule(s) have no conclusion");
    expect(await rowsOf(id)).toEqual(rowsBefore);

    await importTb(id, WITH);
    expect(await lockOpen(id)).toBe(full);
    expect(await procLines(id)).toEqual(fullLines);
  }, 120_000);

  it("parity with My work in three states: the lock's open count equals My work's procedures plus checklist steps", async () => {
    for (const state of [WITH, WITHOUT, WITH]) {
      await importTb(id, state);
      expect(await lockOpen(id), state === WITH ? "in scope" : "dropped").toBe(await workOpen(id));
    }
  }, 120_000);

  it("work awaiting review is counted while the area is in scope and not after it drops; an open checklist step blocks whatever the trial balance holds", async () => {
    await db.query("update audit_procedures set status = 'done', performed_by = $2, performed_at = now() where engagement_id = $1 and area_code = $3 and evidence !~* '^Partner sign-off'", [id, prep.userId, dropped]);
    const reviewLine = async () => Number(/Audit: (\d+) completed procedure\(s\)/.exec((await blockers(id)).join("\n"))?.[1] ?? 0);
    const inScope = await reviewLine();
    expect(inScope).toBeGreaterThan(0);
    await importTb(id, WITHOUT);
    expect(await reviewLine()).toBeLessThan(inScope);
    // Finish every checklist step but one; that one still blocks while the area is dropped.
    const steps = (await db.query<{ id: string }>("select id from audit_procedures where engagement_id = $1 and area_code = any($2::text[]) order by id", [id, CHECKLISTS.map((c) => c.code)])).rows;
    expect(steps.length).toBeGreaterThan(1);
    await db.query("update audit_procedures set status = 'done', performed_by = $2 where id = any($1::uuid[])", [steps.slice(1).map((s) => s.id), prep.userId]);
    await db.query("update audit_procedures set status = 'open' where id = $1", [steps[0].id]);
    expect(await lockOpen(id)).toBeGreaterThan(0);
    await importTb(id, WITH);
  }, 120_000);

  it("with every in-scope step finished, only the dropped area's open work remains, and the lock stops listing it; back in scope it blocks again", async () => {
    await db.query("update audit_procedures set status = 'done', performed_by = $2, performed_at = now(), reviewed_by = $3, reviewed_at = now() where engagement_id = $1 and area_code <> $4", [id, prep.userId, rev.userId, dropped]);
    await db.query("update audit_procedures set status = 'open', reviewed_by = null, reviewed_at = null where engagement_id = $1 and area_code = $2", [id, dropped]);
    await db.query("update test_schedules set conclusion = 'Invented conclusion.', prepared_by = $2, prepared_at = now(), reviewed_by = $3, reviewed_at = now() where engagement_id = $1 and area_code <> $4", [id, prep.userId, rev.userId, dropped]);
    await db.query("update test_schedules set conclusion = null, reviewed_by = null where engagement_id = $1 and area_code = $2", [id, dropped]);
    expect(await lockOpen(id)).toBeGreaterThan(0);
    await importTb(id, WITHOUT);
    expect(await lockOpen(id)).toBe(0);
    expect(await procLines(id)).toEqual([]);
    // The guard the EQ reviewer meets reads the same blockers.
    expect(await as((tx) => review.otherLockBlockers(tx, id))).not.toMatch(/procedure|test schedule/);
    await importTb(id, WITH);
    expect(await lockOpen(id)).toBeGreaterThan(0);
    expect((await procLines(id)).join(" ")).toContain("test schedule(s) have no conclusion");
  }, 120_000);
});

describe("ride-along: the removal text for a real engagement, and the EQ sign form for a reviewer who joined the team", () => {
  it("a real engagement's removal text no longer mentions the sample; the sample's is unchanged", () => {
    const page = readFileSync("src/app/(app)/engagements/[id]/team/page.tsx", "utf8");
    expect(page).toContain('"For an engagement added by mistake. "');
    expect(page).not.toContain("or the sample");
    expect(page).toContain("This is the sample. Any practice sign-offs, approvals and reviews on it are deleted with it. ");
  });

  const section = (r: Awaited<ReturnType<typeof getEqReview>>) => renderToStaticMarkup(<EqReviewSection engagementId="e" review={r} userId={eqr.userId} role="reviewer" canSet={false} open people={[]} teamIds={[]} />);
  const join = (e: string) => as((tx) => assignTeam(tx, partner, e, { preparerId: prep.userId, reviewerId: eqr.userId, partnerId: partner.userId, reportDueOn: null }));

  it("a named reviewer who joins the team is not offered the sign form, the server refuses with EQ_ON_TEAM, and a qualified one off the team is offered it", async () => {
    const e = await audited();
    await as((tx) => setEqReview(tx, partner, e, { required: true, reviewerId: eqr.userId }));
    expect(section(await as((tx) => getEqReview(tx, e)))).toContain("Sign the quality review");
    await join(e);
    const joined = await as((tx) => getEqReview(tx, e));
    expect(joined.reviewerOnTeam).toBe(true);
    const html = section(joined);
    expect(html).not.toContain("Sign the quality review");
    expect(html).toContain("is now on the engagement team");
    await expect(as((tx) => signEqReview(tx, eqr, e, "", async () => null))).rejects.toThrow(EQ_ON_TEAM);
  }, 120_000);

  it("a signed review keeps its withdraw button when the reviewer joins the team, because the server still lets them withdraw", async () => {
    const e = await audited();
    await as((tx) => setEqReview(tx, partner, e, { required: true, reviewerId: eqr.userId }));
    await as((tx) => signEqReview(tx, eqr, e, "", async () => null));
    await join(e);
    const joined = await as((tx) => getEqReview(tx, e));
    expect(section(joined)).toContain("Withdraw my sign-off");
    await as((tx) => withdrawEqReview(tx, eqr, e));
  }, 120_000);
});
