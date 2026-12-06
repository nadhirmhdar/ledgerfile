"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import { addSampleEngagement } from "@/server/sample-engagement";
import { firstRunCookie } from "@/ui/first-run";
import type { FormState } from "./actions";

/**
 * Adds the invented sample client with its two engagements to the signed-in person's own firm, in one transaction and in their own session
 * (the repo functions it calls check the person's role and write the audit log as for any client). Only ever asked for by a person; nothing runs at sign-up.
 */
export async function addSampleEngagementAction(): Promise<FormState> {
  const session = await getSession();
  let engagementId: string | null;
  try {
    const result = await withFirm(await getDb(), session.firmId, (tx) => addSampleEngagement(tx, session));
    if (!result.created) return { ok: true, message: "The sample engagement is already in your firm; nothing was added." };
    engagementId = result.engagementId;
  } catch (e) {
    return { ok: false, message: e instanceof Error && !("code" in e) ? e.message : "The sample engagement was not added." };
  }
  revalidatePath("/");
  redirect(`/engagements/${engagementId}`);
}

/** Hide the checklist for this person in this browser: a cookie named for their id, so another account in the same browser still sees it. */
export async function hideFirstRunAction(): Promise<void> {
  const session = await getSession();
  (await cookies()).set(firstRunCookie(session.userId), "1", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  revalidatePath("/");
}

export async function showFirstRunAction(): Promise<void> {
  const session = await getSession();
  (await cookies()).delete(firstRunCookie(session.userId));
  revalidatePath("/");
}
