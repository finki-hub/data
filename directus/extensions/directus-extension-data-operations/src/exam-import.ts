import { defineOperationApi } from '@directus/extensions-sdk';

import { type Counts, trackedRun, triggerOf } from './analytics.js';
import { sqlDatabase } from './coordinate.js';
import { examFiles } from './exams/files.js';
import { type ExamImportSummary, runExamImport } from './exams/import.js';

export const examImportId = 'finki-hub-exam-import';

// The counts of an exam schedule import, which replaces every exam; a
// session whose file could not be read fails the run.
export const examRunSummary = (summary: ExamImportSummary) =>
  ({
    counts: {
      exams: summary.exams,
      failed: summary.failed.length,
      sessions: summary.sessions,
      unmatched: summary.unmatched,
    } satisfies Counts,
    outcome: summary.failed.length === 0 ? 'success' : 'failed',
  }) as const;

// The import's summary, or an error naming the sessions it could not
// read: their last exams stay, the others are imported all the same.
export const checkedExamImport = (
  summary: ExamImportSummary,
): ExamImportSummary => {
  if (summary.failed.length > 0) {
    throw new Error(
      `Could not read the exam schedule of ${summary.failed.join('; ')}`,
    );
  }
  return summary;
};

// Reads the Excel file of every exam session into exams and matches them
// to courses. Run by Data / Import exam schedules (daily and by hand) and
// after an exam session changes (exam-rebuild.ts).
export default defineOperationApi({
  handler: async (_options, context) =>
    checkedExamImport(
      await trackedRun(
        {
          job: 'exam_import',
          summarize: examRunSummary,
          trigger: triggerOf(context.accountability),
        },
        () => runExamImport(sqlDatabase(context.database), examFiles(context)),
      ),
    ),
  id: examImportId,
});
