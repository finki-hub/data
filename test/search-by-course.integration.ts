import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';

type FetchInit = NonNullable<Parameters<typeof fetch>[1]>;

// Search by course against the installed model (run after `npm run
// setup`, like deployment.integration.ts): synthetic courses, academic
// years and Moodle users, counted by the real history index and
// enrollment counts, then searched. The filters by course go through
// Directus's own to-many joins, which unit tests cannot check: two required
// courses once matched no one.

const loopbackHosts = new Set(['127.0.0.1', '[::1]', 'localhost']);

const targetOf = (
  environment: Readonly<Record<string, string | undefined>>,
) => {
  const url = environment['DIRECTUS_INTEGRATION_URL'];
  const adminToken = environment['DIRECTUS_INTEGRATION_TOKEN'];
  if (!url || !adminToken) {
    throw new Error(
      'Set DIRECTUS_INTEGRATION_URL and DIRECTUS_INTEGRATION_TOKEN to a disposable Directus',
    );
  }
  const target = new URL(url);
  if (!loopbackHosts.has(target.hostname)) {
    throw new Error('DIRECTUS_INTEGRATION_URL must be loopback-only');
  }
  return { base: target, token: adminToken };
};

const { base, token } = targetOf(process.env);

const data = async (path: string, init: FetchInit = {}): Promise<unknown> => {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(new URL(path, base), {
    ...init,
    headers,
    signal: AbortSignal.timeout(60_000),
  });
  const text = await response.text();
  assert.ok(
    response.ok,
    `${path} answered ${String(response.status)}: ${text}`,
  );
  return text === ''
    ? null
    : z.object({ data: z.unknown() }).parse(JSON.parse(text)).data;
};

const post = (path: string, body: unknown) =>
  data(path, { body: JSON.stringify(body), method: 'POST' });

const ids = z.array(z.object({ id: z.union([z.number(), z.string()]) }));

const remove = async (collection: string, keys: readonly unknown[]) => {
  if (keys.length > 0) {
    await data(`/items/${collection}`, {
      body: JSON.stringify(keys),
      method: 'DELETE',
    });
  }
};

const [courseA, courseB, courseC] = [
  'Synthetic Search A',
  'Synthetic Search B',
  'Synthetic Search C',
] as const;
const [earlier, later] = ['2097/2098', '2098/2099'] as const;
const line = (course: string, year: string) => `${course}-${year}`;

// Who took what, and when.
const users = [
  {
    Courses: [line(courseA, earlier), line(courseB, earlier)],
    Name: 'Search Both Same Year',
  },
  {
    Courses: [line(courseA, earlier), line(courseB, later)],
    Name: 'Search Both Split',
  },
  { Courses: [line(courseA, later)], Name: 'Search A Only' },
  {
    Courses: [line(courseA, earlier), line(courseC, later)],
    Name: 'Search A And C',
  },
];
const lineCount = new Set(users.flatMap(({ Courses }) => Courses)).size;

const created = {
  courses: [] as unknown[],
  users: [] as unknown[],
  years: [] as unknown[],
};

const query = (filter: object) =>
  `filter=${encodeURIComponent(JSON.stringify(filter))}`;

// The lines the counts have counted for this run's courses.
const countedLines = async (): Promise<number> => {
  const rows = z
    .array(z.object({ count: z.object({ id: z.coerce.number() }) }))
    .parse(
      await data(
        `/items/moodle_counted_lines?aggregate[count]=id&${query({ course: { _in: created.courses } })}`,
      ),
    );
  return rows[0]?.count.id ?? 0;
};

// The rows a run that never cleaned up left behind, by their names.
const removeLeftovers = async (
  collection: string,
  field: string,
  values: readonly string[],
) => {
  const found = ids.parse(
    await data(
      `/items/${collection}?fields=id&limit=-1&${query({ [field]: { _in: values } })}`,
    ),
  );
  await remove(
    collection,
    found.map(({ id }) => id),
  );
};

before(async () => {
  await removeLeftovers(
    'moodle_users',
    'Name',
    users.map(({ Name }) => Name),
  );
  await removeLeftovers('courses', 'name', [courseA, courseB, courseC]);
  await removeLeftovers('academic_years', 'label', [earlier, later]);
  created.years = ids
    .parse(
      await post('/items/academic_years', [
        { label: earlier },
        { label: later },
      ]),
    )
    .map(({ id }) => id);
  created.courses = ids
    .parse(
      await post(
        '/items/courses',
        [courseA, courseB, courseC].map((name) => ({ name })),
      ),
    )
    .map(({ id }) => id);
  created.users = ids
    .parse(
      await post(
        '/items/moodle_users',
        users.map(({ Courses, Name }) => ({
          Courses: Courses.join('\n'),
          'Courses Count': Courses.length,
          Name,
        })),
      ),
    )
    .map(({ id }) => id);
  // Process pending runs the history index and the counts every 15 s.
  const deadline = Date.now() + 240_000;
  while ((await countedLines()) < lineCount) {
    assert.ok(
      Date.now() < deadline,
      'the counts did not count the synthetic lines in time',
    );
    await sleep(5_000);
  }
});

// Every removal is tried, also when one before it fails.
after(async () => {
  const removals = await Promise.allSettled([
    remove('moodle_users', created.users),
    remove('courses', created.courses),
  ]);
  removals.push(
    ...(await Promise.allSettled([remove('academic_years', created.years)])),
  );
  const failures = removals.flatMap((outcome) =>
    outcome.status === 'rejected' ? [outcome.reason as unknown] : [],
  );
  if (failures.length > 0) {
    throw new AggregateError(failures, 'Synthetic rows were not all removed');
  }
});

const resultRows = z.array(
  z.object({ matched: z.array(z.string()), Name: z.string() }),
);

// The matching users of the criteria, by course, in name order.
const search = async (criteria: object) =>
  resultRows.parse(
    await post('/finki-hub-course-history/search', {
      exclude: [],
      match: 'course',
      page: 1,
      sort: 'Name',
      ...criteria,
    }),
  );

const collator = new Intl.Collator('en');

const names = async (criteria: object) => {
  const found = await search(criteria);
  return found.map(({ Name }) => Name).toSorted(collator.compare);
};

test('requires every course, each on its own line', async () => {
  assert.deepEqual(await names({ include: [courseA, courseB] }), [
    'Search Both Same Year',
    'Search Both Split',
  ]);
});

test('leaves out anyone who took an excluded course', async () => {
  assert.deepEqual(await names({ exclude: [courseC], include: [courseA] }), [
    'Search A Only',
    'Search Both Same Year',
    'Search Both Split',
  ]);
});

test('active in a year: any course counted for it, beside the required ones', async () => {
  assert.deepEqual(await names({ include: [courseA], years: [later] }), [
    'Search A And C',
    'Search A Only',
    'Search Both Split',
  ]);
  assert.deepEqual(
    await names({ include: [courseA], years: [earlier, later] }),
    await names({ include: [courseA] }),
  );
});

test('the required courses in that year, marking only that year', async () => {
  assert.deepEqual(
    await names({
      include: [courseA, courseB],
      inYear: true,
      years: [earlier],
    }),
    ['Search Both Same Year'],
  );
  const found = await search({
    include: [courseA],
    inYear: true,
    years: [later],
  });
  assert.deepEqual(found, [
    { matched: [line(courseA, later)], Name: 'Search A Only' },
  ]);
  assert.deepEqual(
    await names({ include: [courseC], inYear: true, years: [earlier] }),
    [],
  );
});
