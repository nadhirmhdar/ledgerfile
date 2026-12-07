import Link from "next/link";
import { Suspense } from "react";
import type { NextStep } from "./engagement-home";

const LINE = "mt-1 min-h-5 text-sm text-ink";
const LINK = "font-medium text-accent underline underline-offset-2";

async function Line({ step }: { step: Promise<NextStep | null> }) {
  const s = await step;
  if (!s) return null;
  if (s.kind === "waiting") return <p className={LINE}>Nothing here is waiting for you. {s.waitingOn}</p>;
  return (
    <p className={LINE}>
      Next for you:{" "}
      <Link href={s.href} className={LINK}>
        {s.title}
      </Link>
    </p>
  );
}

/** The next-step line of one engagement block: it arrives after the rows. Without a promise (past the cap) it says where to look. */
export function MyWorkNextStep({ engagementId, step }: { engagementId: string; step: Promise<NextStep | null> | undefined }) {
  if (!step) {
    return (
      <p className={LINE}>
        <Link href={`/engagements/${engagementId}`} className={LINK}>
          Open the engagement to see your next step
        </Link>
      </p>
    );
  }
  return (
    <Suspense
      fallback={
        <p className={`${LINE} text-ink-muted`} role="status">
          Finding your next step…
        </p>
      }
    >
      <Line step={step} />
    </Suspense>
  );
}
