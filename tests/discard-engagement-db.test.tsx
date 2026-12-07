import { readFileSync } from "node:fs";
import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import * as review from "../src/server/review";
import * as journals from "../src/server/journals";
import * as ledger from "../src/server/ledger";
import * as requests from "../src/server/client-requests";
import * as confirmations from "../src/server/confirmations";
import * as schedules from "../src/server/test-schedules";
import * as analytics from "../src/server/analytics";
import * as planning from "../src/server/planning-answers";
import { saveNoteText } from "../src/server/note-texts";
import { setAreaAssignment } from "../src/server/area-assignments";
import { getLogPage } from "../src/server/audit-log";
import { parseFilters } from "../src/domain/audit-log";
import { discardEngagementAction } from "../src/app/discard-actions";
import { addSampleEngagement } from "../src/server/sample-engagement";
import TeamPage from "../src/app/(app)/engagements/[id]/team/page";
import ClientPage from "../src/app/(app)/clients/[id]/page";

/** Item 1a: removing a mistaken or sample engagement. Invented data only. */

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

const A = "aaaaaaaa-4646-4000-8000-000000000001";
const B = "bbbbbbbb-4646-4000-8000-000000000001";
const user = (firm: string, n: number, role: repo.Session["role"]): repo.Session => ({ firmId: firm, userId: `${firm.slice(0, 8)}-4646-4000-8000-00000000009${n}`, role });
const partner = user(A, 1, "partner");
const admin = user(A, 2, "admin");
const reviewer = user(A, 3, "reviewer");
const preparer = user(A, 4, "preparer");
const outsider = user(B, 1, "partner");
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 15000000, priorMinor: 5000000 },
  { code: "3000", name: "Share capital", closingMinor: -5000000, priorMinor: -5000000 },
  { code: "4000", name: "Sales", closingMinor: -10000000, priorMinor: 0 },
];

type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(s: { firmId: string }, fn: (tx: T) => Promise<R>) => withFirm(db, s.firmId, fn);
const discard = (s: repo.Session, e: string, name: string) => as(s, (tx) => repo.discardEngagement(tx, s, e, name));
const blocker = (e: string) => as(partner, (tx) => repo.discardBlocker(tx, e));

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
/** A client with one engagement holding the ordinary start of a file: trial balance, approved mappings, materiality, risks, unperformed procedures, a review point. */
async function plain() {
  const name = `Invented Mistake ${++n} LLC`;
  return as(partner, async (tx) => {
    const client = await repo.createClient(tx, partner, name);
    const id = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
    await repo.importTrialBalance(tx, partner, id, "tb.xlsx", TB);
    await repo.approveAllMappings(tx, partner, id);
    await audit.setAuditEnabled(tx, partner, id, true);
    await audit.setMateriality(tx, partner, id, { benchmark: "revenue", percentageBp: 100, performancePct: 75, trivialPct: 5, rationale: "Invented rationale for removal tests." });
    await review.addReviewPoint(tx, partner, id, "GENERAL", "Explain the opening balance.");
    await tx.query("insert into risk_assessments (firm_id, engagement_id, area_code, assertion, level, updated_by) values ($1, $2, 'C5', 'E', 'low', $3) on conflict do nothing", [A, id, partner.userId]);
    await tx.query("insert into audit_procedures (firm_id, engagement_id, area_code, template_id, tier, assertions, body, evidence, reference) values ($1, $2, 'C5', 'invented-1', 'core', 'E', 'Invented step.', 'Invented evidence', 'C5.1')", [A, id]);
    return { client, id, name };
  });
}

/** plain(), plus a row in every other table the removal covers. Nothing is signed, tested or performed, and no file is stored. */
async function full() {
  const made = await plain();
  const e = made.id;
  await as(partner, async (tx) => {
    const accounts = await repo.listAccounts(tx, e);
    const bank = accounts.find((a) => a.code === "1000")!.id;
    const sales = accounts.find((a) => a.code === "4000")!.id;
    await journals.createJournal(tx, partner, e, { type: "adjusting", description: "Invented adjustment", lines: [{ accountId: bank, amountMinor: 1000 }, { accountId: sales, amountMinor: -1000 }] });
    await ledger.importLedger(tx, partner, e, "gl.csv", [
      { entryNo: "J1", date: "2025-03-01", postedBy: "Pia", description: "Sale", accountCode: "1000", accountName: "Bank", amountMinor: 5000 },
      { entryNo: "J1", date: "2025-03-01", postedBy: "Pia", description: "Sale", accountCode: "4000", accountName: "Sales", amountMinor: -5000 },
    ]);
    await ledger.selectForTesting(tx, partner, e, "J1");
    await audit.addMisstatement(tx, partner, e, { description: "An invented misstatement.", kind: "factual", amountMinor: 12345 });
    const point = await review.addReviewPoint(tx, partner, e, "GENERAL", "Explain the share capital.");
    await review.replyToReviewPoint(tx, preparer, point, "It agrees to the invented licence.");
    await requests.addRequest(tx, partner, e, { description: "Send the invented bank statements." });
    await confirmations.addConfirmation(tx, partner, e, { kind: "bank", partyName: "Invented Bank", bookMinor: 100 });
    const sheet = await schedules.createSchedule(tx, partner, e, { areaCode: "C5", groupCode: null, title: "Invented listing" });
    await schedules.saveLines(tx, partner, sheet, { rows: [{ id: null, description: "Line one", amountMinor: 100, workingPaperId: null }] });
    await analytics.saveExplanation(tx, partner, e, "REVENUE", "Revenue grew because of an invented new contract.");
    await setAreaAssignment(tx, partner, e, { areaCode: "C5", preparerId: preparer.userId, reviewerId: null });
    await saveNoteText(tx, partner, e, "general", ["Invented general information."]);
    await planning.rebutRevenuePresumption(tx, partner, e, "An invented reason for rebutting the presumption, in words.");
  });
  return made;
}

beforeAll(async () => {
  db = await openDatabase();
  await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit'), ($2, 'Other Sample Audit')", [A, B]);
  for (const s of [partner, admin, reviewer, preparer, outsider]) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [s.userId, s.firmId, `${s.userId}@x.test`, `Sam ${s.role}`, s.role]);
}, 120_000);
afterAll(async () => {
  await db.close();
});

const REMOVED = [
  "accounts", "mappings", "tb_imports", "ledger_lines", "ledger_entries", "ledger_imports", "journal_lines", "journal_entries", "journal_tests",
  "test_schedule_lines", "test_schedules", "client_requests", "confirmations", "audit_procedures", "analytical_explanations", "materiality",
  "misstatements", "note_texts", "planning_answers", "review_point_replies", "review_points", "risk_assessments", "engagement_area_assignments",
];
const MUST_BE_EMPTY = [
  "sign_offs", "risk_approvals", "independence_confirmations", "independence_conclusions", "audit_opinions", "signed_prior_figures",
  "working_papers", "client_request_files", "confirmation_files", "pending_uploads",
];

describe("removing", () => {
  it("removes every row, returns the counts, leaves the rest alone and keeps an audit entry", async () => {
    const keep = await plain();
    const gone = await full();
    const kept = await rowCounts(keep.id);
    const before = await rowCounts(gone.id);
    for (const t of REMOVED) expect(before[t], t).toBeGreaterThan(0);
    expect(await blocker(gone.id)).toBeNull();
    const out = await discard(partner, gone.id, gone.name);
    expect(total(await rowCounts(gone.id))).toBe(0);
    for (const [t, c] of Object.entries(before)) expect(out.counts[t] ?? 0, t).toBe(c);
    expect(await rowCounts(keep.id)).toEqual(kept);
    expect((await db.query("select 1 from clients where id = $1", [gone.client])).rows).toHaveLength(1);
    const log = (await db.query<{ user_id: string; detail: unknown }>("select user_id, detail from audit_log where action = 'discard' and entity = 'engagement' and entity_id = $1", [gone.id])).rows;
    expect(log).toHaveLength(1);
    expect(log[0].user_id).toBe(partner.userId);
    expect(log[0].detail).toEqual({ clientName: gone.name, periodStart: "2025-01-01", periodEnd: "2025-12-31", counts: out.counts });
    // The firm's audit log page lists it, in words, although the engagement it was about is gone.
    const listed = (await as(partner, (tx) => getLogPage(tx, partner, parseFilters({}).filters, null))).entries.find((x) => x.action === "discard")!;
    expect(listed.what).toBe("Removed an engagement");
    expect(listed.json).toContain(gone.name);
  }, 120_000);

  it("removes the sample newest year first, and keeps the client", async () => {
    const added = await as(admin, (tx) => addSampleEngagement(tx, admin));
    const e2025 = added.engagementId!;
    const { client, e2024, name } = (await db.query<{ client: string; e2024: string; name: string }>(
      "select e.client_id as client, e.prior_engagement_id as e2024, c.name from engagements e join clients c on c.id = e.client_id where e.id = $1",
      [e2025],
    )).rows[0];
    const refusal = "Remove the engagement for 2025-01-01 to 2025-12-31 first: it was rolled forward from this one.";
    expect(await blocker(e2024)).toBe(refusal);
    await expect(discard(admin, e2024, name)).rejects.toThrow(refusal);
    await discard(admin, e2025, name);
    await discard(admin, e2024, name);
    expect((await db.query("select 1 from engagements where client_id = $1", [client])).rows).toHaveLength(0);
    expect((await db.query("select 1 from clients where id = $1", [client])).rows).toHaveLength(1);
  }, 120_000);
});

const U = partner.userId;
const CANNOT = "This engagement cannot be removed: ";
const OPEN_ONLY = "Only an open engagement can be removed. Locked and archived files follow the retention rules.";
const PROC = "update audit_procedures set status = 'done',";
const RESET_PROC = "update audit_procedures set status = 'open', performed_by = null, performed_at = null, reviewed_by = null, reviewed_at = null where engagement_id = $1";

/** One engagement is used for every case: each blocker is put on it, checked, and taken off again. */
describe("refusals", () => {
  let e: { id: string; name: string };
  beforeAll(async () => {
    e = await plain();
    await db.query("insert into test_schedules (firm_id, engagement_id, area_code, seq, reference, title, created_by) values ($1, $2, 'C5', 1, 'C5-1', 'Invented listing', $3)", [A, e.id, U]);
    await db.query("insert into confirmations (firm_id, engagement_id, seq, reference, kind, area_code, party_name, created_by) values ($1, $2, 1, 'CF-1', 'bank', 'C1', 'Invented Bank', $3)", [A, e.id, U]);
    await db.query("insert into client_requests (firm_id, engagement_id, seq, reference, description, requested_by, requested_on) values ($1, $2, 1, 'R-1', 'Send the invented statements.', $3, '2025-12-31')", [A, e.id, U]);
  }, 120_000);

  /** [name, set-up (with $1 = engagement id), undo, the words] */
  const cases: [string, string, string, string][] = [
    ["locked", `update engagements set status = 'locked', locked_by = '${U}', locked_at = now() where id = $1`, "update engagements set status = 'open', locked_by = null, locked_at = null where id = $1", OPEN_ONLY],
    ["a lead sheet sign-off", `insert into sign_offs (firm_id, engagement_id, target, level, user_id) values ('${A}', $1, 'CASH', 'preparer', '${U}')`, "delete from sign_offs where engagement_id = $1", `${CANNOT}a lead sheet has been signed off.`],
    ["a risk approval", `insert into risk_approvals (firm_id, engagement_id, snapshot, approved_by) values ('${A}', $1, 'invented', '${U}')`, "delete from risk_approvals where engagement_id = $1", `${CANNOT}the risk assessment has been approved.`],
    ["an independence confirmation", `insert into independence_confirmations (firm_id, engagement_id, user_id, stage, outcome) values ('${A}', $1, '${U}', 'planning', 'confirmed')`, "delete from independence_confirmations where engagement_id = $1", `${CANNOT}an independence confirmation has been recorded.`],
    ["an independence conclusion", `insert into independence_conclusions (firm_id, engagement_id, stage, conclusion, note, recorded_by) values ('${A}', $1, 'planning', 'met', 'Invented.', '${U}')`, "delete from independence_conclusions where engagement_id = $1", `${CANNOT}an independence conclusion has been recorded.`],
    ["signed prior-year figures", `insert into signed_prior_figures (firm_id, engagement_id, line_key, amount, entered_by) values ('${A}', $1, 'CASH', 1, '${U}')`, "delete from signed_prior_figures where engagement_id = $1", `${CANNOT}signed prior-year figures have been recorded.`],
    ["a performed procedure", `${PROC} performed_by = '${U}', performed_at = now() where engagement_id = $1`, RESET_PROC, `${CANNOT}a procedure or checklist step has been performed or reviewed.`],
    ["a reviewed procedure", `${PROC} reviewed_by = '${U}', reviewed_at = now() where engagement_id = $1`, RESET_PROC, `${CANNOT}a procedure or checklist step has been performed or reviewed.`],
    ["a prepared schedule", `update test_schedules set prepared_by = '${U}', prepared_at = now() where engagement_id = $1`, "update test_schedules set prepared_by = null, prepared_at = null where engagement_id = $1", `${CANNOT}a test schedule has been prepared or reviewed.`],
    ["a prepared confirmation", `update confirmations set sent_on = '2025-12-31', reply = 'no_reply', prepared_by = '${U}', prepared_at = now() where engagement_id = $1`, "update confirmations set sent_on = null, reply = null, prepared_by = null, prepared_at = null where engagement_id = $1", `${CANNOT}a confirmation has been prepared or reviewed.`],
    ["a tested journal entry", `insert into journal_tests (firm_id, engagement_id, entry_no, flags, selected_by, tested_by, tested_at) values ('${A}', $1, 'J9', 'invented', '${U}', '${U}', now())`, "delete from journal_tests where engagement_id = $1", `${CANNOT}a journal entry has been tested.`],
    ["acceptance approved", `update engagements set acceptance_approved_by = '${U}', acceptance_approved_at = now() where id = $1`, "update engagements set acceptance_approved_by = null, acceptance_approved_at = null where id = $1", `${CANNOT}the partner has approved client acceptance.`],
    ["planning approved", `update engagements set planning_approved_by = '${U}', planning_approved_at = now() where id = $1`, "update engagements set planning_approved_by = null, planning_approved_at = null where id = $1", `${CANNOT}the partner has approved the planning.`],
    ["the quality review signed", `update engagements set eq_signed_by = '${U}', eq_signed_at = now() where id = $1`, "update engagements set eq_signed_by = null, eq_signed_at = null where id = $1", `${CANNOT}the quality review has been signed.`],
    ["a working paper", `insert into working_papers (firm_id, engagement_id, target_kind, file_name, size_bytes, sha256, storage_key, uploaded_by) values ('${A}', $1, 'engagement', 'invented.txt', 1, repeat('a', 64), '${A}/invented-wp', '${U}')`, "delete from working_papers where engagement_id = $1", `${CANNOT}it holds a working paper.`],
    ["a pending upload", `insert into pending_uploads (key, firm_id, engagement_id, user_id, target_kind, file_name, size_bytes, expires_at) values ('${A}/dddddddd-4646-4000-8000-000000000001', '${A}', $1, '${U}', 'engagement', 'a.txt', 1, now() + interval '1 day')`, "delete from pending_uploads where engagement_id = $1", `${CANNOT}it holds an upload that has not finished.`],
  ];

  async function refused(words: string, typed = e.name) {
    const before = await rowCounts(e.id);
    await expect(discard(partner, e.id, typed)).rejects.toThrow(words);
    expect(await rowCounts(e.id)).toEqual(before);
  }

  it.each(cases)("%s: refused with the same words the page shows, nothing changed", async (_name, set, undo, words) => {
    await db.query(set, [e.id]);
    expect(await blocker(e.id)).toBe(words);
    await refused(words);
    await db.query(undo, [e.id]);
    expect(await blocker(e.id)).toBeNull();
  }, 120_000);

  it("refuses an audit opinion", async () => {
    const o = await plain();
    await db.query(
      "insert into audit_opinions (firm_id, engagement_id, opinion, report_date, decided_by) values ($1, $2, 'unmodified', '2025-12-31', $3)",
      [A, o.id, U],
    );
    const words = `${CANNOT}an audit opinion has been recorded.`;
    expect(await blocker(o.id)).toBe(words);
    await expect(discard(partner, o.id, o.name)).rejects.toThrow(words);
    expect((await rowCounts(o.id)).engagements).toBe(1);
  }, 120_000);

  it("refuses a file attached to a client request or a confirmation", async () => {
    const paper = (await db.query<{ id: string }>(
      "insert into working_papers (firm_id, engagement_id, target_kind, file_name, size_bytes, sha256, storage_key, uploaded_by) values ($1, $2, 'engagement', 'x.txt', 1, repeat('b', 64), $3, $4) returning id",
      [A, e.id, `${A}/linked`, U],
    )).rows[0].id;
    for (const [table, parent, column] of [["client_request_files", "client_requests", "request_id"], ["confirmation_files", "confirmations", "confirmation_id"]]) {
      await db.query(`insert into ${table} (firm_id, engagement_id, ${column}, working_paper_id, linked_by) select $1, $2, id, $3, $4 from ${parent} where engagement_id = $2`, [A, e.id, paper, U]);
      expect((await rowCounts(e.id))[table]).toBe(1);
      // A link always points at a working paper of the same engagement, so the paper is what is named.
      await refused(`${CANNOT}it holds a working paper.`);
      await db.query(`delete from ${table} where engagement_id = $1`, [e.id]);
    }
    await db.query("delete from working_papers where id = $1", [paper]);
  }, 120_000);

  it("refuses a name that is not the client's, exactly", async () => {
    for (const typed of ["Someone Else LLC", e.name.toLowerCase(), ""]) await refused("The name typed does not match the client's name.", typed);
  }, 120_000);

  it("refuses an archived file", async () => {
    const o = await plain();
    await db.query(`update engagements set status = 'locked', locked_by = '${U}', locked_at = now() where id = $1`, [o.id]);
    await db.query(`update engagements set archived_at = now(), archived_by = '${U}' where id = $1`, [o.id]);
    expect(await blocker(o.id)).toBe(OPEN_ONLY);
    await expect(discard(partner, o.id, o.name)).rejects.toThrow(OPEN_ONLY);
    expect((await rowCounts(o.id)).engagements).toBe(1);
  }, 120_000);

  it("another firm's engagement is not found, and neither firm changes", async () => {
    const before = await rowCounts(e.id);
    await expect(discard(outsider, e.id, e.name)).rejects.toThrow("Engagement not found.");
    await expect(as(outsider, (tx) => repo.discardBlocker(tx, e.id))).rejects.toThrow("Engagement not found.");
    // Past the application's own look-up: the function itself takes the firm from the transaction.
    await expect(as(outsider, (tx) => tx.query("select discard_engagement($1, $2)", [e.id, e.name]))).rejects.toThrow("Engagement not found.");
    expect(await rowCounts(e.id)).toEqual(before);
    expect((await db.query("select 1 from audit_log where firm_id = $1 and action = 'discard'", [B])).rows).toHaveLength(0);
  }, 120_000);

  it("the form's action gives a refusal back in words, and goes to the client's page after a removal", async () => {
    const o = await plain();
    const form = (typedName: string) => {
      const f = new FormData();
      f.set("engagementId", o.id);
      f.set("typedName", typedName);
      return f;
    };
    session = { ...partner, name: "Sam partner" };
    const send = (typedName: string) => discardEngagementAction({ ok: true, message: "" }, form(typedName));
    expect(await send("Someone Else LLC")).toEqual({ ok: false, message: "The name typed does not match the client's name." });
    session = { ...preparer, name: "Sam preparer" };
    expect(await send(o.name)).toEqual({ ok: false, message: repo.DISCARD_REFUSAL });
    session = { ...partner, name: "Sam partner" };
    const gone = await send(` ${o.name} `).catch((x: { digest?: string }) => x.digest);
    expect(gone).toContain(`/clients/${o.client}?removed=2025-01-01_2025-12-31`);
    expect((await rowCounts(o.id)).engagements).toBe(0);
  }, 120_000);

  it("is for a partner or the administrator only", async () => {
    for (const s of [preparer, reviewer]) await expect(discard(s, e.id, e.name)).rejects.toThrow(repo.DISCARD_REFUSAL);
    expect((await rowCounts(e.id)).engagements).toBe(1);
    await discard(admin, e.id, e.name);
    const o = await plain();
    await discard(partner, o.id, o.name);
    expect(total(await rowCounts(o.id))).toBe(0);
  }, 120_000);
});

describe("the catalogue", () => {
  const def = async () => (await db.query<{ def: string }>("select pg_get_functiondef('discard_engagement(uuid, text)'::regprocedure) as def")).rows[0].def;

  it("puts every table that holds engagement data in exactly one class, and the function matches", async () => {
    // As the drift test finds them: a column called engagement_id, or a foreign key to engagements or to any table that has one, however deep.
    const holding = (await db.query<{ t: string }>(
      `with recursive r(rel) as (
         select conrelid from pg_constraint where contype = 'f' and confrelid = 'engagements'::regclass and conrelid <> 'engagements'::regclass
         union
         select c.conrelid from pg_constraint c join r on c.confrelid = r.rel where c.contype = 'f' and c.conrelid <> c.confrelid
       ) select rel::regclass::text as t from r
       union select table_name from information_schema.columns where table_schema = 'public' and column_name = 'engagement_id'`,
    )).rows.map((r) => r.t).filter((t) => !t.startsWith("retention_"));
    expect([...REMOVED, ...MUST_BE_EMPTY].sort()).toEqual([...new Set(holding)].sort());
    const text = await def();
    for (const t of REMOVED) expect(text, t).toMatch(new RegExp(`delete from ${t}\\b`));
    for (const t of MUST_BE_EMPTY) {
      expect(text, t).not.toMatch(new RegExp(`delete from ${t}\\b`));
      expect(text, t).toMatch(new RegExp(`from ${t} where engagement_id`));
    }
  });

  it("has a foreign key to fall back on, and none from the audit log", async () => {
    const keys = (await db.query<{ t: string; ref: string; del: string }>("select conrelid::regclass::text as t, confrelid::regclass::text as ref, confdeltype as del from pg_constraint where contype = 'f'")).rows;
    // The sign-off tables and working papers fail the delete of the engagement if a row appears late.
    for (const t of MUST_BE_EMPTY.filter((x) => x !== "client_request_files" && x !== "confirmation_files")) {
      const toEngagement = keys.filter((k) => k.t === t && k.ref === "engagements");
      expect(toEngagement.length, t).toBeGreaterThan(0);
      expect(toEngagement.map((k) => k.del), t).not.toContain("c");
    }
    // The two link tables go with their parent, but each row also needs a working paper of the same engagement, which is checked and not deleted.
    for (const [t, parent] of [["client_request_files", "client_requests"], ["confirmation_files", "confirmations"]]) {
      expect(keys.find((k) => k.t === t && k.ref === parent)?.del, t).toBe("c");
      expect(keys.find((k) => k.t === t && k.ref === "working_papers")?.del, t).toBe("a");
    }
    // A later year that appeared after the check would stop the delete too.
    expect(keys.filter((k) => k.t === "engagements" && k.ref === "engagements").map((k) => k.del)).toEqual(["a"]);
    expect(keys.filter((k) => k.t === "audit_log" && k.ref === "engagements")).toHaveLength(0);
  });

  it("is security definer with a fixed search path, owned like purge_engagement, for app_user and not everyone", async () => {
    const rows = (await db.query<{ proname: string; secdef: boolean; config: string[]; owner: string; app: boolean; auth: boolean; anyone: boolean }>(
      `select proname, prosecdef as secdef, proconfig as config, proowner::regrole::text as owner,
              has_function_privilege('app_user', p.oid, 'execute') as app, has_function_privilege('app_auth', p.oid, 'execute') as auth,
              exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as anyone
       from pg_proc p where proname in ('discard_engagement', 'purge_engagement') order by proname`,
    )).rows;
    const [d, purge] = rows;
    expect([d.secdef, d.app, d.auth, d.anyone]).toEqual([true, true, false, false]);
    expect(d.config).toContain("search_path=public");
    expect(d.owner).toBe(purge.owner);
    // The migration grants nothing else: its only statements outside the function are about the function.
    const sql = readFileSync("db/migrations/0046_discard_engagement.sql", "utf8");
    expect(sql.split(/\r?\n/).filter((l) => /^\s*(grant|revoke|alter|create)\b/i.test(l)).map((l) => l.trim().split("(")[0])).toEqual([
      "create function discard_engagement", "revoke all on function discard_engagement", "grant execute on function discard_engagement",
    ]);
  });
});

const html = async (node: Promise<React.ReactNode>) => (await new Response((await prerender(await node)).prelude).text()).replace(/<!-- -->/g, "");
const teamPage = (id: string) => html(TeamPage({ params: Promise.resolve({ id }) }));

describe("on the pages", () => {
  it("shows a partner the form or the reason, and nothing to a preparer, a reviewer or on a locked file", async () => {
    const o = await plain();
    session = { ...partner, name: "Sam partner" };
    const open = await teamPage(o.id);
    expect(open).toContain("Remove this engagement");
    expect(open).toContain("Remove for good");
    await db.query(`insert into sign_offs (firm_id, engagement_id, target, level, user_id) values ('${A}', $1, 'CASH', 'preparer', '${U}')`, [o.id]);
    const blocked = await teamPage(o.id);
    expect(blocked).toContain("a lead sheet has been signed off");
    expect(blocked).not.toContain("Remove for good");
    for (const s of [preparer, reviewer]) {
      session = { ...s, name: "Sam" };
      expect(await teamPage(o.id)).not.toContain("Remove this engagement");
    }
    session = { ...partner, name: "Sam partner" };
    await db.query(`update engagements set status = 'locked', locked_by = '${U}', locked_at = now() where id = $1`, [o.id]);
    expect(await teamPage(o.id)).not.toContain("Remove this engagement");
  }, 120_000);

  it("says on the client's page which engagement was removed, and ignores anything else in the address", async () => {
    session = { ...partner, name: "Sam partner" };
    const o = await plain();
    const at = (removed?: string) => html(ClientPage({ params: Promise.resolve({ id: o.client }), searchParams: Promise.resolve({ removed }) }));
    expect(await at("2025-01-01_2025-12-31")).toContain("The 2025-01-01 to 2025-12-31 engagement was removed.");
    for (const bad of [undefined, "yes", "<script>"]) expect(await at(bad)).not.toContain("engagement was removed");
  }, 120_000);
});
