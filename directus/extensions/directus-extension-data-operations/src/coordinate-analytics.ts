import type { CoordinatorInput } from './coordination/options.js';

import {
  captureImportRun,
  codeCategory,
  errorCategory,
  type Job,
  type Trigger,
} from './analytics.js';
import {
  type Domain,
  isDomain,
  nextCalculation,
} from './coordination/domains.js';

// The analytics of the coordinator operation: one import_run per
// calculation run (a claim of a domain ended by complete or fail, or
// overtaken), and one for a scheduled claim that failed. Idle ticks of
// Process pending (busy, nothing pending, upstream dirty, failed) send
// nothing. The claim token stays in this process and is never sent.

const calculationJobs: Readonly<Record<Domain, Job>> = {
  enrollments: 'enrollment_counts',
  history_index: 'history_index',
};

type ClaimRun = {
  readonly domain: Domain;
  readonly startedAt: number;
  readonly trigger: Trigger;
};

// The runs claimed in this process, by token; a run ends in the process
// that claimed it, since a Flow and the children it triggers run in one.
const claimRuns = new Map<string, ClaimRun>();
const maxClaimRuns = 16;

// A scheduled claim that fails fails every 15 seconds until fixed: one
// event per category in this window.
const claimFailureWindowMs = 5 * 60_000;
const claimFailures = new Map<string, number>();

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null
    ? (value as Readonly<Record<string, unknown>>)[key]
    : undefined;

const remember = (token: string, run: ClaimRun): void => {
  claimRuns.set(token, run);
  for (const oldest of claimRuns.keys()) {
    if (claimRuns.size <= maxClaimRuns) {
      break;
    }
    claimRuns.delete(oldest);
  }
};

const takeRun = (token: string): ClaimRun | undefined => {
  const run = claimRuns.get(token);
  claimRuns.delete(token);
  return run;
};

const durationSince = (run: ClaimRun | undefined, now: number) =>
  run === undefined ? null : now - run.startedAt;

const claimFailed = (error: unknown, trigger: Trigger, ms: number): void => {
  const category = errorCategory(error);
  const now = Date.now();
  const last = claimFailures.get(category);
  if (last !== undefined && now - last < claimFailureWindowMs) {
    return;
  }
  claimFailures.set(category, now);
  captureImportRun({
    category,
    durationMs: ms,
    error,
    job: 'process_pending',
    outcome: 'failed',
    trigger,
  });
};

const claimed = (result: unknown, trigger: Trigger, startedAt: number) => {
  const token = field(result, 'token');
  const domain = field(result, 'domain');
  if (
    field(result, 'claimed') === true &&
    typeof token === 'string' &&
    isDomain(domain)
  ) {
    remember(token, { domain, startedAt, trigger });
  }
};

const completed = (result: unknown, token: string, now: number) => {
  const run = takeRun(token);
  const domain = field(result, 'domain');
  if (field(result, 'completed') !== true || !isDomain(domain)) {
    return;
  }
  const count = (key: string) => {
    const value = field(result, key);
    return typeof value === 'number' ? { [key]: value } : {};
  };
  captureImportRun({
    counts: { ...count('installed'), ...count('counted'), ...count('retries') },
    durationMs: durationSince(run, now),
    job: calculationJobs[domain],
    outcome: 'success',
    trigger: run?.trigger,
  });
};

// A completion refused because a source or the Flow graph changed: the
// coordinator released the claim already and the domain runs again.
const overtakings: ReadonlySet<string> = new Set([
  'coordination_fingerprint_changed',
  'coordination_source_changed',
]);

const completionRefused = (error: unknown, token: string, now: number) => {
  if (!overtakings.has(errorCategory(error))) {
    // The Flow's failure branch fails the claim next; that is the event.
    return;
  }
  const run = takeRun(token);
  if (run !== undefined) {
    captureImportRun({
      durationMs: durationSince(run, now),
      job: calculationJobs[run.domain],
      outcome: 'overtaken',
      trigger: run.trigger,
    });
  }
};

const failed = (result: unknown, token: string, now: number) => {
  const run = takeRun(token);
  const domain = field(result, 'domain');
  if (field(result, 'failed') !== true || !isDomain(domain)) {
    return;
  }
  captureImportRun({
    category: codeCategory(field(result, 'code')) ?? 'unknown',
    durationMs: durationSince(run, now),
    job: calculationJobs[domain],
    outcome: 'failed',
    trigger: run?.trigger,
  });
};

const observe = (observer: () => void): void => {
  try {
    observer();
  } catch {
    // Analytics never fails a coordinator action.
  }
};

// Runs one coordinator action and captures what ended a calculation run;
// the action's answer or error passes through unchanged.
export const observedAction = async (
  input: CoordinatorInput,
  trigger: Trigger,
  action: () => Promise<unknown>,
): Promise<unknown> => {
  const startedAt = Date.now();
  let result: unknown;
  try {
    result = await action();
  } catch (error) {
    const failedAt = Date.now();
    if (input.action === 'claim' && input.domain === nextCalculation) {
      observe(() => {
        claimFailed(error, trigger, failedAt - startedAt);
      });
    } else if (input.action === 'complete') {
      observe(() => {
        completionRefused(error, input.token, failedAt);
      });
    }
    throw error;
  }
  const now = Date.now();
  observe(() => {
    switch (input.action) {
      case 'claim':
        claimed(result, trigger, startedAt);
        break;
      case 'complete':
        completed(result, input.token, now);
        break;
      case 'fail':
        failed(result, input.token, now);
        break;
      case 'heartbeat':
      case 'index_page':
      case 'mark':
      case 'plan_pages':
      case 'stage_page':
      case 'status':
        // These never end a run.
        break;
    }
  });
  return result;
};
