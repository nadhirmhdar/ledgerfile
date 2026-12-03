import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import { getHomeInput } from "../src/server/home-input";
import { buildHomeModel, nextStepFor } from "../src/ui/engagement-home";

// Invented firms and people.
const A = "aaaaaaaa-7373-4000-8000-000000000001";
const B = "bbbbbbbb-7373-4000-8000-000000000001";
const partner: repo.Session = { firmId: A, userId: "aaaaaaaa-7373-4000-8000-000000000093", role: "partner" };
const prep: repo.Session = { firmId: A, userId: "aaaaaaaa-7373-4000-8000-000000000091", role: "preparer" };
const outsider: repo.Session = { firmId: B, userId: "bbbbbbbb-7373-4000-8000-000000000091", role: "partner" };
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 1500000, priorMinor: 1200000 },
  { code: "3000", name: "Share capital", closingMinor: -500000, priorMinor: -500000 },
  { code: "4000", name: "Sales", closingMinor: -1000000, priorMinor: -700000 },
];
let db: Db;
type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(s: repo.Session, fn: (tx: T) => Promise<R>) => withFirm(db, s.firmId, fn);

beforeAll(async () => {
  db = await openDatabase();
  for (const f of [A, B]) await db.query("insert into firms (id, name) values ($1, 'Firm')", [f]);
  for (const u of [partner, prep, outsider]) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [u.userId, u.firmId, `${u.userId}@x.test`, `${u.role} person`, u.role]);
});
afterAll(async () => {
  await db.close();
});

describe("getHomeInput", () => {
  it("gathers the same input the overview built: counts, status, role", async () => {
    const id = await as(partner, async (tx) => {
      const c = await repo.createClient(tx, partner, "Step Line Trading LLC");
      const e = await repo.createEngagement(tx, partner, c, "2025-01-01", "2025-12-31");
      await repo.importTrialBalance(tx, partner, e, "tb.xlsx", TB);
      return e;
    });
    const got = await as(partner, (tx) => getHomeInput(tx, A, id, "partner"));
    expect(got).not.toBeNull();
    const i = got!.input;
    expect(i).toMatchObject({ engagementId: id, role: "partner", status: "open", lockedByName: null, lockedAt: null });
    expect(i.accounts.total).toBe(3);
    expect(i.accounts.unmapped + i.accounts.toAccept).toBeGreaterThanOrEqual(0);
    expect(i.review.leadSheets.length).toBeGreaterThan(0);
    expect(i.review.leadSheets.every((l) => !l.prepared && !l.reviewed)).toBe(true);
    expect(i.papers.total).toBeGreaterThanOrEqual(0);
    expect(i.priorYearAttention).toEqual(expect.any(Array));
    // The reads it hands back are the ones the page needs.
    expect(got!.engagement.id).toBe(id);
    expect(got!.audit.enabled).toBe(i.audit.enabled);
    expect(got!.overview.readiness.blockers).toEqual(i.review.blockers);
  });
  it("passes the session role through, so people get different next steps from one file", async () => {
    const id = await as(partner, async (tx) => {
      const c = await repo.createClient(tx, partner, "Role Check Trading LLC");
      const e = await repo.createEngagement(tx, partner, c, "2025-01-01", "2025-12-31");
      await repo.importTrialBalance(tx, partner, e, "tb.xlsx", TB);
      await repo.approveAllMappings(tx, partner, e);
      return e;
    });
    const asPartner = (await as(partner, (tx) => getHomeInput(tx, A, id, "partner")))!.input;
    const asPrep = (await as(prep, (tx) => getHomeInput(tx, A, id, "preparer")))!.input;
    expect(asPartner.role).toBe("partner");
    expect(asPrep.role).toBe("preparer");
    expect({ ...asPartner, role: "preparer" }).toEqual(asPrep);
    expect(buildHomeModel(asPrep).nextStep).toEqual(nextStepFor(asPrep));
  });
  it("gives nothing for an engagement that is not in the firm, or does not exist", async () => {
    const id = await as(partner, async (tx) => repo.createEngagement(tx, partner, await repo.createClient(tx, partner, "Other Firm LLC"), "2025-01-01", "2025-12-31"));
    expect(await as(outsider, (tx) => getHomeInput(tx, B, id, "partner"))).toBeNull();
    expect(await as(partner, (tx) => getHomeInput(tx, A, "99999999-9999-4999-8999-999999999999", "partner"))).toBeNull();
  });
});
