import Link from "next/link";
import { LinkButton } from "./button";
import { Badge } from "./badge";
import { Card } from "./layout";
import type { TeamSummary } from "./team-summary";

/** The overview's short Team card: who is on the file, when the report is due, and the way to the page where it is changed. Everything is read-only here. */
export function TeamSummaryCard({ engagementId, summary }: { engagementId: string; summary: TeamSummary }) {
  const page = `/engagements/${engagementId}/team`;
  return (
    <Card title="Team" actions={<LinkButton href={page} variant="secondary">Team and settings</LinkButton>}>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {summary.roles.map((r) => (
          <div key={r.slot} className="min-w-0">
            <dt className="text-small text-ink-subtle">{r.label}</dt>
            <dd className={r.assigned ? "mt-0.5 text-sm font-medium text-ink" : "mt-0.5 text-sm text-ink-muted"}>{r.value}</dd>
          </div>
        ))}
        <div className="min-w-0">
          <dt className="text-small text-ink-subtle">Report due</dt>
          <dd className="mt-0.5 text-sm font-medium text-ink">
            {summary.due}
            {summary.dueWords && <span className="font-normal text-ink-muted"> ({summary.dueWords})</span>}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-small text-ink-subtle">Areas with their own team</dt>
          <dd className="mt-0.5 text-sm font-medium text-ink">{summary.areaTeamsText}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-small text-ink-subtle">Quality review</dt>
          <dd className="mt-0.5 text-sm">
            <Badge tone={summary.eq === "Off" ? "neutral" : summary.eq === "Signed" ? "success" : "warning"}>{summary.eq}</Badge>
          </dd>
        </div>
      </dl>
      {summary.signLink && (
        <p className="mt-4 text-sm">
          <Link href={`${page}#quality-review`} className="font-medium text-accent underline underline-offset-2">
            Sign the quality review
          </Link>
        </p>
      )}
    </Card>
  );
}
