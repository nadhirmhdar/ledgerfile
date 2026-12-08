"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import { discardEngagement } from "@/server/repo";
import { removeClient } from "@/server/clients";
import type { FormState } from "./actions";

/** Remove a mistaken or sample engagement, then show the client's page. Who may and what may be removed is checked on the server. */
export async function discardEngagementAction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await getSession();
  let removed;
  try {
    const id = String(form.get("engagementId") ?? "");
    const typed = String(form.get("typedName") ?? "").trim();
    removed = await withFirm(await getDb(), session.firmId, (tx) => discardEngagement(tx, session, id, typed));
  } catch (e) {
    const known = e instanceof Error && !("code" in e);
    if (!known) console.error("discard action failed:", e instanceof Error ? e.message : "unknown error");
    return { ok: false, message: known ? e.message : "The engagement was not removed." };
  }
  revalidatePath("/", "layout");
  redirect(`/clients/${removed.clientId}?removed=${removed.periodStart}_${removed.periodEnd}`);
}

/** Remove a client that has no engagements, then show the list. */
export async function removeClientAction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await getSession();
  const id = String(form.get("clientId") ?? "");
  try {
    const typed = String(form.get("typedName") ?? "").trim();
    await withFirm(await getDb(), session.firmId, (tx) => removeClient(tx, session, id, typed));
  } catch (e) {
    const known = e instanceof Error && !("code" in e);
    if (!known) console.error("remove client action failed:", e instanceof Error ? e.message : "unknown error");
    return { ok: false, message: known ? e.message : "The client was not removed." };
  }
  revalidatePath("/", "layout");
  redirect(`/clients?removed=${id}`);
}
