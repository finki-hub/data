// Links each staff member to their profile on courses.finki.ukim.mk (a
// Moodle user): by the number in their Moodle profile link, else by their
// email, else by the only staff account of their name. The first two need a
// word of the name in common, so a wrong link or a shared mailbox links no
// one else's account. Pure: it imports only its siblings.

import type { StaffLinkMethod } from './vocabulary.js';

import { looseWord, nameWords, similarNames } from './names.js';

export type StaffAccountRow = {
  readonly id: number;
  readonly mail: null | string;
  // The number of the account on courses.finki.ukim.mk only: a profile link
  // never points to oldcourses.
  readonly moodleId: null | number;
  readonly name: string;
};

export type StaffLink = {
  readonly match: StaffLinkMethod;
  readonly moodle_user: number;
  readonly staff: number;
};

export type StaffRow = {
  readonly email: null | string;
  readonly id: number;
  readonly name: string;
  // The Moodle profile link (profile.php?id=…).
  readonly profile: null | string;
};

type Account = StaffAccountRow & { readonly words: readonly string[] };

type Member = StaffRow & { readonly words: readonly string[] };

// The mail domain of staff accounts.
export const staffMailDomain = '@finki.ukim.mk';

const profileNumber = /[?&]id=(?<number>\d+)/u;

const mailOf = (mail: null | string): string =>
  (mail ?? '').trim().toLowerCase();

const withWords = <T extends { readonly name: string }>(
  row: T,
): T & { readonly words: readonly string[] } => ({
  ...row,
  words: nameWords(row.name).map(looseWord),
});

const shareWord = (member: Member, account: Account): boolean =>
  member.words.some((word) => account.words.includes(word));

const sameName = (member: Member, account: Account): boolean =>
  similarNames(member.words, account.words);

const byProfile = (member: Member, account: Account): boolean => {
  const number = profileNumber.exec(member.profile ?? '')?.groups?.['number'];
  return (
    number !== undefined &&
    account.moodleId === Number(number) &&
    shareWord(member, account)
  );
};

const byEmail = (member: Member, account: Account): boolean =>
  mailOf(member.email) !== '' &&
  mailOf(member.email) === mailOf(account.mail) &&
  shareWord(member, account);

const byName = (member: Member, account: Account): boolean =>
  mailOf(account.mail).endsWith(staffMailDomain) && sameName(member, account);

// Strongest first: each only sees the staff and accounts the ones before
// left.
const signals = [
  ['profile', byProfile],
  ['email', byEmail],
  ['name', byName],
] as const;

type Pair = { readonly account: Account; readonly member: Member };

const pairsOf = (
  members: readonly Member[],
  accounts: readonly Account[],
  fits: (member: Member, account: Account) => boolean,
): Pair[] =>
  members.flatMap((member) =>
    accounts
      .filter((account) => fits(member, account))
      .map((account) => ({ account, member })),
  );

// The pairs neither side of which fits another.
const certainPairs = (pairs: readonly Pair[]): Pair[] =>
  pairs.filter(({ account, member }) =>
    pairs.every(
      (other) => (other.account === account) === (other.member === member),
    ),
  );

export const matchStaff = (
  staffRows: readonly StaffRow[],
  accountRows: readonly StaffAccountRow[],
): StaffLink[] => {
  const members = staffRows.map(withWords);
  const accounts = accountRows.map(withWords);
  const linkedStaff = new Set<number>();
  const linkedUsers = new Set<number>();
  const links: StaffLink[] = [];
  for (const [match, fits] of signals) {
    const certain = certainPairs(
      pairsOf(
        members.filter(({ id }) => !linkedStaff.has(id)),
        accounts.filter(({ id }) => !linkedUsers.has(id)),
        fits,
      ),
    );
    for (const { account, member } of certain) {
      links.push({ match, moodle_user: account.id, staff: member.id });
      linkedStaff.add(member.id);
      linkedUsers.add(account.id);
    }
  }
  return links.toSorted((a, b) => a.staff - b.staff);
};
