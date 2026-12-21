import type { SqlDatabase } from '../coordination/sql-port.js';

import { type Log, rebuildScheduler } from '../teaching-rebuild.js';
import { rebuildStudentLinks } from './rebuild.js';

// One student link rebuild at a time per process, at most one more queued,
// for every caller: the hook after a write to a student or a manual link,
// and the coordinator after the counts of a Moodle snapshot complete.
const scheduler: { run: (() => Promise<void>) | null } = { run: null };

export const scheduleStudentLinks = (
  database: SqlDatabase,
  log: Log = console,
): Promise<void> => {
  scheduler.run ??= rebuildScheduler(
    () => database.transaction(rebuildStudentLinks),
    log,
    'Student link',
  );
  return scheduler.run();
};
