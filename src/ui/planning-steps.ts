import type { PlanningStep, StepState } from "./audit-view";

/**
 * The four steps of audit planning (owner decision D3, 2026-12-03), on one route: /engagements/<id>/audit?step=<key>.
 * This file is the one place that knows which step holds which section: the step nav, the "Next" link, every link into a section
 * of the page (planningHref) and the browser's fallback for an old #anchor all read the table below.
 */
export const PLANNING_STEP_KEYS = ["materiality", "risks", "programmes", "approval"] as const;
export type PlanningStepKey = (typeof PLANNING_STEP_KEYS)[number];

export const PLANNING_STEP_LABEL: Record<PlanningStepKey, string> = {
  materiality: "Materiality",
  risks: "Risks and significant areas",
  programmes: "Programmes and checklists",
  approval: "Approval and other work",
};

/** The planning page shows its four steps, and the links inside them, only when this holds. The page and quick jump both ask here. */
export const showsPlanningSteps = (areaCount: number, auditOn: boolean): boolean => areaCount > 0 && auditOn;

/** The id of each section on the page (its `id` attribute, no hash) and the step that holds it. The single table every link and the fallback use. */
export const ANCHOR_STEP: Record<string, PlanningStepKey> = {
  "acceptance-approval": "materiality",
  materiality: "materiality",
  "planning-assistant": "materiality",
  areas: "risks",
  checklists: "programmes",
  "area-programmes": "programmes",
  approval: "approval",
  "partner-approvals": "approval",
  misstatements: "approval",
};
/** Ids built per area (suggestions-C5, significance-C5) and the step that holds them. */
export const ANCHOR_PREFIX_STEP: [string, PlanningStepKey][] = [
  ["suggestions-", "risks"],
  ["significance-", "risks"],
];

const clean = (anchor: string) => anchor.replace(/^#/, "");

/** The step that holds a section id, or null for an id that is not a planning section. */
export function stepOfAnchor(anchor: string): PlanningStepKey | null {
  const id = clean(anchor);
  if (Object.hasOwn(ANCHOR_STEP, id)) return ANCHOR_STEP[id];
  return ANCHOR_PREFIX_STEP.find(([p]) => id.startsWith(p) && id.length > p.length)?.[1] ?? null;
}

/** A step key from the address, or null for a missing or unknown one. */
export const parseStep = (raw: unknown): PlanningStepKey | null => (typeof raw === "string" && (PLANNING_STEP_KEYS as readonly string[]).includes(raw) ? (raw as PlanningStepKey) : null);

/** The page's own address from the engagement's (`/engagements/<id>`) or from a link already ending in /audit. */
const auditBase = (base: string) => `${base.replace(/\/audit\/?$/, "").replace(/\/$/, "")}/audit`;

/** The address of one step. */
export const planningStepHref = (base: string, step: PlanningStepKey) => `${auditBase(base)}?step=${step}`;

/**
 * The address of a section of the planning page: the step that holds it, then the section. Every link into a section by its id is built here.
 * An id that is not a planning section gives the bare page, which the page then sends to the step the person should be on.
 */
export function planningHref(base: string, anchor?: string | null): string {
  const id = anchor ? clean(anchor) : "";
  const step = id ? stepOfAnchor(id) : null;
  return step ? `${planningStepHref(base, step)}#${id}` : auditBase(base);
}

/**
 * The step to open when the address names none: materiality when it is not done (not set, or out of date), else risks when not every area is
 * assessed, otherwise approval. It reads planningSteps only. The checklists never decide it: they stay open until the end of the audit.
 */
export function defaultPlanningStep(steps: PlanningStep[]): PlanningStepKey {
  const state = (key: PlanningStep["key"]) => steps.find((s) => s.key === key)?.state ?? "todo";
  if (state("materiality") !== "done") return "materiality";
  if (state("risk") !== "done") return "risks";
  return "approval";
}

export const nextPlanningStep = (step: PlanningStepKey): PlanningStepKey | null => PLANNING_STEP_KEYS[PLANNING_STEP_KEYS.indexOf(step) + 1] ?? null;

export interface PlanningNavItem {
  key: PlanningStepKey;
  label: string;
  /** done, needs_attention, todo: from planningSteps. "info" is the programmes step: progress only, no done or not done. */
  state: StepState | "info";
  /** What the step stands at, in words. */
  text: string;
  /** Who it waits for, or why it is not ready. */
  note: string | null;
}

/** The four items of the step nav, from what the page already works out. Words as well as a mark: state is never colour alone. */
export function planningNavItems(i: { steps: PlanningStep[]; checklistsDone: number; checklistsTotal: number; riskApprovalCurrent: boolean; approvalsCurrent: number; approvalsTotal: number; acceptancePending?: boolean }): PlanningNavItem[] {
  const get = (key: PlanningStep["key"]) => i.steps.find((s) => s.key === key)!;
  const m = get("materiality");
  const r = get("risk");
  const a = get("approval");
  const approved = (i.riskApprovalCurrent ? 1 : 0) + i.approvalsCurrent;
  const total = 1 + i.approvalsTotal;
  const approvalState: StepState = approved === total ? "done" : a.state === "needs_attention" ? "needs_attention" : "todo";
  return [
    { key: "materiality", label: PLANNING_STEP_LABEL.materiality, state: m.state, text: m.label, note: [m.waiting, i.acceptancePending ? "Client acceptance not approved" : null].filter(Boolean).join(". ") || null },
    { key: "risks", label: PLANNING_STEP_LABEL.risks, state: r.state, text: r.label, note: r.waiting },
    { key: "programmes", label: PLANNING_STEP_LABEL.programmes, state: "info", text: i.checklistsTotal > 0 ? `${i.checklistsDone} of ${i.checklistsTotal} steps` : "No checklists loaded", note: null },
    { key: "approval", label: PLANNING_STEP_LABEL.approval, state: approvalState, text: `${approved} of ${total} approved`, note: a.waiting ?? a.detail },
  ];
}
