import { z } from 'zod';

import type { SqlClient } from '../coordination/sql-port.js';

import { json, openGuard, run } from '../coordination/sql-run.js';
import {
  clearOtherStaffLinksSql,
  insertStaffLinksSql,
  staffAccountsSql,
  staffSql,
  studentLinkLockSql,
} from './sql.js';
import { matchStaff, staffMailDomain } from './staff-match.js';

const staffRow = z.object({
  email: z.string().nullable(),
  id: z.number().int(),
  name: z.string(),
  profile: z.string().nullable(),
});

const accountRow = z.object({
  id: z.number().int(),
  mail: z.string().nullable(),
  moodle_id: z.number().int().nullable(),
  name: z.string().nullable(),
});

// Links the staff to their Moodle accounts again, inside the caller's
// transaction, and writes only the rows that changed.
export const rebuildStaffLinks = async (
  client: SqlClient,
): Promise<{ readonly linked: number }> => {
  await run(client, studentLinkLockSql);
  const staffResult = await run(client, staffSql);
  const accountResult = await run(client, staffAccountsSql, [
    `%${staffMailDomain}`,
  ]);
  const links = matchStaff(
    z.array(staffRow).parse(staffResult.rows),
    z
      .array(accountRow)
      .parse(accountResult.rows)
      .map((row) => ({
        id: row.id,
        mail: row.mail,
        moodleId: row.moodle_id,
        name: row.name ?? '',
      })),
  );
  await openGuard(client, 'staff_moodle_links');
  await run(client, clearOtherStaffLinksSql, [json(links)]);
  await run(client, insertStaffLinksSql, [json(links)]);
  return { linked: links.length };
};
