import { defineHook } from '@directus/extensions-sdk';

import type { SqlDatabase } from './coordination/sql-port.js';

import { onEnrollmentsCompleted } from './completion-listeners.js';
import { sqlDatabase } from './coordinate.js';
import {
  scheduleAccountLinks,
  scheduleStudentLinks,
} from './students/schedule.js';
import { type Log, logOf, teachingEvents } from './teaching-rebuild.js';

// The collections a student's link is read from that Studio edits: a
// student or a manual link written through Directus links the students
// again after the write committed. A new Moodle snapshot does through the
// coordinator, once the counts of its course histories are complete
// (coordinate.ts), and so does every start, which catches a rebuild a
// restart cut short. The staff links are rebuilt before them on the same
// snapshot and start, and on a write to a staff member: a student who is
// staff too can have the staff account.
export const studentLinkInputs = [
  'students',
  'student_moodle_overrides',
] as const;

export const registerStudentLinkRebuild = (
  action: (event: string, handler: () => void) => void,
  database: SqlDatabase,
  log: Log,
): void => {
  for (const collection of studentLinkInputs) {
    for (const event of teachingEvents) {
      action(`${collection}.items.${event}`, () => {
        void scheduleStudentLinks(database, log);
      });
    }
  }
  for (const event of teachingEvents) {
    action(`staff.items.${event}`, () => {
      void scheduleAccountLinks(database, log);
    });
  }
};

export default defineHook(({ action, init }, { database, logger }) => {
  const sql = sqlDatabase(database);
  const log = logOf(logger);
  registerStudentLinkRebuild(action, sql, log);
  onEnrollmentsCompleted((completed) => {
    void scheduleAccountLinks(completed, log);
  });
  init('app.after', () => {
    void scheduleAccountLinks(sql, log);
  });
});
