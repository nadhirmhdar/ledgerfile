import { canCreateClient, canCreateEngagement } from "../domain/permissions";
import type { Role } from "../domain/signoff";
import { canManageFirm } from "./branding-view";
import { canEditPlanningSettings } from "./planning-view";

/**
 * The first-run checklist on the Engagements home (owner decision D7): five steps, each with a state worked out from what the firm already has,
 * so nothing is stored and nothing is marked by hand. Pure; src/server/first-run.ts reads the facts.
 */
export interface FirstRunState {
  role: Role;
  /** Active people in the firm, the person looking included. */
  activePeople: number;
  /** The firm's details, logo or planning settings have been saved at least once. */
  defaultsSaved: boolean;
  /** Clients other than the sample. */
  realClients: number;
  sampleExists: boolean;
  /** Engagements whose client is not the sample. */
  realEngagements: number;
}

export interface FirstRunItem {
  key: "team" | "defaults" | "clients" | "sample" | "engagement";
  title: string;
  done: boolean;
  optional: boolean;
  /** A link to do it, only for someone who can. */
  href: string | null;
  /** The secondary button that adds the sample, only for someone the server accepts. */
  button: "sample" | null;
  /** One sentence: what to do, or who does it. */
  note: string;
}

/**
 * Adding the sample makes a client and two engagements, so it is offered only to a role the server accepts for every call it makes: createClient (a partner or
 * the administrator) and createEngagement (a reviewer or above). The import and the mapping approval have no role test. tests/first-run-db.test.ts pins this to the server.
 */
export const mayAddSample = (role: Role): boolean => canCreateClient(role) && canCreateEngagement(role);

export const SAMPLE_BANNER = "Sample engagement: practise here. The client and figures are invented.";
export const SAMPLE_STAYS = "This adds an invented client with two engagements to your firm. A partner or the administrator can remove them later, as long as no work, confirmation, approval or opinion has been recorded on them and no file has been added.";
export const firstRunCookie = (userId: string): string => `lf_firstrun_${userId}`;

export function firstRunItems(s: FirstRunState): FirstRunItem[] {
  // The same named predicates the pages and the server use: managing the firm's people and details is the administrator's, planning settings a partner's.
  const mayManage = canManageFirm(s.role);
  const mayDefaults = mayManage || canEditPlanningSettings(s.role);
  return [
    {
      key: "team",
      title: "Add your team",
      done: s.activePeople > 1,
      optional: false,
      href: mayManage ? "/team" : null,
      button: null,
      note: mayManage ? "Add the preparers, reviewers and partners who will work in LedgerFile." : "The administrator adds people to the firm.",
    },
    {
      key: "defaults",
      title: "Set your firm's defaults",
      done: s.defaultsSaved,
      optional: false,
      href: mayDefaults ? "/firm" : null,
      button: null,
      note: mayDefaults ? "Your firm's details for reports, and the planning settings every engagement starts from." : "The administrator or a partner sets the firm's details and planning settings.",
    },
    {
      key: "clients",
      title: "Add or import your clients",
      done: s.realClients > 0,
      optional: false,
      href: canCreateClient(s.role) ? "/clients" : null,
      button: null,
      note: canCreateClient(s.role) ? "Type them in one at a time, or import a list." : "A partner or the administrator adds clients.",
    },
    {
      key: "sample",
      title: "Add a sample engagement to practise on",
      done: s.sampleExists,
      optional: true,
      href: null,
      button: mayAddSample(s.role) && !s.sampleExists ? "sample" : null,
      note: s.sampleExists ? "The sample client is in your firm." : mayAddSample(s.role) ? "An invented client with two years of figures, so you can try the steps before real work." : "A partner or the administrator can add it.",
    },
    {
      key: "engagement",
      title: "Start your first engagement",
      done: s.realEngagements > 0,
      optional: false,
      href: null,
      button: null,
      note: canCreateEngagement(s.role) ? "Choose New engagement at the top of this page." : "A reviewer or partner starts it.",
    },
  ];
}

/** The checklist is for a firm with no engagement of its own yet: once one exists for a real client it never shows again. */
export const firmQualifies = (s: FirstRunState): boolean => s.realEngagements === 0;
export const showChecklist = (s: FirstRunState, dismissed: boolean): boolean => firmQualifies(s) && !dismissed;
/** The small link that brings a hidden checklist back, while the firm still qualifies. */
export const showBringBack = (s: FirstRunState, dismissed: boolean): boolean => firmQualifies(s) && dismissed;
