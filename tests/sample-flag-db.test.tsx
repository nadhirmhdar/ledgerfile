import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { createFirm, DEV_FIRM_ID, DEV_USER_ID, openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import { updateClient } from "../src/server/clients";
import { importClients } from "../src/server/client-import";
import { applyMigrations } from "../src/server/migrations";
import { addSampleEngagement } from "../src/server/sample-engagement";
import { SAMPLE_CLIENT_NAME } from "../src/server/sample-correction";
import { loadSampleClient } from "../scripts/seed-common";
import { SAMPLE_BANNER } from "../src/ui/first-run";
import ClientPage from "../src/app/(app)/clients/[id]/page";

/** Item 3: the sample client is marked by clients.sample_added_at, not by its name. Invented data only. */

let db: Db;
let session: repo.Session & { name?: string };
vi.mock("../src/server/session", () => ({ getSession: async () => session, getOptionalSession: async () => session }));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => undefined, refresh: () => undefined }), usePathname: () => "/" }));

const A = "aaaaaaaa-1818-4000-8000-000000000001";
const B = "bbbbbbbb-1818-4000-8000-000000000001";
const partnerOf = (firm: string): repo.Session => ({ firmId: firm, userId: `${firm.slice(0, 8)}-1818-4000-8000-000000000091`, role: "partner" });
const a = partnerOf(A);
const b = partnerOf(B);

type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(s: { firmId: string }, fn: (tx: T) => Promise<R>) => withFirm(db, s.firmId, fn);
const flagged = async (firm: string) => (await db.query<{ name: string }>("select name from clients where firm_id = $1 and sample_added_at is not null order by name", [firm])).rows.map((r) => r.name);
const idOf = async (firm: string, name: string) => (await db.query<{ id: string }>("select id from clients where firm_id = $1 and name = $2", [firm, name])).rows[0].id;
const page = async (id: string) => new Response((await prerender(await ClientPage({ params: Promise.resolve({ id }) }))).prelude).text();

beforeAll(async () => {
  db = await openDatabase();
  for (const s of [a, b]) {
    await db.query("insert into firms (id, name) values ($1, $2)", [s.firmId, `Invented Firm ${s.firmId.slice(0, 1)}`]);
    await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, 'Sam partner', 'partner')", [s.userId, s.firmId, `${s.userId}@example.test`]);
  }
}, 240_000);
afterAll(async () => {
  await db.close();
});

describe("the flag", () => {
  it("is set when the sample is added, stays through a rename, and shows the banner on the client's page", async () => {
    await as(a, (tx) => addSampleEngagement(tx, a));
    expect(await flagged(A)).toEqual([SAMPLE_CLIENT_NAME]);
    const id = await idOf(A, SAMPLE_CLIENT_NAME);
    expect(await as(a, (tx) => updateClient(tx, a, id, { name: "Renamed Invented Trading LLC" }))).toMatchObject({ ok: true });
    expect(await flagged(A)).toEqual(["Renamed Invented Trading LLC"]);
    session = { ...a, name: "Sam partner" };
    expect(await page(id)).toContain(SAMPLE_BANNER);
  }, 240_000);

  it("is never set by adding or importing a client, whatever its name", async () => {
    expect((await as(b, (tx) => importClients(tx, b, [SAMPLE_CLIENT_NAME]))).added).toBe(1);
    await as(b, (tx) => repo.createClient(tx, b, "Falcon Trading LLC 2 (sample)"));
    const id = await idOf(B, SAMPLE_CLIENT_NAME);
    expect(await flagged(B)).toEqual([]);
    session = { ...b, name: "Sam partner" };
    expect(await page(id)).not.toContain(SAMPLE_BANNER);
  }, 120_000);

  it("is set by the seed, which then adds no second sample even after a rename", async () => {
    await createFirm(db, { id: DEV_FIRM_ID, name: "Sample Audit Firm" }, { id: DEV_USER_ID, email: "seed@example.test", name: "Sam seed" });
    await loadSampleClient(db);
    expect(await flagged(DEV_FIRM_ID)).toEqual([SAMPLE_CLIENT_NAME]);
    await db.query("update clients set name = 'Renamed Seed LLC' where firm_id = $1", [DEV_FIRM_ID]);
    await loadSampleClient(db);
    expect((await db.query("select 1 from clients where firm_id = $1", [DEV_FIRM_ID])).rows).toHaveLength(1);
  }, 240_000);
});

describe("the migration", () => {
  it("flags only the clients that had the sample's name, with their creation time, and a second run of the update changes nothing", async () => {
    const old = await openDatabase();
    try {
      await old.query("insert into firms (id, name) values ($1, 'Invented Old Firm')", [A]);
      await old.exec("alter table clients drop column sample_added_at");
      await old.query("delete from schema_migrations where name = '0047_sample_client.sql'");
      for (const name of [SAMPLE_CLIENT_NAME, "Invented Real LLC", SAMPLE_CLIENT_NAME.toUpperCase()]) await old.query("insert into clients (firm_id, name, created_at) values ($1, $2, '2025-03-04T05:06:07Z')", [A, name]);
      expect(await applyMigrations(old)).toEqual(["0047_sample_client.sql"]);
      const read = async () => (await old.query<{ name: string; same: boolean | null }>("select name, sample_added_at = created_at as same from clients order by name")).rows;
      const after = await read();
      expect(after.filter((r) => r.same !== null)).toEqual([{ name: SAMPLE_CLIENT_NAME, same: true }]);
      await old.query(`update clients set sample_added_at = created_at where name = '${SAMPLE_CLIENT_NAME}' and sample_added_at is null`);
      expect(await read()).toEqual(after);
    } finally {
      await old.close();
    }
  }, 240_000);
});
