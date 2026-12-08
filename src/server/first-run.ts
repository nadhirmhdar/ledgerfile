import type { Role } from "../domain/signoff";
import type { FirstRunState } from "../ui/first-run";
import { getBranding } from "./branding";
import type { Tx } from "./db";
import { getPlanningSettings } from "./planning";

/**
 * What the first-run checklist needs, read for the signed-in firm (row-level security). The sample is the client flagged when it was added
 * (clients.sample_added_at), whatever it is called now; every other client is a real one.
 */
export async function loadFirstRunState(tx: Tx, role: Role): Promise<FirstRunState> {
  const n = async (sql: string) => Number((await tx.query<{ n: string }>(sql)).rows[0].n);
  return {
    role,
    activePeople: Number((await tx.query<{ n: string }>("select count(*) as n from users where active")).rows[0].n),
    defaultsSaved: (await getBranding(tx))?.updatedAt != null || (await getPlanningSettings(tx)).updatedAt !== null,
    realClients: await n("select count(*) as n from clients where sample_added_at is null"),
    sampleExists: (await n("select count(*) as n from clients where sample_added_at is not null")) > 0,
    realEngagements: await n("select count(*) as n from engagements e join clients c on c.id = e.client_id where c.sample_added_at is null"),
  };
}

/** True when the engagement's client is the sample, for the banner. */
export async function isSampleEngagement(tx: Tx, engagementId: string): Promise<boolean> {
  const { rows } = await tx.query("select 1 from engagements e join clients c on c.id = e.client_id where e.id = $1 and c.sample_added_at is not null", [engagementId]);
  return rows.length > 0;
}
