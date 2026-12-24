import {
  captureImportRun,
  type Counts,
  errorCategory,
  trackedRun,
  triggerOf,
} from '../analytics.js';

// The analytics of the Moodle snapshot import: one import_run per run of
// "Data / Import Moodle snapshot", whose two steps are the staging and the
// promotion. A failed staging ends the run (phase stage); a promotion
// ends it either way (phase promote), timed from the staging it promotes
// when that ran in this process.

const staged: { fingerprint: null | string; startedAt: number } = {
  fingerprint: null,
  startedAt: 0,
};

// The start of the staging of a fingerprint, once.
const stagingStart = (fingerprint: unknown): number | undefined => {
  if (typeof fingerprint !== 'string' || fingerprint !== staged.fingerprint) {
    return undefined;
  }
  staged.fingerprint = null;
  return staged.startedAt;
};

const fingerprintOf = (options: unknown): unknown =>
  typeof options === 'object' &&
  options !== null &&
  'staging_fingerprint' in options
    ? options.staging_fingerprint
    : undefined;

export const trackedStaging = async <
  T extends { readonly fingerprint: string },
>(
  accountability: unknown,
  work: () => Promise<T>,
): Promise<T> => {
  const startedAt = Date.now();
  try {
    const result = await work();
    staged.fingerprint = result.fingerprint;
    staged.startedAt = startedAt;
    return result;
  } catch (error) {
    captureImportRun({
      category: errorCategory(error),
      durationMs: Date.now() - startedAt,
      error,
      job: 'snapshot_import',
      outcome: 'failed',
      phase: 'stage',
      trigger: triggerOf(accountability),
    });
    throw error;
  }
};

export const trackedPromotion = <
  T extends {
    readonly membershipsRemoved: number;
    readonly previousRows: number;
    readonly rows: number;
  },
>(
  options: unknown,
  accountability: unknown,
  work: () => Promise<T>,
): Promise<T> => {
  const startedAt = stagingStart(fingerprintOf(options));
  return trackedRun(
    {
      job: 'snapshot_import',
      phase: 'promote',
      ...(startedAt !== undefined && { startedAt }),
      summarize: (result) => ({
        counts: {
          memberships_removed: result.membershipsRemoved,
          previous_rows: result.previousRows,
          rows: result.rows,
        } satisfies Counts,
      }),
      trigger: triggerOf(accountability),
    },
    work,
  );
};
