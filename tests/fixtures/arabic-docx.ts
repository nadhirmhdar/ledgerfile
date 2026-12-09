import { buildStatementPack } from "../../src/domain/statement-pack";
import type { Block } from "../../src/domain/letters";

/** Invented names for the Arabic Word checks. No real client, firm or person. */
export const ARABIC_CLIENT = "شركة الفجر للتجارة ذ.م.م";
export const LICENCE = "123456";
export const ARABIC_CLIENT_WITH_LICENCE = `${ARABIC_CLIENT} ${LICENCE}`;
export const LATIN_WITH_ARABIC_WORD = "Falcon الصقر Trading LLC";
export const ARABIC_WITH_PARENS = "الحساب الجاري (بنك المشرق)";
export const ARABIC_ACCOUNT = "النقد لدى البنوك";
export const ARABIC_FIRM = "مكتب النور للتدقيق";

const acct = (code: string, groupCode: string, name: string, closingMinor: number, priorMinor: number) => ({ code, name, groupCode, closingMinor, priorMinor, approved: true });

export const arabicStatementsInput = () => ({
  clientName: ARABIC_CLIENT_WITH_LICENCE,
  periodStart: "2025-01-01",
  periodEnd: "2025-12-31",
  pack: buildStatementPack(
    [
      acct("1", "CASH", "Bank", 150000, 100000),
      acct("2", "CAPITAL", "Share capital", -100000, -100000),
      acct("3", "REVENUE", `Sales ${ARABIC_ACCOUNT}`, -90000, -40000),
      acct("4", "ADMIN", LATIN_WITH_ARABIC_WORD, 20000, 20000),
      acct("6", "ADMIN", ARABIC_WITH_PARENS, 10000, 10000),
      acct("5", "ADMIN", ARABIC_ACCOUNT, 10000, 10000),
    ],
    { unitMinor: 100 },
  ),
  draft: true,
  brand: { firmName: ARABIC_FIRM, logo: null },
});

export const arabicLetterBlocks = (): Block[] =>
  [
    { kind: "para", text: "[Draft for the firm to review.]" },
    { kind: "heading", text: `Engagement letter: ${ARABIC_CLIENT}` },
    { kind: "para", text: `Dear ${ARABIC_CLIENT_WITH_LICENCE},` },
    { kind: "bullet", text: `Entity: ${LATIN_WITH_ARABIC_WORD}`, level: 1 },
    { kind: "numbered", text: `1. Account: ${ARABIC_WITH_PARENS}` },
    { kind: "table", header: ["Item", "Amount"], rows: [[ARABIC_ACCOUNT, "1,000"], ["Fee", "200"]] },
    { kind: "signature", lines: [ARABIC_FIRM, "Test Partner"] },
  ] as Block[];
