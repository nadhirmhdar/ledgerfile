"use client";

import { useActionState, useState } from "react";
import { discardEngagementAction } from "./discard-actions";
import type { FormState } from "./actions";
import { Button } from "@/ui/button";
import { Field, Input } from "@/ui/form";

const initial: FormState = { ok: true, message: "" };

/** Type the client's name exactly to remove the engagement. The server and the database check it again. */
export function DiscardForm({ engagementId, clientName }: { engagementId: string; clientName: string }) {
  const [state, action, pending] = useActionState(discardEngagementAction, initial);
  const [typed, setTyped] = useState("");
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="engagementId" value={engagementId} />
      <Field label="Type the client's name to confirm" hint={`The name is ${clientName}.`}>
        <Input name="typedName" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" disabled={pending} className="max-w-md" />
      </Field>
      <Button variant="danger" disabled={typed.trim() !== clientName || pending}>
        Remove for good
      </Button>
      <div role="status" className="text-sm">
        {state.message && <p className="font-medium text-danger-strong">{state.message}</p>}
      </div>
    </form>
  );
}
