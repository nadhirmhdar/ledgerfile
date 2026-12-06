import { canLock, type Role } from "../domain/signoff";

/**
 * Where a person lands after signing in (owner decision D6): a partner or the administrator on the Engagements list, everyone else on My work.
 * Built on canLock, the same predicate that makes someone a partner or administrator elsewhere, so there is no second list of roles.
 * Only sign-in uses it: "/" stays the Engagements home for everyone, so the logo and the breadcrumbs go where they always did.
 */
export const landingFor = (role: Role): "/" | "/my-work" => (canLock(role) ? "/" : "/my-work");
