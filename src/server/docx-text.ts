import { TextRun } from "docx";
import { bidiClass } from "../domain/bidi";

/**
 * Free text in a Word file, as runs. Text with no Arabic letter is ONE run with exactly the options it always had, so Latin-only files do not change.
 * Text with Arabic is split with the classifier of src/domain/bidi.ts (the one the PDFs use): a span from the first to the last Arabic letter of a
 * stretch, keeping the spaces, digits and punctuation between them, becomes a run marked right-to-left (w:rtl) with the complex-script size, bold and
 * italics matching the Latin ones. The text stays in typing order; Word does the reordering. Paragraphs stay left to right (the documents are English).
 */
export interface RunStyle {
  bold?: boolean;
  italics?: boolean;
  size?: number;
  color?: string;
}

const CLOSER: Record<string, string> = { "(": ")", "[": "]" };
const isLetter = (c: string) => c === "AL" || c === "R";

/** The [from, to) positions, in code points, of each Arabic span. A left-to-right letter, a tab or a line break ends a span. */
export function arabicSpans(text: string): [number, number][] {
  const chars = Array.from(text);
  const classes = chars.map(bidiClass);
  const spans: [number, number][] = [];
  for (let i = 0; i < classes.length; i++) {
    if (!isLetter(classes[i])) continue;
    let end = i + 1;
    for (let j = i + 1; j < classes.length && classes[j] !== "L" && classes[j] !== "B" && classes[j] !== "S"; j++) if (isLetter(classes[j])) end = j + 1;
    while (end < classes.length && (classes[end] === "NSM" || classes[end] === "BN")) end++;
    // A bracket opened inside the span is closed inside it, so the pair is mirrored together by Word.
    let open = 0;
    for (let k = i; k < end; k++) open += CLOSER[chars[k]] ? 1 : chars[k] === ")" || chars[k] === "]" ? (open > 0 ? -1 : 0) : 0;
    for (let k = end; open > 0 && k < classes.length && !isLetter(classes[k]) && classes[k] !== "L" && classes[k] !== "B" && classes[k] !== "S"; k++) {
      if (chars[k] === ")" || chars[k] === "]") {
        open--;
        end = k + 1;
      }
    }
    spans.push([i, end]);
    i = end - 1;
  }
  return spans;
}

export function textRuns(text: string, style: RunStyle = {}): TextRun[] {
  const spans = arabicSpans(text);
  if (spans.length === 0) return [new TextRun({ text, ...style })];
  const chars = Array.from(text);
  const out: TextRun[] = [];
  let at = 0;
  const plain = (to: number) => {
    if (to > at) out.push(new TextRun({ text: chars.slice(at, to).join(""), ...style }));
  };
  for (const [from, to] of spans) {
    plain(from);
    out.push(new TextRun({ text: chars.slice(from, to).join(""), ...style, rightToLeft: true, sizeComplexScript: style.size, boldComplexScript: style.bold, italicsComplexScript: style.italics }));
    at = to;
  }
  plain(chars.length);
  return out;
}
