"use server";

import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import { quickJump } from "@/server/quick-jump";
import { EMPTY_RESULTS, type JumpResults } from "@/ui/quick-jump";

/**
 * The "Go to…" search. A read: it records nothing (no audit-log row, and the text is not logged). The firm and the person come from the session,
 * never from the request; the text and the open engagement's id are the only inputs. It returns plain data and does not revalidate or set a
 * cookie, so the page the person is on is not drawn again. Any failure gives an empty answer rather than an error.
 */
export async function quickJumpAction(query: string, engagementId?: string): Promise<JumpResults> {
  const session = await getSession();
  try {
    return await withFirm(await getDb(), session.firmId, (tx) => quickJump(tx, session, query, engagementId));
  } catch {
    return { ...EMPTY_RESULTS };
  }
}
