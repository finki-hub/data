// The vocabularies of the student links, declared once: the data model
// (src/data-model/student-collections.ts), the matcher and Needs attention
// read them from here. Pure: it imports nothing.

// How a student's account was found: set by hand, the only account with
// the name, the account of the name whose years fit, the one whose courses
// fit the programme of the index number when the years fit several, the
// one with the surname on the student's bachelor's thesis, the one account
// with a similar name whose years fit, a master's student's account of
// their earlier studies (likely, not proven), or the staff account of the
// staff member the student's master's thesis or dissertation belongs to.
export const linkMethods = [
  'manual',
  'name',
  'name_and_year',
  'name_and_courses',
  'thesis_name',
  'similar_name',
  'earlier_account',
  'staff_account',
] as const;

export type LinkMethod = (typeof linkMethods)[number];

// How a staff member's account was found: by the number in their Moodle
// profile link, by their email, or as the only staff account of their name.
export const staffLinkMethods = ['profile', 'email', 'name'] as const;

export type StaffLinkMethod = (typeof staffLinkMethods)[number];

// Why a student has no account yet. Needs attention lists the reasons a
// person can settle (`settledReasons`), not `no_account` or `manual_none`.
export const attentionReasons = [
  // Several accounts carry the student's name, or several students the name
  // of one account, and neither years nor courses tell them apart.
  'ambiguous',
  // An account carries the name, but its years point to someone else.
  'years_disagree',
  // Only accounts with a similar name, none of them clearly the student's.
  'similar_only',
  // A manual link names an account number no Moodle user carries.
  'manual_missing',
  // A manual link names the account of another student's manual link.
  'manual_conflict',
  // The student had an account, and nothing links one any more: a new
  // student of the name took it, or it left the Moodle snapshot.
  'link_lost',
  // No account carries the name or one like it.
  'no_account',
] as const;

export type AttentionReason = (typeof attentionReasons)[number];

export const settledReasons = [
  'ambiguous',
  'years_disagree',
  'similar_only',
  'manual_missing',
  'manual_conflict',
  'link_lost',
] as const satisfies readonly AttentionReason[];

// Every state of a student's row: linked, marked by hand as having no
// account, or waiting for a person.
export const studentMatchStates = [
  ...linkMethods,
  'manual_none',
  ...attentionReasons,
] as const;

export type StudentMatchState = (typeof studentMatchStates)[number];
