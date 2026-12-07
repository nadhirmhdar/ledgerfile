import { prerender } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase, withFirm } from "../src/server/db";
import * as repo from "../src/server/repo";
import * as audit from "../src/server/audit";
import { assignTeam } from "../src/server/engagement-team";
import AuditPage from "../src/app/(app)/engagements/[id]/audit/page";

/**
 * Owner decision D3 (2026-12-03): audit planning split into four steps. Content unchanged; nothing removed.
 * Everything below was read from the audit planning page as it was on main BEFORE the change, for a partner on an open engagement with the audit on.
 * Each must still be on the page: on main, once, on the one page; after the change, on exactly one step (the shared pieces on every step). Invented data throughout.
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

const F = "bbbbbbbb-5050-4000-8000-000000000001";
const U = { partner: "bbbbbbbb-5050-4000-8000-000000000061", reviewer: "bbbbbbbb-5050-4000-8000-000000000062", preparer: "bbbbbbbb-5050-4000-8000-000000000063" };
const as = (role: "partner" | "reviewer" | "preparer"): repo.Session => ({ firmId: F, userId: U[role], role });
const TB = [
  { code: "1000", name: "Bank - current account", closingMinor: 15000000, priorMinor: 10000000 },
  { code: "1200", name: "Trade receivables", closingMinor: 8000000, priorMinor: 7000000 },
  { code: "3000", name: "Share capital", closingMinor: -5000000, priorMinor: -5000000 },
  { code: "4000", name: "Sales", closingMinor: -18000000, priorMinor: -14000000 },
  { code: "5000", name: "Cost of sales", closingMinor: 0, priorMinor: 0 },
];
type T = Parameters<Parameters<typeof withFirm>[2]>[0];
const inTx = <R,>(s: repo.Session, fn: (tx: T) => Promise<R>) => withFirm(db, F, fn);

/** What the page shows, by its words: every section title, every form's button or opening summary, every link, every callout. Each by a fragment of its text. */
export const ITEMS = {
  sectionTitles: ["First: partner accepts the client", "Partner approvals", "Materiality", "Planning assistant", "Risk assessment and programmes", "Partner approval of the risk assessment", "Checklists", "Summary of misstatements", "Other audit work", "Audit setting"],
  controls: ["Revise materiality", "Record a misstatement", "Bring forward last year", "Turn the audit off", "Engagement and representation letters", "Analytical review and ratios", "External confirmations", "Export all test schedules"],
  callouts: ["Methodology content:", "Answer the planning questionnaire"],
};

describe("what is on the audit planning page, as it was on main", () => {
  let id = "";
  const render = async (node: Promise<React.ReactNode>) => new Response((await prerender(await node)).prelude).text();
  const page = (extra: Record<string, string> = {}) => render(AuditPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(extra) } as never));

  beforeAll(async () => {
    db = await openDatabase();
    await db.query("insert into firms (id, name) values ($1, 'Falcon Sample Audit')", [F]);
    for (const [role, uid] of Object.entries(U)) await db.query("insert into users (id, firm_id, email, name, role) values ($1, $2, $3, $4, $5)", [uid, F, `${role}@x.test`, `Sam ${role}`, role]);
    const partner = as("partner");
    await inTx(partner, async (tx) => {
      const client = await repo.createClient(tx, partner, "Falcon Sample Trading LLC");
      const prior = await repo.createEngagement(tx, partner, client, "2024-01-01", "2024-12-31");
      await repo.importTrialBalance(tx, partner, prior, "tb24.xlsx", TB);
      id = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
      await repo.importTrialBalance(tx, partner, id, "tb25.xlsx", TB);
      await repo.approveAllMappings(tx, partner, id);
      await audit.setAuditEnabled(tx, partner, id, true);
      await audit.setMateriality(tx, partner, id, { benchmark: "revenue", percentageBp: 100, performancePct: 75, trivialPct: 5, rationale: "Invented rationale for the planning page tests." });
      await assignTeam(tx, partner, id, { preparerId: U.preparer, reviewerId: U.reviewer, partnerId: U.partner, reportDueOn: null });
    });
  });
  afterAll(async () => {
    await db.close();
  });

  /** A second engagement with the same figures: audit on or off, mapped or not, locked or open. */
  async function another(o: { audit?: boolean; mapped?: boolean; locked?: boolean } = {}): Promise<string> {
    const partner = as("partner");
    const eid = await inTx(partner, async (tx) => {
      const client = await repo.createClient(tx, partner, `Other Trading ${Math.random().toString(36).slice(2, 7)} LLC`);
      const e = await repo.createEngagement(tx, partner, client, "2025-01-01", "2025-12-31");
      if (o.mapped !== false) {
        await repo.importTrialBalance(tx, partner, e, "tb.xlsx", TB);
        await repo.approveAllMappings(tx, partner, e);
      }
      if (o.audit !== false && o.mapped !== false) {
        await audit.setAuditEnabled(tx, partner, e, true);
        await audit.setMateriality(tx, partner, e, { benchmark: "revenue", percentageBp: 100, performancePct: 75, trivialPct: 5, rationale: "Invented rationale for the planning page tests." });
        await assignTeam(tx, partner, e, { preparerId: U.preparer, reviewerId: U.reviewer, partnerId: U.partner, reportDueOn: null });
      }
      return e;
    });
    if (o.locked) await db.query("update engagements set status = 'locked', locked_by = $2, locked_at = now() where id = $1", [eid, U.partner]);
    return eid;
  }
  const pageOf = (eid: string, extra: Record<string, string> = {}) => render(AuditPage({ params: Promise.resolve({ id: eid }), searchParams: Promise.resolve(extra) } as never));
  /** Where the page sends the person, or null when it draws. */
  const redirectOf = async (eid: string, extra: Record<string, string> = {}) => {
    try {
      await pageOf(eid, extra);
      return null;
    } catch (e) {
      const d = (e as { digest?: string }).digest ?? "";
      if (d.startsWith("NEXT_REDIRECT")) return d.split(";")[2];
      throw e;
    }
  };
  /** The page without its step nav, so a step's own words can be told from the nav's labels. */
  const body = (html: string) => html.replace(/<nav aria-label="Planning steps"[\s\S]*?<\/nav>/, "");
  const STEPS = ["materiality", "risks", "programmes", "approval"] as const;
  const TITLES: Record<(typeof STEPS)[number], string[]> = {
    materiality: ["First: partner accepts the client", "Materiality", "Planning assistant"],
    risks: ["Risk assessment and programmes"],
    programmes: ["Checklists", "Area programmes"],
    approval: ["Partner approvals", "Partner approval of the risk assessment", "Summary of misstatements", "Other audit work", "Audit setting"],
  };
  const has = (html: string, title: string) => body(html).includes(`>${title}<`);

  it("has every section, form opener, link and callout", async () => {
    session = as("partner");
    // On main this was one page. It is now four steps (the bare address redirects), so every step is drawn and read together; the next tests check where each thing sits.
    const html = (await Promise.all(["materiality", "risks", "programmes", "approval"].map((step) => page({ step })))).join("");
    for (const word of [...ITEMS.sectionTitles, ...ITEMS.controls, ...ITEMS.callouts]) expect(html.split(word).length - 1, `${word}: on the page at least once`).toBeGreaterThanOrEqual(1);
    // The section anchors are on the page (per-area ones appear only when an area has suggestions or a significance decision).
    for (const a of ["acceptance-approval", "materiality", "planning-assistant", "areas", "approval", "partner-approvals", "misstatements"]) expect(html, `id=${a}`).toContain(`id="${a}"`);
  }, 120_000);

  it("after D3: a bare address and an unknown step are sent to the default step; a known step is drawn, not sent", async () => {
    session = as("partner");
    // Materiality is set and one area in nine is assessed, so the step to open is the risks.
    expect(await redirectOf(id)).toBe(`/engagements/${id}/audit?step=risks`);
    expect(await redirectOf(id, { step: "nonsense" })).toBe(`/engagements/${id}/audit?step=risks`);
    expect(await redirectOf(id, { step: "" })).toBe(`/engagements/${id}/audit?step=risks`);
    for (const step of STEPS) expect(await redirectOf(id, { step }), step).toBeNull();
  }, 120_000);

  it("after D3: each step draws only its own sections", async () => {
    session = as("partner");
    for (const step of STEPS) {
      const html = await page({ step });
      for (const [other, titles] of Object.entries(TITLES)) for (const t of titles) expect(has(html, t), `${step}: ${t}`).toBe(other === step);
    }
  }, 120_000);

  it("after D3: nothing removed: every section, form opener, link and callout is on exactly one step, the shared pieces on every step", async () => {
    session = as("partner");
    const pages = Object.fromEntries(await Promise.all(STEPS.map(async (s) => [s, body(await page({ step: s }))] as const)));
    for (const word of ITEMS.controls) {
      const on = STEPS.filter((s) => pages[s].includes(word));
      expect(on.length, `${word}: on ${on.join(", ")}`).toBe(1);
    }
    for (const word of ITEMS.callouts.filter((w) => w.startsWith("Methodology content:"))) for (const s of STEPS) expect(pages[s], `${s}: ${word}`).toContain(word);
    // The planning questionnaire link belongs to the assistant, on the materiality step.
    expect(STEPS.filter((s) => pages[s].includes("Answer the planning questionnaire"))).toEqual(["materiality"]);
    // Each section id is on its step and only there.
    const where: Record<string, (typeof STEPS)[number]> = { "acceptance-approval": "materiality", materiality: "materiality", "planning-assistant": "materiality", areas: "risks", checklists: "programmes", "area-programmes": "programmes", approval: "approval", "partner-approvals": "approval", misstatements: "approval" };
    for (const [anchor, step] of Object.entries(where)) expect(STEPS.filter((s) => pages[s].includes(`id="${anchor}"`)), anchor).toEqual([step]);
  }, 120_000);

  it("after D3: the step nav has four links in order, one is the current step, and the Next link leads on", async () => {
    session = as("partner");
    for (const [i, step] of STEPS.entries()) {
      const html = await page({ step });
      const nav = html.match(/<nav aria-label="Planning steps"[\s\S]*?<\/nav>/)![0];
      expect([...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(STEPS.map((s) => `/engagements/${id}/audit?step=${s}`));
      expect(nav.match(/aria-current="step"/g)).toHaveLength(1);
      expect(nav.slice(nav.lastIndexOf("<li", nav.indexOf('aria-current="step"')))).toContain(`step=${step}`);
      expect(nav).toContain(`Step ${i + 1}`);
      const next = STEPS[i + 1];
      if (next) expect(html).toContain(`href="/engagements/${id}/audit?step=${next}">`);
      else expect(html).not.toContain("Next: ");
    }
  }, 120_000);

  it("after D3: Turn the audit off is folded, closed by default, and still the danger button", async () => {
    session = as("partner");
    const html = await page({ step: "approval" });
    const fold = html.match(/<details[^>]*>(?:(?!<\/details>)[\s\S])*<summary[^>]*>Turn the audit off<\/summary>[\s\S]*?<\/details>/)![0];
    expect(fold.match(/^<details[^>]*>/)![0]).not.toMatch(/\sopen/);
    const button = fold.match(/<button[^>]*>Turn the audit off<\/button>/)![0];
    expect(button).toContain("text-danger-strong");
    expect(button).not.toContain("bg-accent");
  }, 120_000);

  it("after D3: a locked engagement shows its content read-only on each step", async () => {
    session = as("partner");
    const locked = await another({ locked: true });
    expect(await redirectOf(locked)).toMatch(/\/audit\?step=/);
    const html = Object.fromEntries(await Promise.all(STEPS.map(async (s) => [s, await pageOf(locked, { step: s })] as const)));
    expect(html.materiality).toContain("Overall materiality");
    expect(html.materiality).not.toContain("Revise materiality");
    expect(html.approval).not.toContain("Record a misstatement");
    expect(html.approval).not.toContain("Turn the audit off");
    for (const s of STEPS) expect(html[s]).toContain('aria-label="Planning steps"');
  }, 120_000);

  it("after D3: a preparer is shown the same steps with no form to change materiality", async () => {
    session = as("preparer");
    const html = await page({ step: "materiality" });
    expect(html).toContain('aria-label="Planning steps"');
    expect(html).not.toContain("Revise materiality");
    expect(await page({ step: "approval" })).not.toContain("Turn the audit off");
  }, 120_000);

  it("after D3: with the audit off, or nothing to plan yet, there are no steps and no redirect, as before", async () => {
    session = as("partner");
    const off = await another({ audit: false });
    expect(await redirectOf(off)).toBeNull();
    const offHtml = await pageOf(off);
    expect(offHtml).toContain("This engagement is not being audited");
    expect(offHtml).not.toContain('aria-label="Planning steps"');
    const empty = await another({ mapped: false });
    expect(await redirectOf(empty)).toBeNull();
    const emptyHtml = await pageOf(empty);
    expect(emptyHtml).toContain("Nothing to plan yet");
    expect(emptyHtml).not.toContain('aria-label="Planning steps"');
  }, 120_000);
});
