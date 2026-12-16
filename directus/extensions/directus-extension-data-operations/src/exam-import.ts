import { defineOperationApi } from '@directus/extensions-sdk';

import { type Counts, trackedRun, triggerOf } from './analytics.js';
import { sqlDatabase } from './coordinate.js';
import { examFiles } from './exams/files.js';
import { type ExamImportSummary, runExamImport } from './exams/import.js';

export const examImportId = 'finki-hub-exam-import';

// The counts of an exam schedule import, which replaces every exam.
export const examRunSummary = (summary: ExamImportSummary) => ({
  counts: {
    exams: summary.exams,
    failed: summary.failed.length,
    sessions: summary.sessions,
    unmatched: summary.unmatched,
  } satisfies Counts,
});

// Reads the Excel file of every exam session into exams and matches them
// to courses. Run by Data / Import exam schedules (daily and by hand) and
// after an exam session changes (exam-rebuild.ts).
export default defineOperationApi({
  handler: (_options, context) =>
    trackedRun(
      {
        job: 'exam_import',
        summarize: examRunSummary,
        trigger: triggerOf(context.accountability),
      },
      () => runExamImport(sqlDatabase(context.database), examFiles(context)),
    ),
  id: examImportId,
});
