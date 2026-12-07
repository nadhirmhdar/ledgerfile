import { withFirm, type Db } from "./db";
import { getNextStepInput } from "./home-input";
import { nextStepFor, type NextStep } from "../ui/engagement-home";
import type { Session } from "./repo";

/** Lines are worked out for this many engagements, in the page's order; the rest say to open the engagement. */
export const NEXT_STEP_CAP = 10;

/**
 * The person's next step on each engagement, by the same rule as the engagement's own "Next for you". Each is read in its own firm
 * transaction, and one after another: the connection pool is small, so ten at once would crowd out other requests. A read that fails
 * gives null (no line) and does not stop the others. The message logged carries no data.
 */
export function nextStepsInTurn(db: Db, session: Session, engagementIds: string[]): Promise<NextStep | null>[] {
  let before: Promise<unknown> = Promise.resolve();
  return engagementIds.slice(0, NEXT_STEP_CAP).map((id) => {
    const step = before.then(async () => {
      try {
        const input = await withFirm(db, session.firmId, (tx) => getNextStepInput(tx, id, session.role));
        return input ? nextStepFor(input) : null;
      } catch {
        console.error("my work: a next step could not be read");
        return null;
      }
    });
    before = step;
    return step;
  });
}
