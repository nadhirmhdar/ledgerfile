import { formatAmount } from "@/domain/money";
import { ActionForm } from "@/app/action-form";
import { addMisstatementAction, setMisstatementCorrectedAction } from "@/app/audit-actions";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Disclosure, fieldLabel } from "@/ui/controls";
import { Callout } from "@/ui/feedback";
import { Section } from "@/ui/layout";
import { Table, TCell, THead, TRow } from "@/ui/table";
import type { PlanningCtx } from "./context";

/** MisstatementsSection: moved out of the audit planning page unchanged (UX slice 5, step 1: a pure move). */
export function MisstatementsSection({ c }: { c: PlanningCtx }) {
  const { id, open, reviewer, m, inputCls, overview } = c;
  return (
    <Section
      title="Summary of misstatements"
      id="misstatements"
      description={`Record every misstatement found, other than those clearly trivial${m ? ` (below ${formatAmount(m.trivialMinor)})` : ""}. Amounts are the effect on profit before tax.`}
    >
      <div className="space-y-4">
        {m ? (
          overview.misstatements.exceedsMateriality ? (
            <Callout variant="danger" title="Uncorrected misstatements reach materiality">
              The net uncorrected misstatements reach overall materiality of {formatAmount(m.overallMinor)}. The engagement cannot be locked until they are corrected or the partner records a modified opinion with its basis, on the Auditor&apos;s report page.
            </Callout>
          ) : (
            <Callout variant="info" title="Below materiality">
              The net uncorrected misstatements are below overall materiality of {formatAmount(m.overallMinor)}. Consider also their nature, any offsetting, and items from prior periods.
            </Callout>
          )
        ) : (
          <p className="text-sm text-ink-muted">Set materiality to compare the uncorrected misstatements against it.</p>
        )}
        {overview.misstatements.items.length > 0 && (
          <Table caption="Misstatements">
            <THead>
              <TRow>
                <TCell header="col">Misstatement</TCell>
                <TCell header="col">Type</TCell>
                <TCell header="col" numeric>
                  Profit overstated / (understated)
                </TCell>
                <TCell header="col">Status</TCell>
              </TRow>
            </THead>
            <tbody>
              {overview.misstatements.items.map((x) => (
                <TRow key={x.id} className="align-top">
                  <TCell>
                    {x.description}
                    <div className="text-sm text-ink-muted">
                      {x.recordedBy} on {x.recordedAt}
                    </div>
                  </TCell>
                  <TCell>
                    <Badge tone="neutral" className="capitalize">
                      {x.kind}
                    </Badge>
                  </TCell>
                  <TCell numeric>{formatAmount(x.amountMinor)}</TCell>
                  <TCell>
                    <Badge tone={x.corrected ? "success" : "warning"}>{x.corrected ? "Corrected" : "Uncorrected"}</Badge>
                    {open && reviewer && (
                      <ActionForm action={setMisstatementCorrectedAction} fields={{ misstatementId: x.id, corrected: String(!x.corrected) }} className="mt-2">
                        <Button variant="secondary" size="sm">
                          {x.corrected ? "Mark uncorrected" : "Mark corrected"}
                        </Button>
                      </ActionForm>
                    )}
                  </TCell>
                </TRow>
              ))}
              <TRow className="font-semibold">
                <TCell colSpan={2}>Uncorrected, net</TCell>
                <TCell numeric>{formatAmount(overview.misstatements.uncorrectedNetMinor)}</TCell>
                <TCell className="font-normal text-ink-muted">ignoring direction: {formatAmount(overview.misstatements.uncorrectedGrossMinor)}</TCell>
              </TRow>
            </tbody>
          </Table>
        )}
        {open && (
          <Disclosure summary="Record a misstatement">
            <ActionForm action={addMisstatementAction} fields={{ engagementId: id }}>
              <div className="flex flex-wrap items-end gap-3">
                <label className={`${fieldLabel} min-w-64 flex-1`}>
                  Description
                  <input name="description" required minLength={5} maxLength={1000} className={inputCls} />
                </label>
                <label className={fieldLabel}>
                  Type
                  <select name="kind" defaultValue="factual" className={inputCls}>
                    <option value="factual">Factual</option>
                    <option value="judgemental">Judgemental</option>
                    <option value="projected">Projected</option>
                  </select>
                </label>
                <label className={fieldLabel}>
                  Amount
                  <input name="amount" inputMode="decimal" required className={`${inputCls} w-36 text-right`} />
                </label>
                <label className={fieldLabel}>
                  Effect on profit
                  <select name="direction" defaultValue="overstated" className={inputCls}>
                    <option value="overstated">Profit overstated</option>
                    <option value="understated">Profit understated</option>
                  </select>
                </label>
                <Button variant="primary">Record</Button>
              </div>
            </ActionForm>
          </Disclosure>
        )}
      </div>
    </Section>
  );
}
