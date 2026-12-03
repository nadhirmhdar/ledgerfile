import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import { pastRetentionSince } from "@/server/retention";
import { getHomeInput } from "@/server/home-input";
import { pastRetentionLine } from "@/domain/retention";
import { buildHomeModel } from "@/ui/engagement-home";
import { EngagementProgress } from "@/ui/engagement-progress";

/**
 * Room on the left for the engagement sidebar on wide screens. Each page draws EngagementNav itself, and the nav takes its place
 * in this column; on small screens it flows with the page as a scrolling bar.
 *
 * An archived file that is past the firm's own retention period says so, calmly, on every page of the engagement. There is no action here:
 * deleting is done from the Retention page, by two partner-level people.
 *
 * Every page except the overview also gets the step line: the five stages and the next thing for the signed-in person, worked out by the same
 * code as the overview's (see getHomeInput). It is read again on every page, so it is never out of date after a save.
 */
export default async function EngagementLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  let since: string | null = null;
  let model: ReturnType<typeof buildHomeModel> | null = null;
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    const session = await getSession();
    const found = await withFirm(await getDb(), session.firmId, async (tx) => {
      const home = await getHomeInput(tx, session.firmId, id, session.role);
      return { since: await pastRetentionSince(tx, id), model: home ? buildHomeModel(home.input) : null };
    });
    since = found.since;
    model = found.model;
  }
  return (
    <div className="relative lg:pl-60">
      {since && <p className="pt-4 text-sm text-ink-muted">{pastRetentionLine(since)}</p>}
      {model && <EngagementProgress engagementId={id} stages={model.stages} nextStep={model.nextStep} locked={model.locked} />}
      {children}
    </div>
  );
}
