import type { Tx } from "./db";
import { auditPlaces } from "./quick-jump-audit";
import { engagementNavState } from "./engagement-nav-state";
import { getEngagement } from "./repo";
import { visibleNavGroups, sectionHref } from "../ui/engagement-nav";
import type { Role } from "../domain/signoff";
import { cleanQuery, containsFold, EMPTY_RESULTS, firmPages, GROUP_CAP, likeContains, MIN_RECORD_CHARS, stateWords, type JumpItem, type JumpResults } from "../ui/quick-jump";

// The same id pattern as src/app/auth-actions.ts: a path such as /engagements/roll-forward must not reach a uuid column.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What the person can go to that matches the text, read inside their own firm's transaction (row-level security limits every query to it).
 * Plain parameterised SQL with ILIKE and a literal-matching pattern; at most GROUP_CAP rows per group. Reads only: nothing is recorded.
 * Bad input (text that is not a string, an id that is not a uuid) gives nothing for that part and never throws.
 */
export async function quickJump(tx: Tx, session: { role: Role }, rawQuery: unknown, rawEngagementId?: unknown): Promise<JumpResults> {
  const text = cleanQuery(rawQuery);
  if (text === "") return { ...EMPTY_RESULTS };
  const out: JumpResults = { pages: [], engagements: [], clients: [], firm: [] };

  if (typeof rawEngagementId === "string" && UUID.test(rawEngagementId)) {
    // getEngagement runs under the person's firm: another firm's id finds no row, and the answer is the same as for an id that does not exist.
    const engagement = await getEngagement(tx, rawEngagementId);
    if (engagement) {
      // `current` is "home": only the id is sent, and the menu always lists Home, so this differs from the menu only for the one page the person
      // is on while the audit is off (the menu keeps that page listed; here it is not).
      const state = await engagementNavState(tx, session, engagement.id, engagement.status, engagement.archivedAt !== null, "home");
      out.pages = visibleNavGroups(state)
        .flatMap((g) => g.items)
        .filter((i) => containsFold(i.label, text))
        .map((i): JumpItem => ({ label: i.label, description: "Page in this engagement", href: sectionHref(engagement.id, i.path) }));
      out.pages.push(...(await auditPlaces(tx, engagement.id, text)));
    }
  }

  out.firm = firmPages(session.role).filter((p) => containsFold(p.label, text));

  if (text.length >= MIN_RECORD_CHARS) {
    const like = likeContains(text);
    const clients = await tx.query<{ id: string; name: string }>("select id, name from clients where name ilike $1 escape '!' order by name limit $2", [like, GROUP_CAP]);
    out.clients = clients.rows.map((c) => ({ label: c.name, description: "Client", href: `/clients/${c.id}` }));
    const engagements = await tx.query<{ id: string; clientName: string; periodStart: string; periodEnd: string; status: string; archived: boolean }>(
      `select e.id, c.name as "clientName", to_char(e.period_start, 'YYYY-MM-DD') as "periodStart", to_char(e.period_end, 'YYYY-MM-DD') as "periodEnd",
              e.status, e.archived_at is not null as archived
       from engagements e join clients c on c.id = e.client_id
       where c.name ilike $1 escape '!' or to_char(e.period_start, 'YYYY-MM-DD') like $1 escape '!' or to_char(e.period_end, 'YYYY-MM-DD') like $1 escape '!'
       order by e.period_end desc, c.name limit $2`,
      [like, GROUP_CAP],
    );
    out.engagements = engagements.rows.map((e) => ({
      label: `${e.clientName}, ${e.periodStart} to ${e.periodEnd}`,
      description: `Engagement ${e.periodEnd.slice(0, 4)}, ${stateWords(e.status, e.archived)}`,
      href: `/engagements/${e.id}`,
    }));
  }
  return out;
}
