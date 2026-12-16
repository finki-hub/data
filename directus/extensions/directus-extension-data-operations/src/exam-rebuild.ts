import { defineHook } from '@directus/extensions-sdk';

import type { SqlDatabase } from './coordination/sql-port.js';

import { sqlDatabase } from './coordinate.js';
import { examFiles } from './exams/files.js';
import {
  type ExamFileSource,
  rebuildExamCourses,
  runExamImport,
} from './exams/import.js';
import {
  type Log,
  logOf,
  rebuildScheduler,
  teachingEvents,
} from './teaching-rebuild.js';

// An exam session written through Directus, or a file replaced in place,
// imports the schedules again after the write committed; a course, an
// alias or a curriculum entry rebuilds only the exams' course matches.
export const examSources = ['exam_sessions'] as const;

export const examCourseInputs = [
  'course_aliases',
  'courses',
  'curriculum_entries',
  'course_curricula',
] as const;

type RebuildContext = {
  readonly database: SqlDatabase;
  readonly files: ExamFileSource;
  readonly log: Log;
};

export const registerExamRebuild = (
  action: (event: string, handler: () => void) => void,
  { database, files, log }: RebuildContext,
): void => {
  const importAgain = rebuildScheduler(
    () => runExamImport(database, files),
    log,
    'Exam schedule',
  );
  const rematch = rebuildScheduler(
    () => database.transaction(rebuildExamCourses),
    log,
    'Exam course',
  );
  for (const event of teachingEvents) {
    for (const collection of examSources) {
      action(`${collection}.items.${event}`, () => {
        void importAgain();
      });
    }
    for (const collection of examCourseInputs) {
      action(`${collection}.items.${event}`, () => {
        void rematch();
      });
    }
  }
  action('files.update', () => {
    void importAgain();
  });
};

export default defineHook(({ action }, context) => {
  registerExamRebuild(action, {
    database: sqlDatabase(context.database),
    files: examFiles(context),
    log: logOf(context.logger),
  });
});
