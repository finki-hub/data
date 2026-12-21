import type { SqlDatabase } from './coordination/sql-port.js';

// What runs after the coordinator completes the enrollment counts of a
// Moodle snapshot, once its course histories are indexed and counted:
// the student link rebuild registers here (student-link-rebuild.ts), so
// the coordinator imports none of the rebuilds that import it.
const listeners = new Set<(database: SqlDatabase) => void>();

export const onEnrollmentsCompleted = (
  listener: (database: SqlDatabase) => void,
): void => {
  listeners.add(listener);
};

export const enrollmentsCompleted = (database: SqlDatabase): void => {
  for (const listener of listeners) {
    listener(database);
  }
};
