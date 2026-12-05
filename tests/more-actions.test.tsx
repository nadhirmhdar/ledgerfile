import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Disclosure } from "../src/ui/controls";
import { MoreActions, closesMenu, moreRowClass } from "../src/ui/more-actions";

/** "More actions" (owner decision D2, 2026-12-03): a native details/summary, so it works as static markup with no script. */

describe("MoreActions", () => {
  const html = renderToStaticMarkup(
    <MoreActions>
      <a href="/x/export" className={moreRowClass}>
        Download (Excel)
      </a>
      {false}
      {null}
      <form action="/x">
        <button className={moreRowClass}>Bring forward from last year</button>
      </form>
    </MoreActions>,
  );

  it("is a details with a summary named 'More actions', closed by default", () => {
    expect(html).toMatch(/^<details[^>]*>\s*<summary[^>]*>More actions/);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(html).toContain("aria-hidden"); // the chevron is decoration; the words name the button
  });
  it("is styled as a secondary button, not as the filled primary", () => {
    const summary = html.match(/<summary[^>]*class="([^"]*)"/)![1];
    expect(summary).toContain("border-border-control");
    expect(summary).not.toContain("bg-accent");
  });
  it("holds its links and forms unchanged, each in its own row, and drops what is falsy", () => {
    expect(html).toContain('<a href="/x/export"');
    expect(html).toContain("Download (Excel)");
    expect(html).toContain('<form action="/x">');
    expect(html).toContain("Bring forward from last year");
    expect(html.match(/<li>/g)).toHaveLength(2);
  });
  it("is not drawn at all when nothing is in it", () => {
    expect(renderToStaticMarkup(<MoreActions>{false}{null}</MoreActions>)).toBe("");
  });
  it("keeps the panel inside a phone screen and under its button", () => {
    expect(html).toContain("w-[min(20rem,calc(100vw-2rem))]");
    // On a phone the panel spans the screen under its button, wherever the button sits in a wrapped row of actions.
    expect(html).toContain("max-sm:inset-x-4");
    expect(html).toMatch(/class="[^"]*\brelative\b/);
  });
});

describe("Disclosure as the fold, and as the primary", () => {
  it("is the plain, secondary fold by default and is closed", () => {
    const html = renderToStaticMarkup(<Disclosure summary="Bring forward last year's schedules">x</Disclosure>);
    expect(html).not.toContain("<details open");
    expect(html).toMatch(/<summary[^>]*border-border-control/);
    expect(html).not.toContain("bg-accent");
  });
  it("is the filled primary while closed, and plain once open, when it is the page's one thing to do", () => {
    const html = renderToStaticMarkup(<Disclosure summary="Add a confirmation" primary>x</Disclosure>);
    expect(html).toMatch(/<summary[^>]*bg-accent/);
    expect(html).toContain("group-open/disclosure:bg-surface");
  });
});

describe("which clicks close the More menu", () => {
  // No DOM in these tests: a stand-in element whose closest() answers the selector the way a browser would for a link, a type="button" button or a submit button.
  const el = (tag: string, type?: string) => {
    const fake: { closest: (sel: string) => unknown } = {
      closest: () => null,
    };
    return Object.assign(fake, { closest: (sel: string) => (sel.split(",").map((x) => x.trim()).some((x) => (x === tag && tag === "a") || (x === 'button[type="button"]' && tag === "button" && type === "button")) ? fake : null) });
  };
  it("closes for a link and for a type=button row, and stays open for a submit button", () => {
    expect(closesMenu(el("a"))).toBe(true);
    expect(closesMenu(el("button", "button"))).toBe(true);
    expect(closesMenu(el("button", "submit"))).toBe(false);
    expect(closesMenu(el("button"))).toBe(false);
    expect(closesMenu(null)).toBe(false);
  });
});
