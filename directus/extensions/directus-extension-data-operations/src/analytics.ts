import { type EventOptions, PostHog } from 'posthog-node';

import { redactError, redactFrames } from './redact-error.js';

// Server-side PostHog analytics of the data operations: one personless
// event per run of an import or a calculation, and a counter of the write
// guard's refusals. Off without POSTHOG_KEY. Every property is an
// enumeration, a count or a duration, or the class and code locations of an
// unexpected error; nothing names a person, a Directus user, an item or a
// request. A capture never throws and never waits.

const SERVICE = 'data';
const EVENT_OPTIONS: EventOptions = { process_person_profile: false };
const SHUTDOWN_TIMEOUT_MS = 2_000;
const revisionPattern = /^[0-9a-f]{40}$/u;
const collectionPattern = /^[a-z][a-z0-9_]{0,62}$/u;

export type Job =
  | 'enrollment_counts'
  | 'exam_import'
  | 'faculty_import'
  | 'history_index'
  | 'process_pending'
  | 'snapshot_import'
  | 'thesis_import'
  | 'timetable_import';

// success: the run wrote its result; no_changes: it ran and found nothing
// to write; overtaken: a source or Flow change released it mid-run (it
// runs again); failed: it stopped with an error.
export type Outcome = 'failed' | 'no_changes' | 'overtaken' | 'success';

export type Trigger = 'manual' | 'schedule';

// The counts a run may report, each a non-negative integer.
export const countKeys = [
  'added',
  'allocations',
  'bachelors',
  'calendar',
  'centers',
  'committee',
  'consultations',
  'counted',
  'defences',
  'dissertations_added',
  'dissertations_filled',
  'exams',
  'failed',
  'fetched',
  'installed',
  'institutes',
  'issues',
  'lessons',
  'masters',
  'members',
  'memberships_removed',
  'partners',
  'projects',
  'previous_rows',
  'replaced',
  'retries',
  'rows',
  'sessions',
  'teaching',
  'timetables',
  'timetables_changed',
  'unmatched',
] as const;

export type CountKey = (typeof countKeys)[number];

export type Counts = Partial<Record<CountKey, number>>;

export type ImportRun = {
  readonly category?: string | undefined;
  readonly counts?: Counts;
  readonly durationMs: null | number;
  // What a failed run threw: an unexpected one is reported with its class and
  // stack frames, never its message.
  readonly error?: unknown;
  readonly job: Job;
  readonly outcome: Outcome;
  readonly phase?: 'promote' | 'stage';
  readonly trigger?: Trigger | undefined;
};

// The codes this extension's errors and its Flows' failure branches carry:
// fixed constants of this repository, never text from a request or a row.
const knownCodes: ReadonlySet<string> = new Set([
  'COMPLETION_REFUSED',
  'COORDINATION_CLAIM_MISMATCH',
  'COORDINATION_COMPLETION_RACED',
  'COORDINATION_DOMAIN_MISMATCH',
  'COORDINATION_DUPLICATE_ROWS',
  'COORDINATION_FINGERPRINT_CHANGED',
  'COORDINATION_INVALID_OPTIONS',
  'COORDINATION_OUTCOMES_INCOMPLETE',
  'COORDINATION_OWNER_MISMATCH',
  'COORDINATION_PAGE_INCOMPLETE',
  'COORDINATION_PAGE_UNPLANNED',
  'COORDINATION_PAGES_MISSING',
  'COORDINATION_SOURCE_CHANGED',
  'COORDINATION_UNKNOWN_FILE',
  'DOMAIN_UNKNOWN',
  'ENROLLMENTS_FAILED',
  'FACULTY_PAGE_INVALID',
  'FACULTY_SITE_FAILED',
  'INDEX_FAILED',
  'LISTING_INVALID',
  'MATCH_FAILED',
  'PAGE_PLAN_MISMATCH',
  'PLAN_FAILED',
  'SNAPSHOT_ACTIVE_CHANGED',
  'SNAPSHOT_BACKUP_FAILED',
  'SNAPSHOT_CLAIM_BUSY',
  'SNAPSHOT_CLAIM_LOST',
  'SNAPSHOT_COUNT_MISMATCH',
  'SNAPSHOT_EMPTY_NOT_CONFIRMED',
  'SNAPSHOT_FILE_INVALID',
  'SNAPSHOT_FINGERPRINT_MISMATCH',
  'SNAPSHOT_FORBIDDEN',
  'SNAPSHOT_IMPORT_FAILED',
  'SNAPSHOT_IMPORT_RUNNING',
  'SNAPSHOT_IMPORT_TIMEOUT',
  'SNAPSHOT_INVALID_CSV',
  'SNAPSHOT_INVALID_HEADERS',
  'SNAPSHOT_INVALID_OPTIONS',
  'SNAPSHOT_INVALID_ROWS',
  'SNAPSHOT_NOT_READY',
  'SNAPSHOT_PROMOTION_FAILED',
  'SNAPSHOT_PROMOTION_RUNNING',
  'SNAPSHOT_STAGING_CHANGED',
  'SNAPSHOT_UNAUTHENTICATED',
  'THESES_API_FAILED',
  'THESES_INVALID',
  'THESES_SHRANK',
  'TIMETABLE_INVALID',
  'TIMETABLES_API_FAILED',
]);

const unexpectedCategories: ReadonlySet<string> = new Set([
  'error',
  'range_error',
  'type_error',
  'unknown',
]);

const unexpectedCategory = (error: unknown): string => {
  if (error instanceof TypeError) {
    return 'type_error';
  }
  if (error instanceof RangeError) {
    return 'range_error';
  }
  return error instanceof Error ? 'error' : 'unknown';
};

// The category of a code, when it is one of the known ones.
export const codeCategory = (code: unknown): null | string =>
  typeof code === 'string' && knownCodes.has(code) ? code.toLowerCase() : null;

// Reads only the `code` of an error, and keeps it only when it is a known
// one; never the message, the cause or anything else.
export const errorCategory = (error: unknown): string => {
  try {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? error.code
        : undefined;
    return codeCategory(code) ?? unexpectedCategory(error);
  } catch {
    return 'unknown';
  }
};

// Whether a category is a known code (an anticipated refusal or failure)
// rather than an unexpected error worth an exception event.
const isExpected = (category: string): boolean =>
  !unexpectedCategories.has(category);

// A scheduled Flow runs without accountability; a manual one (Studio or
// the REST API) runs as its caller.
export const triggerOf = (accountability: unknown): Trigger =>
  accountability === null || accountability === undefined
    ? 'schedule'
    : 'manual';

const state: {
  client: null | PostHog | undefined;
  revision: string | undefined;
} = { client: undefined, revision: undefined };

const defaultHost = 'https://eu.i.posthog.com';

const hostOf = (value: string | undefined): string =>
  value === undefined || value === '' ? defaultHost : value;

const clientOf = (): null | PostHog => {
  if (state.client !== undefined) {
    return state.client;
  }
  const key = process.env['POSTHOG_KEY'] ?? '';
  const revision = process.env['APP_REVISION'] ?? '';
  state.revision = revisionPattern.test(revision) ? revision : undefined;
  state.client =
    key === ''
      ? null
      : new PostHog(key, {
          beforeSend: redactFrames,
          disableGeoip: true,
          enableExceptionAutocapture: false,
          flushAt: 1,
          flushInterval: 0,
          host: hostOf(process.env['POSTHOG_HOST']),
        });
  return state.client;
};

const baseProperties = (): Record<string, unknown> => ({
  $geoip_disable: true,
  service: SERVICE,
  ...(state.revision !== undefined && { app_revision: state.revision }),
});

const capture = (
  event: string,
  properties: Readonly<Record<string, unknown>>,
): void => {
  try {
    clientOf()?.capture({
      distinctId: SERVICE,
      event,
      options: EVENT_OPTIONS,
      properties: { ...properties, ...baseProperties() },
    });
  } catch {
    // Analytics never fails a run.
  }
};

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const countsOf = (counts: Counts = {}): Record<string, number> =>
  Object.fromEntries(
    countKeys.flatMap((key) => {
      const value = counts[key];
      return isCount(value) ? [[key, value] as const] : [];
    }),
  );

const durationOf = (ms: null | number): null | number =>
  ms !== null && Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : null;

// A category as sent: a known code in lower case or an unexpected kind;
// anything else is unknown.
const safeCategory = (category: string | undefined): string =>
  category !== undefined &&
  (unexpectedCategories.has(category) ||
    (category === category.toLowerCase() &&
      knownCodes.has(category.toUpperCase())))
    ? category
    : 'unknown';

// $exception for an unexpected failure only: the error's class and stack
// frames, with the category in place of its message.
const captureUnexpected = (
  job: Job,
  category: string,
  error: unknown,
): void => {
  try {
    clientOf()?.captureException(redactError(error, category), {
      distinctId: SERVICE,
      options: EVENT_OPTIONS,
      properties: {
        $exception_fingerprint: `${SERVICE}:${job}:${category}`,
        category,
        job,
        ...baseProperties(),
      },
    });
  } catch {
    // Analytics never fails a run.
  }
};

export const captureImportRun = (run: ImportRun): void => {
  try {
    const category =
      run.outcome === 'failed' ? safeCategory(run.category) : null;
    capture('import_run', {
      ...countsOf(run.counts),
      ...(category !== null && { category }),
      duration_ms: durationOf(run.durationMs),
      job: run.job,
      outcome: run.outcome,
      ...(run.phase !== undefined && { phase: run.phase }),
      ...(run.trigger !== undefined && { trigger: run.trigger }),
    });
    if (category !== null && !isExpected(category)) {
      captureUnexpected(run.job, category, run.error);
    }
  } catch {
    // Analytics never fails a run.
  }
};

// One refused Directus item write on a guarded (derived, candidate or
// staging) collection: the collection's name is schema, never data.
// A client retrying a refused write would otherwise send one event per
// attempt, so each collection reports at most once per window.
const writeGuardWindowMs = 5 * 60_000;
const writeGuardLastSent = new Map<string, number>();

export const captureWriteGuardRejected = (collection: string): void => {
  if (!collectionPattern.test(collection)) return;
  const now = Date.now();
  const last = writeGuardLastSent.get(collection);
  if (last !== undefined && now - last < writeGuardWindowMs) return;
  writeGuardLastSent.set(collection, now);
  capture('write_guard_rejected', { collection });
};

// Times one run of an operation and captures it, whatever it answers; the
// run's answer or error passes through unchanged.
export const trackedRun = async <T>(
  spec: {
    readonly job: Job;
    readonly phase?: 'promote' | 'stage';
    readonly startedAt?: number;
    readonly summarize?: (result: T) => {
      readonly counts?: Counts;
      readonly outcome?: Outcome;
    };
    readonly trigger: Trigger;
  },
  work: () => Promise<T>,
): Promise<T> => {
  const startedAt = spec.startedAt ?? Date.now();
  const base = {
    job: spec.job,
    ...(spec.phase !== undefined && { phase: spec.phase }),
    trigger: spec.trigger,
  };
  let result: T;
  try {
    result = await work();
  } catch (error) {
    captureImportRun({
      ...base,
      category: errorCategory(error),
      durationMs: Date.now() - startedAt,
      error,
      outcome: 'failed',
    });
    throw error;
  }
  try {
    const summary = spec.summarize?.(result) ?? {};
    captureImportRun({
      ...base,
      ...(summary.counts !== undefined && { counts: summary.counts }),
      durationMs: Date.now() - startedAt,
      outcome: summary.outcome ?? 'success',
    });
  } catch {
    // Analytics never fails a run.
  }
  return result;
};

// Flushes what is queued, for at most two seconds; never throws.
export const shutdownAnalytics = async (): Promise<void> => {
  const { client } = state;
  if (client === null || client === undefined) {
    return;
  }
  try {
    await client.shutdown(SHUTDOWN_TIMEOUT_MS);
  } catch {
    // Analytics never fails a shutdown.
  }
};
