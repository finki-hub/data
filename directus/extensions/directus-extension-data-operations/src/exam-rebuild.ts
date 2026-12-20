import { defineHook } from '@directus/extensions-sdk';

import type { SqlDatabase } from './coordination/sql-port.js';

import { sqlDatabase } from './coordinate.js';
import { json, run } from './coordination/sql-run.js';
import { examFiles } from './exams/files.js';
import {
  type ExamFileSource,
  rebuildExamCourses,
  runExamImport,
} from './exams/import.js';
import { examFileUsedSql } from './exams/sql.js';
import {
  type Log,
  logOf,
  rebuildScheduler,
  teachingEvents,
} from './teaching-rebuild.js';

// An exam session written through Directus, or the file of one replaced
// in place, imports the schedules again after the write committed; a course, a
// room, an alias or a curriculum entry rebuilds only the exams' matches.
export const examSources = ['exam_sessions'] as const;

export const examMatchInputs = [
  'course_aliases',
  'courses',
  'curriculum_entries',
  'course_curricula',
  'rooms',
  'room_aliases',
] as const;

// The keys of a files.update event: one or many file ids.
const keysOf = (meta: unknown): string[] => {
  const keys: unknown =
    typeof meta === 'object' && meta !== null && 'keys' in meta
      ? meta.keys
      : undefined;
  return (Array.isArray(keys) ? keys : [keys]).filter(
    (key): key is string => typeof key === 'string',
  );
};

// Whether an exam session links one of the files.
export const linksExamFile = async (
  database: SqlDatabase,
  files: readonly string[],
): Promise<boolean> => {
  if (files.length === 0) {
    return false;
  }
  const { rows } = await run(database, examFileUsedSql, [json(files)]);
  return rows.length > 0;
};

type RebuildContext = {
  readonly database: SqlDatabase;
  readonly files: ExamFileSource;
  readonly log: Log;
};

export const registerExamRebuild = (
  action: (event: string, handler: (meta: unknown) => void) => void,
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
    'Exam match',
  );
  for (const event of teachingEvents) {
    for (const collection of examSources) {
      action(`${collection}.items.${event}`, () => {
        void importAgain();
      });
    }
    for (const collection of examMatchInputs) {
      action(`${collection}.items.${event}`, () => {
        void rematch();
      });
    }
  }
  const importIfExamFile = async (meta: unknown): Promise<void> => {
    try {
      if (await linksExamFile(database, keysOf(meta))) {
        await importAgain();
      }
    } catch (error) {
      log.error(
        `Exam schedule rebuild failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };
  action('files.update', (meta) => {
    void importIfExamFile(meta);
  });
};

export default defineHook(({ action }, context) => {
  registerExamRebuild(action, {
    database: sqlDatabase(context.database),
    files: examFiles(context),
    log: logOf(context.logger),
  });
});
