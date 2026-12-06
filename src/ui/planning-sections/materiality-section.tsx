import { HelpHint } from "@/ui/help-hint";
import { BENCHMARKS, type Benchmark } from "@/domain/audit";
import { formatAmount } from "@/domain/money";
import { ActionForm } from "@/app/action-form";
import { setMaterialityAction } from "@/app/audit-actions";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Disclosure, fieldLabel } from "@/ui/controls";
import { Callout } from "@/ui/feedback";
import { Section, Stat } from "@/ui/layout";
import { waitingFor } from "@/ui/audit-view";
import type { PlanningCtx } from "./context";

/** MaterialitySection: moved out of the audit planning page unchanged (UX slice 5, step 1: a pure move). */
export function MaterialitySection({ c }: { c: PlanningCtx }) {
  const { id, open, reviewer, m, guide, guideWarnings, inputCls, overview } = c;
  return (
    <Section
      title="Materiality" hint={<HelpHint term="materiality" />}
      description={
        <>
          Also set here: performance materiality <HelpHint term="performance-materiality" /> and the clearly trivial threshold <HelpHint term="clearly-trivial" />.
        </>
      }
      id="materiality"
    >
      {m ? (
        <div className="space-y-3">
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <li>
              <Stat label="Overall materiality" value={formatAmount(m.overallMinor)} hint={`${m.percentageBp / 100}% of ${BENCHMARKS[m.benchmark].label.toLowerCase()} (${formatAmount(m.benchmarkAmountMinor)})`} />
            </li>
            <li>
              <Stat label="Performance materiality" value={formatAmount(m.performanceMinor)} hint={`${m.performancePct}% of overall`} />
            </li>
            <li>
              <Stat label="Clearly trivial below" value={formatAmount(m.trivialMinor)} hint={`${m.trivialPct}% of overall`} />
            </li>
          </ul>
          {overview.materialityStale && (
            <Callout variant="danger" title="Materiality may be out of date">
              The benchmark figure is now {formatAmount(overview.benchmarks[m.benchmark])}, not the {formatAmount(m.benchmarkAmountMinor)} materiality was based on. Revise materiality, or save it again to confirm it still stands.
            </Callout>
          )}
          {guideWarnings.length > 0 && <Callout variant="warning">Outside the guide ranges: {guideWarnings.join(" ")} Make sure the rationale explains why.</Callout>}
          <p className="text-sm">
            <span className="font-medium">Rationale:</span> {m.rationale}{" "}
            <span className="text-ink-muted">
              Set by {m.setBy} on {m.setAt}
              {overview.revisions > 1 ? `; revision ${overview.revisions} (earlier figures are kept in the audit log)` : ""}.
            </span>
          </p>
        </div>
      ) : (
        <p className="text-sm text-ink-muted">Materiality has not been set.</p>
      )}
      {open && !reviewer && !m && <p className="mt-3"><Badge tone="neutral">{waitingFor("reviewer")}</Badge></p>}
      {open && reviewer && (
        <Disclosure summary={m ? "Revise materiality" : "Set materiality"} open={!m} className="mt-4">
          <ActionForm action={setMaterialityAction} fields={{ engagementId: id }}>
            <div className="flex flex-wrap items-end gap-3">
              <label className={fieldLabel}>
                Benchmark
                <select name="benchmark" defaultValue={m?.benchmark ?? "revenue"} className={inputCls}>
                  {(Object.keys(BENCHMARKS) as Benchmark[]).map((b) => (
                    <option key={b} value={b} disabled={overview.benchmarks[b] <= 0}>
                      {BENCHMARKS[b].label}: {formatAmount(overview.benchmarks[b])} (guide {guide.benchmarks[b].minBp / 100}% to {guide.benchmarks[b].maxBp / 100}%)
                    </option>
                  ))}
                </select>
              </label>
              <label className={fieldLabel}>
                % of benchmark
                <input name="percentage" inputMode="decimal" required defaultValue={m ? m.percentageBp / 100 : 1} className={`${inputCls} w-24 text-right`} />
              </label>
              <label className={fieldLabel}>
                Performance % (guide {guide.performance.min} to {guide.performance.max})
                <input name="performancePct" inputMode="numeric" required defaultValue={m?.performancePct ?? 75} className={`${inputCls} w-24 text-right`} />
              </label>
              <label className={fieldLabel}>
                Trivial % (guide up to {guide.trivialMax})
                <input name="trivialPct" inputMode="numeric" required defaultValue={m?.trivialPct ?? 5} className={`${inputCls} w-24 text-right`} />
              </label>
            </div>
            <label className={`${fieldLabel} mt-3`}>
              Rationale: why this benchmark and these percentages
              <textarea name="rationale" required minLength={10} maxLength={2000} rows={2} defaultValue={m?.rationale ?? ""} className={`${inputCls} min-h-20`} />
            </label>
            <p className="mt-2 text-sm text-ink-muted">The guide ranges are common practice, not a requirement of any standard. A choice outside them is allowed; explain it in the rationale.</p>
            <Button variant="primary" className="mt-3">
              {m ? "Save revision" : "Set materiality"}
            </Button>
          </ActionForm>
        </Disclosure>
      )}
    </Section>
  );
}
