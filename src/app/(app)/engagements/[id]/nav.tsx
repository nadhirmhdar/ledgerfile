import { cookies } from "next/headers";
import { Callout } from "../../../../ui/feedback";
import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import { engagementNavState } from "@/server/engagement-nav-state";
import { isSampleEngagement } from "@/server/first-run";
import { SAMPLE_BANNER } from "../../../../ui/first-run";
import { NAV_COOKIE, openGroups, visibleNavGroups, type EngagementTab } from "../../../../ui/engagement-nav";
import { EngagementSections } from "./sections";

export type { EngagementTab };

/**
 * The engagement's navigation: a sidebar in work order on wide screens, whose groups open and close, and a scrolling bar on narrow ones. The open
 * groups are remembered in a cookie that is read here, so the first render already matches what the user chose (no flicker, no hydration mismatch).
 * The client and period are in each page's own header, so they are not repeated here; a locked engagement also gets a banner.
 */
export async function EngagementNav({ id, current, status, archived = false }: { id: string; current: EngagementTab; status: string; archived?: boolean }) {
  const locked = status !== "open";
  // The menu reads the audit setting and the person's role itself, so no page has to pass them: it leaves out the pages that show only a notice while the audit is off.
  // The state is worked out by the one function quick jump also uses (src/server/engagement-nav-state.ts), so the two cannot differ.
  const session = await getSession();
  const { state, sample } = await withFirm(await getDb(), session.firmId, async (tx) => ({ state: await engagementNavState(tx, session, id, status, archived, current), sample: await isSampleEngagement(tx, id) }));
  const groups = visibleNavGroups(state);
  const initialOpen = openGroups(current, (await cookies()).get(NAV_COOKIE)?.value);
  return (
    <>
      {sample && (
        <Callout variant="info" title="Sample engagement" className="mt-4">
          {SAMPLE_BANNER}
        </Callout>
      )}
      {locked && (
        <Callout variant="locked" title={archived ? "This engagement is archived" : "This engagement is locked"} className="mt-4">
          {archived ? "Nothing on it can be changed or unlocked, ever. You can still open it, download and export from it." : "Changes are refused until a partner unlocks it on the Review and sign-off page."}
        </Callout>
      )}
      <div className="mt-4 lg:absolute lg:inset-y-0 lg:left-0 lg:mt-0 lg:w-52 lg:pt-8">
        <div className="lg:sticky lg:top-4">
          <EngagementSections key={current} id={id} current={current} initialOpen={initialOpen} groups={groups} />
        </div>
      </div>
    </>
  );
}
