import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import * as review from "../src/server/review";
import { assignTeam } from "../src/server/engagement-team";
import { getHomeInput, getNextStepInput } from "../src/server/home-input";
import { NEXT_STEP_CAP, nextStepsInTurn } from "../src/server/my-work-next";
import { nextStepFor } from "../src/ui/engagement-home";
import MyWorkPage from "../src/app/(app)/my-work/page";

/** Follow-up 4 of the UX round: each engagement on My work shows the person's next step, the same as the engagement's own. Invented data only. */

let db: Db;
let session: repo.Session & { name?: string };
vi.mock("../src/server/session", () => ({ getSession: async () => session, getOptionalSession: async () => session }));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

const F = "ffffffff-1212-4000-8000-000000000001";
const OTHER = "ffffffff-1212-4000-8000-000000000002";
const U = { partner: "ffffffff-1212-4000-8000-000000000061", reviewer: "ffffffff-1212-4000-8000-000000000062", preparer: "ffffffff-1212-4000-8000-000000000063" };
type Who = keyof typeof U;
const as = (role: Who): repo.Session => ({ firmId: F, userId: U[role], role });
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 15000000, priorMinor: 10000000 },
  { code: "4000", name: "Sales", closingMinor: -15000000, priorMinor: -10000000 },
];
const ids: Record<"empty" | "noMateriality" | "prepared", string> = { empty: "", noMateriality: "", prepared: "" };

async function make(name: string, o: { tb?: boolean; audit?: boolean; prepared?: boolean } = {}) {
  const partner = as("partner");
  return withFirm(db, F, async (tx) => {
    const client = await repo.createClient(tx, partner, name);
    const id = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
    if (o.tb) {
      await repo.importTrialBalance(tx, partner, id, "tb.xlsx", TB);
      await repo.approveAllMappings(tx, partner, id);
    }
    if (o.audit) await audit.setAuditEnabled(tx, partner, id, true);
    await assignTeam(tx, partner, id, { preparerId: U.preparer, reviewerId: U.reviewer, partnerId: U.partner, reportDueOn: "2026-01-31" });
    if (o.prepared) for (const l of (await review.getOverview(tx, id))!.leadSheets) await review.signOff(tx, as("preparer"), id, l.groupCode, "preparer");
    return id;
  });
}

beforeAll(async () => {
  db = await openDatabase();
  await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit'), ($2, 'Other Sample Audit')", [F, OTHER]);
  for (const [role, uid] of Object.entries(U)) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [uid, F, `${role}@x.test`, `Sam ${role}`, role]);
  ids.empty = await make("Alpha Sample LLC");
  ids.noMateriality = await make("Bravo Sample LLC", { tb: true, audit: true });
  ids.prepared = await make("Charlie Sample LLC", { tb: true, prepared: true });
}, 120_000);
afterAll(async () => {
  await db.close();
});

const full = async (who: Who, id: string) => (await withFirm(db, F, (tx) => getHomeInput(tx, F, id, as(who).role)))!.input;
const light = async (who: Who, id: string) => (await withFirm(db, F, (tx) => getNextStepInput(tx, id, as(who).role)))!;

describe("My work says what the engagement's own Next for you says", () => {
  for (const who of ["preparer", "reviewer", "partner"] as const) {
    it(`as ${who}, with no trial balance, no materiality, and a review waiting`, async () => {
      for (const id of Object.values(ids)) {
        const f = await full(who, id);
        const l = await light(who, id);
        // Everything nextStepFor reads is equal; only the two parts it does not read differ.
        expect({ ...l, papers: f.papers, priorYearAttention: f.priorYearAttention }).toEqual(f);
        expect(nextStepFor(l)).toEqual(nextStepFor(f));
        expect(await nextStepsInTurn(db, as(who), [id])[0]).toEqual(nextStepFor(f));
      }
    }, 120_000);
  }

  it("gives nothing for a locked file, an unknown engagement or another firm's session", async () => {
    const locked = await make("Delta Sample LLC", { tb: true });
    await db.query("update engagements set status = 'locked', locked_by = $2, locked_at = now() where id = $1", [locked, U.partner]);
    expect(await nextStepsInTurn(db, as("partner"), [locked])[0]).toBeNull();
    expect(await nextStepsInTurn(db, as("partner"), ["ffffffff-1212-4000-8000-0000000000ff"])[0]).toBeNull();
    expect(await nextStepsInTurn(db, { ...as("partner"), firmId: OTHER }, [ids.prepared])[0]).toBeNull();
  });

  it("a read that fails gives no line, logs no data and does not stop the next one", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const [bad, good] = nextStepsInTurn(db, as("partner"), ["not-a-uuid", ids.empty]);
    expect(await bad).toBeNull();
    expect((await good)?.title).toBe("Import the trial balance");
    expect(spy.mock.calls).toEqual([["my work: a next step could not be read"]]);
    spy.mockRestore();
  });
});

const page = async () => new Response((await prerender(await MyWorkPage())).prelude).text();
const blocks = (html: string) => html.split("<section").slice(1).map((b) => b.split("</section>")[0].replace(/<!-- -->/g, ""));
const blockOf = (html: string, id: string) => blocks(html).find((b) => b.includes(`g-${id}`))!;

describe("on the page", () => {
  it("draws one line per block, above the rows, linked to the next step", async () => {
    session = { ...as("preparer"), name: "Sam preparer" };
    const html = await page();
    const block = blockOf(html, ids.empty);
    expect(block.match(/Next for you:/g)).toHaveLength(1);
    expect(block).toContain(`href="/engagements/${ids.empty}/trial-balance">Import the trial balance</a>`);
    expect(block.indexOf("Next for you:")).toBeLessThan(block.indexOf("<ul"));
  }, 120_000);

  it("says in words when nothing there is the person's own", async () => {
    session = { ...as("preparer"), name: "Sam preparer" };
    const step = nextStepFor(await full("preparer", ids.prepared))!;
    expect(step.kind).toBe("waiting");
    const block = blockOf(await page(), ids.prepared);
    expect(block).toContain(`Nothing here is waiting for you. ${step.waitingOn}`);
    expect(block).not.toContain("Next for you:");
  }, 120_000);

  it(`works out lines for the first ${NEXT_STEP_CAP} blocks only; later blocks say to open the engagement`, async () => {
    for (let i = 0; i < NEXT_STEP_CAP; i++) await make(`Extra ${String(i).padStart(2, "0")} Sample LLC`);
    session = { ...as("preparer"), name: "Sam preparer" };
    const all = blocks(await page());
    expect(all.length).toBeGreaterThan(NEXT_STEP_CAP);
    const asks = all.map((b) => b.includes("Open the engagement to see your next step"));
    expect(asks).toEqual(all.map((_, i) => i >= NEXT_STEP_CAP));
  }, 120_000);
});
