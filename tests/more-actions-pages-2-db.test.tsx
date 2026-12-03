import { appendFileSync } from "node:fs";
import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import TrialBalancePage from "../src/app/(app)/engagements/[id]/trial-balance/page";
import LeadSheetsPage from "../src/app/(app)/engagements/[id]/lead-sheets/page";
import StatementsPage from "../src/app/(app)/engagements/[id]/statements/page";
import ReviewPage from "../src/app/(app)/engagements/[id]/review/page";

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

const F = "bbbbbbbb-4b4b-4000-8000-000000000001";
const partner: repo.Session = { firmId: F, userId: "bbbbbbbb-4b4b-4000-8000-000000000061", role: "partner" };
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

describe("the actions on the trial balance, lead sheets, statements and review pages, before and after D2", () => {
  let id = "";
  const render = async (node: Promise<React.ReactNode>) => new Response((await prerender(await node)).prelude).text();
  const params = () => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) });

  beforeAll(async () => {
    db = await openDatabase();
    await db.query("insert into firms (id, name) values ($1, 'Firm')", [F]);
    await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, 'p@x.test', 'Pia Partner', 'partner')", [partner.userId, F]);
    session = partner;
    await as(async (tx) => {
      const client = await repo.createClient(tx, partner, "Falcon Sample Trading LLC");
      const prior = await repo.createEngagement(tx, partner, client, "2024-01-01", "2024-12-31");
      await repo.importTrialBalance(tx, partner, prior, "tb24.xlsx", TB);
      id = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
      await repo.importTrialBalance(tx, partner, id, "tb25.xlsx", TB);
    });
  });
  afterAll(async () => {
    await db.close();
  });

  /** The labels each page offers today (main, before the change): page-level and section-level actions, for a partner on an open engagement. */
  const BEFORE: Record<string, string[]> = {
    trialBalance: ["Accept all 5 suggestions", "Suggest again", "Search", "Accept 1000 Bank - current account", "Replace the trial balance", "Preview the replacement", "Open the lead sheets"],
    leadSheets: ["Download as Excel"],
    statements: ["Download as PDF", "Download as Word", "Change the currency", "Save the currency", "Edit", "Statement of financial position", "Statement of changes in equity", "Statement of cash flows"],
    review: ["Sign as prepared", "Raise a review point", "Raise point"],
  };
  /** Words that must stay on the page, though the control that carries them is a chip (a link drawn as a pill), not a button. */
  const WORDS: Record<string, string[]> = {
    trialBalance: ["Filter accounts", "To map", "To check", "Mapped"],
    leadSheets: [],
    statements: ["Exact", "Whole units", "Presentation currency"],
    review: [],
  };

  it("prints the controls of every page in scope (for the PR's before and after counts)", async () => {
    const pages: Record<string, () => Promise<string>> = {
      trialBalance: () => render(TrialBalancePage(params())),
      leadSheets: () => render(LeadSheetsPage(params())),
      statements: () => render(StatementsPage(params())),
      review: () => render(ReviewPage(params())),
    };
    for (const [name, draw] of Object.entries(pages)) {
      const html = await draw();
      const have = all(html);
      for (const label of BEFORE[name]) expect(have.some((h) => h === label || h.startsWith(label)), `${name}: ${label}`).toBe(true);
      for (const word of WORDS[name]) expect(html.includes(word), `${name}: ${word}`).toBe(true);
      for (const label of primaries(html)) expect(label, `${name}: a destructive action is never the primary`).not.toMatch(DESTRUCTIVE);
      expect(primaries(header(html)).length, `${name}: the header has at most one primary`).toBeLessThanOrEqual(1);
      if (process.env.PRINT_CONTROLS) appendFileSync(process.env.PRINT_CONTROLS, name + " " + JSON.stringify({ ...controls(html), primaries: primaries(html), headerPrimaries: primaries(header(html)) }) + "\n");
    }
  }, 120_000);
});
