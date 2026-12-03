import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildHomeModel, type HomeInput } from "../src/ui/engagement-home";
import { EngagementProgress } from "../src/ui/engagement-progress";
import { engagementRelativePath, STAGE_OF_TAB, stageForPath } from "../src/ui/engagement-stages";
import { NAV_GROUPS } from "../src/ui/engagement-nav";
import type { Role } from "../src/domain/signoff";

const ID = "22222222-2222-4222-8222-222222222222";
const ROOT = path.join(__dirname, "..", "src", "app", "(app)", "engagements", "[id]");

/** Every page.tsx under the engagement folder, as the path it is served at relative to the engagement ("" for the overview). */
function routes(dir = ROOT, rel = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...routes(full, `${rel}/${name}`));
    else if (name === "page.tsx") out.push(rel);
  }
  return out;
}
/** A dynamic segment filled with an invented value. */
const concrete = (r: string) => r.replace("[area]", "C5").replace("[scheduleId]", "33333333-3333-4333-8333-333333333333");

function input(role: Role, o: Partial<HomeInput> = {}): HomeInput {
  return {
    engagementId: ID,
    role,
    status: "open",
    lockedByName: null,
    lockedAt: null,
    accounts: { total: 40, unmapped: 0, toAccept: 0 },
    audit: { enabled: true, materialitySet: true, materialityStale: false, areas: [{ assessed: true, procedures: 4, completed: 4, unreviewed: 0, schedules: 0, schedulesToFinish: 0 }], approval: "none", approvalNotReady: null },
    review: { leadSheets: [{ prepared: true, reviewed: true }], openPoints: 0, ready: false, blockers: ["Audit: the partner has not approved the risk assessment."] },
    papers: { total: 2, reviewed: 2 },
    requests: { total: 0, open: 0, overdue: 0, received: 0, notApplicable: 0 },
    confirmations: { total: 0, notSent: 0, awaitingReply: 0, agreed: 0, differs: 0, noReply: 0, prepared: 0, reviewed: 0 },
    ...o,
  };
}
const draw = (i: HomeInput, current?: "setup" | "plan" | "fieldwork" | "review" | "finish" | null) => {
  const m = buildHomeModel(i);
  return renderToStaticMarkup(<EngagementProgress engagementId={ID} stages={m.stages} nextStep={m.nextStep} locked={m.locked} current={current} />);
};

describe("the page-to-stage table", () => {
  it("has a stage for every section of the side menu, and none for Home", () => {
    const keys = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.key)).sort();
    expect(Object.keys(STAGE_OF_TAB).sort()).toEqual(keys);
    expect(STAGE_OF_TAB.home).toBeNull();
    for (const k of keys) if (k !== "home") expect(STAGE_OF_TAB[k as keyof typeof STAGE_OF_TAB], k).not.toBeNull();
  });
  it("maps every engagement route to exactly one stage, or is the overview", () => {
    const found = routes();
    expect(found).toContain("");
    expect(found.length).toBeGreaterThan(10);
    for (const r of found) {
      if (r === "") expect(stageForPath(""), "overview").toBeNull();
      else expect(stageForPath(concrete(r)), `${r} has no stage: add it to STAGE_OF_TAB`).not.toBeNull();
    }
  });
  it("puts the pages in the stages the brief names", () => {
    const at = (p: string) => stageForPath(p);
    expect([at("/team"), at("/trial-balance"), at("/lead-sheets"), at("/journals")]).toEqual(["setup", "setup", "setup", "setup"]);
    expect([at("/audit"), at("/audit/questionnaire")]).toEqual(["plan", "plan"]);
    expect([at("/audit/C5"), at("/audit/C5/schedules/abc"), at("/audit/confirmations"), at("/audit/journals"), at("/audit/analytics"), at("/requests"), at("/papers")]).toEqual(Array(7).fill("fieldwork"));
    expect(at("/review")).toBe("review");
    expect([at("/statements"), at("/index"), at("/audit/letters"), at("/audit/report")]).toEqual(Array(4).fill("finish"));
    expect(at("/nowhere")).toBeNull();
    expect(at("/audit/")).toBe("plan");
  });
  it("reads the path inside one engagement only", () => {
    expect(engagementRelativePath(`/engagements/${ID}`, ID)).toBe("");
    expect(engagementRelativePath(`/engagements/${ID}/audit/C5`, ID)).toBe("/audit/C5");
    expect(engagementRelativePath(`/engagements/other/audit`, ID)).toBeNull();
    expect(engagementRelativePath(null, ID)).toBeNull();
  });
});

describe("EngagementProgress", () => {
  it("is a navigation with the five stages in order, each a link, with the status in words", () => {
    const html = draw(input("partner"));
    expect(html).toContain('<nav aria-label="Engagement progress"');
    const titles = [...html.matchAll(/text-sm font-semibold text-ink">([^<]+)</g)].map((m) => m[1]);
    expect(titles).toEqual(["Set up", "Plan", "Fieldwork", "Review", "Finish"]);
    const links = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);
    expect(links.slice(0, 5)).toEqual(buildHomeModel(input("partner")).stages.map((s) => s.href));
    expect(html).toMatch(/Done/);
    expect(html).toMatch(/Step 1/);
    // Ordered list, and the next-step link comes after the five stages.
    expect(html).toMatch(/<ol[^>]*>[\s\S]*<\/ol>/);
    expect(links.length).toBe(6);
  });
  it("marks the current stage, and only that one, with aria-current", () => {
    const html = draw(input("partner"), "fieldwork");
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="step"[^>]*>[\s\S]*?Fieldwork[\s\S]*?You are here/);
    expect(html.match(/You are here/g)).toHaveLength(1);
    expect(draw(input("partner"), null)).not.toContain("aria-current");
    // With no browser address (here) nothing is marked.
    expect(draw(input("partner"))).not.toContain("aria-current");
  });
  it("offers 'Next for you' as a link for a step the person can do", () => {
    const html = draw(input("partner"));
    expect(html).toContain("Next for you: ");
    expect(html).toMatch(/<a [^>]*href="[^"]*\/audit"[^>]*>Approve the risk assessment<\/a>/);
    expect(html).not.toContain("Waiting for");
  });
  it("says who a step waits on, with no link, when it is not for this person", () => {
    const html = draw(input("preparer"));
    expect(html).toContain("Waiting for a partner to approve the risk assessment.");
    expect(html).not.toContain("Next for you");
    expect(html.match(/<a /g)).toHaveLength(5);
  });
  it("gives a preparer and a partner different steps from the same file", () => {
    const prep = buildHomeModel(input("preparer")).nextStep!;
    const partner = buildHomeModel(input("partner")).nextStep!;
    expect(prep.kind).toBe("waiting");
    expect(partner.kind).toBe("action");
    expect(partner.title).toBe("Approve the risk assessment");
  });
  it("shows the person's own step and what is ahead of it", () => {
    const i = input("reviewer", { audit: { ...input("reviewer").audit, approval: "none", materialitySet: false }, review: { ...input("reviewer").review, leadSheets: [{ prepared: false, reviewed: false }] } });
    const html = draw(i);
    expect(html).toContain("Next for you: ");
  });
  it("shows the lock line and no next step on a locked file", () => {
    const html = draw(input("partner", { status: "locked", lockedByName: "Pat Partner", lockedAt: "2026-03-01" }));
    expect(html).toContain("Locked on 2026-03-01 by Pat Partner.");
    expect(html).not.toContain("Next for you");
    expect(html).not.toContain("Waiting for");
    expect(html.match(/<a /g)).toHaveLength(5);
  });
});
