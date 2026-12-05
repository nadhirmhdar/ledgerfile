"use client";

import { Children, useEffect, useRef, type ReactNode } from "react";
import { buttonClass } from "./button";

/** The look of one full-width row in the panel: for a link, or a button (with variant "ghost") inside a form. */
export const moreRowClass = "flex min-h-10 w-full items-center rounded-md px-3 py-2 text-left text-sm font-medium text-ink hover:bg-surface-muted hover:text-accent";

/**
 * Choosing a link or a plain (type="button") row closes the menu. A submit button does not: its form shows its result or error message
 * (role="status") inside the menu, and a closed menu would hide that answer.
 */
export const CLOSES_MENU = 'a, button[type="button"]';
export const closesMenu = (target: { closest?: (selector: string) => unknown } | null) => !!target && typeof target.closest === "function" && target.closest(CLOSES_MENU) !== null;

/**
 * "More actions": the secondary actions of a page, kept in one menu beside its one primary button (owner decision D2, 2026-12-03).
 *
 * A native <details>, so it opens and closes with the keyboard (Tab to it, Enter or Space) and says whether it is open with no script at all.
 * The small effect below adds only two extras: Escape closes it and puts focus back on the button, and a click outside closes it.
 * It holds links and forms (ActionForm) unchanged; give each its own row with `moreRowClass`. A falsy child is dropped, so every action keeps
 * the condition it had on the page, and a menu with nothing in it is not drawn.
 */
export function MoreActions({ children, label = "More actions" }: { children: ReactNode; label?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !el.open) return;
      el.open = false;
      el.querySelector("summary")?.focus();
    };
    const onClick = (e: MouseEvent) => {
      if (el.open && e.target instanceof Node && !el.contains(e.target)) el.open = false;
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
    };
  }, []);
  const items = Children.toArray(children).filter(Boolean);
  if (items.length === 0) return null;
  return (
    <details ref={ref} className="group relative">
      <summary className={`${buttonClass("secondary")} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
        {label}
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 8l5 5 5-5" />
        </svg>
      </summary>
      <ul
        onClick={(e) => {
          // Choosing a link or a toggle closes the menu and focus returns to the button (a link then goes on to its page, a toggle opens its panel). A submit button leaves it open.
          if (closesMenu(e.target as Element) && ref.current?.open) {
            ref.current.open = false;
            ref.current.querySelector("summary")?.focus();
          }
        }}
        className="absolute left-0 z-20 mt-2 w-[min(20rem,calc(100vw-2rem))] space-y-1 rounded-lg border border-border bg-surface p-2 shadow-card max-sm:fixed max-sm:inset-x-4 max-sm:w-auto sm:left-auto sm:right-0">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </details>
  );
}
