import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PlanningStep } from "../src/ui/audit-view";
import { planningSteps } from "../src/ui/audit-view";
import { ANCHOR_PREFIX_STEP, ANCHOR_STEP, defaultPlanningStep, nextPlanningStep, parseStep, planningHref, planningNavItems, PLANNING_STEP_KEYS, stepOfAnchor } from "../src/ui/planning-steps";

/** Owner decision D3 (2026-12-03): audit planning in four steps, on one route chosen by ?step=. */

const B = "/engagements/11111111-2222-4333-8444-555555555555";
const input = (o: Partial<Parameters<typeof planningSteps>[0]> = {}) => ({ role: "partner" as const, open: true, materialitySet: false, materialityStale: false, areasAssessed: 0, areasTotal: 9, approval: "none" as const, approvalNotReady: null, ...o });
const steps = (o = {}): PlanningStep[] => planningSteps(input(o));

describe("defaultPlanningStep: the step to open when the address names none", () => {
  it("is materiality when nothing is done", () => expect(defaultPlanningStep(steps())).toBe("materiality"));
  it("is materiality when it is set but out of date", () => expect(defaultPlanningStep(steps({ materialitySet: true, materialityStale: true }))).toBe("materiality"));
  it("is risks when materiality is done and the areas are not all assessed", () => expect(defaultPlanningStep(steps({ materialitySet: true, areasAssessed: 3 }))).toBe("risks"));
  it("is approval when materiality and risk are done", () => expect(defaultPlanningStep(steps({ materialitySet: true, areasAssessed: 9 }))).toBe("approval"));
  it("is approval when everything is done, and never the checklists (they run to the end of the audit)", () => {
    const all = defaultPlanningStep(steps({ materialitySet: true, areasAssessed: 9, approval: "current" }));
    expect(all).toBe("approval");
    expect(PLANNING_STEP_KEYS).toContain("programmes");
    expect(all).not.toBe("programmes");
  });
});

describe("planningHref: every link into a section of the planning page", () => {
  it("maps every known anchor to exactly one step, with the section id kept", () => {
    const expected: Record<string, string> = { "acceptance-approval": "materiality", materiality: "materiality", "planning-assistant": "materiality", areas: "risks", checklists: "programmes", "area-programmes": "programmes", approval: "approval", "partner-approvals": "approval", misstatements: "approval" };
    for (const [anchor, step] of Object.entries(expected)) {
      expect(planningHref(B, anchor), anchor).toBe(`${B}/audit?step=${step}#${anchor}`);
      expect(planningHref(B, `#${anchor}`), `#${anchor}`).toBe(`${B}/audit?step=${step}#${anchor}`);
    }
    expect(Object.keys(ANCHOR_STEP).sort()).toEqual(Object.keys(expected).sort());
    // Per-area ids.
    expect(planningHref(B, "suggestions-C5")).toBe(`${B}/audit?step=risks#suggestions-C5`);
    expect(planningHref(B, "significance-C5")).toBe(`${B}/audit?step=risks#significance-C5`);
    expect(ANCHOR_PREFIX_STEP.map(([p]) => p)).toEqual(["suggestions-", "significance-"]);
  });
  it("takes the engagement address or the planning page's own (a link built from the page already ending in /audit)", () => {
    expect(planningHref(`${B}/audit`, "misstatements")).toBe(`${B}/audit?step=approval#misstatements`);
    expect(planningHref(`${B}/`, "areas")).toBe(`${B}/audit?step=risks#areas`);
  });
  it("gives the bare planning page, with no step, for an anchor it does not know or none", () => {
    expect(planningHref(B, "nonsense")).toBe(`${B}/audit`);
    expect(planningHref(B, "suggestions-")).toBe(`${B}/audit`);
    expect(planningHref(B, "")).toBe(`${B}/audit`);
    expect(planningHref(B)).toBe(`${B}/audit`);
    expect(stepOfAnchor("toString")).toBeNull();
  });
  it("is the one table the browser's fallback reads too (both go through stepOfAnchor)", () => {
    for (const anchor of Object.keys(ANCHOR_STEP)) expect(stepOfAnchor(anchor)).toBe(ANCHOR_STEP[anchor]);
    expect(stepOfAnchor("#approval")).toBe("approval");
    expect(readFileSync("src/ui/planning-anchor-fallback.tsx", "utf8")).toContain("stepOfAnchor");
  });
});

describe("the address", () => {
  it("knows the four steps and nothing else", () => {
    for (const k of PLANNING_STEP_KEYS) expect(parseStep(k)).toBe(k);
    for (const bad of [undefined, null, "", "Materiality", "risk", "5", ["materiality"], "materiality "]) expect(parseStep(bad)).toBeNull();
  });
  it("has a Next step after each but the last", () => {
    expect(PLANNING_STEP_KEYS.map(nextPlanningStep)).toEqual(["risks", "programmes", "approval", null]);
  });
});

describe("the step nav's four items", () => {
  const items = (o: Partial<Parameters<typeof planningNavItems>[0]> = {}) => planningNavItems({ steps: steps(), checklistsDone: 12, checklistsTotal: 40, riskApprovalCurrent: false, approvalsCurrent: 0, approvalsTotal: 2, ...o });
  it("has four, in order, each with words for where it stands", () => {
    const i = items();
    expect(i.map((x) => x.key)).toEqual(["materiality", "risks", "programmes", "approval"]);
    expect(i.map((x) => x.text)).toEqual(["Not set", "0 of 9 areas", "12 of 40 steps", "0 of 3 approved"]);
  });
  it("never marks the checklists step done: it shows progress only", () => {
    expect(items({ checklistsDone: 40 })[2].state).toBe("info");
    expect(items({ checklistsDone: 0, checklistsTotal: 0 })[2].text).toBe("No checklists loaded");
  });
  it("shows the approval step as done only when the risk approval and both partner approvals are current", () => {
    expect(items({ riskApprovalCurrent: true, approvalsCurrent: 1 })[3]).toMatchObject({ state: "todo", text: "2 of 3 approved" });
    expect(items({ steps: steps({ approval: "current" }), riskApprovalCurrent: true, approvalsCurrent: 2 })[3]).toMatchObject({ state: "done", text: "3 of 3 approved" });
    expect(items({ steps: steps({ approval: "lapsed" }), approvalsCurrent: 2 })[3].state).toBe("needs_attention");
  });
});

/** The guard: a link into a planning section is built by planningHref, so no other file spells out the anchor. The `id=` of the section itself is allowed. */
describe("guard: no raw link to a planning section", () => {
  const NAMES = ["materiality", "planning-assistant", "areas", "approval", "partner-approvals", "misstatements", "suggestions-", "significance-"];
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : /\.(ts|tsx)$/.test(f) ? [join(dir, f)] : []));
  it("finds a raw #anchor only in the anchor table's own file", () => {
    const re = new RegExp(`#(?:${NAMES.join("|")})`);
    const offenders = walk("src")
      .filter((f) => !f.replace(/\\/g, "/").endsWith("src/ui/planning-steps.ts"))
      .filter((f) => re.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
  it("the guard itself sees a raw link (so it would fail on a new one)", () => {
    expect(new RegExp(`#(?:${NAMES.join("|")})`).test('href="/x/audit#misstatements"')).toBe(true);
  });
});
