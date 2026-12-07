import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase } from "../src/server/db";
import type { Session } from "../src/server/repo";
import { THRESHOLD_LABEL } from "../src/domain/planning-settings";
import PlanningPage from "../src/app/(app)/firm/planning/page";
import RetentionPage from "../src/app/(app)/firm/retention/page";
import AuditLogPage from "../src/app/(app)/firm/audit-log/page";

/**
 * Follow-ups 5 and 6 of the UX round: the firm pages render without React warnings, and the pages that answer a role with "not found"
 * (retention and the audit log) still do exactly that for a preparer and a reviewer, and still render for a partner and an administrator.
 * Invented data only.
 */

let db: Db;
let session: Session;
vi.mock("../src/server/session", () => ({ getSession: async () => session, getOptionalSession: async () => session }));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));

const F = "cccccccc-5a5a-4000-8000-000000000001";
const ROLES = ["admin", "partner", "reviewer", "preparer"] as const;
type Role = (typeof ROLES)[number];
const U: Record<Role, string> = { admin: "cccccccc-5a5a-4000-8000-000000000061", partner: "cccccccc-5a5a-4000-8000-000000000062", reviewer: "cccccccc-5a5a-4000-8000-000000000063", preparer: "cccccccc-5a5a-4000-8000-000000000064" };
const as = (role: Role): Session => ({ firmId: F, userId: U[role], role, firmName: "Falcon Sample Audit" }) as Session;
const render = async (node: Promise<React.ReactNode>) => new Response((await prerender(await node)).prelude).text();
const none = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };

/** What Next's notFound() throws: an error whose digest says 404. */
const isNotFound = (e: unknown) => String((e as { digest?: unknown } | null)?.digest ?? "").includes("404");

beforeAll(async () => {
  db = await openDatabase();
  await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit')", [F]);
  for (const role of ROLES) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [U[role], F, `${role}@x.test`, `Sam ${role}`, role]);
});
afterAll(async () => {
  await db.close();
});

describe("the planning settings page draws no React warning", () => {
  for (const role of ["admin", "partner", "preparer"] as const) {
    it(`as ${role}: no console error, and every threshold field is there once`, async () => {
      session = as(role);
      const errors: string[] = [];
      const spy = vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void errors.push(a.map(String).join(" ")));
      try {
        const html = await render(PlanningPage());
        expect(errors.filter((m) => /unique "key"|key.*prop/i.test(m))).toEqual([]);
        expect(errors).toEqual([]);
        for (const name of Object.keys(THRESHOLD_LABEL)) expect(html.match(new RegExp(`name="${name}"`, "g"))).toHaveLength(1);
        expect(html).toContain("Indicator thresholds");
      } finally {
        spy.mockRestore();
      }
    });
  }
});

describe("the pages that answer a role with 'not found'", () => {
  const pages: Record<string, { open: Role[]; shut: Role[]; run: () => Promise<string>; heading: string }> = {
    retention: { open: ["partner", "admin"], shut: ["reviewer", "preparer"], run: () => render(RetentionPage()), heading: "Retention" },
    auditLog: { open: ["partner", "admin"], shut: ["reviewer", "preparer"], run: () => render(AuditLogPage(none)), heading: "Audit log" },
  };
  for (const [name, p] of Object.entries(pages)) {
    for (const role of p.shut) {
      it(`${name}: ${role} is told the page does not exist (a 404, nothing else)`, async () => {
        session = as(role);
        const err = await p.run().then(() => null, (e: unknown) => e);
        expect(err).not.toBeNull();
        expect(isNotFound(err)).toBe(true);
        expect(err).not.toBeInstanceOf(TypeError);
      });
    }
    for (const role of p.open) {
      it(`${name}: ${role} sees the page`, async () => {
        session = as(role);
        const html = await p.run();
        expect(html).toContain(p.heading);
      });
    }
  }
});
