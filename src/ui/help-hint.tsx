import { HELP_DRAFT_LABEL, HELP_DRAFT_NOTE, term, type TermId } from "@/domain/glossary";
import { Callout } from "./feedback";

/**
 * A small "?" beside a term. Opening it shows what the word means in place, in plain words, ending with the draft label. It is a native
 * details element: it works with the keyboard (Tab to it, Enter or Space to open and close) and without scripts, and a screen reader hears
 * "What is a trial balance?" with its open or closed state. The text opens under the "?": on a phone it spans the screen, otherwise it is 18 rem wide.
 */
export function HelpHint({ term: id, align = "start" }: { term: TermId; align?: "start" | "end" }) {
  const t = term(id);
  const name = `What is ${t.phrase}?`;
  return (
    <details className="group ml-1.5 sm:relative inline-block align-middle text-base font-normal text-ink">
      <summary
        aria-label={name}
        className="flex size-6 cursor-pointer list-none items-center justify-center rounded-full border border-border-input bg-surface text-xs font-semibold text-ink-muted hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent group-open:border-accent group-open:text-accent [&::-webkit-details-marker]:hidden"
      >
        <span aria-hidden="true">?</span>
      </summary>
      <div
        className={`absolute z-30 mt-2 rounded-lg border border-border bg-surface p-3 text-left text-sm shadow-pop max-sm:inset-x-4 sm:top-full sm:w-72 ${align === "end" ? "sm:right-0" : "sm:left-0"}`}
      >
        <p className="font-semibold">{t.title}</p>
        <p className="mt-1 text-ink-muted">{t.text}</p>
        <Callout variant="draft" title={HELP_DRAFT_LABEL} className="mt-2">
          {HELP_DRAFT_NOTE}
        </Callout>
      </div>
    </details>
  );
}
