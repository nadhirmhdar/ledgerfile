"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { engagementRelativePath, stageForPath } from "./engagement-stages";
import { stripScrollLeft } from "./engagement-nav";
import type { StageKey } from "./engagement-home";

/**
 * The only client code in the step line: it reads the address to say which stage the page is in, and nothing more. The stage's name and status are
 * passed in as children, drawn on the server. `current` fixes the answer (used where there is no browser address to read).
 *
 * On a narrow screen the stages scroll inside their own box; the stage the page is in is brought into view there, by scrolling that box and nothing else,
 * so the page itself never jumps.
 */
export function StageLink({ engagementId, stage, href, current, children }: { engagementId: string; stage: StageKey; href: string; current?: StageKey | null; children: ReactNode }) {
  const pathname = usePathname();
  const rel = engagementRelativePath(pathname, engagementId);
  const here = (current !== undefined ? current : rel === null ? null : stageForPath(rel)) === stage;
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const el = link.current;
    const strip = el?.closest("ol");
    if (!here || !el || !strip) return;
    const s = strip.getBoundingClientRect();
    const c = el.getBoundingClientRect();
    strip.scrollLeft = stripScrollLeft({ stripWidth: strip.clientWidth, stripScrollWidth: strip.scrollWidth, stripScrollLeft: strip.scrollLeft, childLeft: c.left - s.left, childWidth: c.width });
  }, [here]);
  return (
    <Link ref={link} href={href} aria-current={here ? "step" : undefined} className="block rounded-md px-3 py-2 hover:bg-surface-muted/60 focus-visible:outline-2 focus-visible:outline-accent">
      {children}
      {here && <span className="mt-1 block text-xs font-semibold text-accent">You are here</span>}
    </Link>
  );
}

/** Hides the step line on the engagement's own overview, which already shows the whole list. The line is drawn on the server for every other page. */
export function HideOnOverview({ engagementId, children }: { engagementId: string; children: ReactNode }) {
  const pathname = usePathname();
  return engagementRelativePath(pathname, engagementId) === "" ? null : <>{children}</>;
}
