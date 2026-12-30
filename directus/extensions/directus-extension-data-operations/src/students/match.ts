// Links each student (index number, name, group) to their profile on
// courses.finki.ukim.mk (a Moodle user). The two share no key: a Moodle
// mail never carries the index number. A link comes from the name, with
// the enrollment year as the tie-breaker:
// - the index number's first two digits are the year of enrollment;
// - Moodle numbers its accounts in the order it creates them, and creates a
//   student's account when they enroll, so the account number tells the
//   year (learned from the links whose name alone decides them);
// - a student's course history starts in their enrollment year, with the
//   first-year courses of the curriculum;
// - the courses taken tell the programme, the index number's third digit
//   (courses.ts), which sets apart two students of one name and year.
// A link set by hand always wins. Pure: it imports only its siblings.

import type { AttentionReason, LinkMethod } from './vocabulary.js';

import {
  arrangements,
  type CourseProfiles,
  learnProfiles,
  programmeCode,
  programmeScore,
} from './courses.js';
import {
  type Graduation,
  type Graduations,
  graduationScore,
  learnGraduations,
} from './graduations.js';
import { keyOf, looseWord, nameKey, nameWords, similarNames } from './names.js';
import { staffMailDomain } from './staff-match.js';

export type Candidate = {
  readonly accountYear: null | number;
  readonly firstYear: null | number;
  readonly moodleUser: number;
  readonly score: number;
  readonly similar: boolean;
};

// A link set by hand: the student's account by its number on
// courses.finki.ukim.mk, or none when the student has no account.
export type ManualLink = {
  readonly moodleId: null | number;
  // The person's other index number keeps the account too.
  readonly shared?: boolean;
  readonly student: number;
};

export type MatchResult = {
  readonly attention: readonly StudentAttention[];
  readonly links: readonly StudentLink[];
};

export type MoodleUserRow = {
  // The courses its counted course history holds.
  readonly courses: readonly number[];
  // The first year of the course history (the start of the academic
  // year), and whether that year has a course of the first or second
  // semester of a curriculum.
  readonly firstCourses: boolean | null;
  readonly firstYear: null | number;
  readonly id: number;
  // The last year of the course history.
  readonly lastYear?: null | number;
  readonly mail: null | string;
  // The years its course history has a second-cycle course in.
  readonly masterYears?: readonly number[];
  // The number of the account on courses.finki.ukim.mk (the id of its
  // profile page), or on oldcourses when only that one is known.
  readonly moodleId: null | number;
  readonly name: string;
};

export type StudentAttention = {
  readonly candidates: readonly Candidate[];
  readonly reason: AttentionReason;
  readonly student: number;
};

export type StudentLink = {
  readonly method: LinkMethod;
  readonly moodleUser: number;
  // How strongly the year hints agree (positive) or disagree (negative);
  // 0 for a manual link or a student without an enrollment year.
  readonly score: number;
  readonly student: number;
};

export type StudentRow = {
  readonly id: number;
  readonly index: string;
  readonly name: string;
  // The Moodle user of the staff member the student's own master's thesis
  // or dissertation belongs to.
  readonly staffUser?: null | number;
  // The names on the bachelor's theses that carry the index number.
  readonly thesisNames?: readonly string[];
  // The year of the bachelor's thesis that carries the index number.
  readonly thesisYear?: null | number;
};

// How many of the nearest learned accounts vote on an account's year, and
// how many of them must agree.
const yearVoters = 9;
const yearQuorum = 6;

// How much a pair's year hints must lead the other pairs of its student
// and its account for the year to decide it; a similar name needs both
// years to fit. A name only one student and one account carry is linked
// unless its years disagree this much.
const yearLead = 2;
const similarScore = 3;
const contradicted = -3;

// The courses and theses settle a name only for this many students at
// once, and only when the likeliest assignment of its accounts beats the
// next by this much (a likelihood about 150 times higher): on students the
// name alone linked, paired up under a shared name, it put 99% back right.
const maxCourseGroup = 3;
const courseMargin = 5;

// The programme code of a master's index number, and the years from its
// enrollment that master's courses are taken in.
const masterCode = '9';
const masterCourseYears = 4;

// The programme codes of a student who studied before (a master's one, and
// 0, whose students never have a bachelor's thesis), and the years from the
// first course of the account of those studies to the later enrollment.
const laterCodes: ReadonlySet<null | string> = new Set(['0', masterCode]);
const earlierStudiesYears = 3;

// The candidates a Needs attention row lists at most.
const maxCandidates = 5;

const sixDigits = /^\d{6}$/u;
const externalNumber = /^ext\d{3,}$/u;

// The year of enrollment an index number tells: its first two digits when
// it has the six of the current numbering.
export const enrollmentYear = (index: string): null | number =>
  sixDigits.test(index) ? 2_000 + Number(index.slice(0, 2)) : null;

// The year an external number (ext22...) was given.
const externalYear = (index: string): null | number =>
  externalNumber.test(index) ? 2_000 + Number(index.slice(3, 5)) : null;

type Account = MoodleUserRow & {
  readonly accountYear: null | number;
  readonly key: string;
  readonly words: readonly string[];
};

type Anchor = readonly [moodleId: number, year: number];

type Student = StudentRow & {
  readonly code: null | string;
  readonly key: string;
  readonly words: readonly string[];
  readonly year: null | number;
};

// The year most of the voters name, if enough of them do.
const quorumYear = (voters: readonly Anchor[]): null | number => {
  const votes = new Map<number, number>();
  for (const [, year] of voters) {
    votes.set(year, (votes.get(year) ?? 0) + 1);
  }
  const winner = [...votes].find(([, count]) => count >= yearQuorum);
  return winner?.[0] ?? null;
};

// The year each account was made in, voted by the nearest accounts (by
// number) whose student the name alone decided; null without a clear
// majority, as for the accounts older than every learned one.
export const accountYears = (
  anchors: readonly Anchor[],
): ((moodleId: null | number) => null | number) => {
  const sorted = anchors.toSorted(([a], [b]) => a - b);
  return (moodleId) => {
    if (moodleId === null || sorted.length < yearVoters) {
      return null;
    }
    const position = sorted.findIndex(([id]) => id >= moodleId);
    const at = position === -1 ? sorted.length : position;
    const nearest = sorted
      .slice(Math.max(0, at - yearVoters), at + yearVoters)
      .toSorted(([a], [b]) => Math.abs(a - moodleId) - Math.abs(b - moodleId))
      .slice(0, yearVoters);
    return quorumYear(nearest);
  };
};

// Two points when the account was made in the enrollment year, none a
// year off, two against further off.
const accountYearPoints = (gap: number): number => {
  if (gap === 0) {
    return 2;
  }
  return Math.abs(gap) === 1 ? 0 : -2;
};

// Two points when the course history starts in the enrollment year, one a
// year off, two against when it starts years before.
const firstYearPoints = (gap: number): number => {
  if (gap === 0) {
    return 2;
  }
  if (Math.abs(gap) === 1) {
    return 1;
  }
  return gap < 0 ? -2 : 0;
};

// How strongly an account's years agree with a student's enrollment year:
// up to 5, when the account was made then and its history starts then
// with first-year courses.
export const yearScore = (
  year: null | number,
  account: Pick<Account, 'accountYear' | 'firstCourses' | 'firstYear'>,
): number => {
  if (year === null) {
    return 0;
  }
  const made =
    account.accountYear === null
      ? 0
      : accountYearPoints(account.accountYear - year);
  if (account.firstYear === null) {
    return made;
  }
  const gap = account.firstYear - year;
  const firstCourses = gap === 0 && account.firstCourses === true ? 1 : 0;
  return made + firstYearPoints(gap) + firstCourses;
};

const groupBy = <T>(
  items: readonly T[],
  by: (item: T) => number | string,
): Map<number | string, T[]> => {
  const groups = new Map<number | string, T[]>();
  for (const item of items) {
    const key = by(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
};

const byScore = (a: Candidate, b: Candidate): number =>
  b.score - a.score || a.moodleUser - b.moodleUser;

const candidateOf = (
  account: Account,
  score: number,
  similar: boolean,
): Candidate => ({
  accountYear: account.accountYear,
  firstYear: account.firstYear,
  moodleUser: account.id,
  score,
  similar,
});

// What the matching has decided so far.
class Ledger {
  readonly attention = new Map<number, StudentAttention>();
  readonly links: StudentLink[] = [];
  readonly students = new Set<number>();
  readonly users = new Set<number>();

  link(entry: StudentLink): void {
    this.links.push(entry);
    this.users.add(entry.moodleUser);
    this.students.add(entry.student);
    this.attention.delete(entry.student);
  }

  wait(entry: StudentAttention): void {
    this.attention.set(entry.student, entry);
  }
}

// A name's key with the letters loosened: two records of one person can
// spell it differently (Ѓоргиев, Горгиев).
const looseKey = (words: readonly string[]): string =>
  keyOf(words.map(looseWord));

// Manual links first: they take their student and account out of the
// matching, and a student marked as having no account stays unlinked. A
// shared one takes only its student out and is applied last, so the
// person's other index number still finds the account. Two index numbers of
// one name and different years can share an account: one person's
// bachelor's and master's studies. Two of the same year only when shared.
const applyManual = (
  { ledger, students }: { ledger: Ledger; students: readonly Student[] },
  manual: readonly ManualLink[],
  users: readonly MoodleUserRow[],
): void => {
  const byId = new Map(students.map((student) => [student.id, student]));
  const samePerson = (left: number, entry: ManualLink): boolean => {
    const one = byId.get(left);
    const other = byId.get(entry.student);
    return (
      one !== undefined &&
      other !== undefined &&
      looseKey(one.words) === looseKey(other.words) &&
      (entry.shared === true || one.year !== other.year)
    );
  };
  const byMoodleId = new Map(
    users
      .filter((user) => user.moodleId !== null)
      .map((user) => [user.moodleId, user] as const),
  );
  for (const entry of manual) {
    ledger.students.add(entry.student);
    if (entry.moodleId === null) {
      continue;
    }
    const user = byMoodleId.get(entry.moodleId);
    const taken =
      user !== undefined &&
      ledger.links.some(
        ({ moodleUser, student }) =>
          moodleUser === user.id && !samePerson(student, entry),
      );
    if (user === undefined || taken) {
      ledger.wait({
        candidates: [],
        reason: user === undefined ? 'manual_missing' : 'manual_conflict',
        student: entry.student,
      });
      continue;
    }
    ledger.link({
      method: 'manual',
      moodleUser: user.id,
      score: 0,
      student: entry.student,
    });
  }
};

// The links the name alone decides, one student and one account carrying
// it, that know the student's year: they teach the account years.
const anchorsOf = (
  students: ReadonlyMap<number | string, readonly Student[]>,
  accounts: ReadonlyMap<
    number | string,
    ReadonlyArray<Pick<MoodleUserRow, 'firstYear' | 'moodleId'>>
  >,
): Anchor[] =>
  [...students].flatMap(([key, named]): Anchor[] => {
    const sameName = accounts.get(key) ?? [];
    const [student] = named;
    const [account] = sameName;
    if (
      named.length !== 1 ||
      sameName.length !== 1 ||
      student?.year === null ||
      student?.year === undefined ||
      account?.moodleId === null ||
      account?.moodleId === undefined
    ) {
      return [];
    }
    // A history that starts years away is someone else's who shares the
    // name: it teaches no year.
    const historyFits =
      account.firstYear === null ||
      Math.abs(account.firstYear - student.year) <= 1;
    return historyFits ? [[account.moodleId, student.year]] : [];
  });

type Pair = {
  readonly account: Account;
  readonly score: number;
  readonly student: Student;
};

// The pair to link among the open students and free accounts of one name:
// the only pair left unless its years disagree too much, or a pair whose
// years lead every other pair of its student and of its account.
const pairToLink = (pairs: readonly Pair[]): Pair | undefined => {
  const [only] = pairs;
  if (pairs.length === 1 && only !== undefined && only.score > contradicted) {
    return only;
  }
  const leads = (pair: Pair): boolean =>
    pair.score >= yearLead &&
    pairs.every(
      (other) =>
        other === pair ||
        (other.student !== pair.student && other.account !== pair.account) ||
        pair.score - other.score >= yearLead,
    );
  return pairs.filter(leads).toSorted((a, b) => b.score - a.score)[0];
};

const pairsOf = (
  students: readonly Student[],
  accounts: readonly Account[],
): Pair[] =>
  students.flatMap((student) =>
    accounts.map((account) => ({
      account,
      score: yearScore(student.year, account),
      student,
    })),
  );

// Within one name, links while a pair leads; the students left wait with
// the accounts of their name as candidates.
const matchName = (
  ledger: Ledger,
  named: readonly Student[],
  sameName: readonly Account[],
): void => {
  const decidedByName = named.length === 1 && sameName.length === 1;
  let open = named.filter((student) => !ledger.students.has(student.id));
  let free = sameName.filter((account) => !ledger.users.has(account.id));
  let chosen = pairToLink(pairsOf(open, free));
  while (chosen !== undefined) {
    const { account, score, student } = chosen;
    ledger.link({
      method: decidedByName ? 'name' : 'name_and_year',
      moodleUser: account.id,
      score,
      student: student.id,
    });
    open = open.filter((other) => other !== student);
    free = free.filter((other) => other !== account);
    chosen = pairToLink(pairsOf(open, free));
  }
  for (const student of open) {
    const candidates = free
      .map((account) =>
        candidateOf(account, yearScore(student.year, account), false),
      )
      .toSorted(byScore);
    if (candidates.length > 0) {
      ledger.wait({
        candidates: candidates.slice(0, maxCandidates),
        // The years of the one account can also fit two students alike.
        reason:
          free.length === 1 && (candidates[0]?.score ?? 0) < yearLead
            ? 'years_disagree'
            : 'ambiguous',
        student: student.id,
      });
    } else {
      // The accounts it waited for went to others of the name.
      ledger.attention.delete(student.id);
    }
  }
};

// The master's student of the name an account's second-cycle courses, taken
// in the years after their enrollment, point to: the only such account and
// the only master's student left of the name.
const matchByMasterCourses = (
  ledger: Ledger,
  named: readonly Student[],
  sameName: readonly Account[],
): void => {
  const masters = named.filter(
    ({ code, id }) => code === masterCode && !ledger.students.has(id),
  );
  const [student] = masters;
  const year = student?.year ?? null;
  if (masters.length !== 1 || student === undefined || year === null) {
    return;
  }
  const taking = sameName.filter(
    ({ id, masterYears = [] }) =>
      !ledger.users.has(id) &&
      masterYears.some(
        (taken) => taken >= year && taken <= year + masterCourseYears,
      ),
  );
  const [account] = taking;
  if (taking.length === 1 && account) {
    ledger.link({
      method: 'name_and_courses',
      moodleUser: account.id,
      score: yearScore(year, account),
      student: student.id,
    });
  }
};

const graduationOf = (student: Student, account: Account): Graduation => ({
  lastYear: account.lastYear ?? null,
  thesisYear: student.thesisYear ?? null,
  year: student.year,
});

type Assignment = {
  readonly pairs: readonly Pair[];
  readonly total: number;
};

type Learned = {
  readonly graduations: Graduations;
  readonly profiles: CourseProfiles;
};

// The accounts given to the students in turn, scored by how well each
// account's courses fit its student's programme and its last year their
// bachelor's thesis; undefined when a pair's years do not fit
// or a programme is unknown.
const assignmentOf = (
  { graduations, profiles }: Learned,
  students: readonly Student[],
  accounts: readonly Account[],
): Assignment | undefined => {
  const pairs: Pair[] = [];
  let total = 0;
  for (const [index, student] of students.entries()) {
    const account = accounts[index];
    if (account === undefined) {
      return undefined;
    }
    const score = yearScore(student.year, account);
    const fit = programmeScore(profiles, student, account.courses);
    if (score < yearLead || fit === null) {
      return undefined;
    }
    pairs.push({ account, score, student });
    total +=
      fit +
      (student.code === masterCode
        ? 0
        : graduationScore(graduations, graduationOf(student, account)));
  }
  return { pairs, total };
};

// The external students still open, by the year of their number: after the
// others of the name, since an exchange student can have both an external
// and a regular number, and the regular one takes the account.
const matchExternal = (
  ledger: Ledger,
  named: readonly Student[],
  sameName: readonly Account[],
): void => {
  const open = named
    .filter(({ id }) => !ledger.students.has(id))
    .map((student) => ({
      ...student,
      year: student.year ?? externalYear(student.index),
    }));
  const free = sameName.filter(({ id }) => !ledger.users.has(id));
  const chosen = pairToLink(pairsOf(open, free));
  if (
    chosen !== undefined &&
    chosen.score >= yearLead &&
    externalYear(chosen.student.index) !== null
  ) {
    ledger.link({
      method: 'name_and_year',
      moodleUser: chosen.account.id,
      score: chosen.score,
      student: chosen.student.id,
    });
  }
};

type Contenders = {
  readonly free: readonly Account[];
  readonly open: readonly Student[];
};

// The students of one name still open and the free accounts whose years fit
// one of them, apart where no account fits both: namesakes of other years
// do not hold each other up.
const contenders = (
  ledger: Ledger,
  named: readonly Student[],
  sameName: readonly Account[],
): Contenders[] => {
  const waiting = named.filter((student) => !ledger.students.has(student.id));
  let groups: Contenders[] = waiting.map((student) => ({
    free: [],
    open: [student],
  }));
  for (const account of sameName) {
    if (ledger.users.has(account.id)) {
      continue;
    }
    const fits = ({ open }: Contenders): boolean =>
      open.some((student) => yearScore(student.year, account) >= yearLead);
    const joined = groups.filter(fits);
    if (joined.length > 0) {
      groups = [
        ...groups.filter((group) => !joined.includes(group)),
        {
          free: [...joined.flatMap(({ free }) => free), account],
          open: joined.flatMap(({ open }) => open),
        },
      ];
    }
  }
  return groups;
};

// Students of one name the years left open, at least as many as the free
// accounts whose years fit them: linked when one assignment of the accounts
// fits their programmes and theses clearly better than every other. With
// fewer accounts than students (a new student took the name of a linked
// one), the students left over have none yet.
const matchByCourses = (
  { learned, ledger }: { learned: Learned; ledger: Ledger },
  { free, open }: Contenders,
): void => {
  if (
    open.length < 2 ||
    open.length > maxCourseGroup ||
    free.length === 0 ||
    free.length > open.length
  ) {
    return;
  }
  // A student left over must have been weighed too.
  const weighed = open.every(
    (student) => programmeScore(learned.profiles, student, []) !== null,
  );
  if (free.length < open.length && !weighed) {
    return;
  }
  const orders = arrangements(open, free.length);
  // The years alone decide when only one order fits every pair.
  const [yearsOnly, ...others] = orders.filter((order) =>
    order.every((student, index) => {
      const account = free[index];
      return (
        account !== undefined && yearScore(student.year, account) >= yearLead
      );
    }),
  );
  if (yearsOnly !== undefined && others.length === 0) {
    for (const [index, student] of yearsOnly.entries()) {
      const account = free[index];
      if (account !== undefined) {
        ledger.link({
          method: 'name_and_year',
          moodleUser: account.id,
          score: yearScore(student.year, account),
          student: student.id,
        });
      }
    }
    return;
  }
  const [best, next] = orders
    .map((order) => assignmentOf(learned, order, free))
    .filter((assignment) => assignment !== undefined)
    .toSorted((a, b) => b.total - a.total);
  if (
    best === undefined ||
    next === undefined ||
    best.total - next.total < courseMargin
  ) {
    return;
  }
  for (const { account, score, student } of best.pairs) {
    ledger.link({
      method: 'name_and_courses',
      moodleUser: account.id,
      score,
      student: student.id,
    });
  }
};

// The course profiles of each enrollment year and programme, and the thesis
// years of each last year, from the students linked so far.
const learnedOf = (
  ledger: Ledger,
  students: readonly Student[],
  accounts: readonly Account[],
): Learned => {
  const studentsById = new Map(
    students.map((student) => [student.id, student]),
  );
  const accountsById = new Map(
    accounts.map((account) => [account.id, account]),
  );
  const linked = ledger.links.flatMap((entry) => {
    const account = accountsById.get(entry.moodleUser);
    const student = studentsById.get(entry.student);
    return account && student ? [{ account, student }] : [];
  });
  return {
    graduations: learnGraduations(
      linked
        .filter(({ student }) => student.code !== masterCode)
        .map(({ account, student }) => graduationOf(student, account)),
    ),
    profiles: learnProfiles(
      linked.map(({ account, student }) => ({
        code: student.code,
        courses: account.courses,
        year: student.year,
      })),
    ),
  };
};

// A master's student without an account of their own, by the only account of
// the name from years before, shared with the student record of those earlier
// studies if it has one: likely the same person, not proven. Of the master's
// students with their own account over half have such an older one too, of
// the bachelor's students 4%. Not when two bachelor's students of the name
// could be its holder.
const matchEarlierAccount = (
  ledger: Ledger,
  named: readonly Student[],
  sameName: readonly Account[],
): void => {
  for (const student of named) {
    const { code, id, year } = student;
    if (ledger.students.has(id) || !laterCodes.has(code) || year === null) {
      continue;
    }
    const older = sameName.filter(
      ({ firstYear }) =>
        firstYear !== null && firstYear <= year - earlierStudiesYears,
    );
    const [account] = older;
    const start = account?.firstYear ?? null;
    if (older.length !== 1 || account === undefined || start === null) {
      continue;
    }
    const holders = named.filter(
      (other) =>
        !laterCodes.has(other.code) &&
        other.year !== null &&
        other.year >= start - 1,
    );
    if (holders.length <= 1) {
      ledger.link({
        method: 'earlier_account',
        moodleUser: account.id,
        score: yearScore(year, account),
        student: id,
      });
    }
  }
};

// A student whose surname changed: the bachelor's thesis under their index
// number carries the other one, and so can the account. The two names share
// a word, or the thesis has someone else's index number. Linked when one
// free account carries the thesis's name, its years fit, and no other
// student has a claim to it.
const matchThesisName = (
  ledger: Ledger,
  students: readonly Student[],
  accountsByKey: ReadonlyMap<number | string, readonly Account[]>,
): void => {
  const pairs = students
    .filter(({ id }) => !ledger.students.has(id))
    .flatMap((student) => {
      const keys = new Set(
        (student.thesisNames ?? [])
          .filter((name) =>
            nameWords(name).some((word) => student.words.includes(word)),
          )
          .map(nameKey),
      );
      keys.delete(student.key);
      const free = [...keys]
        .flatMap((key) => accountsByKey.get(key) ?? [])
        .filter(({ id }) => !ledger.users.has(id));
      return pairsOf([student], free);
    });
  const ofStudent = groupBy(pairs, ({ student }) => student.id);
  const ofAccount = groupBy(pairs, ({ account }) => account.id);
  for (const { account, score, student } of pairs) {
    if (
      score >= yearLead &&
      ofStudent.get(student.id)?.length === 1 &&
      ofAccount.get(account.id)?.length === 1
    ) {
      ledger.link({
        method: 'thesis_name',
        moodleUser: account.id,
        score,
        student: student.id,
      });
    }
  }
};

// The free accounts by each of their loose words.
const accountsByWord = (
  accounts: readonly Account[],
): Map<string, Account[]> => {
  const index = new Map<string, Account[]>();
  for (const account of accounts) {
    const words = new Set(account.words.map(looseWord));
    for (const word of words) {
      index.set(word, [...(index.get(word) ?? []), account]);
    }
  }
  return index;
};

const similarAccounts = (
  student: Student,
  index: ReadonlyMap<string, readonly Account[]>,
): Pair[] => {
  const words = new Set(student.words.map(looseWord));
  const seen = new Set([...words].flatMap((word) => index.get(word) ?? []));
  return [...seen]
    .filter((account) => similarNames(student.words, account.words))
    .map((account) => ({
      account,
      score: yearScore(student.year, account),
      student,
    }));
};

// The students still without an account: an account whose name differs
// only in spelling, a word or a typo is linked when both its years fit and
// no other student or account fits as well; otherwise the student waits.
const matchSimilar = (
  ledger: Ledger,
  students: readonly Student[],
  accounts: readonly Account[],
): void => {
  const index = accountsByWord(
    accounts.filter((account) => !ledger.users.has(account.id)),
  );
  const similar = students
    .filter(
      (student) =>
        !ledger.students.has(student.id) && !ledger.attention.has(student.id),
    )
    .map((student) => ({ pairs: similarAccounts(student, index), student }));
  const fits = similar.flatMap(({ pairs }) =>
    pairs.filter(({ score }) => score >= similarScore),
  );
  const fitsOfStudent = groupBy(fits, ({ student }) => student.id);
  const fitsOfAccount = groupBy(fits, ({ account }) => account.id);
  for (const { pairs, student } of similar) {
    const mine = fitsOfStudent.get(student.id) ?? [];
    const [fit] = mine;
    if (
      mine.length === 1 &&
      fit !== undefined &&
      fitsOfAccount.get(fit.account.id)?.length === 1
    ) {
      ledger.link({
        method: 'similar_name',
        moodleUser: fit.account.id,
        score: fit.score,
        student: student.id,
      });
      continue;
    }
    ledger.wait({
      candidates: pairs
        .map(({ account, score }) => candidateOf(account, score, true))
        .toSorted(byScore)
        .slice(0, maxCandidates),
      reason: pairs.length === 0 ? 'no_account' : 'similar_only',
      student: student.id,
    });
  }
};

const prepareStudents = (rows: readonly StudentRow[]): Student[] =>
  rows.map((row) => {
    const words = nameWords(row.name);
    return {
      ...row,
      code: programmeCode(row.index),
      key: keyOf(words),
      words,
      year: enrollmentYear(row.index),
    };
  });

// The student accounts (never a staff member's), each with the year it
// was made, learned from the names that decide their link alone.
const prepareAccounts = (
  rows: readonly MoodleUserRow[],
  students: ReadonlyMap<number | string, readonly Student[]>,
): Account[] => {
  const keyed = rows
    .filter(
      (user) => !(user.mail ?? '').toLowerCase().endsWith(staffMailDomain),
    )
    .map((user) => {
      const words = nameWords(user.name);
      return { ...user, key: keyOf(words), words };
    });
  const yearOf = accountYears(
    anchorsOf(
      students,
      groupBy(keyed, ({ key }) => key),
    ),
  );
  return keyed.map((user) => ({
    ...user,
    accountYear: yearOf(user.moodleId),
  }));
};

// A student without an account of their own who works at the faculty: their
// staff account, which the name never links (prepareAccounts). Two index
// numbers of one person share it.
const matchStaffAccount = (
  ledger: Ledger,
  students: readonly Student[],
): void => {
  for (const { id, staffUser } of students) {
    if (typeof staffUser === 'number' && !ledger.students.has(id)) {
      ledger.link({
        method: 'staff_account',
        moodleUser: staffUser,
        score: 0,
        student: id,
      });
    }
  }
};

export const matchStudents = (
  studentRows: readonly StudentRow[],
  userRows: readonly MoodleUserRow[],
  manual: readonly ManualLink[] = [],
): MatchResult => {
  const ledger = new Ledger();
  const students = prepareStudents(studentRows);
  const shared = manual.filter((entry) => entry.shared === true);
  for (const { student } of shared) ledger.students.add(student);
  applyManual(
    { ledger, students },
    manual.filter((entry) => entry.shared !== true),
    userRows,
  );
  const studentsByKey = groupBy(students, ({ key }) => key);
  const accounts = prepareAccounts(userRows, studentsByKey);
  const accountsByKey = groupBy(accounts, ({ key }) => key);
  for (const [key, named] of studentsByKey) {
    matchName(ledger, named, accountsByKey.get(key) ?? []);
  }
  const learned = learnedOf(ledger, students, accounts);
  for (const [key, named] of studentsByKey) {
    const sameName = accountsByKey.get(key) ?? [];
    const linked = ledger.links.length;
    matchByMasterCourses(ledger, named, sameName);
    // The rest of the name by elimination.
    if (ledger.links.length > linked) matchName(ledger, named, sameName);
    for (const group of contenders(ledger, named, sameName)) {
      matchByCourses({ learned, ledger }, group);
    }
    matchExternal(ledger, named, sameName);
    // Those still waiting, without the accounts linked since.
    matchName(ledger, named, sameName);
  }
  matchThesisName(ledger, students, accountsByKey);
  matchSimilar(ledger, students, accounts);
  for (const [key, named] of studentsByKey) {
    matchEarlierAccount(ledger, named, accountsByKey.get(key) ?? []);
  }
  matchStaffAccount(ledger, students);
  applyManual({ ledger, students }, shared, userRows);
  return {
    attention: ledger.attention
      .values()
      .toArray()
      .toSorted((a, b) => a.student - b.student),
    links: ledger.links.toSorted((a, b) => a.student - b.student),
  };
};
