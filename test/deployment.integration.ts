import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { z } from 'zod';

import { directusDefaultPrompt, systemPrompt } from '../src/ai-prompt.js';

type FetchInit = NonNullable<Parameters<typeof fetch>[1]>;

// End to end against a disposable Directus that `npm run setup` has just
// installed (CI: the development compose project): the public API reads
// what src/data-model/access.ts declares and nothing else, and /catalog
// serves the courses from the live rows. The target must be on
// loopback and is written to, so it is named explicitly and never a
// project holding data.

const uploaded = { excelSessionId: '', scheduleFileId: '' };

const loopbackHosts = new Set(['127.0.0.1', '[::1]', 'localhost']);

// The explicit, loopback-only target, refused before anything is sent.
const targetOf = (
  environment: Readonly<Record<string, string | undefined>>,
) => {
  const url = environment['DIRECTUS_INTEGRATION_URL'];
  const adminToken = environment['DIRECTUS_INTEGRATION_TOKEN'];
  if (
    url === undefined ||
    url === '' ||
    adminToken === undefined ||
    adminToken === ''
  ) {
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

const call = (path: string, init: FetchInit = {}, auth = true) => {
  const headers = new Headers(init.headers);
  if (auth) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(new URL(path, base), {
    ...init,
    headers,
    signal: AbortSignal.timeout(60_000),
  });
};

const envelope = z.object({ data: z.unknown() });

const data = async (path: string, init?: FetchInit): Promise<unknown> => {
  const response = await call(path, init);
  const text = await response.text();
  assert.ok(
    response.ok,
    `${path} answered ${String(response.status)}: ${text}`,
  );
  return text === '' ? null : envelope.parse(JSON.parse(text)).data;
};

const post = (path: string, body: unknown) =>
  data(path, { body: JSON.stringify(body), method: 'POST' });

const created = z.object({ id: z.union([z.number(), z.string()]) });

const schedule = Buffer.from('synthetic schedule\n', 'utf8');

// A real Excel schedule: its first exam is held in, among others,
// "лаб. 138" and "200ц".
// Read from the repository root, where the integration tests run.
const excelSchedule = readFileSync(
  'test/fixtures/exams/zimski-kol-1-2026-2027.xlsx',
);
const excelType =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

before(async () => {
  await post('/items/rooms', {
    capacity: 0,
    location: 'Synthetic building',
    name: 'Synthetic room',
    type: 'lab',
  });
  await post('/items/staff', {
    active: true,
    email: 'synthetic@example.com',
    name: 'Synthetic Staff',
    position: 'professor',
    title: 'Dr.',
  });
  await post('/items/anto_quotes', [
    { quote: 'Synthetic quote one' },
    { quote: 'Synthetic quote two' },
  ]);
  const folder = created.parse(
    await post('/folders', { name: 'Exam sessions' }),
  );
  const form = new FormData();
  form.append('title', 'Synthetic session');
  form.append('folder', String(folder.id));
  form.append(
    'file',
    new Blob([schedule], { type: 'application/pdf' }),
    'synthetic_session.pdf',
  );
  const file = created.parse(
    await data('/files', { body: form, method: 'POST' }),
  );
  uploaded.scheduleFileId = String(file.id);
  await post('/items/exam_sessions', [
    { file: file.id, name: '2099/2100 Јуни' },
    { file: file.id, name: '2099/2100 Септември' },
  ]);
  const [laboratory, room200] = z.array(created).parse(
    await post('/items/rooms', [
      { capacity: 0, location: 'ТМФ', name: '138', type: 'Лабораторија' },
      { capacity: 0, location: 'ТМФ', name: '200в', type: 'Лабораторија' },
    ]),
  );
  assert.ok(laboratory);
  assert.ok(room200);
  await post('/items/room_aliases', { name: '200ц', room: room200.id });
  // "Математика 1 / Калкулус" of the schedule: an alias and a course's name.
  const [aliased] = z.array(created).parse(
    await post('/items/courses', [
      { degree_cycle: 'first', name: 'Синтетичка математика' },
      { degree_cycle: 'first', name: 'Калкулус' },
    ]),
  );
  assert.ok(aliased);
  await post('/items/course_aliases', {
    course: aliased.id,
    name: 'Математика 1',
  });
  const excelForm = new FormData();
  excelForm.append('title', 'Synthetic Excel session');
  excelForm.append('folder', String(folder.id));
  excelForm.append(
    'file',
    new Blob([excelSchedule], { type: excelType }),
    'synthetic_session.xlsx',
  );
  const excelFile = created.parse(
    await data('/files', { body: excelForm, method: 'POST' }),
  );
  // Saving the session imports its exams once the write committed.
  const excelSession = created.parse(
    await post('/items/exam_sessions', {
      file: excelFile.id,
      name: '2099/2100 Зимски - Прв Колоквиум',
    }),
  );
  uploaded.excelSessionId = String(excelSession.id);
  const [member] = z.array(created).parse(
    await post('/items/students', [
      {
        index_number: '990001',
        name: 'Council Member',
        source_group: 'synthetic',
      },
      {
        index_number: '990002',
        name: 'Private Student',
        source_group: 'synthetic',
      },
    ]),
  );
  assert.ok(member);
  await post('/items/student_council', {
    index_number: '990001',
    position: 'member',
    student: member.id,
    year: 2_099,
  });
});

const anonymous = async (path: string) => {
  const response = await call(path, {}, false);
  return { body: await response.text(), status: response.status };
};

test('anonymous callers read the public collections', async () => {
  for (const collection of [
    'courses',
    'rooms',
    'staff',
    'anto_quotes',
    'exam_sessions',
    'exam_rooms',
    'exam_changes',
    'exam_change_courses',
  ]) {
    const { status } = await anonymous(`/items/${collection}?limit=1`);
    assert.equal(status, 200, collection);
  }
});

test("the Moodle users, the students' links and the operations stay private", async () => {
  for (const collection of [
    'moodle_users',
    'student_moodle_links',
    'student_moodle_overrides',
    'staff_moodle_links',
    'master_thesis_students',
    'bachelor_thesis_students',
    'doctoral_dissertation_students',
    'student_earlier_records',
    'master_thesis_student_overrides',
    'bachelor_thesis_student_overrides',
    'data_operations',
  ]) {
    const { status } = await anonymous(`/items/${collection}?limit=1`);
    assert.equal(status, 403, collection);
  }
});

const publicStudents = z.object({
  data: z.array(z.looseObject({ name: z.string() })),
});

test('students are public only as council members, by name only', async () => {
  const { body, status } = await anonymous(
    '/items/students?fields=*&filter[name][_in]=Council Member,Private Student',
  );
  assert.equal(status, 200);
  const rows = publicStudents.parse(JSON.parse(body)).data;
  assert.deepEqual(
    rows.map(({ name }) => name),
    ['Council Member'],
  );
  assert.equal(rows[0]?.['source_group'], undefined);
  assert.equal(rows[0]?.['index_number'], undefined);

  const council = await anonymous(
    '/items/student_council?fields=*&filter[year][_eq]=2099',
  );
  assert.equal(council.status, 200);
  assert.ok(!council.body.includes('990001'));
});

const catalogCourses = '/catalog/courses.json';

test('/catalog serves the courses to a browser frontend', async () => {
  const response = await call(
    catalogCourses,
    { headers: { Origin: 'https://predmeti.finki-hub.com' } },
    false,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.ok(Array.isArray(await response.json()));
  const unknown = await call('/catalog/unknown.json', {}, false);
  assert.equal(unknown.status, 404);
});

test('/catalog answers an unchanged file with 304', async () => {
  const first = await call(catalogCourses, {}, false);
  const etag = first.headers.get('etag');
  assert.ok(etag);
  const again = await call(
    catalogCourses,
    { headers: { 'If-None-Match': etag } },
    false,
  );
  assert.equal(again.status, 304);
});

test('an exam schedule is public byte for byte', async () => {
  const response = await call(
    `/assets/${uploaded.scheduleFileId}/synthetic_session.pdf`,
    {},
    false,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), schedule);
});

test('each exam session has a stable link to its schedule', async () => {
  const list = await call('/exam-sessions', {}, false);
  assert.equal(list.status, 200);
  const sessions = z
    .array(
      z.object({
        filename: z.string(),
        link: z.string(),
        name: z.string(),
        slug: z.string(),
      }),
    )
    .parse(await list.json());
  assert.deepEqual(
    sessions.find(({ name }) => name === '2099/2100 Јуни'),
    {
      filename: 'synthetic_session.pdf',
      link: '/exam-sessions/2099-2100-juni',
      name: '2099/2100 Јуни',
      slug: '2099-2100-juni',
    },
  );
  const redirect = await call(
    '/exam-sessions/2099-2100-juni',
    { redirect: 'manual' },
    false,
  );
  assert.equal(redirect.status, 302);
  assert.ok(
    redirect.headers
      .get('location')
      ?.endsWith(`/assets/${uploaded.scheduleFileId}/synthetic_session.pdf`),
  );
  const unknown = await call('/exam-sessions/no-such-session', {}, false);
  assert.equal(unknown.status, 404);
});

const examRooms = z.array(
  z.object({ name: z.string(), room: z.object({ name: z.string() }) }),
);

test('an imported exam links the rooms its names stand for', async () => {
  const path =
    '/items/exam_rooms?fields=name,room.name&sort=name&filter[exam][subject][_eq]=Структурно програмирање';
  let rows = examRooms.parse(await data(path));
  for (let tries = 0; rows.length === 0 && tries < 60; tries += 1) {
    await sleep(500);
    rows = examRooms.parse(await data(path));
  }
  // "лаб. 138" is laboratory 138 and "200ц" its alias; the schedule's
  // other rooms are not in this database.
  assert.deepEqual(rows, [
    { name: '200ц', room: { name: '200в' } },
    { name: 'лаб. 138', room: { name: '138' } },
  ]);
});

const examCourses = z.array(
  z.object({ course: z.object({ name: z.string() }) }),
);

test('a joint exam links the course of each part, by its name or an alias', async () => {
  const path =
    '/items/exam_courses?fields=course.name&sort=course.name&filter[exam][subject][_eq]=Математика 1 / Калкулус';
  let rows = examCourses.parse(await data(path));
  for (let tries = 0; rows.length === 0 && tries < 60; tries += 1) {
    await sleep(500);
    rows = examCourses.parse(await data(path));
  }
  assert.deepEqual(
    rows.map(({ course }) => course.name),
    ['Калкулус', 'Синтетичка математика'],
  );
});

const attentionNames = z.object({
  data: z.object({
    attention: z.object({
      unmatched: z.object({
        items: z.array(z.object({ kind: z.string(), name: z.string() })),
      }),
    }),
  }),
});

test('Needs attention never lists an exam room name that links a room', async () => {
  const response = await call('/finki-hub-data-status');
  assert.equal(response.status, 200);
  const { items } = attentionNames.parse(await response.json()).data.attention
    .unmatched;
  const roomNames = new Set(
    items.filter(({ kind }) => kind === 'exam_room').map(({ name }) => name),
  );
  assert.ok(!roomNames.has('лаб. 138'));
  assert.ok(!roomNames.has('200ц'));
});

const examChanges = z.array(
  z.object({
    courses: z.array(z.object({ course: z.object({ name: z.string() }) })),
    date: z.string().nullable(),
    date_before: z.string().nullable(),
    kind: z.string(),
    title: z.string(),
  }),
);

// The changed schedule names "Математика 1" where the first one has
// "Математика 1 / Калкулус".
test('a replaced schedule records what it changed, with the courses', async () => {
  const path =
    '/items/exam_changes?fields=kind,title,date,date_before,courses.course.name&sort=kind';
  assert.deepEqual(await data(path), []);
  const form = new FormData();
  form.append(
    'file',
    new Blob(
      [readFileSync('test/fixtures/exams/zimski-kol-1-2026-2027-changed.xlsx')],
      { type: excelType },
    ),
    'synthetic_session.xlsx',
  );
  const file = created.parse(
    await data('/files', { body: form, method: 'POST' }),
  );
  await data(`/items/exam_sessions/${uploaded.excelSessionId}`, {
    body: JSON.stringify({ file: file.id }),
    method: 'PATCH',
  });
  let rows = examChanges.parse(await data(path));
  for (let tries = 0; rows.length === 0 && tries < 60; tries += 1) {
    await sleep(500);
    rows = examChanges.parse(await data(path));
  }
  assert.deepEqual(
    rows.map(({ courses, kind }) => [
      kind,
      new Set(courses.map(({ course }) => course.name)),
    ]),
    [
      ['added', new Set(['Синтетичка математика'])],
      ['removed', new Set(['Калкулус', 'Синтетичка математика'])],
    ],
  );
  const [added, removed] = rows;
  assert.ok(added);
  assert.ok(removed);
  assert.equal(added.date_before, null);
  assert.equal(removed.date, null);
  assert.equal(added.date, removed.date_before);
});

const settingsPrompt = z.object({
  data: z.object({ ai_system_prompt: z.string().nullable() }),
});

test('setup stores the AI assistant system prompt', async () => {
  const response = await call('/settings?fields=ai_system_prompt');
  const stored = settingsPrompt.parse(await response.json()).data;
  assert.equal(stored.ai_system_prompt, systemPrompt);
});

// The repository keeps a copy of Directus's own system prompt, which the
// custom one replaces; a Directus release that changes it fails here, so
// the copy is refreshed. Needs the compose project (CI).
const composeService = process.env['DIRECTUS_INTEGRATION_COMPOSE_SERVICE'];
const defaultPromptPath =
  '/directus/node_modules/@directus/api/dist/ai/chat/constants/system-prompt.js';
const promptLiteral = /const SYSTEM_PROMPT = `(?<prompt>[\s\S]*?)`;/u;

test(
  "the stored copy of Directus's default prompt matches the running Directus",
  { skip: composeService === undefined },
  async () => {
    const { stdout } = await promisify(execFile)(
      'docker',
      ['compose', 'exec', '-T', composeService ?? '', 'cat', defaultPromptPath],
      { timeout: 60_000 },
    );
    const running = promptLiteral
      .exec(stdout)
      ?.groups?.['prompt']?.replaceAll('\\`', '`')
      .trim();
    assert.equal(running, directusDefaultPrompt);
  },
);
