import { describe, expect, it } from "vitest";
import {
  cleanQuery,
  engagementIdFromPath,
  firmPages,
  flatItems,
  groupsOf,
  latestOnly,
  likeContains,
  moveActive,
  shouldOpenOnKey,
  stateWords,
  type JumpResults,
} from "../src/ui/quick-jump";

const item = (label: string) => ({ label, description: "x", href: `/${label}` });
const some: JumpResults = { pages: [item("p1"), item("p2")], engagements: [item("e1")], clients: [], firm: [item("f1"), item("f2")] };

describe("the text that is searched", () => {
  it("is trimmed, and cut to 100 characters", () => {
    expect(cleanQuery("  falcon  ")).toBe("falcon");
    expect(cleanQuery("a".repeat(150))).toHaveLength(100);
  });
  it("is nothing at all when it is not text", () => {
    for (const bad of [undefined, null, 42, {}, ["a"], true]) expect(cleanQuery(bad)).toBe("");
  });
  it("matches % _ and the escape character literally", () => {
    expect(likeContains("50%")).toBe("%50!%%");
    expect(likeContains("a_b")).toBe("%a!_b%");
    expect(likeContains("a!b")).toBe("%a!!b%");
    expect(likeContains("plain")).toBe("%plain%");
  });
  it("reads the engagement id from the path, and nothing else", () => {
    expect(engagementIdFromPath("/engagements/9d69af57-026d-4d95-8e12-2547123f968b/audit")).toBe("9d69af57-026d-4d95-8e12-2547123f968b");
    expect(engagementIdFromPath("/engagements/roll-forward")).toBe("roll-forward");
    expect(engagementIdFromPath("/clients/abc")).toBeUndefined();
    expect(engagementIdFromPath("/")).toBeUndefined();
  });
  it("says the state of an engagement in words: archived beats locked beats open", () => {
    expect(stateWords("open", false)).toBe("open");
    expect(stateWords("locked", false)).toBe("locked");
    expect(stateWords("locked", true)).toBe("archived");
  });
});

describe("which firm pages each role is shown: the top bar and the account menu, no more", () => {
  const labels = (role: string) => firmPages(role).map((p) => p.label);
  it("a preparer and a reviewer see no Firm, Methodology or Audit log", () => {
    for (const role of ["preparer", "reviewer"]) expect(labels(role)).toEqual(["Engagements", "My work", "Clients", "Team", "Account"]);
  });
  it("a partner sees Methodology and Audit log, but not Firm", () => {
    expect(labels("partner")).toEqual(["Engagements", "My work", "Clients", "Team", "Methodology", "Audit log", "Account"]);
  });
  it("the administrator sees all of them", () => {
    expect(labels("admin")).toEqual(["Engagements", "My work", "Clients", "Team", "Firm", "Methodology", "Audit log", "Account"]);
  });
  it("each goes to the address the top bar links to", () => {
    const hrefs = Object.fromEntries(firmPages("admin").map((p) => [p.label, p.href]));
    expect(hrefs).toEqual({ Engagements: "/", "My work": "/my-work", Clients: "/clients", Team: "/team", Firm: "/firm", Methodology: "/firm/methodology", "Audit log": "/firm/audit-log", Account: "/account" });
  });
});

describe('"/" opens the box', () => {
  it("opens from the page", () => {
    expect(shouldOpenOnKey({ key: "/", target: { tagName: "BODY" } })).toBe(true);
    expect(shouldOpenOnKey({ key: "/" })).toBe(true);
  });
  it("not while typing in a field, a select, a text area or an editable element", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT", "input"]) expect(shouldOpenOnKey({ key: "/", target: { tagName } })).toBe(false);
    expect(shouldOpenOnKey({ key: "/", target: { tagName: "DIV", isContentEditable: true } })).toBe(false);
  });
  it("not with Ctrl, Meta or Alt held, and not for another key", () => {
    expect(shouldOpenOnKey({ key: "/", ctrlKey: true })).toBe(false);
    expect(shouldOpenOnKey({ key: "/", metaKey: true })).toBe(false);
    expect(shouldOpenOnKey({ key: "/", altKey: true })).toBe(false);
    expect(shouldOpenOnKey({ key: "a" })).toBe(false);
    expect(shouldOpenOnKey({ key: "Enter" })).toBe(false);
  });
});

describe("the rows and the active row", () => {
  it("groups appear in order, and empty groups are left out", () => {
    expect(groupsOf(some).map((g) => g.title)).toEqual(["Pages in this engagement", "Engagements", "Firm pages"]);
    expect(flatItems(some).map((i) => i.label)).toEqual(["p1", "p2", "e1", "f1", "f2"]);
  });
  it("the arrows walk the whole list across groups and wrap round", () => {
    expect(moveActive(-1, 5, "ArrowDown")).toBe(0);
    expect(moveActive(1, 5, "ArrowDown")).toBe(2);
    expect(moveActive(4, 5, "ArrowDown")).toBe(0);
    expect(moveActive(0, 5, "ArrowUp")).toBe(4);
    expect(moveActive(-1, 5, "ArrowUp")).toBe(4);
    expect(moveActive(3, 5, "ArrowUp")).toBe(2);
  });
  it("Home and End go to the first and the last row", () => {
    expect(moveActive(3, 5, "Home")).toBe(0);
    expect(moveActive(1, 5, "End")).toBe(4);
  });
  it("with nothing to walk through it stays on none, and another key changes nothing", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) expect(moveActive(-1, 0, key)).toBe(-1);
    expect(moveActive(2, 5, "a")).toBe(2);
  });
});

describe("the latest answer wins", () => {
  it("an older answer arriving after a newer search began is ignored", () => {
    const turns = latestOnly();
    const first = turns.next();
    const second = turns.next();
    expect(turns.accept(first)).toBe(false);
    expect(turns.accept(second)).toBe(true);
  });
  it("an answer for the newest search is kept, and an answer in order is kept", () => {
    const turns = latestOnly();
    const a = turns.next();
    expect(turns.accept(a)).toBe(true);
    const b = turns.next();
    expect(turns.accept(a)).toBe(false);
    expect(turns.accept(b)).toBe(true);
  });
  it("starting the next search (or closing the box) puts any answer on its way out of date", () => {
    const turns = latestOnly();
    const a = turns.next();
    turns.next();
    expect(turns.accept(a)).toBe(false);
  });
});
