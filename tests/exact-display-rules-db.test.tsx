import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import { assignTeam } from "../src/server/engagement-team";
import { getIndependence, recordConclusion } from "../src/server/independence";
import { getEqReview, setEqReview, signEqReview, withdrawEqReview } from "../src/server/eq-review";
import { mayConcludeIndependence, ONLY_PARTNER } from "../src/domain/independence";
import { EQ_ONLY_NAMED, mayActAsEqReviewer, type EqReview } from "../src/domain/eq-review";
import { mayWithdrawPreparation } from "../src/ui/confirmation-view";
import { IndependenceSection } from "../src/ui/independence-section";
import { EqReviewSection } from "../src/ui/eq-review-section";
import type { Role } from "../src/domain/signoff";

/**
 * Slice 21 (item 4, owner decision 2026-12-07): "Withdraw preparation", the independence conclusion and the quality-review sign-off are shown exactly
 * when the server would accept them. Display only. Invented firm and people. The confirmation page itself is checked in role-aware-db.test.tsx.
 */

const A = "aaaaaaaa-2121-4000-8000-000000000001";
const B = "bbbbbbbb-2121-4000-8000-000000000001";
const user = (n: number, role: Role, firm = A): repo.Session => ({ firmId: firm, userId: `${firm.slice(0, 8)}-2121-4000-8000-00000000002${n}`, role });
const prep = user(1, "preparer");
const rev = user(2, "reviewer");
const lead = user(3, "partner"); // the engagement partner, whose role the tests lower and restore
const owner = user(4, "partner"); // does the setup
const eqr = user(5, "reviewer"); // the named EQ reviewer, whose role the tests lower and restore
const boss = user(6, "admin");
const outsider = user(1, "partner", B);
const NAMES: Record<string, string> = { [prep.userId]: "Pru Preparer", [rev.userId]: "Ravi Reviewer", [lead.userId]: "Pia Partner", [owner.userId]: "Omar Owner", [eqr.userId]: "Eli Reviewer", [boss.userId]: "Ada Admin" };
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 1500000, priorMinor: 1200000 },
  { code: "3000", name: "Share capital", closingMinor: -500000, priorMinor: -500000 },
  { code: "4000", name: "Sales", closingMinor: -1000000, priorMinor: -700000 },
];
const LINE_INDEPENDENCE = "your role no longer allows recording the conclusion";
const LINE_EQ = "your role no longer allows signing";

let db: Db;
type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(s: repo.Session, fn: (tx: T) => Promise<R>) => withFirm(db, s.firmId, fn);
const setRole = (s: repo.Session, role: Role) => db.query("update users set role = $2 where id = $1", [s.userId, role]);
const roleOf = async (s: repo.Session) => (await db.query<{ role: Role }>("select role from users where id = $1", [s.userId])).rows[0].role;
let n = 0;

async function engagement(partnerId: string = lead.userId): Promise<string> {
  const id = await as(owner, async (tx) => {
    const client = await repo.createClient(tx, owner, `Display Rules Trading ${++n} LLC`);
    const e = await repo.createEngagement(tx, owner, client, "2025-01-01", "2025-12-31");
    await repo.importTrialBalance(tx, owner, e, "tb.xlsx", TB);
    await repo.approveAllMappings(tx, owner, e);
    return e;
  });
  await as(owner, (tx) => assignTeam(tx, owner, id, { preparerId: prep.userId, reviewerId: rev.userId, partnerId, reportDueOn: null }));
  return id;
}

beforeAll(async () => {
  db = await openDatabase();
  for (const f of [A, B]) await db.query("insert into firms (id, name) values ($1, 'Firm')", [f]);
  for (const u of [prep, rev, lead, owner, eqr, boss, outsider]) {
    await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [u.userId, u.firmId, `${u.userId}@x.test`, NAMES[u.userId] ?? "Other Partner", u.role]);
  }
});
afterAll(async () => {
  await db.close();
});

describe("Withdraw preparation, the rule", () => {
  it("the page asks with viewerPrepared, not with the wider viewerWorkedOnIt", () => {
    const page = readFileSync("src/app/(app)/engagements/[id]/audit/confirmations/page.tsx", "utf8");
    expect(page).toContain("mayWithdrawPreparation(session.role, c.viewerPrepared)");
    expect(page).not.toContain("mayWithdrawPreparation(session.role, c.viewerWorkedOnIt)");
  });
  it("is offered to the person who prepared it and to every reviewer, partner and administrator, and to nobody else", () => {
    const rows = (["preparer", "reviewer", "partner", "admin"] as const).map((r) => [r, mayWithdrawPreparation(r, true), mayWithdrawPreparation(r, false)]);
    expect(rows).toEqual([
      ["preparer", true, false],
      ["reviewer", true, true],
      ["partner", true, true],
      ["admin", true, true],
    ]);
  });
});

describe("the independence conclusion", () => {
  const section = (data: Awaited<ReturnType<typeof getIndependence>>, userId: string, role: Role, open = true) =>
    renderToStaticMarkup(<IndependenceSection engagementId="e" data={data} userId={userId} role={role} open={open} />);
  const outcome = async (id: string, s: repo.Session) => {
    // The session keeps whatever role it had when it was built: the server reads the real one from the database.
    try {
      await as(s, (tx) => recordConclusion(tx, s, id, { stage: "planning", conclusion: "met", note: "Invented note." }));
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };

  it("an engagement partner lowered to reviewer after assignment: no form, one read-only line, and the server still refuses with ONLY_PARTNER; restored, both agree", async () => {
    const id = await engagement();
    const states: { label: string; role: Role; offered: boolean }[] = [];
    for (const role of ["partner", "reviewer", "preparer", "partner"] as const) {
      await setRole(lead, role);
      const data = await as(lead, (tx) => getIndependence(tx, id));
      const html = section(data, lead.userId, await roleOf(lead));
      const offered = html.includes("Record the conclusion");
      const refusal = await outcome(id, { ...lead, role: "partner" });
      // Parity: the predicate, the page and the server say the same thing.
      expect(mayConcludeIndependence({ partnerId: data.partnerId, userId: lead.userId, role }), role).toBe(offered);
      expect(refusal === null, `server, ${role}`).toBe(offered);
      if (!offered) {
        expect(refusal).toBe(ONLY_PARTNER);
        expect(html).toContain(LINE_INDEPENDENCE);
      } else {
        expect(html).not.toContain(LINE_INDEPENDENCE);
      }
      states.push({ label: `${role}`, role, offered });
    }
    expect(states.map((s) => s.offered)).toEqual([true, false, false, true]);
  });

  it("an administrator named as the engagement partner has canLock, so is offered the form and the server accepts", async () => {
    const id = await engagement(boss.userId);
    const data = await as(boss, (tx) => getIndependence(tx, id));
    expect(data.partnerId).toBe(boss.userId);
    expect(mayConcludeIndependence({ partnerId: data.partnerId, userId: boss.userId, role: "admin" })).toBe(true);
    expect(section(data, boss.userId, "admin")).toContain("Record the conclusion");
    expect(await outcome(id, boss)).toBeNull();
  });

  it("people who are not the engagement partner see nothing new, and a locked file shows neither the form nor the line", async () => {
    const id = await engagement();
    const data = await as(owner, (tx) => getIndependence(tx, id));
    for (const [who, role] of [[prep, "preparer"], [rev, "reviewer"], [owner, "partner"]] as const) {
      const html = section(data, who.userId, role);
      expect(html).not.toContain("Record the conclusion");
      expect(html).not.toContain(LINE_INDEPENDENCE);
      expect(mayConcludeIndependence({ partnerId: data.partnerId, userId: who.userId, role })).toBe(false);
      expect(await outcome(id, who)).toBe(ONLY_PARTNER);
    }
    await setRole(lead, "reviewer");
    const locked = section(data, lead.userId, "reviewer", false);
    await setRole(lead, "partner");
    expect(locked).not.toContain(LINE_INDEPENDENCE);
    expect(locked).not.toContain("Record the conclusion");
  });

  it("nobody is the partner when none is named", () => {
    expect(mayConcludeIndependence({ partnerId: null, userId: lead.userId, role: "partner" })).toBe(false);
  });
});

describe("the quality-review sign-off and its withdrawal", () => {
  const section = (review: EqReview, userId: string, role: Role, open = true) =>
    renderToStaticMarkup(<EqReviewSection engagementId="e" review={review} userId={userId} role={role} canSet={false} open={open} people={[]} teamIds={[]} />);
  const sign = async (id: string, s: repo.Session) => {
    try {
      await as(s, (tx) => signEqReview(tx, s, id, "", async () => null));
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };
  const withdraw = async (id: string, s: repo.Session) => {
    try {
      await as(s, (tx) => withdrawEqReview(tx, s, id));
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };
  async function withReview(): Promise<string> {
    const id = await engagement();
    await as(lead, (tx) => setEqReview(tx, lead, id, { required: true, reviewerId: eqr.userId }));
    return id;
  }

  it("the named reviewer lowered to preparer: no sign form, the line instead, and the server refuses with EQ_ONLY_NAMED; restored, they can sign", async () => {
    const id = await withReview();
    for (const role of ["reviewer", "preparer", "reviewer"] as const) {
      await setRole(eqr, role);
      const review = await as(eqr, (tx) => getEqReview(tx, id));
      const html = section(review, eqr.userId, await roleOf(eqr));
      const offered = html.includes("Sign the quality review");
      const predicate = mayActAsEqReviewer({ review, userId: eqr.userId, role, active: true });
      const refusal = await sign(id, { ...eqr, role: "reviewer" });
      expect(predicate, role).toBe(offered);
      expect(refusal === null, `server, ${role}`).toBe(offered);
      if (offered) {
        expect(html).not.toContain(LINE_EQ);
        await withdraw(id, { ...eqr, role: "reviewer" });
      } else {
        expect(refusal).toBe(EQ_ONLY_NAMED);
        expect(html).toContain(LINE_EQ);
      }
    }
  });

  it("once signed, the withdraw button goes the same way: shown to a qualified named reviewer, replaced by the line when lowered, refused by the server", async () => {
    const id = await withReview();
    expect(await sign(id, eqr)).toBeNull();
    const signed = await as(eqr, (tx) => getEqReview(tx, id));
    expect(section(signed, eqr.userId, "reviewer")).toContain("Withdraw my sign-off");
    await setRole(eqr, "preparer");
    const lowered = section(signed, eqr.userId, "preparer");
    expect(lowered).not.toContain("Withdraw my sign-off");
    expect(lowered).toContain(LINE_EQ);
    expect(await withdraw(id, { ...eqr, role: "reviewer" })).toBe(EQ_ONLY_NAMED);
    await setRole(eqr, "reviewer");
    expect(await withdraw(id, eqr)).toBeNull();
  });

  it("parity in five states: named and qualified, named and lowered, someone else, review off, a person who is no longer active", async () => {
    const id = await withReview();
    const on = await as(eqr, (tx) => getEqReview(tx, id));
    const cases: { label: string; review: EqReview; who: repo.Session; role: Role; active: boolean }[] = [
      { label: "named and qualified", review: on, who: eqr, role: "reviewer", active: true },
      { label: "named, now a preparer", review: on, who: eqr, role: "preparer", active: true },
      { label: "someone else", review: on, who: rev, role: "reviewer", active: true },
      { label: "review off", review: { ...on, required: false }, who: eqr, role: "reviewer", active: true },
      { label: "not active", review: on, who: eqr, role: "reviewer", active: false },
    ];
    for (const c of cases) {
      const predicate = mayActAsEqReviewer({ review: c.review, userId: c.who.userId, role: c.role, active: c.active });
      await setRole(c.who, c.role);
      await db.query("update users set active = $2 where id = $1", [c.who.userId, c.active]);
      if (c.label === "review off") await as(lead, (tx) => setEqReview(tx, lead, id, { required: false, reviewerId: null }));
      const refusal = await sign(id, { ...c.who, role: "reviewer" });
      expect(predicate, c.label).toBe(refusal === null);
      if (refusal === null) await withdraw(id, c.who);
      await db.query("update users set active = true where id = $1", [c.who.userId]);
      await setRole(c.who, "reviewer");
      if (c.label === "review off") await as(lead, (tx) => setEqReview(tx, lead, id, { required: true, reviewerId: eqr.userId }));
    }
  });

  it("people who are not named see nothing new, and a locked file shows neither the forms nor the line", async () => {
    const id = await withReview();
    const review = await as(owner, (tx) => getEqReview(tx, id));
    for (const [who, role] of [[prep, "preparer"], [rev, "reviewer"], [lead, "partner"]] as const) {
      const html = section(review, who.userId, role);
      expect(html).not.toContain("Sign the quality review");
      expect(html).not.toContain(LINE_EQ);
    }
    const locked = section(review, eqr.userId, "preparer", false);
    expect(locked).not.toContain(LINE_EQ);
    expect(locked).not.toContain("Sign the quality review");
    const off = section({ ...review, required: false }, eqr.userId, "preparer");
    expect(off).not.toContain(LINE_EQ);
  });
});
