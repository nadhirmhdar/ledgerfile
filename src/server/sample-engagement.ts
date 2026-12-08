import type { TbAccount } from "../domain/tb-parse";
import type { Tx } from "./db";
import * as repo from "./repo";
import { SAMPLE_TB_2024, SAMPLE_TB_2025 } from "./sample-data";
import { SAMPLE_CLIENT_NAME } from "./sample-correction";

export const SAMPLE_FILE_2024 = "falcon-tb-2024.xlsx";
export const SAMPLE_FILE_2025 = "falcon-tb-2025.xlsx";

/**
 * Adds the invented Falcon Trading sample to the signed-in person's own firm, the way scripts/seed-common.ts loadSampleClient does for the demo:
 * the client, a 2024 and a 2025 engagement, both trial balances, and the 2024 mappings approved. Every step goes through the ordinary repo function with the
 * person's own session, so each one's permission check and audit entry apply as for any client. The caller runs it in one transaction, so a failure part-way
 * leaves nothing behind. If the sample client is already there it does nothing and says so. The rows are a module (sample-data.ts), not a file read.
 */
export async function addSampleEngagement(
  tx: Tx,
  s: repo.Session,
  data: { y2024: TbAccount[]; y2025: TbAccount[] } = { y2024: SAMPLE_TB_2024, y2025: SAMPLE_TB_2025 },
): Promise<{ created: boolean; engagementId: string | null }> {
  const existing = await tx.query<{ id: string }>(
    "select e.id from clients c left join engagements e on e.client_id = c.id and e.period_end = '2025-12-31' where c.sample_added_at is not null order by e.period_end desc limit 1",
  );
  if (existing.rows.length > 0) return { created: false, engagementId: existing.rows[0].id };
  const client = await repo.createClient(tx, s, SAMPLE_CLIENT_NAME);
  await repo.markSampleClient(tx, client);
  const e2024 = await repo.createEngagement(tx, s, client, "2024-01-01", "2024-12-31");
  await repo.importTrialBalance(tx, s, e2024, SAMPLE_FILE_2024, data.y2024);
  await repo.approveAllMappings(tx, s, e2024);
  const e2025 = await repo.createEngagement(tx, s, client, "2025-01-01", "2025-12-31");
  await repo.importTrialBalance(tx, s, e2025, SAMPLE_FILE_2025, data.y2025);
  return { created: true, engagementId: e2025 };
}
