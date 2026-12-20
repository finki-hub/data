import { z } from 'zod';

import { decodeEntities } from '../faculty/html.js';

// What the import reads from the two theses APIs of theses-listing
// (bachelors-api and masters-api.finki-hub.com), and the rows it stores.
// Pure.

const text = z.string().nullish();
const fileId = z.union([z.string(), z.number()]).nullish();

export const bachelorsSchema = z.array(
  z.object({
    dateOfSubmission: text,
    description: text,
    fileId,
    member1: text,
    member2: text,
    mentor: text,
    status: text,
    student: text,
    title: text,
  }),
);

export const mastersSchema = z.array(
  z.object({
    dateOfPresentation: text,
    description: text,
    fileId,
    member: text,
    mentor: text,
    president: text,
    status: text,
    student: text,
    title: text,
  }),
);

export type BachelorRow = SharedRow & {
  readonly member_1: null | string;
  readonly member_2: null | string;
  // The day of the submission, YYYY-MM-DD.
  readonly submitted: null | string;
};

export type MasterRow = SharedRow & {
  readonly member: null | string;
  // The day of the defence, YYYY-MM-DD; empty until it is set.
  readonly presented: null | string;
  readonly president: null | string;
};

type SharedRow = {
  readonly description: null | string;
  readonly file_id: null | string;
  readonly mentor: null | string;
  readonly status: null | string;
  readonly student_index: null | string;
  readonly student_name: null | string;
  readonly title: null | string;
};

const spaces = /\s+/gu;

// The text with its HTML character references decoded (the APIs pass on
// the theses system's "&quot;" and "&#160;") and its whitespace collapsed;
// empty is null.
export const tidy = (value: null | string | undefined): null | string => {
  const result = decodeEntities(value ?? '')
    .replaceAll(spaces, ' ')
    .trim();
  return result === '' ? null : result;
};

const studentPattern = /^(?<index>\d+) - (?<name>\S.*)$/u;

// "216022 - Бојана  Јанческа": the index number and the name.
export const splitStudent = (
  value: null | string | undefined,
): { readonly index: null | string; readonly name: null | string } => {
  const student = tidy(value);
  const groups =
    student === null ? undefined : studentPattern.exec(student)?.groups;
  return groups === undefined
    ? { index: null, name: student }
    : { index: groups['index'] ?? null, name: tidy(groups['name']) };
};

const isLeap = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

// The days of a month (1 to 12) of a year; none for any other month.
export const daysIn = (year: number, month: number): number =>
  [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][
    month - 1
  ] ?? 0;

const datePattern = /^(?<day>\d{1,2})\.(?<month>\d{1,2})\.(?<year>\d{4})$/u;

// "12.11.2026" as 2026-11-12; anything else, or a day that does not
// exist, is null.
export const isoDate = (value: null | string | undefined): null | string => {
  const groups = datePattern.exec(tidy(value) ?? '')?.groups;
  if (groups === undefined) {
    return null;
  }
  const { day = '', month = '', year = '' } = groups;
  // Only a real day: 31.02.2026 is not one.
  const days = daysIn(Number(year), Number(month));
  return Number(day) >= 1 && Number(day) <= days
    ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
    : null;
};

const fileIdOf = (value: null | number | string | undefined): null | string =>
  value === null || value === undefined ? null : tidy(String(value));

export const bachelorRows = (
  theses: z.infer<typeof bachelorsSchema>,
): BachelorRow[] =>
  theses.map((thesis) => {
    const student = splitStudent(thesis.student);
    return {
      description: tidy(thesis.description),
      file_id: fileIdOf(thesis.fileId),
      member_1: tidy(thesis.member1),
      member_2: tidy(thesis.member2),
      mentor: tidy(thesis.mentor),
      status: tidy(thesis.status),
      student_index: student.index,
      student_name: student.name,
      submitted: isoDate(thesis.dateOfSubmission),
      title: tidy(thesis.title),
    };
  });

export const masterRows = (
  theses: z.infer<typeof mastersSchema>,
): MasterRow[] =>
  theses.map((thesis) => {
    const student = splitStudent(thesis.student);
    return {
      description: tidy(thesis.description),
      file_id: fileIdOf(thesis.fileId),
      member: tidy(thesis.member),
      mentor: tidy(thesis.mentor),
      presented: isoDate(thesis.dateOfPresentation),
      president: tidy(thesis.president),
      status: tidy(thesis.status),
      student_index: student.index,
      student_name: student.name,
      title: tidy(thesis.title),
    };
  });
