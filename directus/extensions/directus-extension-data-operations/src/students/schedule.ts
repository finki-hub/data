import type { SqlDatabase } from '../coordination/sql-port.js';

import { type Log, rebuildScheduler } from '../teaching-rebuild.js';
import { rebuildPastTeaching } from '../teaching/past.js';
import { rebuildStudentLinks } from './rebuild.js';
import { rebuildStaffLinks } from './staff-rebuild.js';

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

// The staff links the same way, apart: neither rebuild fails the other.
const staffScheduler: { run: (() => Promise<void>) | null } = { run: null };

export const scheduleStaffLinks = (
  database: SqlDatabase,
  log: Log = console,
): Promise<void> => {
  staffScheduler.run ??= rebuildScheduler(
    () => database.transaction(rebuildStaffLinks),
    log,
    'Staff link',
  );
  return staffScheduler.run();
};

// The past teaching the same way: it reads the staff links and the counted
// Moodle courses.
const pastScheduler: { run: (() => Promise<void>) | null } = { run: null };

export const schedulePastTeaching = (
  database: SqlDatabase,
  log: Log = console,
): Promise<void> => {
  pastScheduler.run ??= rebuildScheduler(
    () => database.transaction(rebuildPastTeaching),
    log,
    'Past teaching',
  );
  return pastScheduler.run();
};

// The staff links, then the past teaching and the student links, which read
// them.
export const scheduleAccountLinks = async (
  database: SqlDatabase,
  log: Log = console,
): Promise<void> => {
  await scheduleStaffLinks(database, log);
  await schedulePastTeaching(database, log);
  await scheduleStudentLinks(database, log);
};
