// What an exam_import_issues row is about: a schedule the discovery could
// not read (a page, post, link or title of finki.ukim.mk), or an exam
// session whose stored file could not be read. The discovery replaces the
// first kind, every import the second.
export const examIssueKinds = ['schedule', 'session_file'] as const;

export type ExamIssueKind = (typeof examIssueKinds)[number];
