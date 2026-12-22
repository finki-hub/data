import { defineHook } from '@directus/extensions-sdk';

import type { SqlDatabase } from './coordination/sql-port.js';

import { sqlDatabase } from './coordinate.js';
import {
  type Log,
  logOf,
  rebuildScheduler,
  teachingEvents,
} from './teaching-rebuild.js';
import { rebuildThesisStudents } from './theses/student-rebuild.js';

// The collections a thesis's student is read from that Studio edits: a
// write to a student, a manual thesis student or a dissertation matches the
// theses again after it committed. The thesis import does itself, and so
// does every start, which catches a rebuild a restart cut short.
export const thesisStudentInputs = [
  'students',
  'master_thesis_student_overrides',
  'bachelor_thesis_student_overrides',
  'doctoral_dissertations',
] as const;

export const registerThesisStudentRebuild = (
  action: (event: string, handler: () => void) => void,
  database: SqlDatabase,
  log: Log,
): (() => Promise<void>) => {
  const schedule = rebuildScheduler(
    () => database.transaction(rebuildThesisStudents),
    log,
    'Thesis student',
  );
  for (const collection of thesisStudentInputs) {
    for (const event of teachingEvents) {
      action(`${collection}.items.${event}`, () => {
        void schedule();
      });
    }
  }
  return schedule;
};

export default defineHook(({ action, init }, { database, logger }) => {
  const schedule = registerThesisStudentRebuild(
    action,
    sqlDatabase(database),
    logOf(logger),
  );
  init('app.after', () => {
    void schedule();
  });
});
