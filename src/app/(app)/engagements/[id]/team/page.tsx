import { notFound } from "next/navigation";
import * as repo from "@/server/repo";
import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import { getEngagementTeam, listAssignable } from "@/server/engagement-team";
import { listAreaAssignments } from "@/server/area-assignments";
import { getEqReview } from "@/server/eq-review";
import { todayIso } from "@/domain/client-requests";
import { canLock } from "@/domain/signoff";
import { DiscardForm } from "@/app/discard-form";
import { isSampleEngagement } from "@/server/first-run";
import { EqReviewSection } from "@/ui/eq-review-section";
import { Callout } from "@/ui/feedback";
import { EngagementFacts, PageHeader, Section } from "@/ui/layout";
import { TeamPanel } from "@/ui/team-panel";
import { EngagementNav } from "../nav";

export const dynamic = "force-dynamic";

/**
 * Team and settings: who is on the engagement, the report due date, the areas with their own team, and the optional quality review. These forms moved
 * here from the overview unchanged; who may change them is the same as it was (a partner or administrator, on an open engagement), and everyone else reads them.
 */
export default async function TeamAndSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const session = await getSession();
  const data = await withFirm(await getDb(), session.firmId, async (tx) => {
    const engagement = await repo.getEngagement(tx, id);
    const team = await getEngagementTeam(tx, id);
    if (!engagement || !team) return null;
    return {
      engagement,
      team,
      people: await listAssignable(tx),
      areaAssignments: [...(await listAreaAssignments(tx, id)).values()],
      eq: await getEqReview(tx, id),
      // Only asked for someone who could act on it; the function itself is the authority.
      removal: canLock(session.role) && engagement.status === "open" && engagement.archivedAt === null ? { blocker: await repo.discardBlocker(tx, id), sample: await isSampleEngagement(tx, id) } : null,
    };
  });
  if (!data) notFound();
  const { engagement, team, people, areaAssignments, eq, removal } = data;
  const open = engagement.status === "open";

  return (
    <div className="py-8 text-ink">
      <PageHeader
        breadcrumb={[{ label: "All engagements", href: "/" }]}
        title="Team and settings"
        meta={<EngagementFacts client={engagement.clientName} periodStart={engagement.periodStart} periodEnd={engagement.periodEnd} />}
        subtitle="Who is on this file, when the report is due, and the optional quality review."
      />
      <EngagementNav id={id} current="team" status={engagement.status} archived={engagement.archivedAt !== null} />

      <div className="mt-6 space-y-8">
        <TeamPanel engagementId={id} team={team} people={people} canAssign={canLock(session.role) && open} today={todayIso()} areaAssignments={areaAssignments} />

        <EqReviewSection
          engagementId={id}
          review={eq}
          userId={session.userId}
          role={session.role}
          canSet={canLock(session.role) && open}
          open={open}
          people={people}
          teamIds={[team.preparer?.id, team.reviewer?.id, team.partner?.id, ...areaAssignments.flatMap((a) => [a.preparer?.id, a.reviewer?.id])].filter((x): x is string => !!x)}
        />

        {removal && (
          <Section
            id="remove-engagement"
            title="Remove this engagement"
            description={`${removal.sample ? "This is the sample. Any practice sign-offs, approvals and reviews on it are deleted with it. " : "For an engagement added by mistake, or the sample. "}Everything in it is removed for good; the firm's audit log keeps a record. Locked and archived files cannot be removed here.`}
          >
            {removal.blocker ? <Callout variant="info">{removal.blocker}</Callout> : <DiscardForm engagementId={id} clientName={engagement.clientName} />}
          </Section>
        )}
      </div>
    </div>
  );
}
