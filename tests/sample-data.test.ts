import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readGrid } from "../src/server/excel";
import { parseTrialBalance } from "../src/domain/tb-parse";
import { SAMPLE_TB_2024, SAMPLE_TB_2025 } from "../src/server/sample-data";

async function parsed(file: string) {
  const buf = readFileSync(path.join("samples", file));
  return parseTrialBalance(await readGrid(file, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer));
}

/** The source without its comment lines. */
const code = (f: string) =>
  readFileSync(f, "utf8")
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join("\n");

describe("the sample trial balances in src/server/sample-data.ts", () => {
  it("equal what the two workbooks in samples/ parse to, so the module and the files cannot drift", async () => {
    const a = await parsed("falcon-tb-2024.xlsx");
    const b = await parsed("falcon-tb-2025.xlsx");
    expect(a.balanced).toBe(true);
    expect(b.balanced).toBe(true);
    expect(SAMPLE_TB_2024).toEqual(a.accounts);
    expect(SAMPLE_TB_2025).toEqual(b.accounts);
  });
  it("is not read from disk at run time: neither module imports anything that reads files", () => {
    for (const f of ["src/server/sample-data.ts", "src/server/sample-engagement.ts"]) expect(code(f), f).not.toMatch(/node:fs|from "fs"|readFileSync|readGrid|samples\//);
  });
});
