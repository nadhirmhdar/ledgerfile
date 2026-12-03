import { dueWords, NO_DATE, NOT_ASSIGNED, reportDueState, SLOT_LABEL } from "../domain/my-work";
import { eqWord, type EqReview } from "../domain/eq-review";
import type { EngagementTeam } from "../server/engagement-team";

/** The roles in the order a person reads them: who signs, who reviews, who prepares. */
const ORDER = ["partner", "reviewer", "preparer"] as const;

export interface TeamSummary {
  roles: { slot: (typeof ORDER)[number]; label: string; value: string; assigned: boolean }[];
  /** The report due date as written on the file, or "No date". */
  due: string;
  /** The due date in words ("Due in 12 days"), or null when there is none. */
  dueWords: string | null;
  areaTeams: number;
  areaTeamsText: string;
  /** Off, Waiting or Signed: the same word the quality review section shows. */
  eq: "Off" | "Waiting" | "Signed";
  /** True only when the quality review is on, open, and waiting for this very person to sign. */
  signLink: boolean;
}

/**
 * What the overview's Team card says, worked out from reads the overview already has. Pure. Names per role or "Not assigned", the due date, how
 * many areas have their own team, the quality review in one word, and whether it is this person's turn to sign.
 */
export function teamSummary(i: { team: EngagementTeam; areaCount: number; eq: EqReview; userId: string; open: boolean; today: string }): TeamSummary {
  const word = eqWord(i.eq);
  return {
    roles: ORDER.map((slot) => ({ slot, label: SLOT_LABEL[slot], value: i.team[slot]?.name ?? NOT_ASSIGNED, assigned: !!i.team[slot] })),
    due: i.team.reportDueOn ?? NO_DATE,
    dueWords: i.team.reportDueOn ? dueWords(reportDueState(i.team.reportDueOn, i.today)) : null,
    areaTeams: i.areaCount,
    areaTeamsText: i.areaCount === 0 ? "None: every area follows the engagement's team" : i.areaCount === 1 ? "1 area" : `${i.areaCount} areas`,
    eq: word,
    signLink: i.open && i.eq.required && i.eq.reviewer?.id === i.userId && !i.eq.signed,
  };
}
