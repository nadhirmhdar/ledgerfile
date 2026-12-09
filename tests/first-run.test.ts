import { describe, expect, it } from "vitest";
import type { Role } from "../src/domain/signoff";
import { firmQualifies, firstRunCookie, firstRunItems, mayAddSample, SAMPLE_STAYS, showBringBack, showChecklist, type FirstRunState } from "../src/ui/first-run";

const ROLES: Role[] = ["preparer", "reviewer", "partner", "admin"];
const fresh = (role: Role, o: Partial<FirstRunState> = {}): FirstRunState => ({ role, activePeople: 1, defaultsSaved: false, realClients: 0, sampleExists: false, realEngagements: 0, ...o });
const item = (s: FirstRunState, key: string) => firstRunItems(s).find((i) => i.key === key)!;

describe("the five steps, in order, each worked out from what the firm has", () => {
  it("lists them in order", () => {
    expect(firstRunItems(fresh("admin")).map((i) => [i.key, i.title])).toEqual([
      ["team", "Add your team"],
      ["defaults", "Set your firm's defaults"],
      ["clients", "Add or import your clients"],
      ["sample", "Add a sample engagement to practise on"],
      ["engagement", "Start your first engagement"],
    ]);
  });
  it("a new firm has nothing done", () => {
    expect(firstRunItems(fresh("admin")).map((i) => i.done)).toEqual([false, false, false, false, false]);
  });
  it("each step is done on its own fact, not before", () => {
    expect(item(fresh("admin", { activePeople: 2 }), "team").done).toBe(true);
    expect(item(fresh("admin", { activePeople: 1 }), "team").done).toBe(false);
    expect(item(fresh("admin", { defaultsSaved: true }), "defaults").done).toBe(true);
    expect(item(fresh("admin", { realClients: 1 }), "clients").done).toBe(true);
    expect(item(fresh("admin", { sampleExists: true }), "sample").done).toBe(true);
    expect(item(fresh("admin", { realEngagements: 1 }), "engagement").done).toBe(true);
  });
  it("the sample alone does not count as a client or an engagement of the firm's own", () => {
    const s = fresh("admin", { sampleExists: true });
    expect(item(s, "clients").done).toBe(false);
    expect(item(s, "engagement").done).toBe(false);
  });
  it("only the sample step is optional, and it is marked so", () => {
    expect(firstRunItems(fresh("admin")).filter((i) => i.optional).map((i) => i.key)).toEqual(["sample"]);
  });
});

describe("who gets a link or a button, and who reads who does it", () => {
  it("the administrator gets a link for each step and the sample button", () => {
    const items = firstRunItems(fresh("admin"));
    expect(items.map((i) => i.href)).toEqual(["/team", "/firm", "/clients", null, null]);
    expect(item(fresh("admin"), "sample").button).toBe("sample");
  });
  it("a partner cannot add people, so reads who does", () => {
    const team = item(fresh("partner"), "team");
    expect(team.href).toBeNull();
    expect(team.note).toBe("The administrator adds people to the firm.");
    expect(item(fresh("partner"), "clients").href).toBe("/clients");
    expect(item(fresh("partner"), "sample").button).toBe("sample");
  });
  it("a preparer and a reviewer get information only: no link to act, no sample button", () => {
    for (const role of ["preparer", "reviewer"] as Role[]) {
      for (const i of firstRunItems(fresh(role))) {
        expect(i.href, `${role} ${i.key}`).toBeNull();
        expect(i.button, `${role} ${i.key}`).toBeNull();
        expect(i.note.length).toBeGreaterThan(10);
      }
    }
    expect(item(fresh("preparer"), "engagement").note).toBe("A reviewer or partner starts it.");
    expect(item(fresh("reviewer"), "engagement").note).toBe("Choose New engagement at the top of this page.");
    expect(item(fresh("preparer"), "sample").note).toBe("A partner or the administrator can add it.");
  });
  it("a reviewer and a preparer get no link on the team or the defaults step", () => {
    for (const role of ["reviewer", "preparer"] as Role[]) {
      expect(item(fresh(role), "team").href, role).toBeNull();
      expect(item(fresh(role), "defaults").href, role).toBeNull();
    }
    expect(item(fresh("partner"), "defaults").href).toBe("/firm");
  });
  it("there is no sample button once the sample is there", () => {
    expect(item(fresh("admin", { sampleExists: true }), "sample").button).toBeNull();
  });
  it("the sample is offered to the roles that may add a client and an engagement: a partner and the administrator", () => {
    expect(ROLES.filter(mayAddSample)).toEqual(["partner", "admin"]);
  });
  it("the confirmation says plainly who can remove the sample, and until when", () => {
    expect(SAMPLE_STAYS).toContain("A partner or the administrator can remove them later, as long as no work, confirmation, approval or opinion has been recorded on them and no file has been added.");
    expect(SAMPLE_STAYS).toContain("invented client with two engagements");
  });
});

describe("when the checklist shows", () => {
  it("shows for a new firm and for a firm with only the sample", () => {
    expect(showChecklist(fresh("admin"), false)).toBe(true);
    expect(showChecklist(fresh("admin", { sampleExists: true }), false)).toBe(true);
  });
  it("never shows once the firm has an engagement of its own, dismissed or not", () => {
    const real = fresh("admin", { realEngagements: 1 });
    expect(firmQualifies(real)).toBe(false);
    expect(showChecklist(real, false)).toBe(false);
    expect(showChecklist(real, true)).toBe(false);
    expect(showBringBack(real, true)).toBe(false);
  });
  it("hidden by the person: no checklist, and the small link to bring it back", () => {
    expect(showChecklist(fresh("admin"), true)).toBe(false);
    expect(showBringBack(fresh("admin"), true)).toBe(true);
    expect(showBringBack(fresh("admin"), false)).toBe(false);
  });
  it("the cookie is named for the person, so another account in the same browser still sees it", () => {
    expect(firstRunCookie("u1")).not.toBe(firstRunCookie("u2"));
    expect(firstRunCookie("11111111-1111-4111-8111-111111111111")).toMatch(/^lf_firstrun_[0-9a-f-]+$/);
  });
});
