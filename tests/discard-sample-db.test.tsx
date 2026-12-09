import { readFileSync } from "node:fs";
import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import { removeClient } from "../src/server/clients";
import { addSampleEngagement } from "../src/server/sample-engagement";
import { SAMPLE_CLIENT_NAME } from "../src/server/sample-correction";
import TeamPage from "../src/app/(app)/engagements/[id]/team/page";

/** Slice 20: a flagged sample engagement can be removed after practice, with its practice sign-offs. Real engagements keep every refusal. Invented data only. */

let db: Db;
let session: repo.Session & { name?: string };
vi.mock("../src/server/session", () => ({ getSession: async () => session, getOptionalSession: async () => session }));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => undefined, refresh: () => undefined }), usePathname: () => "/" }));

const A = "aaaaaaaa-2020-4000-8000-000000000001";
const B = "bbbbbbbb-2020-4000-8000-000000000001";
const user = (firm: string, n: number, role: repo.Session["role"]): repo.Session => ({ firmId: firm, userId: `${firm.slice(0, 8)}-2020-4000-8000-00000000009${n}`, role });
const partner = user(A, 1, "partner");
const reviewer = user(A, 3, "reviewer");
const preparer = user(A, 4, "preparer");
const outsider = user(B, 1, "partner");
const U = partner.userId;
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 15000000, priorMinor: 5000000 },
  { code: "3000", name: "Share capital", closingMinor: -5000000, priorMinor: -5000000 },
  { code: "4000", name: "Sales", closingMinor: -10000000, priorMinor: 0 },
];
const SAMPLE_ONLY = "Only the sample can be removed this way.";
const CANNOT = "This engagement cannot be removed: ";
const OPEN_ONLY = "Only an open engagement can be removed. Locked and archived files follow the retention rules.";

type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(s: { firmId: string }, fn: (tx: T) => Promise<R>) => withFirm(db, s.firmId, fn);
const discard = (s: repo.Session, e: string, name: string) => as(s, (tx) => repo.discardEngagement(tx, s, e, name));
const blocker = (e: string) => as(partner, (tx) => repo.discardBlocker(tx, e));
const direct = (s: repo.Session, e: string, name: string | null) => as(s, (tx) => tx.query<{ out: { blocker?: string | null; counts?: Record<string, number> } }>("select discard_sample_engagement($1, $2) as out", [e, name]));

const CHILD: Record<string, string> = {
  journal_lines: "select count(*)::int as n from journal_lines where journal_entry_id in (select id from journal_entries where engagement_id = $1)",
  mappings: "select count(*)::int as n from mappings where account_id in (select id from accounts where engagement_id = $1)",
  test_schedule_lines: "select count(*)::int as n from test_schedule_lines where schedule_id in (select id from test_schedules where engagement_id = $1)",
};
async function rowCounts(engagementId: string): Promise<Record<string, number>> {
  const { rows } = await db.query<{ t: string }>("select table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'engagement_id' and table_name not like 'retention\\_%' order by 1");
  const out: Record<string, number> = {};
  for (const t of [...rows.map((r) => r.t), ...Object.keys(CHILD), "engagements"]) {
    const sql = CHILD[t] ?? `select count(*)::int as n from ${t} where ${t === "engagements" ? "id" : "engagement_id"} = $1`;
    out[t] = (await db.query<{ n: number }>(sql, [engagementId])).rows[0].n;
  }
  return out;
}
const total = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);

let n = 0;
/** A client with an open 2025 engagement: trial balance, mappings, materiality-free, a risk row and an open procedure. Flagged as the sample or not. */
async function file(sample: boolean, name = `Invented Practice ${++n} LLC`) {
  return as(partner, async (tx) => {
    const client = await repo.createClient(tx, partner, name);
    if (sample) await repo.markSampleClient(tx, client);
    const id = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
    await repo.importTrialBalance(tx, partner, id, "tb.xlsx", TB);
    await repo.approveAllMappings(tx, partner, id);
    await tx.query("insert into audit_procedures (firm_id, engagement_id, area_code, template_id, tier, assertions, body, evidence, reference) values ($1, $2, 'C5', 'invented-1', 'core', 'E', 'Invented step.', 'Invented evidence', 'C5.1')", [A, id]);
    return { client, id, name };
  });
}

/** Practice on a file: every kind of sign-off, approval and performed work the real-engagement refusal looks for. */
async function practise(id: string) {
  const q = (sql: string) => db.query(sql, [id]);
  await q(`insert into sign_offs (firm_id, engagement_id, target, level, user_id) values ('${A}', $1, 'CASH', 'preparer', '${U}')`);
  await q(`insert into risk_approvals (firm_id, engagement_id, snapshot, approved_by) values ('${A}', $1, 'invented', '${U}')`);
  await q(`insert into independence_confirmations (firm_id, engagement_id, user_id, stage, outcome) values ('${A}', $1, '${U}', 'planning', 'confirmed')`);
  await q(`insert into independence_conclusions (firm_id, engagement_id, stage, conclusion, note, recorded_by) values ('${A}', $1, 'planning', 'met', 'Invented.', '${U}')`);
  await q(`insert into audit_opinions (firm_id, engagement_id, opinion, report_date, decided_by) values ('${A}', $1, 'unmodified', '2025-12-31', '${U}')`);
  await q(`insert into signed_prior_figures (firm_id, engagement_id, line_key, amount, entered_by) values ('${A}', $1, 'CASH', 1, '${U}')`);
  await q(`update audit_procedures set status = 'done', performed_by = '${U}', performed_at = now(), reviewed_by = '${U}', reviewed_at = now() where engagement_id = $1`);
  await q(`update engagements set acceptance_approved_by = '${U}', acceptance_approved_at = now(), planning_approved_by = '${U}', planning_approved_at = now(), eq_signed_by = '${U}', eq_signed_at = now() where id = $1`);
}

beforeAll(async () => {
  db = await openDatabase();
  await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit'), ($2, 'Other Sample Audit')", [A, B]);
  for (const s of [partner, reviewer, preparer, outsider]) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [s.userId, s.firmId, `${s.userId}@x.test`, `Sam ${s.role}`, s.role]);
}, 120_000);
afterAll(async () => {
  await db.close();
});

describe("a practised-on sample", () => {
  it("is removed with its practice sign-offs, newest year first, then the client; the audit entry counts them", async () => {
    const added = await as(partner, (tx) => addSampleEngagement(tx, partner));
    const e2025 = added.engagementId!;
    const { client, e2024, name } = (await db.query<{ client: string; e2024: string; name: string }>(
      "select e.client_id as client, e.prior_engagement_id as e2024, c.name from engagements e join clients c on c.id = e.client_id where e.id = $1",
      [e2025],
    )).rows[0];
    expect(name).toBe(SAMPLE_CLIENT_NAME);
    await practise(e2025);
    const before = await rowCounts(e2025);
    for (const t of ["sign_offs", "risk_approvals", "independence_confirmations", "independence_conclusions", "audit_opinions", "signed_prior_figures"]) expect(before[t], t).toBe(1);
    expect(await blocker(e2025)).toBeNull();

    const out = await discard(partner, e2025, name);
    expect(total(await rowCounts(e2025))).toBe(0);
    for (const [t, c] of Object.entries(before)) expect(out.counts[t] ?? 0, t).toBe(c);
    const log = (await db.query<{ detail: Record<string, unknown> }>("select detail from audit_log where action = 'discard' and entity = 'engagement' and entity_id = $1", [e2025])).rows;
    expect(log).toHaveLength(1);
    expect(log[0].detail).toEqual({ clientName: name, periodStart: "2025-01-01", periodEnd: "2025-12-31", counts: out.counts, sample: true, acceptanceApproved: true, planningApproved: true, eqSigned: true });
    expect(log[0].detail.counts).toMatchObject({ sign_offs: 1, risk_approvals: 1, independence_confirmations: 1, independence_conclusions: 1, audit_opinions: 1, signed_prior_figures: 1 });

    await discard(partner, e2024, name);
    expect((await db.query("select 1 from engagements where client_id = $1", [client])).rows).toHaveLength(0);
    await as(partner, (tx) => removeClient(tx, partner, client, name));
    expect((await db.query("select 1 from clients where id = $1", [client])).rows).toHaveLength(0);
  }, 240_000);

  it("a renamed sample is still removable, and a real client typed with the sample's name is not routed to the sample function", async () => {
    const renamed = await file(true);
    await db.query("update clients set name = 'Renamed Invented LLC' where id = $1", [renamed.client]);
    await practise(renamed.id);
    expect(await blocker(renamed.id)).toBeNull();
    await discard(partner, renamed.id, "Renamed Invented LLC");
    expect(total(await rowCounts(renamed.id))).toBe(0);

    const real = await file(false, SAMPLE_CLIENT_NAME);
    await practise(real.id);
    const words = `${CANNOT}a lead sheet has been signed off.`;
    expect(await blocker(real.id)).toBe(words);
    await expect(discard(partner, real.id, real.name)).rejects.toThrow(words);
    expect((await rowCounts(real.id)).engagements).toBe(1);
  }, 240_000);
});

describe("real engagements", () => {
  it("keep every refusal, with the same message, whatever practice work is on them", async () => {
    const real = await file(false);
    await practise(real.id);
    const before = await rowCounts(real.id);
    const words = `${CANNOT}a lead sheet has been signed off.`;
    expect(await blocker(real.id)).toBe(words);
    await expect(discard(partner, real.id, real.name)).rejects.toThrow(words);
    expect(await rowCounts(real.id)).toEqual(before);
  }, 120_000);

  it("cannot reach the sample function: it refuses, in a dry run too, and nothing changes", async () => {
    const real = await file(false);
    await practise(real.id);
    const before = await rowCounts(real.id);
    expect((await direct(partner, real.id, null)).rows[0].out).toEqual({ blocker: SAMPLE_ONLY });
    await expect(direct(partner, real.id, real.name)).rejects.toThrow(SAMPLE_ONLY);
    expect(await rowCounts(real.id)).toEqual(before);
  }, 120_000);
});

/** One sample engagement for every case: each blocker is put on it, checked, and taken off again. */
describe("refusals on the sample", () => {
  let e: { id: string; name: string };
  beforeAll(async () => {
    e = await file(true);
  }, 120_000);

  const cases: [string, string, string, string][] = [
    ["locked", `update engagements set status = 'locked', locked_by = '${U}', locked_at = now() where id = $1`, "update engagements set status = 'open', locked_by = null, locked_at = null where id = $1", OPEN_ONLY],
    [
      "a working paper",
      `insert into working_papers (firm_id, engagement_id, target_kind, file_name, size_bytes, sha256, storage_key, uploaded_by) values ('${A}', $1, 'engagement', 'invented.txt', 1, repeat('a', 64), '${A}/invented-wp', '${U}')`,
      "delete from working_papers where engagement_id = $1",
      `${CANNOT}it holds a working paper. Remove the files first.`,
    ],
    [
      "a pending upload",
      `insert into pending_uploads (key, firm_id, engagement_id, user_id, target_kind, file_name, size_bytes, expires_at) values ('${A}/dddddddd-2020-4000-8000-000000000001', '${A}', $1, '${U}', 'engagement', 'a.txt', 1, now() + interval '1 day')`,
      "delete from pending_uploads where engagement_id = $1",
      `${CANNOT}it holds an upload that has not finished. Remove the files first.`,
    ],
  ];

  async function refused(words: string, typed = e.name, who = partner) {
    const before = await rowCounts(e.id);
    await expect(discard(who, e.id, typed)).rejects.toThrow(words);
    expect(await rowCounts(e.id)).toEqual(before);
  }

  it.each(cases)("%s: refused with the same words the page shows, nothing changed", async (_name, set, undo, words) => {
    await db.query(set, [e.id]);
    expect(await blocker(e.id)).toBe(words);
    expect((await direct(partner, e.id, null)).rows[0].out.blocker).toBe(words);
    await refused(words);
    await db.query(undo, [e.id]);
    expect(await blocker(e.id)).toBeNull();
  }, 120_000);

  it("a wrong name is refused, exactly, and nothing changes", async () => {
    for (const typed of ["Someone Else LLC", e.name.toLowerCase(), ""]) await refused("The name typed does not match the client's name.", typed);
  }, 120_000);

  it("a preparer and a reviewer are refused", async () => {
    for (const s of [preparer, reviewer]) await refused(repo.DISCARD_REFUSAL, e.name, s);
  }, 120_000);

  it("another firm's engagement is not found, and neither firm changes", async () => {
    const before = await rowCounts(e.id);
    await expect(discard(outsider, e.id, e.name)).rejects.toThrow("Engagement not found.");
    await expect(as(outsider, (tx) => tx.query("select discard_sample_engagement($1, $2)", [e.id, e.name]))).rejects.toThrow("Engagement not found.");
    expect(await rowCounts(e.id)).toEqual(before);
  }, 120_000);
});

describe("the sample's year order and archive", () => {
  it("refuses 2024 while 2025 exists, and an archived sample, with the page's words", async () => {
    const first = await file(true);
    const client = first.client;
    const second = await as(partner, (tx) => repo.createEngagement(tx, partner, client, "2026-01-01", "2026-12-31"));
    const refusal = "Remove the engagement for 2026-01-01 to 2026-12-31 first: it was rolled forward from this one.";
    expect(await blocker(first.id)).toBe(refusal);
    const before = await rowCounts(first.id);
    await expect(discard(partner, first.id, first.name)).rejects.toThrow(refusal);
    expect(await rowCounts(first.id)).toEqual(before);
    await db.query(`update engagements set status = 'locked', locked_by = '${U}', locked_at = now() where id = $1`, [second]);
    await db.query(`update engagements set archived_at = now(), archived_by = '${U}' where id = $1`, [second]);
    expect(await blocker(second)).toBe(OPEN_ONLY);
    await expect(discard(partner, second, first.name)).rejects.toThrow(OPEN_ONLY);
    expect((await rowCounts(second)).engagements).toBe(1);
  }, 120_000);
});

describe("the catalogue", () => {
  const REMOVED_BY_BOTH = [
    "accounts", "mappings", "tb_imports", "ledger_lines", "ledger_entries", "ledger_imports", "journal_lines", "journal_entries", "journal_tests",
    "test_schedule_lines", "test_schedules", "client_requests", "confirmations", "audit_procedures", "analytical_explanations", "materiality",
    "misstatements", "note_texts", "planning_answers", "review_point_replies", "review_points", "risk_assessments", "engagement_area_assignments",
  ];
  /** Must be empty for a real engagement; the sample function removes them with the engagement. */
  const REMOVED_WITH_SIGNOFFS = ["sign_offs", "risk_approvals", "independence_confirmations", "independence_conclusions", "audit_opinions", "signed_prior_figures"];
  const MUST_BE_EMPTY_FOR_BOTH = ["working_papers", "client_request_files", "confirmation_files", "pending_uploads"];
  const def = async (fn: string) => (await db.query<{ def: string }>(`select pg_get_functiondef('${fn}(uuid, text)'::regprocedure) as def`)).rows[0].def;

  it("puts every table that holds engagement data in a class for both functions", async () => {
    const holding = (await db.query<{ t: string }>(
      `with recursive r(rel) as (
         select conrelid from pg_constraint where contype = 'f' and confrelid = 'engagements'::regclass and conrelid <> 'engagements'::regclass
         union
         select c.conrelid from pg_constraint c join r on c.confrelid = r.rel where c.contype = 'f' and c.conrelid <> c.confrelid
       ) select rel::regclass::text as t from r
       union select table_name from information_schema.columns where table_schema = 'public' and column_name = 'engagement_id'`,
    )).rows.map((r) => r.t).filter((t) => !t.startsWith("retention_"));
    expect([...REMOVED_BY_BOTH, ...REMOVED_WITH_SIGNOFFS, ...MUST_BE_EMPTY_FOR_BOTH].sort()).toEqual([...new Set(holding)].sort());

    const real = await def("discard_engagement");
    const sample = await def("discard_sample_engagement");
    for (const t of REMOVED_BY_BOTH) for (const text of [real, sample]) expect(text, t).toMatch(new RegExp(`delete from ${t}\\b`));
    for (const t of REMOVED_WITH_SIGNOFFS) {
      expect(sample, t).toMatch(new RegExp(`delete from ${t}\\b`));
      expect(real, t).not.toMatch(new RegExp(`delete from ${t}\\b`));
    }
    for (const t of MUST_BE_EMPTY_FOR_BOTH) for (const text of [real, sample]) {
      expect(text, t).not.toMatch(new RegExp(`delete from ${t}\\b`));
      expect(text, t).toMatch(new RegExp(`from ${t} where engagement_id`));
    }
  });

  it("both functions are security definer with a fixed search path, for app_user and not everyone, and the migration grants nothing else", async () => {
    const rows = (await db.query<{ proname: string; secdef: boolean; config: string[]; app: boolean; auth: boolean; anyone: boolean }>(
      `select proname, prosecdef as secdef, proconfig as config, has_function_privilege('app_user', p.oid, 'execute') as app, has_function_privilege('app_auth', p.oid, 'execute') as auth,
              exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as anyone
       from pg_proc p where proname in ('discard_engagement', 'discard_sample_engagement') order by proname`,
    )).rows;
    expect(rows.map((r) => r.proname)).toEqual(["discard_engagement", "discard_sample_engagement"]);
    for (const r of rows) {
      expect([r.secdef, r.app, r.auth, r.anyone], r.proname).toEqual([true, true, false, false]);
      expect(r.config).toContain("search_path=public");
    }
    const sql = readFileSync("db/migrations/0048_discard_sample_engagement.sql", "utf8");
    expect(sql.split(/\r?\n/).filter((l) => /^\s*(grant|revoke|alter|create)\b/i.test(l)).map((l) => l.trim().split("(")[0])).toEqual([
      "create function discard_sample_engagement", "revoke all on function discard_sample_engagement", "grant execute on function discard_sample_engagement",
    ]);
  });
});

const html = async (node: Promise<React.ReactNode>) => (await new Response((await prerender(await node)).prelude).text()).replace(/<!-- -->/g, "");
const teamPage = (id: string) => html(TeamPage({ params: Promise.resolve({ id }) }));

describe("on the page", () => {
  it("the sample's section says its practice records go with it, a real engagement's does not, and the page blocker is the function's refusal", async () => {
    session = { ...partner, name: "Sam partner" };
    const sample = await file(true);
    const real = await file(false);
    await practise(sample.id);
    await practise(real.id);
    const onSample = await teamPage(sample.id);
    expect(onSample).toContain("This is the sample. Any practice sign-offs, approvals and reviews on it are deleted with it.");
    expect(onSample).toContain("Remove for good");
    const onReal = await teamPage(real.id);
    expect(onReal).not.toContain("This is the sample.");
    expect(onReal).toContain("a lead sheet has been signed off");
    expect(onReal).not.toContain("Remove for good");
    // Three states of the sample: the page's blocker is what the function says.
    for (const [set, undo] of [
      [`update engagements set status = 'locked', locked_by = '${U}', locked_at = now() where id = $1`, "update engagements set status = 'open', locked_by = null, locked_at = null where id = $1"],
      [`insert into working_papers (firm_id, engagement_id, target_kind, file_name, size_bytes, sha256, storage_key, uploaded_by) values ('${A}', $1, 'engagement', 'i.txt', 1, repeat('c', 64), '${A}/i-wp', '${U}')`, "delete from working_papers where engagement_id = $1"],
    ]) {
      await db.query(set, [sample.id]);
      expect(await blocker(sample.id)).toBe((await direct(partner, sample.id, null)).rows[0].out.blocker);
      await db.query(undo, [sample.id]);
    }
    expect(await blocker(sample.id)).toBeNull();
    await db.query("delete from audit_procedures where engagement_id = $1", [real.id]);
  }, 120_000);
});
