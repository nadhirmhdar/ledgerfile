import library from "./methodology-library.json";

/**
 * The audit engine's rules: which areas an engagement covers, how materiality is
 * calculated, and which procedures the assessed risks load.
 *
 * The procedures come from the methodology library, generated from the documents in
 * docs/. That content is an unreviewed draft; LIBRARY_STATUS says so wherever it is shown.
 */
export type Tier = "core" | "extended" | "significant";
export type Assertion = "E" | "C" | "A" | "V" | "R" | "CO" | "CL" | "P";
/** "significant" is a high risk that also needs special audit consideration. */
export type RiskLevel = "low" | "moderate" | "high" | "significant";

export const ASSERTIONS: { code: Assertion; label: string }[] = [
  { code: "E", label: "Existence / occurrence" },
  { code: "C", label: "Completeness" },
  { code: "A", label: "Accuracy" },
  { code: "V", label: "Valuation" },
  { code: "R", label: "Rights and obligations" },
  { code: "CO", label: "Cut-off" },
  { code: "CL", label: "Classification" },
  { code: "P", label: "Presentation" },
];
export const RISK_LEVELS: { code: RiskLevel; label: string }[] = [
  { code: "low", label: "Low" },
  { code: "moderate", label: "Moderate" },
  { code: "high", label: "High" },
  { code: "significant", label: "Significant risk" },
];

export interface ProcedureTemplate {
  id: string;
  tier: Tier;
  assertions: Assertion[];
  text: string;
  evidence: string;
  reference: string;
  /** Set when this wording is the firm's own change to the library's, not the library's. */
  firmWording?: boolean;
  /** Set when this is a procedure the firm wrote itself, not one of the library's. */
  firmOwn?: boolean;
}
export interface Area {
  code: string;
  title: string;
  objective: string;
  /** Lead sheet groups the area covers. The area is in scope when any of them has a balance. */
  groups: string[];
  /** Areas where the concern is what is missing are in scope whatever the recorded balances. */
  always: boolean;
  /** Management override is a significant risk on every audit, so its rating is fixed. */
  fixedRisk?: RiskLevel;
  procedures: ProcedureTemplate[];
}

export const LIBRARY_STATUS: string = library.status;
/** The library's own version (the `version` field of the JSON), named by the firm's adoption record. */
export const LIBRARY_VERSION: string = library.version;

const SCOPE: Record<string, { groups: string[]; always?: boolean; fixedRisk?: RiskLevel }> = {
  C1: { groups: ["PPE"] },
  C2: { groups: ["INTANG"] },
  C3: { groups: ["INVEST"] },
  C4: { groups: ["INVENT"] },
  C5: { groups: ["TRADEREC"] },
  C6: { groups: ["CASH"] },
  C7: { groups: ["RPREC", "RPPAY"], always: true },
  C8: { groups: ["TRADEPAY"], always: true },
  C9: { groups: ["BORROW", "FINCOST"] },
  C10: { groups: [], always: true },
  C11: { groups: ["EOSB"] },
  C12: { groups: ["CAPITAL", "RESERVES", "RETAINED", "OWNERCA"] },
  C13: { groups: ["REVENUE", "OTHERINC"], always: true },
  C14: { groups: ["COS", "STAFF", "DEPN", "ADMIN"] },
  C15: { groups: ["TAXLIAB", "TAXEXP"], always: true },
  C16: { groups: [], always: true, fixedRisk: "significant" },
};

export const AREAS: Area[] = library.areas.map((a) => {
  const scope = SCOPE[a.code];
  if (!scope) throw new Error(`Methodology area ${a.code} has no scope mapping.`);
  return { ...a, groups: scope.groups, always: scope.always ?? false, fixedRisk: scope.fixedRisk, procedures: a.procedures as ProcedureTemplate[] };
});
export const AREA_BY_CODE = new Map(AREAS.map((a) => [a.code, a]));

// --- Checklists ---------------------------------------------------------------

export type Stage = "A" | "B" | "D" | "E";
export const STAGES: { code: Stage; label: string }[] = [
  { code: "A", label: "Acceptance" },
  { code: "B", label: "Planning" },
  { code: "D", label: "Completion" },
  { code: "E", label: "Reporting and archiving" },
];

/** A checklist for a stage of the audit other than fieldwork. Every step applies to every audit unless the checklist is optional. */
export interface Checklist {
  code: string;
  title: string;
  stage: Stage;
  /** Applies only in some circumstances, such as a first-year audit; any user may mark its steps not applicable. */
  optional: boolean;
  items: { id: string; text: string; evidence: string; reference: string }[];
}
/**
 * Steps performed after the auditor's report is dated: file assembly and archiving, and facts
 * that come to light afterwards. Completing them cannot be a condition of locking the file,
 * because the lock is part of what they describe. They are left out until the product handles
 * the period after the report.
 */
const AFTER_REPORT_CHECKLISTS = new Set(["E4"]);
const AFTER_REPORT_STEPS = new Set(["D3.06"]);

export const CHECKLISTS: Checklist[] = (library.checklists as Checklist[])
  .filter((c) => !AFTER_REPORT_CHECKLISTS.has(c.code))
  .map((c) => ({ ...c, items: c.items.filter((i) => !AFTER_REPORT_STEPS.has(i.id)) }));

/** Steps whose evidence is the partner's own sign-off can be completed only by a partner-level user. */
export const needsPartner = (evidence: string) => /^Partner sign-off/i.test(evidence);
export const CHECKLIST_BY_CODE = new Map(CHECKLISTS.map((c) => [c.code, c]));

/**
 * Whether the procedures and test schedules of this area code are work to be done: an area counts while it is in scope on this year's trial balance, and a
 * checklist always counts. One rule for the lock check and for My work. The rows of an area that has dropped out stay in the file and count again if it returns.
 */
export const countsTowardWork = (areaCode: string, inScope: ReadonlySet<string>): boolean => CHECKLIST_BY_CODE.has(areaCode) || inScope.has(areaCode);

/** The areas an engagement must cover, given which groups have a balance in either year. */
export function areasInScope(usedGroups: Set<string>, areas: Area[] = AREAS): Area[] {
  return areas.filter((a) => a.always || a.groups.some((g) => usedGroups.has(g)));
}

/** The assertions an area's procedures address, in the standard order. */
export function assertionsOf(area: Area): Assertion[] {
  const present = new Set(area.procedures.flatMap((p) => p.assertions));
  return ASSERTIONS.map((a) => a.code).filter((a) => present.has(a));
}

export type AreaRisks = Partial<Record<Assertion, RiskLevel>>;

/** True when every assertion of the area has been rated. */
export function isAssessed(area: Area, risks: AreaRisks): boolean {
  return area.fixedRisk !== undefined || assertionsOf(area).every((a) => risks[a] !== undefined);
}

/** The planning step that is the partner's approval of the risk assessment. It can be completed only once that approval is on record. */
export const RISK_APPROVAL_STEP = "B8.08";

export interface AssessmentInput {
  materiality: { benchmark: string; benchmarkAmountMinor: number; overallMinor: number; performanceMinor: number; trivialMinor: number } | null;
  areas: { code: string; fixedRisk?: string; risks: AreaRisks }[];
  /** The partner's reason for rebutting the presumed revenue risk, when it is rebutted. A rebuttal, or putting the presumption back, changes the snapshot. */
  revenueRebuttal?: string | null;
}

/**
 * The risk assessment written out in one fixed form: the materiality in force and every area's
 * ratings. Two assessments are the same exactly when their snapshots are equal, so a partner's
 * approval can be held against the snapshot it was given for.
 */
export function assessmentSnapshot(input: AssessmentInput): string {
  const m = input.materiality;
  return JSON.stringify({
    materiality: m ? [m.benchmark, m.benchmarkAmountMinor, m.overallMinor, m.performanceMinor, m.trivialMinor] : null,
    areas: [...input.areas]
      .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
      .map((a) => [a.code, a.fixedRisk ? "fixed:" + a.fixedRisk : Object.keys(a.risks).sort().map((k) => k + ":" + a.risks[k as Assertion])]),
    // Only when rebutted, so an approval given before this existed (or while the presumption stands) keeps the form it always had.
    ...(input.revenueRebuttal ? { revenueRebuttal: input.revenueRebuttal } : {}),
  });
}

/**
 * The procedures an area's programme contains for the assessed risks.
 * Core procedures always load. An extended procedure loads when any assertion it
 * addresses is rated moderate or above; a significant-risk procedure when any is
 * flagged significant.
 */
export function selectProcedures(area: Area, risks: AreaRisks): ProcedureTemplate[] {
  const level = (a: Assertion): RiskLevel => area.fixedRisk ?? risks[a] ?? "low";
  return area.procedures.filter((p) => {
    if (p.tier === "core") return true;
    if (p.tier === "extended") return p.assertions.some((a) => level(a) !== "low");
    return p.assertions.some((a) => level(a) === "significant");
  });
}

// --- Materiality -------------------------------------------------------------

export type Benchmark = "pbt" | "revenue" | "expenses" | "assets" | "equity";

/** Guide ranges in basis points of the benchmark. Common practice, not a requirement of any standard. */
export const BENCHMARKS: Record<Benchmark, { label: string; minBp: number; maxBp: number }> = {
  pbt: { label: "Profit before tax", minBp: 500, maxBp: 1000 },
  revenue: { label: "Revenue", minBp: 50, maxBp: 200 },
  expenses: { label: "Total expenses", minBp: 50, maxBp: 200 },
  assets: { label: "Total assets", minBp: 100, maxBp: 200 },
  equity: { label: "Total equity", minBp: 200, maxBp: 500 },
};
export const PERFORMANCE_RANGE = { min: 50, max: 75 };
export const TRIVIAL_MAX = 5;

/** The groups whose balances are the "total expenses" benchmark: everything charged against income before tax. */
export const EXPENSE_BENCHMARK_GROUPS = ["COS", "STAFF", "DEPN", "ADMIN", "FINCOST"];

/** The guide ranges that computeMateriality warns against. The defaults are the constants above; a firm's planning settings can replace them. */
export interface GuideRanges {
  benchmarks: Record<Benchmark, { minBp: number; maxBp: number }>;
  performance: { min: number; max: number };
  trivialMax: number;
}
export const DEFAULT_GUIDE: GuideRanges = {
  benchmarks: Object.fromEntries(Object.entries(BENCHMARKS).map(([k, v]) => [k, { minBp: v.minBp, maxBp: v.maxBp }])) as GuideRanges["benchmarks"],
  performance: PERFORMANCE_RANGE,
  trivialMax: TRIVIAL_MAX,
};

export interface MaterialityInput {
  benchmark: Benchmark;
  /** The benchmark figure, in minor units, as a positive amount. */
  benchmarkAmountMinor: number;
  /** Percentage of the benchmark, in basis points (150 = 1.5%). */
  percentageBp: number;
  /** Performance materiality as a whole percentage of overall materiality. */
  performancePct: number;
  /** Clearly-trivial threshold as a whole percentage of overall materiality. */
  trivialPct: number;
}

export interface MaterialityResult {
  overallMinor: number;
  performanceMinor: number;
  trivialMinor: number;
  /** Choices outside the guide ranges. They are allowed, but the rationale must explain them. */
  warnings: string[];
  /** Reasons the input cannot be used at all. */
  errors: string[];
}

export function computeMateriality(input: MaterialityInput, guideRanges: GuideRanges = DEFAULT_GUIDE): MaterialityResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const label = BENCHMARKS[input.benchmark];
  if (!label) errors.push("Choose a benchmark.");
  const guide = { label: label?.label ?? "", ...guideRanges.benchmarks[input.benchmark] };
  if (!Number.isInteger(input.benchmarkAmountMinor) || input.benchmarkAmountMinor <= 0) errors.push("The benchmark amount must be greater than zero. Choose a different benchmark.");
  if (!Number.isInteger(input.percentageBp) || input.percentageBp <= 0 || input.percentageBp > 2000) errors.push("Enter the percentage of the benchmark, between 0.01% and 20%.");
  if (!Number.isInteger(input.performancePct) || input.performancePct < 1 || input.performancePct > 100) errors.push("Enter performance materiality as a percentage of overall materiality, from 1 to 100.");
  if (!Number.isInteger(input.trivialPct) || input.trivialPct < 1 || input.trivialPct > 100) errors.push("Enter the trivial threshold as a percentage of overall materiality, from 1 to 100.");
  if (errors.length > 0) return { overallMinor: 0, performanceMinor: 0, trivialMinor: 0, warnings, errors };

  if (input.percentageBp < guide.minBp || input.percentageBp > guide.maxBp) {
    warnings.push(`${input.percentageBp / 100}% of ${guide.label.toLowerCase()} is outside the guide range of ${guide.minBp / 100}% to ${guide.maxBp / 100}%.`);
  }
  if (input.performancePct < guideRanges.performance.min || input.performancePct > guideRanges.performance.max) {
    warnings.push(`Performance materiality of ${input.performancePct}% is outside the guide range of ${guideRanges.performance.min}% to ${guideRanges.performance.max}%.`);
  }
  if (input.trivialPct > guideRanges.trivialMax) warnings.push(`A trivial threshold of ${input.trivialPct}% is above the guide maximum of ${guideRanges.trivialMax}%.`);

  const overallMinor = Math.round((input.benchmarkAmountMinor * input.percentageBp) / 10000);
  return {
    overallMinor,
    performanceMinor: Math.round((overallMinor * input.performancePct) / 100),
    trivialMinor: Math.round((overallMinor * input.trivialPct) / 100),
    warnings,
    errors,
  };
}
