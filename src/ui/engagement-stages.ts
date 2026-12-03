import { tabForPath, type EngagementTab } from "./engagement-nav";
import type { StageKey } from "./engagement-home";

/**
 * Which of the five stages each page of an engagement belongs to, in one table. It is keyed by the side menu's own section keys, so the two cannot
 * disagree about what a page is; the only thing decided here is which stage the section counts toward. The step line marks that stage "You are here".
 *
 * Where the side menu groups differ from the stages: Working papers (File in the menu) count as Fieldwork, because papers are made while the work is
 * done; Index and Letters sit in Finish; Journal entries, which the menu lists under Set up, stay in Set up. The pages of one area or one test
 * schedule are the audit work itself, so they are Fieldwork although they live under Planning's address.
 */
export const STAGE_OF_TAB: Record<EngagementTab, StageKey | null> = {
  home: null,
  team: "setup",
  tb: "setup",
  leadsheets: "setup",
  journals: "setup",
  audit: "plan",
  questionnaire: "plan",
  confirmations: "fieldwork",
  journaltesting: "fieldwork",
  analytics: "fieldwork",
  requests: "fieldwork",
  papers: "fieldwork",
  review: "review",
  index: "finish",
  statements: "finish",
  letters: "finish",
  report: "finish",
};

/** The stage a path belongs to, given the path relative to the engagement ("" is the overview, which has no stage line), or null when it is unknown. */
export function stageForPath(path: string): StageKey | null {
  const clean = path.replace(/\/+$/, "");
  const tab = tabForPath(clean);
  if (!tab) return null;
  // An area page or a test schedule: the audit work, not the planning page itself.
  if (tab === "audit" && clean !== "/audit") return "fieldwork";
  return STAGE_OF_TAB[tab];
}

/** The path relative to the engagement for a full address, or null when the address is not in that engagement. */
export function engagementRelativePath(pathname: string | null, engagementId: string): string | null {
  if (!pathname) return null;
  const base = `/engagements/${engagementId}`;
  if (pathname === base) return "";
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : null;
}
