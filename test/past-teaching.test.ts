import { expect, test } from 'vitest';

import type { SqlClient } from '../directus/extensions/directus-extension-data-operations/src/coordination/sql-port.js';

import { openGuardSql } from '../directus/extensions/directus-extension-data-operations/src/coordination/write-guards.js';
import {
  clearPastTeachingSql,
  insertPastTeachingSql,
  rebuildPastTeaching,
} from '../directus/extensions/directus-extension-data-operations/src/teaching/past.js';

test('rebuilds the past teaching from the Moodle pages', async () => {
  const calls: Array<{ bindings: unknown; sql: string }> = [];
  const client = {
    raw: (sql: string, bindings?: unknown) => {
      calls.push({ bindings, sql });
      return Promise.resolve({ rows: [] });
    },
  } as unknown as SqlClient;

  await rebuildPastTeaching(client);

  expect(calls.map(({ sql }) => sql)).toEqual([
    openGuardSql('course_past_teaching'),
    clearPastTeachingSql,
    insertPastTeachingSql,
  ]);
  expect(calls[2]?.bindings).toEqual([2, 30, 4, 3, 15]);
  // Professors only, and never in a year a timetable lists the course.
  expect(insertPastTeachingSql).toContain("'Професор во пензија'");
  expect(insertPastTeachingSql).not.toContain('Асистент');
  expect(insertPastTeachingSql).toContain(
    'WHERE t."course" = a."course" AND tt."academic_year" = a."academic_year"',
  );
});
