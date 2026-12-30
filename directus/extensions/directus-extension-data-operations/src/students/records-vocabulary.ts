// How two student records were found to be one person's: the same Moodle
// account, or the name and the thesis defended before the later index
// number. Pure: it imports nothing.
export const earlierRecordMethods = [
  'same_account',
  'name_and_thesis',
] as const;

export type EarlierRecordMethod = (typeof earlierRecordMethods)[number];
