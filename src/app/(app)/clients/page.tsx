import Link from "next/link";
import { getDb, withFirm } from "@/server/db";
import { getSession } from "@/server/session";
import { listClientRows, removedClientName } from "@/server/clients";
import { canCreateClient } from "@/domain/permissions";
import { yearEndText } from "@/domain/client-details";
import { LinkButton } from "@/ui/button";
import { clientsEmpty } from "@/ui/empty-states";
import { Callout, EmptyState } from "@/ui/feedback";
import { SearchField } from "@/ui/form";
import { PageHeader } from "@/ui/layout";
import { Table, TCell, THead, TRow } from "@/ui/table";
import { count } from "@/ui/text";

export const dynamic = "force-dynamic";

/** The firm's clients, with a search. Anyone in the firm can read it; the details are edited on each client's page by someone who may add a client. */
export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; removed?: string | string[] }> }) {
  const { q: raw, removed } = await searchParams;
  const q = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  const session = await getSession();
  // After a removal: only the client's id is in the address, and the name comes from the audit entry.
  const { clients, gone } = await withFirm(await getDb(), session.firmId, async (tx) => ({
    clients: await listClientRows(tx, q),
    gone: typeof removed === "string" ? await removedClientName(tx, removed) : null,
  }));
  const mayAdd = canCreateClient(session.role);
  const empty = clientsEmpty({ searching: q.trim() !== "", mayAdd });
  return (
    <div className="py-8 text-ink">
      <PageHeader
        title="Clients"
        subtitle={q.trim() ? `${count(clients.length, "client")} match “${q.trim()}”.` : clients.length === 0 ? "No clients yet." : `${count(clients.length, "client")}.`}
        actions={
          mayAdd ? (
            <LinkButton variant="secondary" href="/clients/import">
              Import clients
            </LinkButton>
          ) : undefined
        }
      />
      {gone && (
        <Callout variant="success" className="mt-6">
          {gone} was removed.
        </Callout>
      )}
      <form method="get" action="/clients" role="search" className="mt-6 flex flex-wrap items-end gap-3">
        <SearchField id="client-search" label="Search clients" defaultValue={q} placeholder="Name or licence number" className="min-w-0 flex-1 sm:max-w-sm" />
        {q.trim() && (
          <Link href="/clients" className="text-sm text-accent hover:underline">
            Show every client
          </Link>
        )}
      </form>
      <section aria-label="Clients" className="mt-6">
        {clients.length === 0 ? (
          <EmptyState
            title={empty.title}
            description={empty.description}
            action={
              empty.actions ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <LinkButton href="/" variant="primary">
                    Go to Engagements
                  </LinkButton>
                  <LinkButton href="/clients/import" variant="secondary">
                    Import clients
                  </LinkButton>
                </div>
              ) : undefined
            }
          />
        ) : (
          <Table caption="Clients">
            <THead>
              <TRow>
                <TCell header="col">Client</TCell>
                <TCell header="col">Licence number</TCell>
                <TCell header="col">Year-end</TCell>
                <TCell header="col" numeric>
                  Engagements
                </TCell>
              </TRow>
            </THead>
            <tbody>
              {clients.map((c) => (
                <TRow key={c.id}>
                  <TCell header="row">
                    <Link href={`/clients/${c.id}`} className="rounded-sm text-accent hover:underline">
                      {c.name}
                    </Link>
                  </TCell>
                  <TCell>{c.licenceNumber ?? <span className="text-ink-muted">Not set</span>}</TCell>
                  <TCell>{c.yearEnd ? yearEndText(c.yearEnd) : <span className="text-ink-muted">Not set</span>}</TCell>
                  <TCell numeric>{c.engagements}</TCell>
                </TRow>
              ))}
            </tbody>
          </Table>
        )}
      </section>
    </div>
  );
}
