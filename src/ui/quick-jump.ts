import { canLock, type Role } from "../domain/signoff";
import { canManageFirm } from "./branding-view";
import { canEditMethodology } from "./methodology-view";

/**
 * Quick jump, the "Go to…" box in the top bar. Everything here is pure: what is searched for, which firm-level pages a role is shown, and the
 * small decisions the client component makes (when "/" opens it, which row is active, which answer to keep). src/server/quick-jump.ts does the reads.
 */

/** One thing the person can go to: plain data, nothing else. */
export interface JumpItem {
  label: string;
  description: string;
  href: string;
}

export interface JumpResults {
  pages: JumpItem[];
  engagements: JumpItem[];
  clients: JumpItem[];
  firm: JumpItem[];
}

export const EMPTY_RESULTS: JumpResults = { pages: [], engagements: [], clients: [], firm: [] };

/** Clients and engagements are searched from this many characters; pages match from one. */
export const MIN_RECORD_CHARS = 2;
export const MAX_QUERY_CHARS = 100;
export const GROUP_CAP = 8;

/** The text as it is searched: trimmed and cut to the limit. Anything that is not text gives "". */
export const cleanQuery = (raw: unknown): string => (typeof raw === "string" ? raw.trim().slice(0, MAX_QUERY_CHARS).trim() : "");

/** The text as a LIKE pattern that matches it literally anywhere: `!` is the escape character, and it, % and _ are escaped. */
export const likeContains = (text: string): string => `%${text.replace(/[!%_]/g, (c) => `!${c}`)}%`;

export const containsFold = (haystack: string, needle: string): boolean => haystack.toLowerCase().includes(needle.toLowerCase());

/**
 * The firm-level pages, each under the same condition the top bar and the account menu show it today (src/app/(app)/layout.tsx): Engagements, My work,
 * Clients, Team and Account for everyone; Methodology for who may edit it, Audit log for who may lock, Firm for who manages the firm.
 */
export function firmPages(role: Role | string): JumpItem[] {
  const page = (label: string, href: string): JumpItem => ({ label, description: "Page in the firm", href });
  const pages = [page("Engagements", "/"), page("My work", "/my-work"), page("Clients", "/clients"), page("Team", "/team")];
  if (canManageFirm(role)) pages.push(page("Firm", "/firm"));
  if (canEditMethodology(role)) pages.push(page("Methodology", "/firm/methodology"));
  if (canLock(role as Role)) pages.push(page("Audit log", "/firm/audit-log"));
  pages.push(page("Account", "/account"));
  return pages;
}

/** The state of an engagement in words, as the list shows it: archived beats locked beats open. */
export const stateWords = (status: string, archived: boolean): string => (archived ? "archived" : status === "open" ? "open" : "locked");

const ENGAGEMENT_PATH = /^\/engagements\/([^/?#]+)/;
/** The engagement id in the current path, or undefined. Whether it is a real id is checked on the server. */
export const engagementIdFromPath = (pathname: string): string | undefined => ENGAGEMENT_PATH.exec(pathname)?.[1];

// --- The client component's decisions ---------------------------------------------------------------------------------------------------

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: EventTarget | { tagName?: string; isContentEditable?: boolean } | null;
}

const TYPING_TAGS = ["INPUT", "TEXTAREA", "SELECT"];

/** "/" opens the box, except while the person is typing in a field or holding Ctrl, Meta or Alt. */
export function shouldOpenOnKey(e: KeyLike): boolean {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return false;
  const t = e.target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  if (t && (TYPING_TAGS.includes((t.tagName ?? "").toUpperCase()) || t.isContentEditable)) return false;
  return true;
}

/** The groups in the order they are shown, each with its heading; empty groups are left out. */
export function groupsOf(r: JumpResults): { id: string; title: string; items: JumpItem[] }[] {
  return [
    { id: "pages", title: "Pages in this engagement", items: r.pages },
    { id: "engagements", title: "Engagements", items: r.engagements },
    { id: "clients", title: "Clients", items: r.clients },
    { id: "firm", title: "Firm pages", items: r.firm },
  ].filter((g) => g.items.length > 0);
}

/** Every row in display order, across the groups: what the arrow keys walk through. */
export const flatItems = (r: JumpResults): JumpItem[] => groupsOf(r).flatMap((g) => g.items);

/**
 * The active row after a key: -1 means none (the text field has focus). Arrows wrap round the whole list across groups; Home and End go to the
 * first and last row. Nothing to walk through leaves it at -1.
 */
export function moveActive(index: number, count: number, key: string): number {
  if (count <= 0) return -1;
  if (key === "ArrowDown") return index < 0 || index >= count - 1 ? 0 : index + 1;
  if (key === "ArrowUp") return index <= 0 ? count - 1 : index - 1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return index;
}

/**
 * Latest answer wins: each search takes a number from `next()`, and `accept(n)` is true only for the newest number taken so far, so an older
 * answer that arrives after a newer search began is ignored.
 */
export function latestOnly(): { next: () => number; accept: (n: number) => boolean } {
  let latest = 0;
  return { next: () => ++latest, accept: (n) => n === latest };
}
