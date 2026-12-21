import { defineOperationApi } from '@directus/extensions-sdk';

import { type Counts, trackedRun, triggerOf } from './analytics.js';
import { sqlDatabase } from './coordinate.js';
import { discoverSchedules, type DiscoverySummary } from './exams/discover.js';
import { examFiles } from './exams/files.js';
import { type ExamImportSummary, runExamImport } from './exams/import.js';
import {
  directusScheduleStore,
  httpScheduleFeed,
} from './exams/schedule-store.js';

export const examImportId = 'finki-hub-exam-import';

// An import with the sessions the discovery before it added, and those
// whose file it replaced, by name; its failures are among `failed`.
export type ExamRunResult = ExamImportSummary & {
  readonly added: readonly string[];
  readonly replaced: readonly string[];
};

// The counts of an exam schedule import, which replaces every exam; a
// session whose file could not be read, or a schedule the discovery could
// not read, fails the run.
export const examRunSummary = (summary: ExamRunResult) =>
  ({
    counts: {
      added: summary.added.length,
      exams: summary.exams,
      failed: summary.failed.length,
      replaced: summary.replaced.length,
      sessions: summary.sessions,
      unmatched: summary.unmatched,
    } satisfies Counts,
    outcome: summary.failed.length === 0 ? 'success' : 'failed',
  }) as const;

// The import's summary, or an error naming the sessions it could not
// read: their last exams stay, the others are imported all the same.
export const checkedExamImport = (summary: ExamRunResult): ExamRunResult => {
  if (summary.failed.length > 0) {
    throw new Error(
      `Could not read the exam schedule of ${summary.failed.join('; ')}`,
    );
  }
  return summary;
};

// The discovery's summary; one that fails as a whole is reported, and the
// import of the stored files runs all the same.
const discoverOrReport = async (
  context: Parameters<typeof directusScheduleStore>[0],
): Promise<DiscoverySummary> => {
  // FACULTY_SITE_URL overrides the site, as for the faculty import.
  const site: unknown = context.env['FACULTY_SITE_URL'];
  try {
    return await discoverSchedules(
      typeof site === 'string' && site !== ''
        ? httpScheduleFeed(site)
        : httpScheduleFeed(),
      directusScheduleStore(context),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      added: [],
      failed: [`schedule discovery: ${message}`],
      replaced: [],
    };
  }
};

// Adds and updates the exam sessions of the schedules the faculty
// announced (exams/discover.ts), then reads the Excel file of every exam
// session into exams and matches them to courses. Run by Data / Import
// exam schedules (daily and by hand); a change of an exam session runs
// only the import (exam-rebuild.ts).
export default defineOperationApi({
  handler: async (_options, context) =>
    checkedExamImport(
      await trackedRun(
        {
          job: 'exam_import',
          summarize: examRunSummary,
          trigger: triggerOf(context.accountability),
        },
        async (): Promise<ExamRunResult> => {
          const discovered = await discoverOrReport(context);
          const summary = await runExamImport(
            sqlDatabase(context.database),
            examFiles(context),
            discovered.failed,
          );
          return {
            ...summary,
            added: discovered.added,
            failed: [...discovered.failed, ...summary.failed],
            replaced: discovered.replaced,
          };
        },
      ),
    ),
  id: examImportId,
});
