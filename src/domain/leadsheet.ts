import { GROUPS } from "./groups";

export interface MappedAccount {
  code: string;
  name: string;
  closingMinor: number;
  priorMinor: number | null;
  /** Journal adjustments already included in closingMinor, shown for information. */
  adjustmentMinor?: number;
  /** null when the account has not been mapped yet. */
  groupCode: string | null;
}

export interface LeadSheet {
  groupCode: string;
  groupName: string;
  statement: string;
  section: string;
  accounts: MappedAccount[];
  closingMinor: number;
  priorMinor: number;
  varianceMinor: number;
  /** Percentage movement on the prior year; null when there is no prior balance. */
  variancePct: number | null;
}

export interface LeadSheetSet {
  sheets: LeadSheet[];
  unmapped: MappedAccount[];
  /** Lead sheet totals plus unmapped accounts. Must equal the trial balance total. */
  totalMinor: number;
  /** True when every account sits on exactly one lead sheet and the totals tie to the TB. */
  tiesToTrialBalance: boolean;
}

/** The movement on the prior year as a percentage of it; null when there was no prior balance. The one formula for sheets, accounts and the Excel export. */
export const variancePct = (closingMinor: number, priorMinor: number): number | null => (priorMinor === 0 ? null : ((closingMinor - priorMinor) / Math.abs(priorMinor)) * 100);

/** Build one lead sheet per group that has accounts, in statement order. */
export function buildLeadSheets(accounts: MappedAccount[]): LeadSheetSet {
  const byGroup = new Map<string, MappedAccount[]>();
  const unmapped: MappedAccount[] = [];
  for (const account of accounts) {
    if (!account.groupCode) {
      unmapped.push(account);
      continue;
    }
    const list = byGroup.get(account.groupCode) ?? [];
    list.push(account);
    byGroup.set(account.groupCode, list);
  }

  const sheets: LeadSheet[] = [];
  for (const group of [...GROUPS].sort((a, b) => a.sort - b.sort)) {
    const list = byGroup.get(group.code);
    if (!list) continue;
    byGroup.delete(group.code);
    const closing = list.reduce((s, a) => s + a.closingMinor, 0);
    const prior = list.reduce((s, a) => s + (a.priorMinor ?? 0), 0);
    sheets.push({
      groupCode: group.code,
      groupName: group.name,
      statement: group.statement,
      section: group.section,
      accounts: list.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
      closingMinor: closing,
      priorMinor: prior,
      varianceMinor: closing - prior,
      variancePct: variancePct(closing, prior),
    });
  }
  // Accounts pointing at a group code that no longer exists are treated as unmapped.
  for (const orphaned of byGroup.values()) unmapped.push(...orphaned);

  const tbTotal = accounts.reduce((s, a) => s + a.closingMinor, 0);
  const totalMinor = sheets.reduce((s, sh) => s + sh.closingMinor, 0) + unmapped.reduce((s, a) => s + a.closingMinor, 0);
  const counted = sheets.reduce((n, sh) => n + sh.accounts.length, 0) + unmapped.length;
  return { sheets, unmapped, totalMinor, tiesToTrialBalance: totalMinor === tbTotal && counted === accounts.length };
}

/**
 * The groups that have a balance: some account in the group is not zero in either year. The balances are the adjusted ones (closing plus journal
 * adjustments), the same basis the audit scope uses. The test is per account, so a group whose accounts net to zero but are not each zero still counts.
 */
export function groupsWithBalance(accounts: { groupCode: string | null; closingMinor: number; priorMinor: number | null }[]): Set<string> {
  return new Set(accounts.filter((a) => a.groupCode && (a.closingMinor !== 0 || (a.priorMinor ?? 0) !== 0)).map((a) => a.groupCode as string));
}

/** A lead sheet needs signing, as prepared and as reviewed, only while its own group has a balance in either year. Signing a nil one stays possible. */
export const needsSignOff = (groupCode: string, withBalance: ReadonlySet<string>): boolean => withBalance.has(groupCode);
