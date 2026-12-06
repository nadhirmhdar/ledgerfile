import type { Role } from "../domain/signoff";
import type { FirstRunState } from "../ui/first-run";
import { getBranding } from "./branding";
import type { Tx } from "./db";
import { getPlanningSettings } from "./planning";
import { SAMPLE_CLIENT_NAME } from "./sample-correction";

/**
 * What the first-run checklist needs, read for the signed-in firm (row-level security). The sample is recognised by its exact name: if someone renames it, it
 * counts as a real client from then on and the sample is offered again. That is the price of storing nothing new.
 */
export async function loadFirstRunState(tx: Tx, role: Role): Promise<FirstRunState> {
  const n = async (sql: string) => Number((await tx.query<{ n: string }>(sql, [SAMPLE_CLIENT_NAME])).rows[0].n);
  return {
    role,
    activePeople: Number((await tx.query<{ n: string }>("select count(*) as n from users where active")).rows[0].n),
    defaultsSaved: (await getBranding(tx))?.updatedAt != null || (await getPlanningSettings(tx)).updatedAt !== null,
    realClients: await n("select count(*) as n from clients where name <> $1"),
    sampleExists: (await n("select count(*) as n from clients where name = $1")) > 0,
    realEngagements: await n("select count(*) as n from engagements e join clients c on c.id = e.client_id where c.name <> $1"),
  };
}

/** True when the engagement's client is the sample, for the banner. */
export async function isSampleEngagement(tx: Tx, engagementId: string): Promise<boolean> {
  const { rows } = await tx.query("select 1 from engagements e join clients c on c.id = e.client_id where e.id = $1 and c.name = $2", [engagementId, SAMPLE_CLIENT_NAME]);
  return rows.length > 0;
}
