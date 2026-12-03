/**
 * The words of the empty pages that teach: what the place is for, the first thing to do, and who does it when the signed-in person cannot.
 * Pure, so each role's wording is tested. The pages offer a button only where the person can use it.
 */

/** The engagements list's column for the prior-year link, and what its cell says. */
export const LAST_YEARS_FILE = "Last year's file";
export const lastYearsFile = (linked: boolean): string => (linked ? "Linked" : "Not linked");

export interface HomeEmpty {
  title: string;
  description: string;
  /** Offer the "Import clients" link: only for a person who can add clients, and only while there are none. */
  importLink: boolean;
}

const WHAT_AN_ENGAGEMENT_IS = "An engagement is one client's work for one period: its trial balance, team, working papers and report.";

/** The Engagements page when the firm has no engagement. The buttons it points to are at the top of the page. */
export function homeEmpty(o: { mayCreateEngagement: boolean; mayCreateClient: boolean; clientCount: number }): HomeEmpty {
  const title = "No engagements yet";
  if (!o.mayCreateEngagement) return { title, description: `${WHAT_AN_ENGAGEMENT_IS} A reviewer or partner creates them; they will appear here.`, importLink: false };
  if (o.clientCount > 0) return { title, description: `${WHAT_AN_ENGAGEMENT_IS} Choose New engagement at the top of the page to start the first one.`, importLink: false };
  if (o.mayCreateClient) return { title, description: `${WHAT_AN_ENGAGEMENT_IS} Add a client with New client at the top of the page, or import your client list, then start the first engagement.`, importLink: true };
  return { title, description: `${WHAT_AN_ENGAGEMENT_IS} A partner adds the client first; then you can start the engagement.`, importLink: false };
}

/** My work with nothing waiting. The page cannot tell "not on a team" from "nothing open", so the words hold for both. */
export function myWorkEmpty(o: { mayAssign: boolean }): { title: string; description: string } {
  return {
    title: "Nothing waits for you yet",
    description: o.mayAssign
      ? "You are not on a team with open work yet. Assign the team on each engagement's Team and settings page, and the work shows here."
      : "You are not on a team with open work yet. A partner assigns the team on each engagement.",
  };
}

/** The Clients page when there is no client, or no client matches the search. */
export function clientsEmpty(o: { searching: boolean; mayAdd: boolean }): { title: string; description: string; actions: boolean } {
  if (o.searching) return { title: "No client matches", description: "Try part of the name or the licence number.", actions: false };
  const what = "A client is a company you do engagements for.";
  return o.mayAdd
    ? { title: "No clients yet", description: `${what} Add one with New client on the Engagements page, or import a list.`, actions: true }
    : { title: "No clients yet", description: `${what} A partner or the administrator adds clients.`, actions: false };
}

/** An area with no test schedule. */
export const noSchedules = (o: { canStart: boolean }): string =>
  `No test schedules yet. A test schedule holds the items tested for this area.${o.canStart ? " Start one below." : ""}`;

/** A test schedule with no line. */
export const noLines = (o: { editable: boolean }): string =>
  o.editable ? "No lines yet. Import the client's listing above, or add a line." : "No lines were added to this schedule.";
