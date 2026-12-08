import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import { clientRemovalBlocker, getClientRecord, removeClient, REMOVE_CLIENT_REFUSAL, updateClient } from "../src/server/clients";
import { getLogPage } from "../src/server/audit-log";
import { parseFilters } from "../src/domain/audit-log";
import { addSampleEngagement } from "../src/server/sample-engagement";
import { loadFirstRunState } from "../src/server/first-run";
import { SAMPLE_CLIENT_NAME } from "../src/server/sample-correction";
import { removeClientAction } from "../src/app/discard-actions";
import ClientPage from "../src/app/(app)/clients/[id]/page";
import ClientsPage from "../src/app/(app)/clients/page";

/** Item 1b: removing a client that has no engagements. Invented data only. */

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

const A = "aaaaaaaa-1717-4000-8000-000000000001";
const B = "bbbbbbbb-1717-4000-8000-000000000001";
const user = (firm: string, n: number, role: repo.Session["role"]): repo.Session => ({ firmId: firm, userId: `${firm.slice(0, 8)}-1717-4000-8000-00000000009${n}`, role });
const partner = user(A, 1, "partner");
const admin = user(A, 2, "admin");
const reviewer = user(A, 3, "reviewer");
const preparer = user(A, 4, "preparer");
const outsider = user(B, 1, "partner");

type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(s: { firmId: string }, fn: (tx: T) => Promise<R>) => withFirm(db, s.firmId, fn);
const remove = (s: repo.Session, id: string, name: string) => as(s, (tx) => removeClient(tx, s, id, name));
const blocker = (id: string) => as(partner, (tx) => clientRemovalBlocker(tx, id));
const stored = async (id: string) => (await db.query<Record<string, unknown>>("select * from clients where id = $1", [id])).rows[0];
const entries = async (id: string) => (await db.query<{ detail: Record<string, unknown> }>("select detail from audit_log where action = 'remove' and entity = 'client' and entity_id = $1", [id])).rows;

let n = 0;
async function client(s: repo.Session = partner) {
  const name = `Invented Extra ${++n} LLC`;
  return { name, id: await as(s, (tx) => repo.createClient(tx, s, name)) };
}

beforeAll(async () => {
  db = await openDatabase();
  for (const f of [A, B]) await db.query("insert into firms (id, name) values ($1, $2)", [f, `Invented Firm ${f.slice(0, 1)}`]);
  for (const u of [partner, admin, reviewer, preparer, outsider]) {
    await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [u.userId, u.firmId, `${u.userId}@example.test`, `Sam ${u.role}`, u.role]);
  }
}, 240_000);
afterAll(async () => {
  await db.close();
});

describe("removing a client", () => {
  it("removes it, keeps one audit entry with its name and details, and leaves the others", async () => {
    const keep = await client();
    const gone = await client();
    await as(partner, (tx) => updateClient(tx, partner, gone.id, { name: gone.name, licenceNumber: "INV-17", address: "1 Invented Street", contactEmail: "books@invented.test" }));
    await db.query(`update clients set tb_layout = '{"headerRow":1}' where id = $1`, [gone.id]);
    const kept = await stored(keep.id);

    expect(await blocker(gone.id)).toBeNull();
    expect(await remove(partner, gone.id, gone.name)).toEqual({ name: gone.name });
    expect(await stored(gone.id)).toBeUndefined();
    expect(await stored(keep.id)).toEqual(kept);
    const log = await entries(gone.id);
    expect(log).toHaveLength(1);
    expect(log[0].detail).toMatchObject({ name: gone.name, licenceNumber: "INV-17", address: "1 Invented Street", contactEmail: "books@invented.test", yearEnd: null, tbLayoutSet: true });
    expect(log[0].detail).not.toHaveProperty("tb_layout");
    const listed = (await as(partner, (tx) => getLogPage(tx, partner, parseFilters({}).filters, null))).entries.find((x) => x.action === "remove")!;
    expect(listed.what).toBe("Removed a client");
  }, 120_000);

  it("is for a partner or the administrator", async () => {
    const o = await client();
    for (const s of [preparer, reviewer]) await expect(remove(s, o.id, o.name)).rejects.toThrow(REMOVE_CLIENT_REFUSAL);
    expect(await stored(o.id)).toBeDefined();
    await remove(admin, o.id, o.name);
    expect(await stored(o.id)).toBeUndefined();
  }, 120_000);

  it("needs the exact name", async () => {
    const o = await client();
    for (const typed of ["", o.name.toLowerCase(), "Someone Else LLC"]) await expect(remove(partner, o.id, typed)).rejects.toThrow("The name typed does not match the client's name.");
    expect(await stored(o.id)).toBeDefined();
    expect(await entries(o.id)).toHaveLength(0);
  }, 120_000);

  it("cannot see another firm's client", async () => {
    const theirs = await client(outsider);
    const mine = await client();
    const before = (await db.query("select * from clients order by id")).rows;
    for (const id of [theirs.id, "not-an-id"]) {
      expect(await blocker(id)).toBe("Client not found.");
      await expect(remove(partner, id, theirs.name)).rejects.toThrow("Client not found.");
    }
    expect((await db.query("select * from clients order by id")).rows).toEqual(before);
    expect(await entries(theirs.id)).toHaveLength(0);
    expect(await blocker(mine.id)).toBeNull();
  }, 120_000);

  it("keeps a client with an open, locked or archived engagement, in the same words on the page and from the removal", async () => {
    const o = await client();
    const engagement = await as(partner, (tx) => repo.createEngagement(tx, partner, o.id, "2025-01-01", "2025-12-31"));
    const refused = async (words: string) => {
      const before = await stored(o.id);
      expect(await blocker(o.id)).toBe(words);
      await expect(remove(partner, o.id, o.name)).rejects.toThrow(words);
      expect(await stored(o.id)).toEqual(before);
    };
    const one = "Remove this client's engagements first (1 left).";
    await refused(one);
    await db.query("update engagements set status = 'locked', locked_by = $2, locked_at = now() where id = $1", [engagement, partner.userId]);
    await refused(one);
    await db.query("update engagements set archived_at = now(), archived_by = $2 where id = $1", [engagement, partner.userId]);
    await refused(`${one} 1 of them is archived: an archived file is removed only under the retention rules, so the client stays until then.`);
    expect(await entries(o.id)).toHaveLength(0);
  }, 120_000);

  it("takes the sample all the way out: both years, then the client", async () => {
    await as(partner, (tx) => addSampleEngagement(tx, partner));
    const rows = (await as(partner, (tx) => repo.listEngagements(tx))).filter((e) => e.clientName === SAMPLE_CLIENT_NAME);
    expect(rows.map((e) => e.periodEnd)).toEqual(["2025-12-31", "2024-12-31"]);
    const { clientId, clientName } = rows[0];
    expect((await as(partner, (tx) => loadFirstRunState(tx, "partner"))).sampleExists).toBe(true);
    expect(await blocker(clientId)).toBe("Remove this client's engagements first (2 left).");
    for (const e of rows) await as(partner, (tx) => repo.discardEngagement(tx, partner, e.id, clientName));
    await remove(partner, clientId, clientName);
    expect(await stored(clientId)).toBeUndefined();
    expect((await as(partner, (tx) => loadFirstRunState(tx, "partner"))).sampleExists).toBe(false);
  }, 240_000);

  it("only engagements point at a client, and the audit log does not", async () => {
    const { rows } = await db.query<{ t: string; ref: string }>("select conrelid::regclass::text as t, confrelid::regclass::text as ref from pg_constraint where contype = 'f' and 'clients'::regclass = confrelid");
    expect(rows).toEqual([{ t: "engagements", ref: "clients" }]);
    const log = await db.query<{ ref: string }>("select confrelid::regclass::text as ref from pg_constraint where contype = 'f' and conrelid = 'audit_log'::regclass");
    expect(log.rows).toEqual([{ ref: "firms" }]);
  });
});

const html = async (node: Promise<React.ReactNode>) => (await new Response((await prerender(await node)).prelude).text()).replace(/<!-- -->/g, "");
const page = (id: string) => html(ClientPage({ params: Promise.resolve({ id }) }));
const list = (removed?: string) => html(ClientsPage({ searchParams: Promise.resolve({ removed }) }));

describe("on the pages", () => {
  it("shows a partner the form or the reason, and nothing to a preparer or a reviewer", async () => {
    const o = await client();
    session = { ...partner, name: "Sam partner" };
    const free = await page(o.id);
    expect(free).toContain("Remove this client");
    expect(free).toContain("The client and its details are removed for good.");
    expect(free).toContain("Remove for good");
    await as(partner, (tx) => repo.createEngagement(tx, partner, o.id, "2025-01-01", "2025-12-31"));
    const blocked = await page(o.id);
    expect(blocked).toContain("engagements first (1 left).");
    expect(blocked).not.toContain("Remove for good");
    for (const s of [preparer, reviewer]) {
      session = { ...s, name: "Sam" };
      expect(await page(o.id)).not.toContain("Remove this client");
    }
  }, 120_000);

  it("the action refuses in words, then goes to the list, which names the removed client from the audit entry", async () => {
    const o = await client();
    const send = (typedName: string) => {
      const f = new FormData();
      f.set("clientId", o.id);
      f.set("typedName", typedName);
      return removeClientAction({ ok: true, message: "" }, f);
    };
    session = { ...preparer, name: "Sam preparer" };
    expect(await send(o.name)).toEqual({ ok: false, message: REMOVE_CLIENT_REFUSAL });
    session = { ...partner, name: "Sam partner" };
    expect(await send(` ${o.name} `).catch((x: { digest?: string }) => x.digest)).toContain(`/clients?removed=${o.id}`);
    expect(await as(partner, (tx) => getClientRecord(tx, o.id))).toBeNull();
    expect(await list(o.id)).toContain(`${o.name} was removed.`);
    for (const bad of [undefined, "<script>", A]) expect(await list(bad)).not.toContain("was removed.");
    session = { ...outsider, name: "Sam partner" };
    expect(await list(o.id)).not.toContain("was removed.");
  }, 120_000);
});
