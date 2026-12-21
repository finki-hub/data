import type { OperationContext } from '@directus/types';

import { defineOperationApi } from '@directus/extensions-sdk';

import type { ActionContext } from './coordination/action-support.js';

import { triggerOf } from './analytics.js';
import { enrollmentsCompleted } from './completion-listeners.js';
import { observedAction } from './coordinate-analytics.js';
import { recoverAction, runAction } from './coordination/actions.js';
import { parseCoordinatorInput } from './coordination/options.js';
import { processOwner } from './coordination/owner.js';
import {
  type SqlClient,
  type SqlDatabase,
  sqlStore,
} from './coordination/sql-port.js';
import { claimStaleAfterMs, operationId } from './coordination/state.js';
import { statusAction, type StatusReport } from './coordination/status.js';

type Database = OperationContext['database'];

const client = (database: Database): SqlClient => ({
  raw: (sql, bindings = []) => database.raw(sql, bindings),
});

// The knex handle Directus passes to operations and endpoints, narrowed to
// raw statements and one transaction scope.
export const sqlDatabase = (database: Database): SqlDatabase => ({
  ...client(database),
  transaction: (work) => database.transaction((trx) => work(client(trx))),
});

export const coordinationContext = (database: Database): ActionContext => ({
  owner: processOwner,
  staleAfterMs: claimStaleAfterMs,
  store: sqlStore(sqlDatabase(database)),
});

// A completion of the enrollment counts: the course histories of the
// Moodle snapshot are indexed and counted, which the student links read.
export const completedEnrollments = (result: unknown): boolean =>
  typeof result === 'object' &&
  result !== null &&
  'completed' in result &&
  result.completed === true &&
  'domain' in result &&
  result.domain === 'enrollments';

const coordinate = (
  options: unknown,
  {
    accountability,
    database,
  }: Pick<OperationContext, 'accountability' | 'database'>,
): Promise<unknown> => {
  const input = parseCoordinatorInput(options);
  return observedAction(input, triggerOf(accountability), async () => {
    const result = await runAction(input, coordinationContext(database));
    if (completedEnrollments(result)) {
      enrollmentsCompleted(sqlDatabase(database));
    }
    return result;
  });
};

export const coordinationStatus = (database: Database): Promise<StatusReport> =>
  statusAction(coordinationContext(database));

export const recoverAbandonedClaim = (database: Database) =>
  recoverAction(coordinationContext(database));

export default defineOperationApi({
  handler: (options, context) => coordinate(options, context),
  id: operationId,
});
