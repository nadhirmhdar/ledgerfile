"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { quickJumpAction } from "@/app/quick-jump-actions";
import { EMPTY_RESULTS, engagementIdFromPath, flatItems, groupsOf, latestOnly, moveActive, shouldOpenOnKey, type JumpResults } from "./quick-jump";
import { SearchIcon } from "./icons";

const DEBOUNCE_MS = 200;

/**
 * "Go to…" in the top bar: a button (or the "/" key) opens a panel with a search box and the matches, grouped. Arrow keys move, Enter goes, Escape
 * closes and puts focus back on the button, a click outside closes. The text is sent to the server in a server action's POST body, never in a URL.
 * The only thing read from the page is the engagement id in the path; the server checks it belongs to the person's firm.
 */
export function QuickJump() {
  const router = useRouter();
  const pathname = usePathname();
  const engagementId = engagementIdFromPath(pathname);
  const base = useId();
  const listId = `${base}-list`;
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [results, setResults] = useState<JumpResults>(EMPTY_RESULTS);
  // The text the shown results are for: "Nothing found" is said only once a search for the text typed has finished.
  const [answered, setAnswered] = useState("");
  const [active, setActive] = useState(-1);
  const [turns] = useState(latestOnly);

  const trimmed = text.trim();
  // Only answers for the text now in the box are shown, so Enter can never go to a row left over from an earlier search.
  const shown = trimmed !== "" && answered === trimmed ? results : EMPTY_RESULTS;
  const groups = useMemo(() => groupsOf(shown), [shown]);
  const rows = useMemo(() => flatItems(shown), [shown]);
  const loading = open && trimmed !== "" && answered !== trimmed;
  // The number of the first row of each group, so every row has its place in the whole list.
  const starts = groups.map((_, n) => groups.slice(0, n).reduce((sum, g) => sum + g.items.length, 0));

  // "/" opens it from anywhere except while typing in a field or holding Ctrl, Meta or Alt.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shouldOpenOnKey(e)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Escape closes it; a click outside closes it.
  useEffect(() => {
    if (!open) return;
    const el = rootRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onPointer = (e: MouseEvent) => {
      if (el && e.target instanceof Node && !el.contains(e.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    inputRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [open]);

  // Search after a short pause in typing. Each search takes a number and only the newest answer is kept.
  useEffect(() => {
    if (!open || trimmed === "") return;
    const timer = setTimeout(async () => {
      const turn = turns.next();
      let found = EMPTY_RESULTS;
      try {
        found = await quickJumpAction(trimmed, engagementId);
      } catch {
        found = EMPTY_RESULTS;
      }
      if (!turns.accept(turn)) return;
      setResults(found);
      setAnswered(trimmed);
      setActive(flatItems(found).length > 0 ? 0 : -1);
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      turns.next(); // an answer still on its way is for text that has since changed
    };
  }, [open, trimmed, engagementId, turns]);

  const go = (href: string) => {
    setOpen(false);
    setText("");
    router.push(href);
  };

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
      if (rows.length === 0) return;
      e.preventDefault();
      setActive((i) => moveActive(i, rows.length, e.key));
    } else if (e.key === "Enter") {
      const row = rows[active] ?? (loading ? undefined : rows[0]);
      if (row) {
        e.preventDefault();
        go(row.href);
      }
    }
  };

  return (
    <div ref={rootRef} className="relative self-center">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts="/"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-md px-2 text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-accent-bright"
      >
        <SearchIcon />
        <span>Go to…</span>
        <kbd aria-hidden="true" className="hidden rounded border border-white/40 px-1.5 text-xs font-normal text-white/80 sm:inline">
          /
        </kbd>
        <span className="sr-only">(press / to open from any page)</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Go to" className="z-40 rounded-lg border border-border bg-surface p-3 text-ink shadow-pop max-sm:fixed max-sm:inset-x-2 max-sm:top-14 sm:absolute sm:right-0 sm:mt-1 sm:w-[28rem]">
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Go to a page, client or engagement"
            aria-expanded={rows.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 && rows[active] ? `${base}-opt-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="Type a name, year or page"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onInputKey}
            className="min-h-10 w-full rounded-md border border-border bg-surface px-3 text-sm text-ink"
          />
          <p role="status" aria-live="polite" className="mt-2 text-sm text-ink-muted">
            {trimmed === "" ? "Find a page, a client or an engagement by name." : loading ? "Searching…" : rows.length === 0 ? `Nothing found for "${answered}".` : ""}
          </p>
          <div id={listId} role="listbox" aria-label="Matches" className="mt-1 max-h-80 overflow-y-auto">
            {groups.map((g, gi) => (
              <div key={g.id} role="group" aria-labelledby={`${base}-g-${g.id}`} className="mt-2">
                <p id={`${base}-g-${g.id}`} className="px-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  {g.title}
                </p>
                {g.items.map((item, n) => {
                  const i = starts[gi] + n;
                  return (
                    <div
                      key={item.href + item.label}
                      id={`${base}-opt-${i}`}
                      role="option"
                      aria-selected={i === active}
                      onMouseMove={() => active !== i && setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => go(item.href)}
                      className={`flex min-h-10 cursor-pointer flex-col justify-center rounded-md px-2 py-1 text-sm ${i === active ? "bg-surface-muted text-accent" : "text-ink"}`}
                    >
                      <span className="font-medium">{item.label}</span>
                      <span className="text-xs text-ink-muted">{item.description}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
