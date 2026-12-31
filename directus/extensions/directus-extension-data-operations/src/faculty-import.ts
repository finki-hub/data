import { defineOperationApi } from '@directus/extensions-sdk';

import { type Counts, trackedRun, triggerOf } from './analytics.js';
import { sqlDatabase } from './coordinate.js';
import {
  type FacultyImportSummary,
  httpFacultyFeed,
  runLoggedFacultyImport,
} from './faculty/import.js';
import { logOf } from './teaching-rebuild.js';

export const facultyImportId = 'finki-hub-faculty-import';

// The counts of a faculty structure import, which replaces the structure.
export const facultyRunSummary = (summary: FacultyImportSummary) => ({
  counts: {
    allocations: summary.allocations,
    calendar: summary.calendar,
    centers: summary.centers,
    consultations: summary.consultations,
    defences: summary.defences,
    dissertations_added: summary.dissertations.added,
    dissertations_filled: summary.dissertations.filled,
    institutes: summary.institutes,
    issues: summary.issues,
    members: summary.members,
    partners: summary.partners,
    projects: summary.projects,
    unmatched: summary.unmatched.length,
  } satisfies Counts,
});

// Imports the faculty structure and the staff profiles from the public
// pages of finki.ukim.mk (FACULTY_SITE_URL overrides the site) and matches
// the people to staff, and the faculty's doctoral dissertations from the
// UKIM repository. Run by Data / Import faculty structure (daily and by
// hand).
export default defineOperationApi({
  handler: (_options, { accountability, database, env, logger }) => {
    const site: unknown = env['FACULTY_SITE_URL'];
    return trackedRun(
      {
        job: 'faculty_import',
        summarize: facultyRunSummary,
        trigger: triggerOf(accountability),
      },
      () =>
        runLoggedFacultyImport(
          sqlDatabase(database),
          typeof site === 'string' && site !== ''
            ? httpFacultyFeed(site)
            : httpFacultyFeed(),
          logOf(logger),
        ),
    );
  },
  id: facultyImportId,
});
