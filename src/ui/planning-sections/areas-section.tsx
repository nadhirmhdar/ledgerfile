import Link from "next/link";
import { HelpHint } from "@/ui/help-hint";
import { RISK_LEVELS } from "@/domain/audit";
import { fillPlan, REVENUE_FLAG_TEXT, revenueRatingFlag } from "@/domain/planning-questions";
import { SuggestionFill } from "@/ui/suggestion-fill";
import { savePlanningAnswerAction } from "@/app/planning-answers-actions";
import { ActionForm } from "@/app/action-form";
import { setAreaRisksAction } from "@/app/audit-actions";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { ctl, ctlWarn, Disclosure, fieldLabel } from "@/ui/controls";
import { Callout, ProgressBar } from "@/ui/feedback";
import { Section } from "@/ui/layout";
import { programmeProgress, riskSummary, waitingFor } from "@/ui/audit-view";
import { ExpandRow } from "@/ui/area-row";
import { AreaAssignees } from "@/ui/area-assignees";
import type { PlanningCtx } from "./context";

/** AreasSection: moved out of the audit planning page unchanged (UX slice 5, step 1: a pure move). */
export function AreasSection({ c }: { c: PlanningCtx }) {
  const { id, base, open, reviewer, assertionLabel, levelLabel, sigBadge, overview, planned, significance, revenue, areaTeams, team } = c;
  return (
    <Section
      title="Risk assessment and programmes" hint={<HelpHint term="risk-of-material-misstatement" />}
      id="areas"
      description={
        <>
          Rating an area&apos;s assertions <HelpHint term="assertion" /> loads its programme; ratings of moderate or above add procedures <HelpHint term="procedure" />. Procedures with work recorded are never removed.
        </>
      }
    >
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface shadow-card">
        {overview.areas.map((area) => {
          const risk = riskSummary({ assessed: area.assessed, fixedRisk: area.fixedRisk, risks: area.risks });
          const prog = programmeProgress(area);
          const label = area.fixedRisk ? (open && reviewer && area.procedures === 0 ? "Load programme" : "Details") : open && reviewer ? (area.assessed ? "Change ratings" : "Assess risk") : "View ratings";
          const plan = fillPlan(
            planned!.derivation.areaSuggestions.filter((s) => s.areaCode === area.code).map((s) => ({ assertion: s.assertion, level: s.level, reason: s.reason })),
            area.risks,
          );
          const sig = significance.get(area.code);
          const head = (
            <>
              <h3 className="min-w-0 basis-full font-semibold sm:basis-64">
                <Link href={`${base}/audit/${area.code}`} className="rounded-sm text-accent hover:underline">
                  {area.code} {area.title}
                </Link>
              </h3>
              <AreaAssignees area={areaTeams.get(area.code)} engagement={{ preparerId: team?.preparer?.id ?? null, reviewerId: team?.reviewer?.id ?? null }} className="basis-full" />
              <Badge tone={risk.tone}>{risk.label}</Badge>
              {sigBadge(area.code, !!area.fixedRisk)}
              {prog.loaded ? (
                <span className="flex min-w-40 flex-1 items-center gap-2 sm:max-w-xs">
                  <span className="min-w-16 flex-1">
                    <ProgressBar value={prog.done} max={prog.total} label={`${area.code} programme: ${prog.label}`} showText={false} />
                  </span>
                  <span className="text-sm whitespace-nowrap text-ink-muted">
                    {prog.done} of {prog.total}
                  </span>
                </span>
              ) : (
                <span className="text-sm text-ink-muted">{prog.label}</span>
              )}
              {prog.toReview && <Badge tone="warning">{prog.toReview}</Badge>}
              {prog.toFinish && <Badge tone="warning">{prog.toFinish}</Badge>}
            </>
          );
          return (
            <ExpandRow key={area.code} head={head} label={label}>
              {revenueRatingFlag(area.code, area.risks, revenue.rebutted).length > 0 && (
                <div className="mb-3">
                  <Callout variant="warning" title="Below the presumed risk">
                    {REVENUE_FLAG_TEXT(revenueRatingFlag(area.code, area.risks, revenue.rebutted))}
                  </Callout>
                </div>
              )}
              {area.fixedRisk ? (
                <div className="text-sm">
                  <p>
                    Treated as a significant risk on every audit, so there is nothing to rate.{" "}
                    <Link href={`${base}/audit/journals`} className="font-medium text-accent hover:underline">
                      Import the journal listing and select entries to test
                    </Link>
                    .
                  </p>
                  {open && reviewer && area.procedures === 0 && (
                    <ActionForm action={setAreaRisksAction} fields={{ engagementId: id, areaCode: area.code }} className="mt-2">
                      <Button variant="secondary">Load programme</Button>
                    </ActionForm>
                  )}
                </div>
              ) : open && reviewer ? (
                <ActionForm action={setAreaRisksAction} fields={{ engagementId: id, areaCode: area.code }}>
                  <div className="flex flex-wrap items-end gap-3">
                    {area.assertions.map((a) => (
                      <label key={a} className={fieldLabel}>
                        {assertionLabel.get(a)}
                        <select name={`risk-${a}`} required defaultValue={area.risks[a] ?? ""} className={area.risks[a] ? ctl : ctlWarn}>
                          <option value="" disabled>
                            Not assessed
                          </option>
                          {RISK_LEVELS.map((l) => (
                            <option key={l.code} value={l.code}>
                              {l.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                    <Button variant="primary">Save and load programme</Button>
                  </div>
                  {(plan.fill.length > 0 || plan.kept.length > 0) && (
                    <div className="mt-3 space-y-1 text-sm" id={`suggestions-${area.code}`}>
                      <p className="font-medium">Suggested ratings (an unreviewed draft, from the planning assistant)</p>
                      <ul className="space-y-1">
                        {plan.fill.map((s) => (
                          <li key={s.assertion}>
                            {assertionLabel.get(s.assertion as never)}: {s.level}. <span className="text-ink-muted">{s.reason}</span>
                          </li>
                        ))}
                        {plan.kept.map((s) => (
                          <li key={s.assertion}>
                            {assertionLabel.get(s.assertion as never)}: already rated {levelLabel.get(s.current as never)?.toLowerCase()}, so the suggestion of {s.suggested} is not applied. <span className="text-ink-muted">{s.reason}</span>
                          </li>
                        ))}
                      </ul>
                      {plan.fill.length > 0 && <SuggestionFill fill={plan.fill} />}
                      <p className="text-ink-muted">Filling puts the suggestions in the blank boxes only. Nothing is saved until you press Save, and a rating already set is never changed by a suggestion.</p>
                    </div>
                  )}
                </ActionForm>
              ) : (
                <div className="text-sm">
                  <p>{area.assessed ? area.assertions.map((a) => `${assertionLabel.get(a)}: ${levelLabel.get(area.risks[a]!)}`).join(" · ") : "Not yet assessed."}</p>
                  {open && !reviewer && !area.assessed && (
                    <p className="mt-1">
                      <Badge tone="neutral">{waitingFor("reviewer")}</Badge>
                    </p>
                  )}
                </div>
              )}
              {sig && !area.fixedRisk && (sig.suggested !== null || sig.stored !== null || open) && (
                <div className="mt-4 border-t border-border pt-3 text-sm" id={`significance-${area.code}`}>
                  <p className="font-medium">Significant area</p>
                  <p>
                    Suggested: {sig.suggested === "yes" ? "significant" : sig.suggested === "no" ? "not significant" : "no suggestion"}. <span className="text-ink-muted">Source: {sig.reason}</span>
                  </p>
                  {sig.stored && (
                    <p>
                      <span className="font-medium">Decision:</span> {sig.stored.value === "yes" ? "significant" : "not significant"}{" "}
                      <span className="text-ink-muted">
                        ({sig.stored.source === "auto" ? "suggestion confirmed by" : "decided by"} {sig.stored.by} on {sig.stored.at}).
                      </span>
                      {sig.stored.reason ? ` Reason for differing: ${sig.stored.reason}` : ""}
                    </p>
                  )}
                  {open && sig.suggested !== null && !sig.stored && (
                    <ActionForm action={savePlanningAnswerAction} fields={{ engagementId: id, key: `sig_${area.code}`, value: sig.suggested }} className="mt-2">
                      <Button variant="secondary">Confirm: {sig.suggested === "yes" ? "significant" : "not significant"}</Button>
                    </ActionForm>
                  )}
                  {open && (
                    <Disclosure summary={sig.stored ? "Change the decision" : sig.suggested ? "Decide differently" : "Record a decision"} className="mt-3">
                      <ActionForm action={savePlanningAnswerAction} fields={{ engagementId: id, key: `sig_${area.code}` }}>
                        <div className="flex flex-wrap items-end gap-3">
                          <label className={fieldLabel}>
                            This area is
                            <select name="value" required defaultValue={sig.stored?.value ?? ""} className={ctl}>
                              <option value="" disabled>
                                Choose
                              </option>
                              <option value="yes">Significant</option>
                              <option value="no">Not significant</option>
                            </select>
                          </label>
                          <label className={`${fieldLabel} min-w-64 flex-1`}>
                            Reason{sig.suggested ? " (required when it differs from the suggestion)" : ""}
                            <input name="reason" maxLength={2000} className={ctl} />
                          </label>
                          <Button variant="primary">Save the decision</Button>
                        </div>
                      </ActionForm>
                    </Disclosure>
                  )}
                </div>
              )}
            </ExpandRow>
          );
        })}
      </ul>
    </Section>
  );
}
