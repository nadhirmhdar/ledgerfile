import { appendFileSync } from "node:fs";
import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import HomePage from "../src/app/(app)/page";
import ClientsPage from "../src/app/(app)/clients/page";
import FirmPage from "../src/app/(app)/firm/page";
import PlanningPage from "../src/app/(app)/firm/planning/page";
import MethodologyPage from "../src/app/(app)/firm/methodology/page";
import RetentionPage from "../src/app/(app)/firm/retention/page";
import AuditLogPage from "../src/app/(app)/firm/audit-log/page";
import StatementDefaultsPage from "../src/app/(app)/firm/statement-defaults/page";
import TeamPage from "../src/app/(app)/team/page";
import { renderToStaticMarkup } from "react-dom/server";
import { AdoptionSection } from "../src/ui/adoption-section";
import { EngagementsHeader } from "../src/ui/create-panels";

/**
 * Owner decision D2 (2026-12-03): one primary action per page, secondary actions under "More actions", rare options folded. Nothing removed.
 * Every page-level and section-level action below was read from the page as it was on main BEFORE the change, for an administrator and for a
 * partner; each must still be on the page, whether it now sits in the open or inside a "More actions" menu or a fold. Invented data throughout.
 */

let db: Db;
let session: repo.Session;
vi.mock("../src/server/session", () => ({ getSession: async () => session, getOptionalSession: async () => session }));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));

const F = "bbbbbbbb-4c4c-4000-8000-000000000001";
const U = { admin: "bbbbbbbb-4c4c-4000-8000-000000000061", partner: "bbbbbbbb-4c4c-4000-8000-000000000062", preparer: "bbbbbbbb-4c4c-4000-8000-000000000063" };
const as = (role: "admin" | "partner" | "preparer"): repo.Session => ({ firmId: F, userId: U[role], role, firmName: "Falcon Sample Audit" } as repo.Session);

/** Every control a person can press or follow on the page, by its words: buttons, the links drawn as buttons, and fold-out summaries. */
export function controls(html: string): { buttons: string[]; links: string[]; summaries: string[] } {
  const text = (s: string) => s.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
  const pick = (re: RegExp) => [...html.matchAll(re)].map((m) => text(m[1])).filter(Boolean);
  return {
    buttons: pick(/<button\b[^>]*>([\s\S]*?)<\/button>/g),
    links: pick(/<a\b[^>]*class="[^"]*rounded-md[^"]*"[^>]*>([\s\S]*?)<\/a>/g),
    summaries: pick(/<summary\b[^>]*>([\s\S]*?)<\/summary>/g),
  };
}
/** The controls drawn as the filled primary (see buttonClass), by their words. */
export function primaries(html: string): string[] {
  const text = (s: string) => s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  return [...html.matchAll(/<(button|a|summary)\b([^>]*)>([\s\S]*?)<\/\1>/g)].filter((m) => /class="[^"]*\bbg-accent\b[^"]*\btext-surface\b/.test(m[2])).map((m) => text(m[3]));
}
const header = (html: string) => html.match(/<header\b[\s\S]*?<\/header>/)?.[0] ?? "";
const DESTRUCTIVE = /^(Replace|Delete|Remove|Withdraw|Clear|Turn off|Unlock|Reset|Deactivate|Hide|Retire)\b/i;
const all = (html: string) => {
  const c = controls(html);
  return [...c.buttons, ...c.links, ...c.summaries];
};
/** Every `href` that is a link into one of the firm's own sub-pages, by address, each counted. */
const hrefs = (html: string) => [...html.matchAll(/<a\b[^>]*href="(\/firm[^"#?]*|\/clients[^"#?]*|\/engagements\/roll-forward)"/g)].map((m) => m[1]);

describe("the actions on the firm-level pages, before and after D2", () => {
  const render = async (node: Promise<React.ReactNode>) => new Response((await prerender(await node)).prelude).text();
  const none = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };
  const pages: Record<string, () => Promise<string>> = {
    home: () => render(HomePage(none)),
    clients: () => render(ClientsPage(none)),
    firm: () => render(FirmPage()),
    planning: () => render(PlanningPage()),
    methodology: () => render(MethodologyPage()),
    retention: () => render(RetentionPage()),
    auditLog: () => render(AuditLogPage(none)),
    statementDefaults: () => render(StatementDefaultsPage()),
    team: () => render(TeamPage()),
  };

  beforeAll(async () => {
    db = await openDatabase();
    await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit')", [F]);
    for (const [role, id] of Object.entries(U)) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [id, F, `${role}@x.test`, `Sam ${role}`, role]);
    const partner = as("partner");
    await withFirm(db, F, async (tx) => {
      const client = await repo.createClient(tx, partner, "Falcon Sample Trading LLC");
      await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
    });
  });
  afterAll(async () => {
    await db.close();
  });

  /** The labels each page offers today (main, before the change), by role: page-level and section-level actions. */
  const methodology = ["Record adoption", "Record adoption for this firm", "Edit the wording", "Add a procedure", "Add the procedure", "Hide"];
  const BEFORE: Record<"admin" | "partner" | "preparer", Record<string, string[]>> = {
    admin: {
      home: ["New engagement", "New client", "Roll forward to next year", "Import clients"],
      clients: ["Import clients", "Search"],
      firm: ["Save the period", "Save", "Upload"],
      planning: ["Save the planning settings"],
      methodology,
      auditLog: ["Apply the filters", "Download as Excel", "Download as CSV"],
      statementDefaults: ["Save the statement defaults"],
      team: ["Add a person", "Add person", "Manage", "Reset", "Deactivate", "What each role can do"],
    },
    partner: {
      home: ["New engagement", "New client", "Roll forward to next year", "Import clients"],
      clients: ["Import clients", "Search"],
      planning: ["Save the planning settings"],
      methodology,
      auditLog: ["Apply the filters", "Download as Excel", "Download as CSV"],
      statementDefaults: ["Save the statement defaults"],
      team: ["What each role can do"],
    },
    preparer: { clients: ["Search"], team: ["What each role can do"] },
  };
  /** The firm page's links to its sub-pages as they are on main, each once, by role (a preparer is not shown the audit log or retention). */
  const FIRM_LINKS: Record<"admin" | "partner" | "preparer", string[]> = {
    admin: ["/firm/audit-log", "/firm/methodology", "/firm/planning", "/firm/retention", "/firm/statement-defaults"],
    partner: ["/firm/audit-log", "/firm/methodology", "/firm/planning", "/firm/retention", "/firm/statement-defaults"],
    preparer: ["/firm/methodology", "/firm/planning", "/firm/statement-defaults"],
  };

  for (const role of ["admin", "partner", "preparer"] as const) {
    it(`prints and checks the controls of every page in scope as ${role}`, async () => {
      session = as(role);
      for (const [name, draw] of Object.entries(pages)) {
        // A page a role is not shown answers not-found; it then has no controls to compare.
        const html = await draw().catch((e: unknown) => (String(e).includes("404") ? "" : Promise.reject(e)));
        if (!html) continue;
        const have = all(html);
        for (const label of BEFORE[role][name] ?? []) expect(have.some((h) => h === label || h.startsWith(label)), `${role} ${name}: ${label}`).toBe(true);
        for (const label of primaries(html)) expect(label, `${role} ${name}: a destructive action is never the primary`).not.toMatch(DESTRUCTIVE);
        expect(primaries(header(html)).length, `${role} ${name}: the header has at most one primary`).toBeLessThanOrEqual(1);
        if (name === "firm") expect(hrefs(html).filter((h) => h.startsWith("/firm/")).sort(), `${role} firm: each sub-page link once`).toEqual(FIRM_LINKS[role]);
        if (process.env.PRINT_CONTROLS) appendFileSync(process.env.PRINT_CONTROLS, `${role} ${name} ` + JSON.stringify({ ...controls(html), primaries: primaries(html), hrefs: hrefs(html) }) + "\n");
      }
    }, 120_000);
  }

  it("after D2: the engagements home keeps New engagement as its one filled button; the other three sit under More actions, for an administrator and a partner", async () => {
    for (const role of ["admin", "partner"] as const) {
      session = as(role);
      const html = await pages.home();
      const head = header(html);
      expect(primaries(head), role).toEqual(["New engagement"]);
      const more = head.match(/<details[^>]*>\s*<summary[^>]*>More actions[\s\S]*?<\/details>/)![0];
      expect(more).not.toMatch(/<details[^>]*\sopen/);
      expect([...controls(more).buttons, ...controls(more).links], role).toEqual(["New client", "Roll forward to next year", "Import clients"]);
      expect(more).toContain('aria-controls="create-client"'); // the toggle still names the panel it opens
    }
    // A person who may add a client but not an engagement, with nothing to roll forward, has one action left: it stays a plain button, not a menu of one.
    const lone = renderToStaticMarkup(<EngagementsHeader subtitle="x" importHref="/clients/import" />);
    expect(lone).not.toContain("More actions");
    expect(lone).toContain("Import clients");
  }, 120_000);

  it("after D2: the firm page has one Firm settings card with each sub-page once, and Details keeps the one filled Save", async () => {
    session = as("admin");
    const html = await pages.firm();
    expect(html).toContain("Firm settings");
    expect(primaries(html)).toEqual(["Save"]); // Upload is secondary now
    // The "Details and logo" link has its target on this page.
    expect(html).toContain('href="#firm-details"');
    expect(html).toContain('id="firm-details"');
    // The retention form is where it was.
    expect(controls(html).buttons).toContain("Save the period");
    // The four callouts are gone, so no sub-page is linked twice.
    expect(html).not.toContain("Planning settings page");
  }, 120_000);

  it("after D2: Team makes Add a person the primary fold, and the header link only jumps to it", async () => {
    session = as("admin");
    const html = await pages.team();
    expect(primaries(header(html))).toEqual([]);
    expect(primaries(html)).toContain("Add a person");
    expect(html).toMatch(/<details[^>]*>\s*<summary[^>]*>Add a person/);
    // A person who cannot add people is shown neither.
    session = as("partner");
    expect(primaries(await pages.team())).toEqual([]);
  }, 120_000);

  it("after D2: methodology makes recording adoption the one filled button while not adopted, and withdrawing is never filled", () => {
    const rec = { id: 1, kind: "adopted" as const, version: "1", fingerprint: "f", changeCount: 0, statement: null, note: null, reason: null, by: "Sam partner", at: "2025-01-01" };
    const none = renderToStaticMarkup(<AdoptionSection state={{ kind: "none", withdrawn: null }} history={[]} changeCount={0} version="1" mayEdit />);
    expect(primaries(none)).toContain("Record adoption for this firm");
    const current = renderToStaticMarkup(<AdoptionSection state={{ kind: "current", adoption: rec }} history={[rec]} changeCount={0} version="1" mayEdit />);
    expect(primaries(current)).toEqual([]);
    expect(controls(current).buttons).toContain("Withdraw adoption");
    expect(controls(current).summaries).toContain("Withdraw adoption");
  });
});
