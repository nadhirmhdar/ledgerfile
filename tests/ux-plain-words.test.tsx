/**
 * UX slice 1: the glossary and its hints, plain words in place of codes, and the empty states that teach. Invented data only.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GLOSSARY, HELP_DRAFT_LABEL, TERM_BY_ID, TERM_IDS, term } from "../src/domain/glossary";
import { GROUPS } from "../src/domain/groups";
import { derivePlanning, type PlanningAccount } from "../src/domain/planning";
import { clientsEmpty, homeEmpty, lastYearsFile, LAST_YEARS_FILE, myWorkEmpty, noLines, noSchedules } from "../src/ui/empty-states";
import { HelpHint } from "../src/ui/help-hint";
import { Card, PageHeader, Section } from "../src/ui/layout";
import { PlanningAssistant } from "../src/ui/planning-assistant";

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? sources(full) : /\.tsx?$/.test(name) ? [full] : [];
  });
const SRC = sources("src");
const hintsIn = (file: string) => [...readFileSync(file, "utf8").matchAll(/<HelpHint term="([a-z-]+)"/g)].map((m) => m[1]);

describe("the glossary", () => {
  it("has a title, a phrase and a sentence or two for every term, all marked as draft help text", () => {
    expect(GLOSSARY.length).toBeGreaterThanOrEqual(17);
    for (const t of GLOSSARY) {
      expect(t.title.length, t.id).toBeGreaterThan(2);
      expect(t.phrase.length, t.id).toBeGreaterThan(2);
      expect(t.text.length, t.id).toBeGreaterThan(40);
      expect(t.text.split(/(?<=[.!?])\s+/).length, `${t.id} is one or two sentences`).toBeLessThanOrEqual(2);
      expect(t.draft, t.id).toBe(true);
    }
  });

  it("has no duplicate id, title or text, and one entry for every id", () => {
    expect(new Set(GLOSSARY.map((t) => t.id)).size).toBe(GLOSSARY.length);
    expect(new Set(GLOSSARY.map((t) => t.title.toLowerCase())).size).toBe(GLOSSARY.length);
    expect(new Set(GLOSSARY.map((t) => t.text)).size).toBe(GLOSSARY.length);
    expect([...TERM_BY_ID.keys()].sort()).toEqual([...TERM_IDS].sort());
  });

  it("covers the terms of the brief", () => {
    for (const id of ["trial-balance", "mapping", "lead-sheet", "materiality", "performance-materiality", "clearly-trivial", "assertion", "significant-risk", "risk-of-material-misstatement", "procedure", "test-schedule", "tickmark", "sign-off", "lock", "roll-forward", "engagement-quality-review", "working-paper-index"] as const) {
      expect(TERM_BY_ID.has(id), id).toBe(true);
    }
  });

  it("refuses an id that is not in it", () => {
    expect(() => term("nope" as never)).toThrow(/Unknown glossary term/);
  });

  it("is used only with ids it has, and a page names a term once", () => {
    const used = SRC.flatMap((file) => hintsIn(file).map((id) => ({ file, id })));
    expect(used.length).toBeGreaterThanOrEqual(15);
    for (const { file, id } of used) expect(TERM_BY_ID.has(id as never), `${file}: ${id}`).toBe(true);
    for (const file of SRC) {
      const ids = hintsIn(file);
      expect(new Set(ids).size, `${file} repeats a hint`).toBe(ids.length);
    }
  });

  it("puts every term except the one for the engagements list on an engagement page", () => {
    const placed = new Set(SRC.filter((f) => /engagements|ui[\\/](planning-assistant|planning-sections|eq-review)/.test(f)).flatMap(hintsIn));
    for (const id of TERM_IDS) if (id !== "roll-forward") expect(placed.has(id), id).toBe(true);
  });

});

describe("the help hint", () => {
  const html = renderToStaticMarkup(<HelpHint term="trial-balance" />);

  it("is a native disclosure named for the term, closed to start with", () => {
    expect(html).toContain("<details");
    expect(html).not.toMatch(/<details[^>]* open/);
    expect(html).toContain("<summary");
    expect(html).toContain('aria-label="What is a trial balance?"');
    // The "?" itself is hidden from a screen reader, which hears the name instead.
    expect(html).toContain('<span aria-hidden="true">?</span>');
  });

  it("holds the term's own words and ends with the draft label", () => {
    // The page's text is HTML-escaped, so an apostrophe reads as &#x27;.
    const text = term("trial-balance").text.replace(/'/g, "&#x27;");
    expect(html).toContain(text);
    expect(html.indexOf(HELP_DRAFT_LABEL)).toBeGreaterThan(html.indexOf(text));
    expect(html).toContain("Draft help text");
  });

  it("opens to the right place for a hint at the end of a line, and spans the screen on a phone", () => {
    expect(renderToStaticMarkup(<HelpHint term="lock" align="end" />)).toContain("sm:right-0");
    expect(html).toContain("sm:left-0");
    expect(html).toContain("max-sm:inset-x-4");
  });

  it("is named for every term in the glossary", () => {
    for (const t of GLOSSARY) expect(renderToStaticMarkup(<HelpHint term={t.id} />)).toContain(`aria-label="What is ${t.phrase}?"`);
  });
});

describe("where a hint sits", () => {
  it("is beside the heading of a section or card, so the heading's name stays its title", () => {
    const section = renderToStaticMarkup(<Section title="Materiality" hint={<HelpHint term="materiality" />}>x</Section>);
    expect(section).toMatch(/<h2[^>]*>Materiality<\/h2>/);
    expect(section.indexOf("<details")).toBeGreaterThan(section.indexOf("</h2>"));
    const card = renderToStaticMarkup(<Card title="Lead sheets" hint={<HelpHint term="lead-sheet" />}>x</Card>);
    expect(card).toMatch(/<h2[^>]*>Lead sheets<\/h2>/);
    expect(card.indexOf("<details")).toBeGreaterThan(card.indexOf("</h2>"));
  });

  it("never puts a details element inside a paragraph: a description or note that holds a hint is a block", () => {
    const insideParagraph = /<p[\s>](?:(?!<\/p>)[\s\S])*<details/;
    const hint = <HelpHint term="tickmark" />;
    const section = renderToStaticMarkup(<Section title="Lines" description={<>Mark each with a tickmark {hint} and attach evidence.</>}>x</Section>);
    const card = renderToStaticMarkup(<Card title="Lead sheets" description={<>The accounts {hint}</>}>x</Card>);
    const header = renderToStaticMarkup(<PageHeader title="Working paper index" note={<>Every paper on the file. {hint}</>} subtitle="3 papers" />);
    for (const html of [section, card, header]) {
      expect(html).toContain("<details");
      expect(html).not.toMatch(insideParagraph);
    }
    // The hint's own text is blocks too, so the whole panel is valid where it is placed.
    expect(renderToStaticMarkup(hint)).toContain("<div");
  });

  it("changes nothing for a section or card without a hint", () => {
    expect(renderToStaticMarkup(<Section title="Plain">x</Section>)).not.toContain("flex items-center\"><h2");
    expect(renderToStaticMarkup(<Card title="Plain">x</Card>)).not.toContain("<details");
  });
});

describe("plain words in place of codes", () => {
  const acc = (code: string, name: string, groupCode: string, cur: number, pri: number): PlanningAccount => ({ code, name, groupCode, closingMinor: cur * 100, priorMinor: pri * 100 });
  const accounts = [
    acc("4000", "Sales", "REVENUE", -1000000, -900000),
    acc("5000", "Purchases", "COS", 600000, 540000),
    acc("1100", "Trade receivables", "TRADEREC", 200000, 190000),
    acc("1500", "Equipment", "PPE", 350000, 330000),
    acc("1000", "Bank", "CASH", 300000, 280000),
    acc("3000", "Share capital", "CAPITAL", -100000, -100000),
    acc("3200", "Retained earnings", "RETAINED", -400000, -380000),
    acc("6000", "Salaries", "STAFF", 150000, 140000),
    acc("2000", "Trade payables", "TRADEPAY", -250000, -240000),
  ];
  const html = renderToStaticMarkup(<PlanningAssistant derivation={derivePlanning({ accounts })} engagementId="e1" customised={false} settingsHref={null} questionnaireHref="/q" />);
  const links = [...html.matchAll(/<a [^>]*href="\/engagements\/e1\/lead-sheets#ls-([A-Z]+)"[^>]*>([^<]*)<\/a>/g)].map((m) => ({ code: m[1], text: m[2] }));

  it("shows the lead sheet's name, not its code, as the link text on the planning page", () => {
    expect(links.length).toBeGreaterThan(5);
    const byCode = new Map(GROUPS.map((g) => [g.code, g.name]));
    for (const l of links) {
      expect(l.text, `the link to ${l.code}`).toBe(byCode.get(l.code));
      expect(l.text).not.toBe(l.code);
    }
    expect(links.map((l) => l.text)).toContain("Trade and other receivables");
    expect(links.map((l) => l.text)).toContain("Revenue");
  });

  it("separates the names of several lead sheets, so that they do not run together", () => {
    expect(html).toMatch(/<\/a>, <a [^>]*lead-sheets#ls-/);
  });

  it("names each area and assertion in the suggestions, not only its code", () => {
    const visible = html.replace(/<[^>]*>/g, "|");
    expect(visible).toMatch(/C13 Revenue/);
    expect(visible).not.toMatch(/\|C\d+:/);
    expect(visible).not.toMatch(/, (E|C|A|V|R|CO|CL|P): /);
  });

  it("keeps the code in the address, so links and bookmarks work as before", () => {
    expect(html).toContain('href="/engagements/e1/lead-sheets#ls-TRADEREC"');
  });

  it("shows no group code as text anywhere in the assistant", () => {
    const visible = html.replace(/<[^>]*>/g, "|");
    for (const g of GROUPS.filter((g) => g.code.length > 3)) expect(visible, g.code).not.toMatch(new RegExp(`\\|${g.code}\\|`));
  });

  it("has a name different from its code for every group, so a name is never a code again", () => {
    for (const g of GROUPS) expect(g.name).not.toBe(g.code);
  });

  it("calls the prior-year column Last year's file, with Linked or Not linked in the cell", () => {
    expect(LAST_YEARS_FILE).toBe("Last year's file");
    expect(lastYearsFile(true)).toBe("Linked");
    expect(lastYearsFile(false)).toBe("Not linked");
    const page = readFileSync("src/app/(app)/page.tsx", "utf8");
    expect(page).toContain("{LAST_YEARS_FILE}");
    expect(page).toContain("lastYearsFile(");
    for (const file of SRC) expect(readFileSync(file, "utf8"), file).not.toContain("Prior year linked");
  });
});

describe("empty states that teach", () => {
  it("home: says what an engagement is and the first action, by role", () => {
    const partner = homeEmpty({ mayCreateEngagement: true, mayCreateClient: true, clientCount: 0 });
    expect(partner.description).toContain("An engagement is one client's work for one period");
    expect(partner.description).toContain("New client");
    expect(partner.importLink).toBe(true);
    const withClients = homeEmpty({ mayCreateEngagement: true, mayCreateClient: true, clientCount: 3 });
    expect(withClients.description).toContain("New engagement");
    expect(withClients.importLink).toBe(false);
    const reviewer = homeEmpty({ mayCreateEngagement: true, mayCreateClient: false, clientCount: 0 });
    expect(reviewer.description).toContain("A partner adds the client first");
    expect(reviewer.importLink).toBe(false);
    const preparer = homeEmpty({ mayCreateEngagement: false, mayCreateClient: false, clientCount: 0 });
    expect(preparer.description).toContain("A reviewer or partner creates them");
    expect(preparer.description).not.toContain("New engagement");
    expect(preparer.importLink).toBe(false);
  });

  it("My work: a preparer is told who assigns the team; a partner is pointed to the engagements", () => {
    expect(myWorkEmpty({ mayAssign: false }).description).toContain("A partner assigns the team on each engagement.");
    expect(myWorkEmpty({ mayAssign: false }).description).not.toContain("Assign the team");
    expect(myWorkEmpty({ mayAssign: true }).description).toContain("Assign the team on each engagement's Team and settings page");
    expect(myWorkEmpty({ mayAssign: true }).title).toBe(myWorkEmpty({ mayAssign: false }).title);
  });

  it("clients: offers the actions only to someone who can add", () => {
    expect(clientsEmpty({ searching: false, mayAdd: true })).toMatchObject({ title: "No clients yet", actions: true });
    expect(clientsEmpty({ searching: false, mayAdd: true }).description).toContain("New client");
    const preparer = clientsEmpty({ searching: false, mayAdd: false });
    expect(preparer.actions).toBe(false);
    expect(preparer.description).toContain("A partner or the administrator adds clients.");
    expect(clientsEmpty({ searching: true, mayAdd: true })).toMatchObject({ title: "No client matches", actions: false });
  });

  it("test schedules: says what one is, and who starts it", () => {
    expect(noSchedules({ canStart: true })).toContain("A test schedule holds the items tested");
    expect(noSchedules({ canStart: true })).toContain("Start one below.");
    expect(noSchedules({ canStart: false })).not.toContain("Start one below.");
    expect(noLines({ editable: true })).toContain("Import the client's listing above, or add a line.");
    expect(noLines({ editable: false })).toBe("No lines were added to this schedule.");
  });
});
