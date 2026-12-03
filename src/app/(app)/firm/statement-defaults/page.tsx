import Link from "next/link";
import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import { loadFirmDefaults } from "@/server/statement-defaults";
import { canLock } from "@/domain/signoff";
import { StatementDefaultsSection } from "@/ui/statement-defaults-section";
import { PageHeader } from "@/ui/layout";

export const dynamic = "force-dynamic";

/** The firm's statement defaults, on their own page (they were a card on the Firm page). Anyone signed in reads them; a partner or administrator changes them, as before. */
export default async function StatementDefaultsPage() {
  const session = await getSession();
  const defaults = await withFirm(await getDb(), session.firmId, (tx) => loadFirmDefaults(tx));
  return (
    <div className="py-8 text-ink">
      <PageHeader
        breadcrumb={[{ label: "Firm", href: "/firm" }]}
        title="Statement defaults"
        subtitle="The wording and choices new engagements start from. Engagements already started are unchanged."
      />
      <div className="mt-6 max-w-3xl space-y-8">
        <StatementDefaultsSection defaults={defaults} mayEdit={canLock(session.role)} />
        <p className="text-sm">
          <Link href="/firm" className="font-medium text-accent underline underline-offset-2">
            Back to the firm page
          </Link>
        </p>
      </div>
    </div>
  );
}
