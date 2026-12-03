import Link from "next/link";
import { StatusBadge } from "./badge";
import type { NextStep, Stage, StageKey } from "./engagement-home";
import { HideOnOverview, StageLink } from "./stage-link";

/**
 * The five stages of an engagement as a compact line above its pages, with the next thing for the signed-in person under it. Everything here is
 * drawn on the server from what the overview already works out; only the "You are here" mark reads the browser's address (see StageLink).
 *
 * A locked or archived file shows the stages as they stand and says so in place of a next step. A step that belongs to someone else is said in words,
 * with no link, so nobody is sent to something they cannot do.
 */
export function EngagementProgress({
  engagementId,
  stages,
  nextStep,
  locked,
  current,
}: {
  engagementId: string;
  stages: Stage[];
  nextStep: NextStep | null;
  locked: boolean;
  /** Fixes the stage marked "You are here"; leave out to read it from the address. */
  current?: StageKey | null;
}) {
  const lockLine = stages.find((s) => s.key === "finish")?.summary ?? "Locked.";
  const waiting = nextStep?.waitingOn ?? null;
  const body = (
    <nav aria-label="Engagement progress" className="mt-4 rounded-lg border border-border bg-surface shadow-card">
      <ol className="flex overflow-x-auto sm:grid sm:grid-cols-5 sm:overflow-visible">
        {stages.map((s, i) => (
          <li key={s.key} className="min-w-36 flex-1 border-border sm:min-w-0 [&:not(:first-child)]:border-l">
            <StageLink engagementId={engagementId} stage={s.key} href={s.href} current={current}>
              <span className="block text-xs text-ink-muted">Step {i + 1}</span>
              <span className="block text-sm font-semibold text-ink">{s.title}</span>
              <span className="mt-1 block">
                <StatusBadge status={s.status} label={s.statusLabel} />
              </span>
            </StageLink>
          </li>
        ))}
      </ol>
      <p className="border-t border-border px-3 py-2 text-sm text-ink">
        {locked ? (
          lockLine
        ) : nextStep?.kind === "action" ? (
          <>
            <span className="font-semibold">Next for you: </span>
            <Link href={nextStep.href} className="rounded-sm text-accent underline-offset-2 hover:underline">
              {nextStep.title}
            </Link>
            {waiting && <span className="block text-ink-muted sm:inline sm:before:content-['_·_']">{waiting}</span>}
          </>
        ) : nextStep?.kind === "waiting" ? (
          <span>{waiting}</span>
        ) : (
          <span className="text-ink-muted">Nothing is waiting for you.</span>
        )}
      </p>
    </nav>
  );
  return <HideOnOverview engagementId={engagementId}>{body}</HideOnOverview>;
}
