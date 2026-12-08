"use client";

import { useActionState, useState } from "react";
import { addSampleEngagementAction } from "./first-run-actions";
import type { FormState } from "./actions";
import { Button } from "@/ui/button";

const initial: FormState = { ok: true, message: "" };

/** The secondary button that adds the sample. It asks first, in words, and says when the sample can be removed. */
export function SampleButton({ warning }: { warning: string }) {
  const [asking, setAsking] = useState(false);
  const [state, action, pending] = useActionState(addSampleEngagementAction, initial);
  return (
    <div>
      {!asking && (
        <Button variant="secondary" size="sm" aria-expanded={false} onClick={() => setAsking(true)}>
          Add the sample
        </Button>
      )}
      {asking && (
        <form action={action} className="max-w-md space-y-2 rounded-md border border-border bg-surface-muted px-3 py-3">
          <p className="text-sm">{warning}</p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={pending}>
              {pending ? "Adding…" : "Add it"}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      <div role="status" className="text-sm">
        {state.message && <p className={`mt-1 font-medium ${state.ok ? "text-success-strong" : "text-danger-strong"}`}>{state.message}</p>}
      </div>
    </div>
  );
}
