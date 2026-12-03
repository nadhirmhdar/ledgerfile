import { appendFileSync } from "node:fs";
import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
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
    statements: ["Download as PDF", "Download as Word", "Save the currency", "Edit", "Statement of financial position", "Statement of changes in equity", "Statement of cash flows"],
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

  it("after D2: the statements page keeps one filled button, the rest sits under More actions or a closed fold", async () => {
    await as((tx) => audit.setAuditEnabled(tx, partner, id, true));
    const html = await render(StatementsPage(params()));
    const head = header(html);
    // The PDF is what the page is for; Word and the auditor's report move under More actions (the audit is on, so there are two).
    expect(controls(head).links).toContain("Download as PDF");
    expect(head).toContain("More actions");
    const more = html.match(/<details[^>]*>\s*<summary[^>]*>More actions[\s\S]*?<\/details>/)![0];
    expect(controls(more).links).toEqual(expect.arrayContaining(["Download as Word", "Auditor's report"]));
    // While a check is open the checks lead and the download is not filled; with every check passing it is.
    const checksOpen = /Checks to put right|Needs attention/.test(html);
    expect(primaries(head).includes("Download as PDF")).toBe(!checksOpen);
    // Presentation settings: closed by default, with the currency and the rounding inside it.
    const at = html.indexOf("Presentation settings</summary>");
    expect(at).toBeGreaterThan(0);
    const fold = html.slice(at, html.indexOf("Jump to a statement", at));
    expect(html.slice(html.lastIndexOf("<details", at), at)).not.toMatch(/\sopen/);
    expect(fold).toContain("Whole units");
    expect(fold).toContain("Exact");
    expect(fold).toContain("Save the currency"); // the currency form is directly inside, not a second fold
    // Every note is a closed fold, and its editor is only a button inside it until it is pressed.
    for (const m of html.matchAll(/<details[^>]*id="note-\d+"[^>]*>/g)) expect(m[0], "a note starts closed").not.toMatch(/\sopen/);
  }, 120_000);

  it("anchors: every in-page link on the statements and lead sheets pages points at an element that is there", async () => {
    for (const draw of [() => render(StatementsPage(params())), () => render(LeadSheetsPage(params()))]) {
      const html = await draw();
      const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
      const hrefs = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
      expect(hrefs.length).toBeGreaterThan(0);
      for (const h of hrefs) expect(ids.has(h), `#${h} has a target`).toBe(true);
    }
    // The fixed anchors a check or another page links to: statements and notes are folds that OpenOnHash opens.
    const html = await render(StatementsPage(params()));
    for (const a of ["sfp", "sci", "notes", "note-1"]) expect(html).toContain(`id="${a}"`);
  }, 120_000);

  it("after D2: the trial balance keeps the bulk accept as its one filled button and folds the assistant; replacing is never filled", async () => {
    const html = await render(TrialBalancePage(params()));
    expect(primaries(html)).toEqual(["Accept all 5 suggestions", "All 5"]);
    const assistant = html.match(/<details[^>]*>\s*<summary[^>]*>Mapping assistant[\s\S]*?<\/details>/)![0];
    expect(assistant.match(/^<details[^>]*>/)![0]).not.toMatch(/\sopen/);
    expect(controls(assistant).buttons).toContain("Suggest again");
    expect(html).toMatch(/<summary[^>]*>Replace the trial balance/);
  }, 120_000);

  it("after D2: the review page's repeated per-point button is not filled", async () => {
    const html = await render(ReviewPage(params()));
    expect(primaries(html)).toEqual(["Raise point"]);
  }, 120_000);
});
