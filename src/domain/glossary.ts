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
    text: "An area where a serious mistake is judged likely enough to need extra attention. A person decides which areas are significant; the suggestion here is only a starting point.",
    draft: true,
  },
  {
    id: "risk-of-material-misstatement",
    title: "Risk of material misstatement",
    phrase: "the risk of material misstatement",
    text: "How likely it is that an area's figures contain a mistake large enough to matter. It is rated area by area, low, moderate or high, before the testing is planned.",
    draft: true,
  },
  {
    id: "procedure",
    title: "Procedure or programme",
    phrase: "a procedure or programme",
    text: "A step of audit work, such as checking a sample of invoices. An area's programme is its list of steps, and each step is marked done as it is finished.",
    draft: true,
  },
  {
    id: "test-schedule",
    title: "Test schedule",
    phrase: "a test schedule",
    text: "A table of the items being tested, such as a list of customer balances, with a result for each and a total that should agree to the lead sheet.",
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
    text: "A person's record that their part is done. The preparer signs as prepared, then someone else signs as reviewed, and each signature is kept with the date.",
    draft: true,
  },
  {
    id: "lock",
    title: "Lock",
    phrase: "locking the file",
    text: "Closing the engagement so that nothing on it can be changed. A partner locks it once the open items are cleared.",
    draft: true,
  },
  {
    id: "roll-forward",
    title: "Roll forward",
    phrase: "rolling forward",
    text: "Starting next year's engagement from this one, so that the accounts, the team and the settings carry over and last year's figures become the comparatives.",
    draft: true,
  },
  {
    id: "engagement-quality-review",
    title: "Engagement quality review",
    phrase: "an engagement quality review",
    text: "A second look at the significant judgements, by someone senior who did not work on the engagement, before the report is issued. Whether one is needed is the firm's decision.",
    draft: true,
  },
  {
    id: "working-paper-index",
    title: "Working paper index",
    phrase: "the working paper index",
    text: "The list of every paper on the file, with who prepared it, who reviewed it and where it stands. It is how you check that the file is complete.",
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
