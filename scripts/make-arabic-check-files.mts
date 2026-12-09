// Writes two Word files from INVENTED data, for checking Arabic in Word by eye: the statements and an engagement letter.
// Usage: node node_modules/tsx/dist/cli.mjs scripts/make-arabic-check-files.mts <output folder, outside the repository>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildStatementsDocx } from "../src/server/statements-docx";
import { buildLetterDocx } from "../src/server/letters-docx";
import { arabicLetterBlocks, arabicStatementsInput } from "../tests/fixtures/arabic-docx";

const out = process.argv[2];
if (!out) throw new Error("Give the output folder, outside the repository.");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "check-statements-arabic.docx"), await buildStatementsDocx(arabicStatementsInput()));
writeFileSync(join(out, "check-engagement-letter-arabic.docx"), await buildLetterDocx("Engagement letter", arabicLetterBlocks()));
console.log("written to", out);
