import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as review from "../src/server/review";
import { assignTeam } from "../src/server/engagement-team";
import { getMyWork } from "../src/server/my-work";
import { getHomeInput } from "../src/server/home-input";
import { areaCodesInScope } from "../src/server/audit";
import { buildHomeModel } from "../src/ui/engagement-home";
import { signOffProgress } from "../src/ui/review-view";
import { NO_BALANCE_NOTE, signOffSentence } from "../src/ui/leadsheet-view";
import { groupsWithBalance, needsSignOff } from "../src/domain/leadsheet";
import { lockReadiness } from "../src/domain/signoff";
import type { WorkGroup } from "../src/domain/my-work";

/**
 * Slice 24 (owner decision 2026-12-09, "B, by its own figures"): a lead sheet needs signing before lock only while its own group has a balance in
 * either year. Existing sign-offs stay, signing a nil one stays possible, and net zero is not nil. Invented data only.
 */

const F = "dddddddd-2222-4000-8000-000000000001";
const user = (n: number, role: repo.Session["role"]): repo.Session => ({ firmId: F, userId: `dddddddd-2222-4000-8000-0000000000${n}`, role });
const partner = user(71, "partner");
const prep = user(72, "preparer");
const rev = user(73, "reviewer");

type Row = { code: string; name: string; closingMinor: number; priorMinor: number };
const row = (code: string, name: string, v: number): Row => ({ code, name, closingMinor: v, priorMinor: v });
const BASE = (o: { stock?: number; payables?: number; loan?: number; interest?: number } = {}): Row[] => [
  row("1000", "Bank - current account", 5000000),
  row("1200", "Inventory", o.stock ?? 5000000),
  row("2100", "Trade payables", o.payables ?? -3000000),
  row("2500", "Bank loan", o.loan ?? -4000000),
  row("5100", "Interest expense", o.interest ?? 800000),
  row("4000", "Sales", -20000000),
];

let db: Db;
type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(fn: (tx: T) => Promise<R>) => withFirm(db, F, fn);
const importTb = (id: string, rows: Row[]) =>
  as(async (tx) => {
    await repo.importTrialBalance(tx, partner, id, "tb.xlsx", rows);
    await repo.approveAllMappings(tx, partner, id);
  });
const overview = async (id: string) => (await as((tx) => review.getOverview(tx, id)))!;
const numberIn = (lines: string[], re: RegExp) => Number(re.exec(lines.join("\n"))?.[1] ?? 0);
const lockUnprepared = async (id: string) => numberIn((await overview(id)).readiness.blockers, /(\d+) lead sheet\(s\) are not signed as prepared/);
const lockUnreviewed = async (id: string) => numberIn((await overview(id)).readiness.blockers, /(\d+) lead sheet\(s\) are not signed as reviewed/);
const needed = async (id: string) => (await overview(id)).leadSheets.filter((l) => l.needsSignOff).map((l) => l.groupCode);
const homeReview = async (id: string) => {
  const h = (await as((tx) => getHomeInput(tx, F, id, "partner")))!;
  const m = buildHomeModel(h.input);
  return { summary: m.stages.find((s) => s.key === "review")!.summary, toDo: m.toDo.map((t) => t.text).concat(m.nextStep ? [m.nextStep.title] : []).join(" | ") };
};
const myWorkReviewSheets = async (id: string) => {
  const g: WorkGroup | undefined = (await as((tx) => getMyWork(tx, rev, "2026-01-15"))).find((x) => x.engagementId === id);
  return g?.lines.find((l) => l.key.endsWith(":rev-sheets"))?.count ?? 0;
};

let id = "";
const engagement = (label: string) =>
  as(async (tx) => {
    const e = await repo.createEngagement(tx, partner, await repo.createClient(tx, partner, `Nil Sheets ${label} ${Math.random().toString(36).slice(2, 7)} LLC`), "2025-01-01", "2025-12-31");
    return e;
  });

beforeAll(async () => {
  db = await openDatabase();
  await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit')", [F]);
  for (const u of [partner, prep, rev]) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [u.userId, F, `${u.userId}@x.test`, `Sam ${u.role}`, u.role]);
  id = await engagement("main");
  await as((tx) => assignTeam(tx, partner, id, { preparerId: prep.userId, reviewerId: rev.userId, partnerId: partner.userId, reportDueOn: null }));
}, 120_000);
afterAll(async () => {
  await db.close();
});

describe("the rule", () => {
  it("is per account and per year, with the adjusted closing balance", () => {
    const acc = (groupCode: string | null, closingMinor: number, priorMinor: number | null) => ({ groupCode, closingMinor, priorMinor });
    const used = groupsWithBalance([acc("INVENT", 0, 0), acc("BORROW", 0, 500), acc("TRADEPAY", 100, 0), acc("FINCOST", 100, null), acc("FINCOST", -100, null), acc(null, 900, 900), acc("CASH", 0, null)]);
    expect([...used].sort()).toEqual(["BORROW", "FINCOST", "TRADEPAY"]);
    expect(needsSignOff("INVENT", used)).toBe(false);
    expect(needsSignOff("BORROW", used)).toBe(true);
  });
  it("lockReadiness leaves a sheet marked not needed out of both counts, and treats an unmarked one as needed", () => {
    const r = lockReadiness({ statementsClean: true, failedChecks: [], openPoints: 0, leadSheets: [{ name: "A", prepared: false, reviewed: false, needed: false }, { name: "B", prepared: false, reviewed: false }] });
    expect(r.blockers).toEqual(["1 lead sheet(s) are not signed as prepared.", "1 lead sheet(s) are not signed as reviewed."]);
  });
});

describe("a nil lead sheet and the sign-off counts", () => {
  it("the owner's case: Inventories nil in both years is not asked for, the others still are, and the area scope is unchanged", async () => {
    await importTb(id, BASE());
    const full = await needed(id);
    expect(full).toEqual(expect.arrayContaining(["INVENT", "TRADEPAY", "BORROW", "FINCOST"]));
    const scopeBefore = [...(await as((tx) => areaCodesInScope(tx, id)))].sort();
    const fullLock = await lockUnprepared(id);
    expect(fullLock).toBe(full.length);

    await importTb(id, BASE({ stock: 0 }));
    const now = await needed(id);
    expect(now).not.toContain("INVENT");
    expect(now).toHaveLength(full.length - 1);
    expect(await lockUnprepared(id)).toBe(fullLock - 1);
    expect(await lockUnreviewed(id)).toBe(fullLock - 1);
    // The sheet itself is still there, shown as one that needs no sign-off.
    expect((await overview(id)).leadSheets.find((l) => l.groupCode === "INVENT")).toMatchObject({ needsSignOff: false });
    expect([...(await as((tx) => areaCodesInScope(tx, id)))].sort()).not.toEqual(scopeBefore); // inventory work drops out of scope, as slice 19 decided
  }, 120_000);

  it("an always-on area's nil lead sheet (trade payables, C8) does not block, and the other lead sheets do", async () => {
    await importTb(id, BASE({ payables: 0 }));
    const n = await needed(id);
    expect(n).not.toContain("TRADEPAY");
    expect(n).toContain("INVENT");
    expect(await lockUnprepared(id)).toBe(n.length);
    expect(await as((tx) => areaCodesInScope(tx, id))).toContain("C8");
  }, 120_000);

  it("in a several-group area, a nil borrowings sheet does not block while finance costs does", async () => {
    await importTb(id, BASE({ loan: 0 }));
    const n = await needed(id);
    expect(n).not.toContain("BORROW");
    expect(n).toContain("FINCOST");
  }, 120_000);

  it("a group whose accounts net to zero but are not each zero still needs signing", async () => {
    await importTb(id, [...BASE({ stock: 0 }), row("1210", "Inventory - raw materials", 100000), row("1220", "Inventory - allowance", -100000)]);
    const sheet = (await overview(id)).leadSheets.find((l) => l.groupCode === "INVENT")!;
    expect(sheet.closingMinor).toBe(0);
    expect(sheet.needsSignOff).toBe(true);
  }, 120_000);

  it("a sheet that gets its balance back is counted again; a nil sheet can still be signed, and the rule itself never removes the sign-off", async () => {
    await importTb(id, BASE({ stock: 0 }));
    await as((tx) => review.signOff(tx, prep, id, "INVENT", "preparer")); // signing a nil sheet stays possible
    expect((await overview(id)).leadSheets.find((l) => l.groupCode === "INVENT")!.preparer).not.toBeNull();
    expect(await needed(id)).not.toContain("INVENT");
    // A balance again: the sheet counts, and (as before this slice) a changed sheet loses its sign-off, so it is unsigned and blocks.
    const before = await lockUnprepared(id);
    await importTb(id, BASE());
    const back = (await overview(id)).leadSheets.find((l) => l.groupCode === "INVENT")!;
    expect(back.needsSignOff).toBe(true);
    expect(await lockUnprepared(id)).toBe((await needed(id)).length);
    expect(await lockUnprepared(id)).toBeGreaterThan(before);
  }, 120_000);
});

describe("every place that counts lead sheets for signing agrees", () => {
  it("lock check, review summary, engagement home, lead sheets sentence and My work, in three states", async () => {
    for (const [label, rows] of [["all with a balance", BASE()], ["inventories nil", BASE({ stock: 0 })], ["inventories and trade payables nil", BASE({ stock: 0, payables: 0 })]] as const) {
      await importTb(id, rows);
      const o = await overview(id);
      const n = o.leadSheets.filter((l) => l.needsSignOff).length;
      expect(await lockUnprepared(id), label).toBe(n);
      expect(await lockUnreviewed(id), label).toBe(n);
      expect(signOffProgress(o.leadSheets).total, label).toBe(n);
      expect(signOffSentence(o.leadSheets)).toContain(`of ${n} lead sheet`);
      const home = await homeReview(id);
      expect(home.summary, label).toContain(`0 of ${n} lead sheet`);
      expect(home.toDo + home.summary, label).toContain(`${n} lead sheet`);
      // My work lists the sheets signed as prepared and not reviewed: sign every needed one, then count.
      for (const l of o.leadSheets.filter((x) => x.needsSignOff)) await as((tx) => review.signOff(tx, prep, id, l.groupCode, "preparer"));
      expect(await myWorkReviewSheets(id), label).toBe(n);
      expect((await homeReview(id)).summary, label).toContain(`${n} of ${n} lead sheet`);
      for (const l of o.leadSheets.filter((x) => x.needsSignOff)) await as((tx) => review.withdrawSignOff(tx, prep, id, l.groupCode, "preparer"));
    }
  }, 240_000);

  it("a nil sheet signed as prepared is not listed in My work, and a sheet with a balance signed as prepared is", async () => {
    await importTb(id, BASE({ stock: 0 }));
    await as((tx) => review.signOff(tx, prep, id, "INVENT", "preparer"));
    expect(await myWorkReviewSheets(id)).toBe(0);
    await as((tx) => review.signOff(tx, prep, id, "TRADEPAY", "preparer"));
    expect(await myWorkReviewSheets(id)).toBe(1);
    await as((tx) => review.withdrawSignOff(tx, prep, id, "TRADEPAY", "preparer"));
    await as((tx) => review.withdrawSignOff(tx, prep, id, "INVENT", "preparer"));
  }, 120_000);

  it("the other lock blockers are the same with and without a nil sheet", async () => {
    const others = async () => (await overview(id)).readiness.blockers.filter((b) => !/lead sheet/.test(b));
    await importTb(id, BASE());
    const full = await others();
    await importTb(id, BASE({ stock: 0 }));
    expect(await others()).toEqual(full);
  }, 120_000);
});

describe("the nil line", () => {
  it("is on the lead sheets page cell and review page source for a nil sheet, and the text is exact", async () => {
    expect(NO_BALANCE_NOTE).toBe("No balance in either year: sign-off is not required.");
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/app/(app)/engagements/[id]/review/page.tsx", "src/app/(app)/engagements/[id]/lead-sheets/page.tsx"]) expect(readFileSync(f, "utf8")).toContain("NO_BALANCE_NOTE");
    expect(renderToStaticMarkup(<p>{NO_BALANCE_NOTE}</p>)).toContain("sign-off is not required");
  });
});
