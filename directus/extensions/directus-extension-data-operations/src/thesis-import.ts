import { defineOperationApi } from '@directus/extensions-sdk';

import { type Counts, trackedRun, triggerOf } from './analytics.js';
import { sqlDatabase } from './coordinate.js';
import {
  defaultBachelorsApi,
  defaultMastersApi,
  httpThesisSource,
  runThesisImport,
  type ThesisImportSummary,
} from './theses/import.js';

export const thesisImportId = 'finki-hub-thesis-import';

const setting = (value: unknown, fallback: string): string =>
  typeof value === 'string' && value !== '' ? value : fallback;

// The counts of a thesis import, which replaces every thesis.
export const thesisRunSummary = (summary: ThesisImportSummary) => ({
  counts: {
    bachelors: summary.bachelors,
    committee: summary.committee,
    masters: summary.masters,
    unmatched: summary.unmatched.length,
  } satisfies Counts,
});

// Imports the theses from the theses APIs (BACHELORS_API_URL and
// MASTERS_API_URL, by default bachelors-api and masters-api.finki-hub.com)
// and rebuilds the thesis staff tables. Run by Data / Import theses (daily and by
// hand).
export default defineOperationApi({
  handler: (options, { accountability, database, env }) =>
    trackedRun(
      {
        job: 'thesis_import',
        summarize: thesisRunSummary,
        trigger: triggerOf(accountability),
      },
      () =>
        runThesisImport(options, sqlDatabase(database), {
          apis: {
            bachelors: setting(env['BACHELORS_API_URL'], defaultBachelorsApi),
            masters: setting(env['MASTERS_API_URL'], defaultMastersApi),
          },
          source: httpThesisSource(),
        }),
    ),
  id: thesisImportId,
});
