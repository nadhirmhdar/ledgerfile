import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Disclosure } from "../src/ui/controls";
import { openDetailsAround } from "../src/ui/open-on-hash";
import { UploadForm } from "../src/app/forms";

/** The open-on-hash logic: a link to a folded section opens the section, and the folds around it. A tiny stand-in for the DOM (no browser here). */

class FakeDetails {
  open = false;
  constructor(public parentElement: unknown = null) {}
}
class FakeDiv {
  constructor(public parentElement: unknown = null) {}
}

afterEach(() => vi.unstubAllGlobals());

describe("openDetailsAround", () => {
  it("opens a closed fold that is the target itself", () => {
    vi.stubGlobal("HTMLDetailsElement", FakeDetails);
    const note = new FakeDetails();
    expect(openDetailsAround(note as unknown as Element)).toBe(true);
    expect(note.open).toBe(true);
  });
  it("opens every closed fold around a target inside folds (a note's editor inside its note inside Presentation settings)", () => {
    vi.stubGlobal("HTMLDetailsElement", FakeDetails);
    const outer = new FakeDetails();
    const inner = new FakeDetails(new FakeDiv(outer));
    const target = new FakeDiv(new FakeDiv(inner));
    expect(openDetailsAround(target as unknown as Element)).toBe(true);
    expect(outer.open).toBe(true);
    expect(inner.open).toBe(true);
  });
  it("does nothing, and says so, when everything around the target is already open", () => {
    vi.stubGlobal("HTMLDetailsElement", FakeDetails);
    const d = new FakeDetails();
    d.open = true;
    expect(openDetailsAround(new FakeDiv(d) as unknown as Element)).toBe(false);
  });
});

describe("a fold with an id", () => {
  it("carries the id on the details, so a link to it finds the fold itself (the borrowings amounts)", () => {
    const html = renderToStaticMarkup(
      <Disclosure id="borrowings" summary="Borrowings due within twelve months">
        x
      </Disclosure>,
    );
    expect(html).toMatch(/^<details id="borrowings"/);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
  });
});

describe("replacing the trial balance", () => {
  it("is never the filled button: its preview step is secondary when there are accounts, and primary only for the first import", () => {
    const filled = (html: string) => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].filter((m) => /\bbg-accent\b/.test(m[1])).map((m) => m[2].replace(/<[^>]*>/g, ""));
    expect(filled(renderToStaticMarkup(<UploadForm engagementId="e" hasAccounts />))).toEqual([]);
    expect(filled(renderToStaticMarkup(<UploadForm engagementId="e" hasAccounts={false} />))).toEqual(["Preview the import"]);
  });
});
