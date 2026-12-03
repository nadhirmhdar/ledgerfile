import { appendFileSync } from "node:fs";
import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import * as confirmations from "../src/server/confirmations";
import * as requests from "../src/server/client-requests";
import * as schedules from "../src/server/test-schedules";
import { AREAS } from "../src/domain/audit";
import OverviewPage from "../src/app/(app)/engagements/[id]/page";
import AreaPage from "../src/app/(app)/engagements/[id]/audit/[area]/page";
import SchedulePage from "../src/app/(app)/engagements/[id]/audit/[area]/schedules/[scheduleId]/page";
import ConfirmationsPage from "../src/app/(app)/engagements/[id]/audit/confirmations/page";
import RequestsPage from "../src/app/(app)/engagements/[id]/requests/page";
import JournalsPage from "../src/app/(app)/engagements/[id]/audit/journals/page";
import AnalyticsPage from "../src/app/(app)/engagements/[id]/audit/analytics/page";
import PapersPage from "../src/app/(app)/engagements/[id]/papers/page";
import LettersPage from "../src/app/(app)/engagements/[id]/audit/letters/page";
import ReportPage from "../src/app/(app)/engagements/[id]/audit/report/page";
import IndexPage from "../src/app/(app)/engagements/[id]/index/page";

/**
 * Owner decision D2 (2026-12-03): one primary action per page, secondary actions under "More actions", rare options folded. Nothing removed.
 * Every page-level and section-level action below was read from the page as it was on main BEFORE the change; each must still be on the page, for a
 * partner on an open engagement, whether it now sits in the open or inside a "More actions" menu or a fold. Invented data throughout.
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

const F = "bbbbbbbb-4a4a-4000-8000-000000000001";
const partner: repo.Session = { firmId: F, userId: "bbbbbbbb-4a4a-4000-8000-000000000061", role: "partner" };
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 1500000, priorMinor: 1200000 },
  { code: "1200", name: "Trade receivables", closingMinor: 800000, priorMinor: 700000 },
  { code: "3000", name: "Share capital", closingMinor: -500000, priorMinor: -500000 },
  { code: "4000", name: "Sales", closingMinor: -1800000, priorMinor: -1400000 },
  { code: "5000", name: "Cost of sales", closingMinor: 0, priorMinor: 0 },
];
type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const as = <R,>(fn: (tx: T) => Promise<R>) => withFirm(db, F, fn);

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
/** The controls drawn as the filled primary (see buttonClass), by their words: buttons, links and fold-out summaries. */
export function primaries(html: string): string[] {
  const text = (s: string) => s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  return [...html.matchAll(/<(button|a|summary)\b([^>]*)>([\s\S]*?)<\/\1>/g)].filter((m) => /class="[^"]*\bbg-accent\b[^"]*\btext-surface\b/.test(m[2])).map((m) => text(m[3]));
}
/** What is in the page header, where the page's actions sit. */
const header = (html: string) => html.match(/<header\b[\s\S]*?<\/header>/)?.[0] ?? "";
const DESTRUCTIVE = /^(Replace|Delete|Remove|Withdraw|Clear|Turn off|Unlock)\b/i;
const all = (html: string) => {
  const c = controls(html);
  return [...c.buttons, ...c.links, ...c.summaries];
};

describe("the actions on the engagement pages, before and after D2", () => {
  let id = "";
  let area = "";
  let scheduleId = "";
  const render = async (node: Promise<React.ReactNode>) => new Response((await prerender(await node)).prelude).text();
  const params = () => ({ params: Promise.resolve({ id, area, scheduleId }), searchParams: Promise.resolve({}) });

  beforeAll(async () => {
    db = await openDatabase();
    await db.query("insert into firms (id, name) values ($1, 'Firm')", [F]);
    await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, 'p@x.test', 'Pia Partner', 'partner')", [partner.userId, F]);
    session = partner;
    area = AREAS.find((a) => a.groups.length > 0)!.code;
    await as(async (tx) => {
      const client = await repo.createClient(tx, partner, "Falcon Sample Trading LLC");
      const prior = await repo.createEngagement(tx, partner, client, "2024-01-01", "2024-12-31");
      await repo.importTrialBalance(tx, partner, prior, "tb24.xlsx", TB);
      id = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
      await repo.importTrialBalance(tx, partner, id, "tb25.xlsx", TB);
      await repo.approveAllMappings(tx, partner, id);
      await audit.setAuditEnabled(tx, partner, id, true);
      await confirmations.addConfirmation(tx, partner, id, { kind: "bank", partyName: "Sample Bank PJSC", bookMinor: 1500000 });
      await requests.addRequest(tx, partner, id, { description: "Bank statements for December" });
      scheduleId = await schedules.createSchedule(tx, partner, id, { areaCode: area, groupCode: null, title: "Receivables listing" });
    });
  });
  afterAll(async () => {
    await db.close();
  });

  /** The labels each page offers today (main, before the change). The first three groups are page-level, the rest section-level. */
  // The fold-out titled "Set up the list" on the requests page is gone: its two actions are now rows under More actions, which this list still requires.
  const BEFORE: Record<string, string[]> = {
    overview: ["Go to planning", "Team and settings"],
    area: ["Start a schedule", "Bring forward last year's schedules"],
    schedule: ["Download (Excel)", "Import a listing from the client", "Save", "Review this schedule", "Delete this schedule"],
    confirmations: ["Download (Excel)", "Add a confirmation", "Add", "Bring forward from last year"],
    requests: ["Download as Excel", "Add request", "Add the standard requests", "Bring forward last year's requests"],
    journals: ["Import the journal listing"],
    analytics: [],
    papers: ["Upload a file"],
    letters: ["Download engagement letter (Word)", "Download representation letter (Word)"],
    report: ["Record the opinion"],
    index: ["Download index (Excel)", "Download", "Search"],
  };

  it("prints the controls of every page in scope (for the PR's before and after counts)", async () => {
    const pages: Record<string, () => Promise<string>> = {
      overview: () => render(OverviewPage(params())),
      area: () => render(AreaPage(params())),
      schedule: () => render(SchedulePage(params())),
      confirmations: () => render(ConfirmationsPage(params())),
      requests: () => render(RequestsPage(params())),
      journals: () => render(JournalsPage(params())),
      analytics: () => render(AnalyticsPage(params())),
      papers: () => render(PapersPage(params())),
      letters: () => render(LettersPage(params())),
      report: () => render(ReportPage(params())),
      index: () => render(IndexPage(params())),
    };
    for (const [name, draw] of Object.entries(pages)) {
      const html = await draw();
      const have = all(html);
      for (const label of BEFORE[name]) expect(have, `${name}: ${label}`).toContain(label);
      if (name === "confirmations" || name === "requests") expect(have, `${name}: its secondary actions sit under More actions`).toContain("More actions");
      // One filled primary at the top of the page, and never a destructive one anywhere on it.
      expect(primaries(header(html)).length, `${name}: the header has at most one primary`).toBeLessThanOrEqual(1);
      for (const label of primaries(html)) expect(label, `${name}: a destructive action is never the primary`).not.toMatch(DESTRUCTIVE);
      if (process.env.PRINT_CONTROLS) appendFileSync(process.env.PRINT_CONTROLS, name + " " + JSON.stringify(controls(html)) + "\n");
    }
  }, 120_000);
});
