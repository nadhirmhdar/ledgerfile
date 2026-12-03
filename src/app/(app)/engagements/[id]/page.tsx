import Link from "next/link";
import { HelpHint } from "@/ui/help-hint";
import { notFound } from "next/navigation";
import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import { getHomeInput } from "@/server/home-input";
import { getEngagementTeam, listAssignable } from "@/server/engagement-team";
import { listAreaAssignments } from "@/server/area-assignments";
import { getIndependence } from "@/server/independence";
import { getEqReview } from "@/server/eq-review";
import { EqReviewSection } from "@/ui/eq-review-section";
import { IndependenceSection } from "@/ui/independence-section";
import { todayIso } from "@/domain/client-requests";
import { canLock } from "@/domain/signoff";
import { Badge, StatusBadge } from "@/ui/badge";
import { LinkButton } from "@/ui/button";
import { buildHomeModel, paths, seeAllLabel } from "@/ui/engagement-home";
import { Callout, EmptyState, StepList } from "@/ui/feedback";
import { Card, Fact, PageHeader, Section, Stat } from "@/ui/layout";
import { TeamPanel } from "@/ui/team-panel";
import { ToDoRows } from "@/ui/todo-rows";
import { count } from "@/ui/text";
import { EngagementNav } from "./nav";

export const dynamic = "force-dynamic";

/** The engagement home: what to do next, how far along each stage is, and what is left before the file can be locked. */
export default async function EngagementHome({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const session = await getSession();
  const data = await withFirm(await getDb(), session.firmId, async (tx) => {
    const home = await getHomeInput(tx, session.firmId, id, session.role);
    const team = await getEngagementTeam(tx, id);
    if (!home || !team) return null;
    return {
      ...home,
      team,
      people: await listAssignable(tx),
      areaAssignments: [...(await listAreaAssignments(tx, id)).values()],
      independence: await getIndependence(tx, id),
      eq: await getEqReview(tx, id),
    };
  });
  if (!data) notFound();
  const { input, engagement, audit, team, people, areaAssignments, independence, eq } = data;

  const model = buildHomeModel(input);
  const p = paths(id);
  const more = seeAllLabel(model.toDoTotal);
  const step = model.nextStep;

  return (
    <div className="py-8 text-ink">
      <PageHeader
        breadcrumb={[{ label: "All engagements", href: "/" }]}
        meta={
          <>
            <Fact label="Period">
              {engagement.periodStart} to {engagement.periodEnd}
            </Fact>
            <Fact label="Status">
              <StatusBadge status={model.locked ? "locked" : "in_progress"} label={model.locked ? "Locked" : "Open"} />
            </Fact>
            <Fact label="Audit">
              <Badge tone={audit.enabled ? "info" : "muted"}>{audit.enabled ? "Audit on" : "Audit off"}</Badge>
            </Fact>
          </>
        }
        title={engagement.clientName}
        subtitle={model.summary}
      />
      <EngagementNav id={id} current="home" status={engagement.status} archived={engagement.archivedAt !== null} />

      <div className="mt-6 space-y-8">
        {model.locked ? (
          <Card title="This engagement is locked">
            <p className="text-base text-ink-muted">{model.summary}</p>
            <div className="mt-4">
              <LinkButton href={p.review}>View sign-off</LinkButton>
            </div>
          </Card>
        ) : model.empty ? (
          <EmptyState
            title="No trial balance yet"
            description="Import the client's trial balance to begin. The lead sheets, audit planning and statements are all built from it."
            action={
              <LinkButton href={p.trialBalance} variant="primary">
                Import the trial balance
              </LinkButton>
            }
          />
        ) : step ? (
          <Card raised>
            <p className="text-sm font-semibold text-accent">Your next step</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">{step.title}</h2>
            <p className="mt-1 text-base text-ink-muted">{step.description}</p>
            {step.waitingOn && step.kind === "action" && (
              <Callout variant="info" className="mt-3">
                {step.waitingOn}
              </Callout>
            )}
            <div className="mt-4">
              <LinkButton href={step.href} variant={step.kind === "action" ? "primary" : "secondary"}>
                {step.label}
              </LinkButton>
            </div>
          </Card>
        ) : null}

        <Section title="Where things stand" description="Worked out from what is recorded on the file.">
          <ul className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {model.tiles.map((t) => (
              <li key={t.key}>
                <Stat label={t.label} value={t.value} hint={t.hint} href={t.href} />
              </li>
            ))}
          </ul>
          <StepList steps={model.stages.map((s) => ({ ...s }))} />
        </Section>

        <TeamPanel engagementId={id} team={team} people={people} canAssign={canLock(session.role) && engagement.status === "open"} today={todayIso()} areaAssignments={areaAssignments} />

        <EqReviewSection
          engagementId={id}
          review={eq}
          userId={session.userId}
          canSet={canLock(session.role) && engagement.status === "open"}
          open={engagement.status === "open"}
          people={people}
          teamIds={[team.preparer?.id, team.reviewer?.id, team.partner?.id, ...areaAssignments.flatMap((a) => [a.preparer?.id, a.reviewer?.id])].filter((x): x is string => !!x)}
        />

        <IndependenceSection engagementId={id} data={independence} userId={session.userId} open={engagement.status === "open"} />

        {!model.locked && model.toDo.length > 0 && (
          <Section
            title="Still open before the file can be locked" hint={<HelpHint term="lock" />}
            description={count(model.toDoTotal, "thing") + " left."}
            actions={
              more && (
                <Link href={p.review} className="rounded-sm text-sm font-medium text-accent hover:underline">
                  {more}
                </Link>
              )
            }
          >
            <ToDoRows items={model.toDo} />
          </Section>
        )}

        {model.attention.length > 0 && (
          <Section title="Needs attention" description="Warnings from the checks against last year. They do not stop the file being locked.">
            <ToDoRows items={model.attention} />
          </Section>
        )}
      </div>
    </div>
  );
}
