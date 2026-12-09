import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { Document, Packer, Paragraph } from "docx";
import { arabicSpans, textRuns } from "../src/server/docx-text";
import { buildStatementsDocx } from "../src/server/statements-docx";
import { buildLetterDocx } from "../src/server/letters-docx";
import { ARABIC_ACCOUNT, ARABIC_CLIENT, ARABIC_CLIENT_WITH_LICENCE, ARABIC_FIRM, ARABIC_WITH_PARENS, arabicLetterBlocks, arabicStatementsInput, LATIN_WITH_ARABIC_WORD, LICENCE } from "./fixtures/arabic-docx";

/** Item 5 (owner decision 2026-12-07): Arabic in the Word exports is marked right-to-left. Invented data only. */

const RUN = /<w:r>([\s\S]*?)<\/w:r>/g;
const runsOf = (xml: string) => [...xml.matchAll(RUN)].map((m) => ({ text: [...m[1].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(""), rtl: m[1].includes("<w:rtl/>"), cs: /<w:szCs w:val="\d+"\/>/.test(m[1]), raw: m[1] }));
const documentXml = async (buf: Buffer) => (await (await JSZip.loadAsync(buf)).file("word/document.xml")!.async("string")).replace(/&#x27;/g, "'");
const partXml = async (buf: Buffer, name: string) => (await JSZip.loadAsync(buf)).file(name)!.async("string");
const arabic = /[\u0600-\u06ff]/;
/** The runs the helper makes for one piece of text, as they come out in a Word file. */
const asRuns = async (text: string, style = {}) => runsOf(await documentXml(await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph({ children: textRuns(text, style) })] }] }))));

describe("textRuns", () => {
  it("Latin-only text is one run with exactly the options it had", async () => {
    expect(textRuns("Plain Co.", { bold: true, size: 20 })).toHaveLength(1);
    const [run] = await asRuns("Plain Co.", { bold: true, size: 20 });
    expect(run.raw).toBe('<w:rPr><w:b/><w:bCs/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:t xml:space="preserve">Plain Co.</w:t>');
    expect(run.rtl).toBe(false);
    expect(textRuns("")).toHaveLength(1);
    expect(arabicSpans("Plain Co. 123 (x)")).toEqual([]);
  });

  it("pure Arabic is one right-to-left run", async () => {
    expect(await asRuns(ARABIC_ACCOUNT, { size: 20 })).toMatchObject([{ text: ARABIC_ACCOUNT, rtl: true, cs: true }]);
  });

  it("an Arabic name with dots and digits keeps them inside the span, in typing order", async () => {
    expect(arabicSpans(ARABIC_CLIENT)).toEqual([[0, Array.from(ARABIC_CLIENT).length]]); // the dots of ذ.م.م stay inside
    // Digits after the last Arabic letter are outside the span, and the text is never reordered.
    const runs = await asRuns(`${ARABIC_CLIENT} ${LICENCE}`, { size: 20 });
    expect(runs.map((r) => [r.text, r.rtl])).toEqual([[ARABIC_CLIENT, true], [` ${LICENCE}`, false]]);
    // Digits between two Arabic words stay in the one span.
    expect(arabicSpans(`${ARABIC_CLIENT} 12 ${ARABIC_ACCOUNT}`)).toHaveLength(1);
  });

  it("a Latin name with one Arabic word is three runs, only the middle one right-to-left", async () => {
    const runs = await asRuns(LATIN_WITH_ARABIC_WORD, { size: 20 });
    expect(runs.map((r) => [r.text, r.rtl])).toEqual([["Falcon ", false], ["الصقر", true], [" Trading LLC", false]]);
  });

  it("brackets: around Arabic they stay outside, and a pair opened inside a phrase is closed inside it", async () => {
    expect((await asRuns("(شركة)")).map((r) => [r.text, r.rtl])).toEqual([["(", false], ["شركة", true], [")", false]]);
    expect((await asRuns(ARABIC_WITH_PARENS)).map((r) => [r.text, r.rtl])).toEqual([[ARABIC_WITH_PARENS, true]]);
    expect((await asRuns("شركة (الفجر) للتجارة")).map((r) => r.rtl)).toEqual([true]);
    expect((await asRuns("Fajr (شركة) LLC")).map((r) => [r.text, r.rtl])).toEqual([["Fajr (", false], ["شركة", true], [") LLC", false]]);
  });

  it("bold and italics carry to the complex-script properties, and size to the complex-script size", async () => {
    const [run] = await asRuns("شركة", { bold: true, italics: true, size: 24 });
    expect(run.raw).toContain("<w:bCs/>");
    expect(run.raw).toContain("<w:iCs/>");
    expect(run.raw).toContain('<w:szCs w:val="24"/>');
    expect(run.raw).toContain("<w:rtl/>");
  });

  it("a tab, a line break or a Latin letter ends a span", () => {
    expect(arabicSpans("شركة	شركة")).toHaveLength(2);
    expect(arabicSpans("شركة abc شركة")).toHaveLength(2);
  });
});

describe("the Word files", () => {
  it("statements: the Arabic is in typing order inside right-to-left runs with a complex-script size, in every place a name goes", async () => {
    const buf = await buildStatementsDocx(arabicStatementsInput());
    const runs = runsOf(await documentXml(buf));
    const find = (needle: string) => runs.filter((r) => r.text.includes(needle));
    // Title (client name) and a table label (account name with parentheses) and an Arabic-only account.
    for (const needle of [ARABIC_CLIENT, "الحساب الجاري (بنك المشرق)", ARABIC_ACCOUNT, "الصقر"]) {
      const hit = find(needle);
      expect(hit.length, needle).toBeGreaterThan(0);
      expect(hit.every((r) => r.rtl), `${needle} is right-to-left`).toBe(true);
    }
    // Table cells carry the complex-script size; the title has none because its size comes from the heading style.
    expect(find("الصقر").every((r) => r.cs)).toBe(true);
    // No run without an Arabic letter gained w:rtl.
    expect(runs.filter((r) => r.rtl && !arabic.test(r.text))).toEqual([]);
    expect(runs.filter((r) => !arabic.test(r.text)).every((r) => !r.rtl)).toBe(true);
    // The licence number follows, as typed.
    expect(runs.some((r) => r.text.includes(LICENCE) && !r.rtl)).toBe(true);
    // The firm's name in the page header.
    const header = (await JSZip.loadAsync(buf)).file(/word\/header\d*\.xml/)[0];
    const headerRuns = runsOf(await header.async("string"));
    expect(headerRuns.some((r) => r.text === ARABIC_FIRM && r.rtl && r.cs)).toBe(true);
    expect(ARABIC_CLIENT_WITH_LICENCE).toContain(LICENCE);
  });

  it("letter: heading, paragraph, bullet, numbered line, table cell and signature each carry right-to-left runs, and bold and italics carry over", async () => {
    const buf = await buildLetterDocx("Engagement letter", arabicLetterBlocks());
    const runs = runsOf(await documentXml(buf));
    const rtl = runs.filter((r) => r.rtl);
    for (const needle of [ARABIC_CLIENT, "الصقر", ARABIC_WITH_PARENS, ARABIC_ACCOUNT, ARABIC_FIRM]) {
      expect(rtl.some((r) => r.text.includes(needle)), needle).toBe(true);
    }
    expect(rtl.every((r) => r.cs && arabic.test(r.text))).toBe(true);
    // The heading is bold: its right-to-left run is bold in the complex script too.
    const heading = rtl.find((r) => r.text === ARABIC_CLIENT && r.raw.includes("<w:b/>"));
    expect(heading?.raw).toContain("<w:bCs/>");
    // Fixed English wording is untouched.
    expect(runs.filter((r) => !arabic.test(r.text)).every((r) => !r.rtl)).toBe(true);
    expect(await partXml(buf, "word/document.xml")).not.toContain("<w:bidi/>");
  });

  it("paragraphs stay left to right: nothing sets w:bidi", async () => {
    const buf = await buildStatementsDocx(arabicStatementsInput());
    expect(await documentXml(buf)).not.toContain("<w:bidi");
  });
});

describe("Latin-only files", () => {
  it("gain no right-to-left mark in either builder", async () => {
    const latin = { ...arabicStatementsInput(), clientName: "Falcon Trading LLC", brand: { firmName: "Sample Audit Firm", logo: null } };
    const statements = await buildStatementsDocx({ ...latin, pack: (await import("../src/domain/statement-pack")).buildStatementPack([{ code: "1", name: "Bank", groupCode: "CASH", closingMinor: 100, priorMinor: 100, approved: true }, { code: "2", name: "Share capital", groupCode: "CAPITAL", closingMinor: -100, priorMinor: -100, approved: true }], { unitMinor: 100 }) });
    expect(await documentXml(statements)).not.toContain("<w:rtl");
    const letter = await buildLetterDocx("Engagement letter", [{ kind: "heading", text: "Engagement letter" }, { kind: "para", text: "Dear Falcon Trading LLC," }] as never);
    expect(await documentXml(letter)).not.toContain("<w:rtl");
  });
});
