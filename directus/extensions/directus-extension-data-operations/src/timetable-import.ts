import { defineOperationApi } from '@directus/extensions-sdk';

import { type Counts, trackedRun, triggerOf } from './analytics.js';
import { sqlDatabase } from './coordinate.js';
import {
  defaultTimetablesApi,
  httpSource,
  type ImportSummary,
  runTimetableImport,
} from './teaching/import.js';

export const timetableImportId = 'finki-hub-timetable-import';

// The counts of a timetable import; an import that fetched no changed
// timetable wrote no lessons.
export const timetableRunSummary = (summary: ImportSummary) =>
  ({
    counts: {
      fetched: summary.fetched,
      lessons: summary.lessons,
      teaching: summary.teaching,
      timetables: summary.timetables,
      timetables_changed: summary.changed.length,
      unmatched:
        summary.unmatched.rooms +
        summary.unmatched.subjects +
        summary.unmatched.teachers,
    } satisfies Counts,
    outcome: summary.changed.length === 0 ? 'no_changes' : 'success',
  }) as const;

// Imports the timetables from the timetables API (TIMETABLES_API_URL, by
// default timetables-api.finki-hub.com) and rebuilds course_teaching. Run
// by Data / Import timetables (daily and by hand).
export default defineOperationApi({
  handler: (options, { accountability, database, env }) => {
    const base =
      typeof env['TIMETABLES_API_URL'] === 'string' &&
      env['TIMETABLES_API_URL'] !== ''
        ? env['TIMETABLES_API_URL']
        : defaultTimetablesApi;
    return trackedRun(
      {
        job: 'timetable_import',
        summarize: timetableRunSummary,
        trigger: triggerOf(accountability),
      },
      () =>
        runTimetableImport(options, sqlDatabase(database), httpSource(base)),
    );
  },
  id: timetableImportId,
});
