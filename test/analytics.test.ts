import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type * as Analytics from '../directus/extensions/directus-extension-data-operations/src/analytics.js';
import type * as CoordinateAnalytics from '../directus/extensions/directus-extension-data-operations/src/coordinate-analytics.js';
import type * as SnapshotAnalytics from '../directus/extensions/directus-extension-data-operations/src/snapshot/run-analytics.js';
import type * as WriteGuard from '../directus/extensions/directus-extension-data-operations/src/write-guard.js';

import { facultyRunSummary } from '../directus/extensions/directus-extension-data-operations/src/faculty-import.js';
import { thesisRunSummary } from '../directus/extensions/directus-extension-data-operations/src/thesis-import.js';
import { timetableRunSummary } from '../directus/extensions/directus-extension-data-operations/src/timetable-import.js';
import { flowFamilies } from '../src/flows/registry.js';

const revision = '0123456789abcdef0123456789abcdef01234567';
const sentinel = 'PRIVATE_SENTINEL_jane.doe@example.com';
const outsidePathPattern = /(?:^(?:\/|\.\.|[a-z]:)|:\/)/iu;
const token = '6c6b4e8e-5c1d-4b3f-9a0e-1f2d3c4b5a69';

type WireEvent = {
  readonly distinct_id: string;
  readonly event: string;
  readonly options: Record<string, unknown>;
  readonly properties: Record<string, unknown>;
};

// Every request the SDK makes, answered offline.
const requests: Array<{ readonly body: string; readonly url: string }> = [];
const answerOffline: typeof fetch = async (input, init) => {
  const body = init?.body;
  requests.push({
    body:
      typeof body === 'string'
        ? body
        : gunzipSync(body as Uint8Array).toString('utf8'),
    url: input instanceof Request ? input.url : String(input),
  });
  return new Response('{"results":{}}', { status: 200 });
};
const offlineFetch = vi.fn<typeof fetch>(answerOffline);

// The SDK's own properties every event may carry besides ours.
const sdkProperties = new Set([
  '$geoip_disable',
  '$is_server',
  '$lib',
  '$lib_version',
]);

type Modules = {
  readonly analytics: typeof Analytics;
  readonly coordinate: typeof CoordinateAnalytics;
  readonly snapshot: typeof SnapshotAnalytics;
};

// The modules of the current test, imported after its environment is set.
const modules: { loaded?: Modules | undefined } = {};

const load = async (): Promise<Modules> => {
  const loaded: Modules = {
    analytics:
      await import('../directus/extensions/directus-extension-data-operations/src/analytics.js'),
    coordinate:
      await import('../directus/extensions/directus-extension-data-operations/src/coordinate-analytics.js'),
    snapshot:
      await import('../directus/extensions/directus-extension-data-operations/src/snapshot/run-analytics.js'),
  };
  modules.loaded = loaded;
  return loaded;
};

// Every event sent so far: the shutdown flushes what is queued.
const sent = async (): Promise<WireEvent[]> => {
  await modules.loaded?.analytics.shutdownAnalytics();
  return requests.flatMap(
    ({ body }) => (JSON.parse(body) as { batch: WireEvent[] }).batch,
  );
};

// Our properties of an event, without the SDK's own; a duration that is a
// non-negative integer reads as `ms`.
const ours = (event: undefined | WireEvent): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(event?.properties ?? {}).flatMap(([key, value]) => {
      if (sdkProperties.has(key)) {
        return [];
      }
      const duration =
        key === 'duration_ms' &&
        typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value >= 0;
      return [[key, duration ? 'ms' : value] as const];
    }),
  );

const expectPersonless = (event: undefined | WireEvent): void => {
  expect(event?.distinct_id).toBe('data');
  // posthog-node 6 sends $process_person_profile as the event option.
  expect(event?.options).toStrictEqual({ process_person_profile: false });
  expect(event?.properties['$geoip_disable']).toBeTruthy();

  const keys = Object.keys(event?.properties ?? {});
  for (const key of keys) {
    expect(
      !key.startsWith('$') ||
        sdkProperties.has(key) ||
        key.startsWith('$exception'),
    ).toBeTruthy();
  }
};

beforeEach(() => {
  vi.resetModules();
  modules.loaded = undefined;
  requests.length = 0;
  offlineFetch.mockReset();
  offlineFetch.mockImplementation(answerOffline);
  vi.stubGlobal('fetch', offlineFetch);
  vi.stubEnv('POSTHOG_KEY', 'fake-offline-key');
  vi.stubEnv('POSTHOG_HOST', 'https://analytics.example.test');
  vi.stubEnv('APP_REVISION', revision);
});

afterEach(async () => {
  try {
    await modules.loaded?.analytics.shutdownAnalytics();
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});

describe('analytics configuration', () => {
  test('is off without POSTHOG_KEY: nothing is sent', async () => {
    vi.stubEnv('POSTHOG_KEY', '');
    const { analytics } = await load();
    analytics.captureImportRun({
      durationMs: 1,
      job: 'thesis_import',
      outcome: 'success',
    });
    analytics.captureWriteGuardRejected('moodle_counted_lines');

    await expect(sent()).resolves.toHaveLength(0);
    expect(offlineFetch).not.toHaveBeenCalled();
  });

  test('sends to the EU host by default, without exception autocapture', async () => {
    vi.stubEnv('POSTHOG_HOST', '');
    const listeners = process.listenerCount('uncaughtException');
    const { analytics } = await load();
    analytics.captureWriteGuardRejected('moodle_counted_lines');
    await sent();

    expect(requests.map(({ url }) => new URL(url).origin)).toStrictEqual([
      'https://eu.i.posthog.com',
    ]);
    expect(process.listenerCount('uncaughtException')).toBe(listeners);
  });

  test('leaves out an app_revision that is not a commit SHA', async () => {
    vi.stubEnv('APP_REVISION', `${revision}\n`);
    const { analytics } = await load();
    analytics.captureWriteGuardRejected('moodle_counted_lines');
    const [event] = await sent();

    expect(event?.properties).not.toHaveProperty('app_revision');
    expect(event?.properties).toHaveProperty('service', 'data');
  });
});

describe('import_run', () => {
  test('a run answers its counts, duration and trigger, nothing else', async () => {
    const { analytics } = await load();
    const answer = { private: sentinel, rows: 3 };
    const result = await analytics.trackedRun(
      {
        job: 'thesis_import',
        summarize: () => ({
          counts: { bachelors: 2, masters: 1, unmatched: 0 },
        }),
        trigger: 'schedule',
      },
      async () => answer,
    );
    const events = await sent();

    expect(result).toBe(answer);
    expect(requests).toHaveLength(1);
    expect(events).toHaveLength(1);

    expectPersonless(events[0]);

    expect(events[0]?.event).toBe('import_run');
    expect(ours(events[0])).toStrictEqual({
      app_revision: revision,
      bachelors: 2,
      duration_ms: 'ms',
      job: 'thesis_import',
      masters: 1,
      outcome: 'success',
      service: 'data',
      trigger: 'schedule',
      unmatched: 0,
    });
    expect(JSON.stringify(events)).not.toContain(sentinel);
  });

  test('keeps only allowlisted non-negative integer counts', async () => {
    const { analytics } = await load();
    analytics.captureImportRun({
      counts: {
        email: 1,
        fetched: -1,
        lessons: 1.5,
        rows: 4,
        timetables: NaN,
      } as never,
      durationMs: Infinity,
      job: 'timetable_import',
      outcome: 'no_changes',
      trigger: 'manual',
    });
    const [event] = await sent();

    expect(ours(event)).toStrictEqual({
      app_revision: revision,
      duration_ms: null,
      job: 'timetable_import',
      outcome: 'no_changes',
      rows: 4,
      service: 'data',
      trigger: 'manual',
    });
  });

  test('a refusal with a known code answers it as its category', async () => {
    const { analytics } = await load();
    const error = Object.assign(new Error(sentinel), {
      code: 'THESES_API_FAILED',
    });

    await expect(
      analytics.trackedRun({ job: 'thesis_import', trigger: 'manual' }, () =>
        Promise.reject(error),
      ),
    ).rejects.toBe(error);

    const events = await sent();

    expect(events.map(({ event }) => event)).toStrictEqual(['import_run']);
    expect(ours(events[0])).toStrictEqual({
      app_revision: revision,
      category: 'theses_api_failed',
      duration_ms: 'ms',
      job: 'thesis_import',
      outcome: 'failed',
      service: 'data',
      trigger: 'manual',
    });
    expect(JSON.stringify(events)).not.toContain(sentinel);
  });

  test('an unexpected error adds an $exception with its class and frames', async () => {
    const { analytics } = await load();
    // Its stack names the message and this file's frames.
    const error = Object.assign(
      new TypeError(sentinel, { cause: new Error(sentinel) }),
      { code: `UNKNOWN_${sentinel}` },
    );

    await expect(
      analytics.trackedRun({ job: 'faculty_import', trigger: 'schedule' }, () =>
        Promise.reject(error),
      ),
    ).rejects.toBe(error);

    const events = await sent();
    const run = events.find(({ event }) => event === 'import_run');
    const exception = events.find(({ event }) => event === '$exception');

    expect(events).toHaveLength(2);
    expect(ours(run)).toMatchObject({
      category: 'type_error',
      outcome: 'failed',
    });

    expectPersonless(exception);

    expect(exception?.properties).toMatchObject({
      $exception_fingerprint: 'data:faculty_import:type_error',
      app_revision: revision,
      category: 'type_error',
      job: 'faculty_import',
      service: 'data',
    });

    const exceptions = exception?.properties['$exception_list'] as Array<{
      stacktrace: { frames: Array<Record<string, unknown>> };
    }>;
    const frames = exceptions[0]?.stacktrace.frames ?? [];

    expect(exceptions).toStrictEqual([
      expect.objectContaining({
        stacktrace: { frames, type: 'raw' },
        type: 'TypeError',
        value: 'type_error',
      }),
    ]);
    expect(frames.at(-1)).toMatchObject({ filename: 'test/analytics.test.ts' });

    for (const frame of frames) {
      // No path that names a host or a user.
      expect(String(frame['filename'])).not.toMatch(outsidePathPattern);
    }

    const wire = requests.map(({ body }) => body).join('\n');
    for (const forbidden of [
      sentinel,
      'context_line',
      'pre_context',
      'post_context',
    ]) {
      expect(wire).not.toContain(forbidden);
    }
  });

  test('a category that is not a known code is sent as unknown', async () => {
    const { analytics } = await load();
    analytics.captureImportRun({
      category: sentinel,
      durationMs: 5,
      job: 'history_index',
      outcome: 'failed',
    });
    const events = await sent();

    expect(ours(events[0])).toMatchObject({ category: 'unknown' });
    expect(JSON.stringify(events)).not.toContain(sentinel);
  });

  test('a failing client never fails the run', async () => {
    const { analytics } = await load();
    offlineFetch.mockRejectedValue(new Error('down'));

    await expect(
      analytics.trackedRun(
        { job: 'thesis_import', trigger: 'manual' },
        async () => 1,
      ),
    ).resolves.toBe(1);
  });
});

describe('calculation runs', () => {
  const claim = {
    action: 'claim',
    domain: 'next_calculation',
    retry: false,
  } as const;

  test('a claimed run ended by complete is one success', async () => {
    const { coordinate } = await load();
    await coordinate.observedAction(claim, 'schedule', async () => ({
      claimed: true,
      domain: 'history_index',
      owner: sentinel,
      token,
    }));
    await coordinate.observedAction(
      { action: 'complete', token },
      'schedule',
      async () => ({
        completed: true,
        domain: 'history_index',
        installed: 0,
        retries: 1,
        revision: 7,
      }),
    );
    const events = await sent();

    expect(events).toHaveLength(1);

    expectPersonless(events[0]);

    expect(ours(events[0])).toStrictEqual({
      app_revision: revision,
      duration_ms: 'ms',
      installed: 0,
      job: 'history_index',
      outcome: 'success',
      retries: 1,
      service: 'data',
      trigger: 'schedule',
    });
    expect(JSON.stringify(events)).not.toContain(token);
    expect(JSON.stringify(events)).not.toContain(sentinel);
  });

  test('idle ticks send nothing', async () => {
    const { coordinate } = await load();
    for (const reason of ['busy', 'nothing_pending', 'upstream_dirty']) {
      await coordinate.observedAction(claim, 'schedule', async () => ({
        claimed: false,
        reason,
      }));
    }
    await coordinate.observedAction(claim, 'schedule', async () => ({
      claimed: false,
      domain: 'enrollments',
      error: 'ENROLLMENTS_FAILED',
      reason: 'failed',
    }));

    await expect(sent()).resolves.toHaveLength(0);
  });

  test('a failed claim is one event per category in its window', async () => {
    const { coordinate } = await load();
    const error = Object.assign(new Error(sentinel), { code: '57P01' });
    for (let tick = 0; tick < 3; tick += 1) {
      await expect(
        coordinate.observedAction(claim, 'schedule', () =>
          Promise.reject(error),
        ),
      ).rejects.toBe(error);
    }
    const events = await sent();
    const runs = events.filter(({ event }) => event === 'import_run');

    expect(runs).toHaveLength(1);
    expect(ours(runs[0])).toMatchObject({
      category: 'error',
      job: 'process_pending',
      outcome: 'failed',
      trigger: 'schedule',
    });
  });

  test('a failed run answers its failure code, an overtaken one once', async () => {
    const { coordinate } = await load();
    const other = '0f0e0d0c-0b0a-4909-8807-060504030201';
    await coordinate.observedAction(claim, 'schedule', async () => ({
      claimed: true,
      domain: 'enrollments',
      token,
    }));
    await coordinate.observedAction(
      {
        action: 'fail',
        code: 'ENROLLMENTS_FAILED',
        message: sentinel,
        token,
      },
      'schedule',
      async () => ({
        code: 'ENROLLMENTS_FAILED',
        domain: 'enrollments',
        failed: true,
        revision: 3,
      }),
    );
    await coordinate.observedAction(claim, 'schedule', async () => ({
      claimed: true,
      domain: 'history_index',
      token: other,
    }));
    const overtaken = Object.assign(new Error(sentinel), {
      code: 'COORDINATION_SOURCE_CHANGED',
    });

    await expect(
      coordinate.observedAction(
        { action: 'complete', token: other },
        'schedule',
        () => Promise.reject(overtaken),
      ),
    ).rejects.toBe(overtaken);

    // The Flow's failure branch then finds the claim released.
    await coordinate.observedAction(
      {
        action: 'fail',
        code: 'COMPLETION_REFUSED',
        message: null,
        token: other,
      },
      'schedule',
      async () => ({ failed: false, reason: 'claim_mismatch' }),
    );
    const events = await sent();

    expect(events.map((event) => ours(event))).toStrictEqual([
      {
        app_revision: revision,
        category: 'enrollments_failed',
        duration_ms: 'ms',
        job: 'enrollment_counts',
        outcome: 'failed',
        service: 'data',
        trigger: 'schedule',
      },
      {
        app_revision: revision,
        duration_ms: 'ms',
        job: 'history_index',
        outcome: 'overtaken',
        service: 'data',
        trigger: 'schedule',
      },
    ]);
    expect(JSON.stringify(events)).not.toContain(sentinel);
  });

  test('every fail code of the managed Flows is a known category', async () => {
    const { analytics } = await load();
    const steps = flowFamilies
      .flatMap(({ templates }) => templates)
      .flatMap(({ operations }) => operations);
    const codes = steps.flatMap(({ options }) =>
      options['action'] === 'fail' ? [options['code']] : [],
    );

    expect(codes.length).toBeGreaterThan(0);

    for (const code of codes) {
      expect(analytics.codeCategory(code)).toBe(String(code).toLowerCase());
    }
  });
});

describe('snapshot import', () => {
  const promoted = { membershipsRemoved: 2, previousRows: 10, rows: 12 };

  test('a promotion is one run timed from its staging', async () => {
    const { snapshot } = await load();
    await snapshot.trackedStaging({ user: sentinel }, async () => ({
      file: sentinel,
      fingerprint: 'abc',
    }));
    await snapshot.trackedPromotion(
      { staging_fingerprint: 'abc' },
      { user: sentinel },
      async () => promoted,
    );
    const events = await sent();

    expect(events).toHaveLength(1);
    expect(ours(events[0])).toStrictEqual({
      app_revision: revision,
      duration_ms: 'ms',
      job: 'snapshot_import',
      memberships_removed: 2,
      outcome: 'success',
      phase: 'promote',
      previous_rows: 10,
      rows: 12,
      service: 'data',
      trigger: 'manual',
    });
    expect(JSON.stringify(events)).not.toContain(sentinel);
  });

  test('a failed staging ends the run', async () => {
    const { snapshot } = await load();
    const error = Object.assign(new Error(sentinel), {
      code: 'SNAPSHOT_INVALID_CSV',
    });

    await expect(
      snapshot.trackedStaging({ user: sentinel }, () => Promise.reject(error)),
    ).rejects.toBe(error);

    const events = await sent();

    expect(events).toHaveLength(1);
    expect(ours(events[0])).toMatchObject({
      category: 'snapshot_invalid_csv',
      job: 'snapshot_import',
      outcome: 'failed',
      phase: 'stage',
      trigger: 'manual',
    });
  });
});

describe('write_guard_rejected', () => {
  test('answers the guarded collection only', async () => {
    const { analytics } = await load();
    analytics.captureWriteGuardRejected('moodle_counted_lines');
    analytics.captureWriteGuardRejected(sentinel);
    const events = await sent();

    expect(events).toHaveLength(1);

    expectPersonless(events[0]);

    expect(events[0]?.event).toBe('write_guard_rejected');
    expect(ours(events[0])).toStrictEqual({
      app_revision: revision,
      collection: 'moodle_counted_lines',
      service: 'data',
    });
  });

  test('reports each collection at most once per five minutes', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const { analytics } = await load();
    analytics.captureWriteGuardRejected('moodle_counted_lines');
    analytics.captureWriteGuardRejected('moodle_counted_lines');
    now.mockReturnValue(1_000_000 + 5 * 60_000);
    analytics.captureWriteGuardRejected('moodle_counted_lines');
    const events = await sent();
    now.mockRestore();

    expect(events.map((event) => event.event)).toStrictEqual([
      'write_guard_rejected',
      'write_guard_rejected',
    ]);
  });

  test('the write guard filter counts its refusal', async () => {
    await load();
    const { registerWriteGuards }: typeof WriteGuard =
      await import('../directus/extensions/directus-extension-data-operations/src/write-guard.js');
    const filters = new Map<string, () => never>();
    registerWriteGuards((event: string, handler: () => never) => {
      filters.set(event, handler);
    });
    const [name, refuse] = [...filters][0] ?? [];

    expect(refuse).toThrow();

    const events = await sent();

    expect(events).toHaveLength(1);
    expect(ours(events[0])).toStrictEqual({
      app_revision: revision,
      collection: name?.slice(0, name.indexOf('.')),
      service: 'data',
    });
  });
});

const emptyTimetables = {
  changed: [],
  empty: [],
  fetched: 1,
  lessons: 0,
  main: 0,
  slots: 0,
  teaching: 0,
  timetables: 1,
  unmatched: { rooms: 0, subjects: 0, teachers: 0 },
};

describe('import summaries', () => {
  test('answer counts only, never the names an import reports', () => {
    const unmatched = { body: 'council', name: sentinel };
    const summaries = [
      timetableRunSummary({
        changed: [],
        empty: [sentinel],
        fetched: 0,
        lessons: 0,
        main: 1,
        slots: 0,
        teaching: 9,
        timetables: 4,
        unmatched: { rooms: 1, subjects: 2, teachers: 3 },
      }),
      thesisRunSummary({
        bachelors: 5,
        committee: 6,
        masters: 7,
        unmatched: [{ name: sentinel, theses: 1 }],
      }),
      facultyRunSummary({
        bios: 1,
        calendar: 10,
        centers: 2,
        consultations: 12,
        council: 3,
        dissertations: { added: 0, filled: 0 },
        defences: 9,
        institutes: 4,
        allocations: 7,
        issues: 5,
        members: 6,
        partners: 8,
        projects: 46,
        photos: 7,
        syllabi: { checked: 1, literature: 0, unchecked: 0 },
        unmatched: [unmatched],
      }),
    ];

    expect(summaries).toStrictEqual([
      {
        counts: {
          fetched: 0,
          lessons: 0,
          teaching: 9,
          timetables: 4,
          timetables_changed: 0,
          unmatched: 6,
        },
        outcome: 'no_changes',
      },
      { counts: { bachelors: 5, committee: 6, masters: 7, unmatched: 1 } },
      {
        counts: {
          calendar: 10,
          centers: 2,
          consultations: 12,
          defences: 9,
          dissertations_added: 0,
          dissertations_filled: 0,
          institutes: 4,
          allocations: 7,
          issues: 5,
          members: 6,
          partners: 8,
          projects: 46,
          unmatched: 1,
        },
      },
    ]);
    expect(
      timetableRunSummary({ ...emptyTimetables, changed: ['1'] }).outcome,
    ).toBe('success');
  });
});
