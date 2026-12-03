/**
 * Plain-words help for the terms a first-time user meets. Pure data: the "What is this?" hints on the pages read it.
 *
 * The wording is LedgerFile's own, written for a newcomer, and it is draft help text: nobody has reviewed it against a standard or a firm's
 * methodology, and it is not a quotation of any. It explains what a word means in this application; it does not say what a standard requires.
 */

export const TERM_IDS = [
  "trial-balance",
  "mapping",
  "lead-sheet",
  "materiality",
  "performance-materiality",
  "clearly-trivial",
  "assertion",
  "significant-risk",
  "risk-of-material-misstatement",
  "procedure",
  "test-schedule",
  "tickmark",
  "sign-off",
  "lock",
  "roll-forward",
  "engagement-quality-review",
  "working-paper-index",
] as const;

export type TermId = (typeof TERM_IDS)[number];

export interface GlossaryTerm {
  id: TermId;
  /** The term as a heading: "Trial balance". */
  title: string;
  /** How it reads after "What is": "a trial balance". */
  phrase: string;
  /** One or two sentences. */
  text: string;
  /** Every entry is draft help text. */
  draft: true;
}

/** The label that ends every hint. */
export const HELP_DRAFT_LABEL = "Draft help text";
export const HELP_DRAFT_NOTE = "Written for newcomers in LedgerFile's own words. Not reviewed, and not the wording of any standard.";

export const GLOSSARY: GlossaryTerm[] = [
  {
    id: "trial-balance",
    title: "Trial balance",
    phrase: "a trial balance",
    text: "The list of the client's accounts with a balance for each, at the end of the period. Everything else on the file is built from it.",
    draft: true,
  },
  {
    id: "mapping",
    title: "Mapping",
    phrase: "mapping",
    text: "Choosing, for each account, which line of the financial statements it belongs to. Accounts in the same group end up on the same lead sheet.",
    draft: true,
  },
  {
    id: "lead-sheet",
    title: "Lead sheet",
    phrase: "a lead sheet",
    text: "One page for one line of the statements, such as receivables or revenue. It lists the accounts behind the line and is where the work on that line is signed off.",
    draft: true,
  },
  {
    id: "materiality",
    title: "Materiality",
    phrase: "materiality",
    text: "An amount set for the engagement. A mistake bigger than it could change what a reader of the statements decides, so planning and testing are sized by it.",
    draft: true,
  },
  {
    id: "performance-materiality",
    title: "Performance materiality",
    phrase: "performance materiality",
    text: "A lower amount, set below materiality, to size the testing. It leaves room for small mistakes that add up.",
    draft: true,
  },
  {
    id: "clearly-trivial",
    title: "Clearly trivial threshold",
    phrase: "the clearly trivial threshold",
    text: "An amount so small that a difference below it need not be collected or tracked. It is set by the firm's rule, as a share of overall materiality.",
    draft: true,
  },
  {
    id: "assertion",
    title: "Assertion",
    phrase: "an assertion",
    text: "A claim the client's figures make, for example that a balance exists, is complete, or is valued correctly. Risks and tests are written against assertions.",
    draft: true,
  },
  {
    id: "significant-risk",
    title: "Significant risk",
    phrase: "a significant risk",
    text: "An area that needs special attention because a mistake there would be serious or likely. A person decides which areas are significant; the suggestion on the planning page comes from the size of the balances, so it is only a starting point.",
    draft: true,
  },
  {
    id: "risk-of-material-misstatement",
    title: "Risk of material misstatement",
    phrase: "the risk of material misstatement",
    text: "How likely it is that an area's figures contain a mistake large enough to matter. Each assertion in an area is rated low, moderate, high or significant risk, and the ratings decide which procedures are added.",
    draft: true,
  },
  {
    id: "procedure",
    title: "Procedure or programme",
    phrase: "a procedure or programme",
    text: "A step of audit work, such as checking a sample of invoices. An area's programme is its list of steps, and each step is given a status as it is worked.",
    draft: true,
  },
  {
    id: "test-schedule",
    title: "Test schedule",
    phrase: "a test schedule",
    text: "A table of the items tested, such as a list of customer balances, each marked with what was done to it. Its total is compared with the lead sheet's balance.",
    draft: true,
  },
  {
    id: "tickmark",
    title: "Tickmark",
    phrase: "a tickmark",
    text: "A short symbol put next to an item to show what was done to it, for example that it was agreed to an invoice. A key explains each symbol.",
    draft: true,
  },
  {
    id: "sign-off",
    title: "Sign-off",
    phrase: "sign-off",
    text: "A person's record that their part is done. The preparer signs as prepared and a reviewer signs as reviewed, and each signature is kept with the date.",
    draft: true,
  },
  {
    id: "lock",
    title: "Lock",
    phrase: "locking the file",
    text: "Closing the file to changes once the work is done. A partner locks it when every lead sheet is signed and nothing is left open.",
    draft: true,
  },
  {
    id: "roll-forward",
    title: "Roll forward",
    phrase: "rolling forward",
    text: "Starting next year's engagement from this one. The new engagement is linked to last year's file, which is what lets the two years be compared.",
    draft: true,
  },
  {
    id: "engagement-quality-review",
    title: "Engagement quality review",
    phrase: "an engagement quality review",
    text: "A second review by someone who is not on the engagement team. It is optional; when it is on, the file cannot be locked until that reviewer has signed.",
    draft: true,
  },
  {
    id: "working-paper-index",
    title: "Working paper index",
    phrase: "the working paper index",
    text: "The list of every paper on the file, grouped by area, with where each one stands. It is how you check that the file is complete.",
    draft: true,
  },
];

export const TERM_BY_ID: ReadonlyMap<TermId, GlossaryTerm> = new Map(GLOSSARY.map((t) => [t.id, t]));

/** The entry for a term id. Throws for an id that is not in the glossary, so a mistake shows up in tests rather than as a blank hint. */
export function term(id: TermId): GlossaryTerm {
  const found = TERM_BY_ID.get(id);
  if (!found) throw new Error(`Unknown glossary term: ${id}`);
  return found;
}
