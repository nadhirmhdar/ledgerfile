import Link from "next/link";
import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import { getBranding } from "@/server/branding";
import { getRetentionYears } from "@/server/retention";
import { setRetentionAction } from "@/app/retention-actions";
import { canLock } from "@/domain/signoff";
import { ActionForm } from "@/app/action-form";
import { removeLogoAction, saveBrandingAction, uploadLogoAction } from "@/app/branding-actions";
import { Button } from "@/ui/button";
import { Callout } from "@/ui/feedback";
import { Field, Input, Textarea } from "@/ui/form";
import { Card, Fact, PageHeader } from "@/ui/layout";
import { BRANDING_SHOWN_ON, LOGO_HINT } from "@/ui/branding-view";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function FirmPage() {
  const session = await getSession();
  const { view, retentionYears } = await withFirm(await getDb(), session.firmId, async (tx) => ({ view: await getBranding(tx), retentionYears: await getRetentionYears(tx) }));
  if (!view) notFound();
  const admin = session.role === "admin";

  return (
    <div className="py-8 text-ink">
      <PageHeader title="Firm" meta={<Fact label="Firm">{view.firmName}</Fact>} subtitle={BRANDING_SHOWN_ON} />
      <div className="mt-6 max-w-3xl space-y-8">
        <Card title="Firm settings" description="Where each of the firm's settings is.">
          <ul className="divide-y divide-border text-sm">
            {[
              { href: "#firm-details", label: "Details and logo", text: "The address and lines printed on the letters and the auditor's report, and the logo. On this page, below." },
              { href: "/firm/planning", label: "Planning settings", text: "The guide ranges and thresholds behind materiality and the planning assistant." },
              { href: "/firm/methodology", label: "Methodology", text: "The audit procedures your firm loads into its programmes, reworded or hidden." },
              { href: "/firm/statement-defaults", label: "Statement defaults", text: "The wording and choices new engagements start from." },
              ...(canLock(session.role) ? [{ href: "/firm/retention", label: "Retention", text: "Archived files and deletion. The retention period is set on this page, below." }] : []),
              ...(canLock(session.role) ? [{ href: "/firm/audit-log", label: "Audit log", text: "Every change made in the firm, who made it and when, filtered and downloaded." }] : []),
            ].map((l) => (
              <li key={l.href} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0">
                <Link href={l.href} className="w-44 shrink-0 font-medium text-accent underline underline-offset-2">
                  {l.label}
                </Link>
                <span className="min-w-0 flex-1 basis-64 text-ink-muted">{l.text}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card
          title="Retention"
          description="How long the firm keeps archived files. The firm sets its own period: the application has no default and states no legal period."
        >
          <p className="text-sm">
            {retentionYears === null
              ? "No retention period is set, so no file is ever past it and nothing can be deleted."
              : `Archived files are kept for ${retentionYears === 1 ? "1 year" : `${retentionYears} years`}, counted from the day each was archived.`}
          </p>
          {admin && (
            <ActionForm action={setRetentionAction} fields={{}} className="mt-3">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Retention period in years" hint="1 to 30. Leave blank for none." className="w-56">
                  <Input name="years" inputMode="numeric" defaultValue={retentionYears ?? ""} maxLength={2} />
                </Field>
                <Button variant="secondary">Save the period</Button>
              </div>
            </ActionForm>
          )}
        </Card>
        {!admin && <Callout variant="info">Only an administrator can change the firm&apos;s details. What is saved is shown below.</Callout>}

        <div id="firm-details" className="scroll-mt-4 space-y-8">
        <Card title="Details" description="Printed under the firm's name on the engagement letter, and in the signature of the auditor's report.">
          {admin ? (
            <ActionForm action={saveBrandingAction} fields={{}}>
              <div className="space-y-4">
                <Field label="Firm name" hint="The name cannot be changed here.">
                  <Input value={view.firmName} readOnly />
                </Field>
                <Field label="Address" hint="Up to 6 lines and 300 characters.">
                  <Textarea name="address" defaultValue={view.address ?? ""} maxLength={300} rows={4} />
                </Field>
                <Field label="Contact line (optional)" hint="For example a phone number, an email address and a website.">
                  <Input name="contactLine" defaultValue={view.contactLine ?? ""} maxLength={200} />
                </Field>
                <Field label="Registration line (optional)" hint="For example a licence or registration number.">
                  <Input name="registrationLine" defaultValue={view.registrationLine ?? ""} maxLength={200} />
                </Field>
                <Button variant="primary">Save</Button>
              </div>
            </ActionForm>
          ) : (
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="font-medium">Address</dt>
                <dd className="whitespace-pre-line text-ink-muted">{view.address ?? "Not set"}</dd>
              </div>
              <div>
                <dt className="font-medium">Contact line</dt>
                <dd className="text-ink-muted">{view.contactLine ?? "Not set"}</dd>
              </div>
              <div>
                <dt className="font-medium">Registration line</dt>
                <dd className="text-ink-muted">{view.registrationLine ?? "Not set"}</dd>
              </div>
            </dl>
          )}
        </Card>

        <Card title="Logo" description={LOGO_HINT}>
          {view.hasLogo ? (
            <div className="space-y-4">
              {/* The logo is served only through this signed-in route; there is no public address for it. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- an authenticated, no-store route, not an optimisable static asset */}
              <img src={`/firm/logo?v=${encodeURIComponent(view.updatedAt ?? "")}`} alt={`${view.firmName} logo`} className="max-h-24 max-w-xs rounded border border-border bg-surface object-contain p-2" />
              {admin && (
                <ActionForm action={removeLogoAction} fields={{}}>
                  <Button variant="secondary">Remove the logo</Button>
                </ActionForm>
              )}
            </div>
          ) : (
            <p className="text-sm text-ink-muted">No logo is set. The downloads show the firm&apos;s name only.</p>
          )}
          {admin && (
            <ActionForm action={uploadLogoAction} fields={{}} className="mt-4">
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-sm font-medium">
                  {view.hasLogo ? "Replace the logo" : "Upload a logo"}
                  <input type="file" name="logo" required accept="image/png,image/jpeg,.png,.jpg,.jpeg" className="text-sm font-normal text-ink file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-md file:border file:border-border-input file:bg-surface file:px-4 file:text-sm file:font-medium file:text-ink hover:file:bg-surface-muted" />
                </label>
                <Button variant="secondary">Upload</Button>
              </div>
            </ActionForm>
          )}
        </Card>
        </div>
      </div>
    </div>
  );
}
