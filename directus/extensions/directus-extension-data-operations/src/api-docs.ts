// The public API reference at /docs: the OpenAPI document Directus generates
// for anonymous callers, cut down to what they can use (reading the public
// collections), described and grouped by subject like the Studio sidebar,
// with the /catalog files added. This module imports nothing, so the docs
// endpoint and the tests read it.

export type DocsGroup = {
  readonly collections: Readonly<Record<string, string>>;
  readonly description: string;
  // A query of the group's main collection, checked against live data.
  readonly example: string;
  readonly name: string;
};

// Every public collection, once, by the Studio folder it sits in (the
// helper collections of Internals go with the subject they serve).
export const docsGroups: readonly DocsGroup[] = [
  {
    collections: {
      course_equivalencies:
        'Groups of equivalent subjects across accreditations.',
      course_equivalency_members:
        'The subjects of each equivalency group, one per accreditation.',
      courses:
        "Courses of the 2018 and 2023 accreditations and the master's programs: names in Macedonian and English, abbreviation, degree cycle, status and syllabus.",
    },
    description: 'The courses and how they relate across accreditations.',
    example:
      '/items/courses?fields=name,abbreviation,name_en&filter[abbreviation][_eq]=АПС',
    name: 'Courses',
  },
  {
    collections: {
      course_accreditation_staff:
        'The teachers each accreditation lists for a course.',
      course_past_teaching:
        'The professors of a course in the years no timetable covers, inferred from its Moodle pages (about 97% right).',
      course_teaching:
        'Who teaches each course in each main timetable, by role and periods, matched from the timetables.',
      teaching_allocation_courses:
        'The courses an allocated subject stands for: one, or each part of a joint subject.',
      teaching_allocation_staff:
        'The teachers of each allocated subject: name, staff member (empty while no one is named), groups of lectures, exercises and labs, whether for an English group, and whether the site marks it as mentoring.',
      teaching_allocations:
        "The faculty's teaching allocation since winter 2022/2023, as its site (raspredelba.finki.ukim.mk) publishes it: a subject per semester, with how many students take it for the first time.",
      teaching_assignments: 'Teaching staff of a course kept by hand.',
    },
    description: 'Who teaches a course, from each source.',
    example:
      '/items/course_teaching?fields=role,staff.name,timetable.title&filter[course][name][_eq]=Бази на податоци',
    name: 'Teaching',
  },
  {
    collections: {
      course_curricula:
        "A course's place in each accreditation: its subject, credits and whether it is offered.",
      curriculum_entries:
        'The subjects of each accreditation: code, semester, prerequisites and subject page.',
      curriculum_entry_program_states:
        'Whether a subject is mandatory or elective in each study program.',
      curriculum_generations: 'The accreditations (2013, 2018, 2023).',
      study_programs: 'The study programs of each accreditation.',
    },
    description: 'The undergraduate accreditations and their subjects.',
    example:
      '/items/curriculum_entries?fields=code,name,semester,prerequisites&filter[generation][code][_eq]=2023&limit=10',
    name: 'Accreditations',
  },
  {
    collections: {
      degree_program_courses:
        'The courses of each program: mandatory or elective, semester, group and code.',
      degree_program_slots: "The elective slots of each master's program.",
      degree_programs:
        'Study programs of all three cycles: names, duration, accreditation, language, degree title, credits, description and learning outcomes.',
    },
    description: 'Study programs and their curricula.',
    example:
      '/items/degree_programs?fields=code,name,cycle,duration_years&filter[cycle][_eq]=second',
    name: 'Degree Programs',
  },
  {
    collections: {
      deans_office:
        'The dean, vice deans and secretary (Деканат) of each term.',
      faculty_body_members:
        'The current members of the management board (Деканатска управа) and of the teaching and research council (Наставно-научен совет), in page order.',
      faculty_centers: 'The faculty centers and their heads.',
      institute_members: 'The staff members of each institute.',
      institutes: 'The institutes of the faculty and their heads.',
      partners:
        "The faculty's partner companies and institutions, as its partners portal (partneri.finki.ukim.mk) lists them: name, tier (supported_by, gold, silver, basic, startup, public_institution, ngo, industrial), website and page order.",
      research_project_members:
        'Who works on each research project: name, role (coordinator or member) and staff member (empty for someone who is not in staff).',
      research_projects:
        "The faculty's research projects, as its projects site (proekti.finki.ukim.mk) lists them: name, status, programme, funder, call, keywords, goals, expected results, publications and page.",
      staff:
        'Staff members, visiting professors and external collaborators: title, position, office, email, profile links, photo, biography, and whether they are active and FINKI staff.',
      staff_consultations:
        'The weekly consultation hours of staff, from their profile pages on finki.ukim.mk: day (1 Monday to 7 Sunday), start, end, room and whether they can be attended online. One-off changes are only on the consultations page of the staff member.',
      staff_openalex_profiles:
        'The reviewed OpenAlex author profiles of each staff member.',
      student_council:
        'The members of the faculty student council (ФСС) of each year, by position.',
      students:
        'The students who have sat on the student council, by name only. Other students are not public.',
    },
    description:
      'Staff, faculty management, institutes, centers, partners, research projects and the student council.',
    example:
      '/items/staff?fields=name,title,position,email,cabinet,photo&search=Димитрова',
    name: 'People',
  },
  {
    collections: {
      academic_calendar:
        "The faculty's academic calendar of each cycle (first, second), from its published Outlook calendars: teaching periods, colloquium weeks, exam sessions, enrolment and exam registration periods, and non-working days, each with its first and last day (YYYY-MM-DD, both included).",
      exam_change_courses:
        'The courses a changed exam is for, matched as the exams are.',
      exam_changes:
        'What each new version of an exam schedule changed: exams added, removed, or given another date, time or rooms, with the slot before and after.',
      exam_courses:
        'The courses an exam is for: one, or each part of a joint exam.',
      exam_rooms:
        'The rooms an exam is held in, each with the name the schedule gives it.',
      exam_sessions:
        'Exam sessions and colloquiums of each academic year, with their schedule files.',
      exams:
        'The exams of the sessions with an Excel schedule: date, start, end, rooms, whether held by arrangement, and the course it matches.',
      room_aliases: 'Other spellings of room names used by the timetables.',
      rooms: 'Rooms: type, location, floor and capacity.',
      timetable_lessons:
        'Every subject and teacher of a timetable, with the course and staff member it matches.',
      timetable_slot_courses: 'The courses a timetable class stands for.',
      timetable_slot_staff: 'The staff members of a timetable class.',
      timetable_slots:
        'The classes of the main timetables: day, time, teachers, groups and room.',
      timetables: 'The imported timetables of each semester.',
    },
    description:
      'Timetables, rooms, exam sessions and their exams, and the academic calendar.',
    example:
      '/items/rooms?fields=name,type,location,capacity&filter[capacity][_gte]=100',
    name: 'Timetables & Rooms',
  },
  {
    collections: {
      academic_years: 'Academic years.',
      course_enrollments:
        'Students enrolled in each course per academic year, counted from Moodle.',
    },
    description: 'Enrollment counts per course and year.',
    example:
      '/items/course_enrollments?fields=count,course.name,academic_year.label&filter[academic_year][label][_eq]=2025/2026&sort=-count&limit=10',
    name: 'Enrollments',
  },
  {
    collections: {
      bachelor_theses: "Bachelor's theses: student, title, status and dates.",
      bachelor_thesis_staff:
        "Mentors and committee members of each bachelor's thesis.",
      bachelor_thesis_stages:
        "Each change of stage of a bachelor's thesis, with the day it was seen.",
      doctoral_dissertations:
        'Doctoral dissertations defended at the faculty: candidate, title, program, mentor, date and, from the UKIM repository, abstract and full text.',
      master_theses: "Master's theses: student, title, status and dates.",
      master_thesis_staff:
        "Mentors and committee members of each master's thesis.",
    },
    description: "Bachelor's and master's theses, and doctoral dissertations.",
    example:
      '/items/bachelor_theses?fields=title,student_name,year,mentor.name&filter[year][_eq]=2026&limit=10',
    name: 'Theses',
  },
  {
    collections: {
      anto_quotes: 'Anto quotes.',
      discord_channel_courses: 'The courses each Discord channel is for.',
      discord_channels: 'Course channels of the FINKI Hub Discord server.',
    },
    description: 'Data the FINKI Hub Discord bot uses.',
    example:
      '/items/discord_channels?fields=channel,semester,courses.course.name',
    name: 'Discord Bot',
  },
];

export const catalogTag = 'Catalog';

// The /catalog files and what each holds.
export const catalogFileDescriptions: Readonly<Record<string, string>> = {
  'courses.json':
    'Every course with its accreditations, staff and enrollment counts, built from several collections.',
};

export type ApiDocsCollection = {
  readonly fields: Readonly<Record<string, ApiDocsField>>;
  readonly plural: string;
  readonly singular: string;
};

// The model as the reference shows it (api-docs-model.json, generated by
// `npm run generate:api-docs` from src/data-model): the Studio names of
// each public collection and of its public fields.
export type ApiDocsField = {
  readonly label: string;
  readonly note?: string;
  readonly related?: {
    readonly collection: string;
    readonly label?: string;
    readonly many: boolean;
  };
};

export type ApiDocsModel = {
  readonly collections: Readonly<Record<string, ApiDocsCollection>>;
};

// One JSON schema, as OpenAPI 3.0 writes it.
export type JsonSchema = Record<string, unknown>;

const description = `Read-only public data of FINKI Hub: courses, accreditations, staff, timetables, rooms, enrollments, theses and more. No authentication is needed and CORS is open.

**REST.** \`GET /items/<collection>\` lists a collection and \`GET /items/<collection>/<id>\` reads one item. The standard Directus query parameters apply: \`fields\` (including related fields, such as \`fields=name,staff.name\`), \`filter\`, \`search\`, \`sort\`, \`limit\` (100 by default, \`-1\` for all), \`offset\`, \`page\` and \`deep\`, for example \`/items/courses?fields=name,abbreviation&filter[status][_eq]=active&limit=10\`. A relation is returned as the related item's id unless its fields are asked for. Each group below has an example.

**GraphQL.** \`POST /graphql\` reads the same public collections and fields as REST, several at once and with their relations, for example \`{ courses(limit: 5) { name abbreviation } }\`. Its schema is at [/server/specs/graphql](/server/specs/graphql); see the GraphQL group.

**Catalog.** \`/catalog/courses.json\` is every course as one ready-made file.

**Exam schedules.** Each exam session's schedule file has a stable link, \`/exam-sessions/<slug>\`, that redirects to the current file; \`/exam-sessions\` lists them. The files themselves are public at \`/assets/<file id>\`, and \`/files\` lists them. See the Exam schedules group.

**Health.** \`GET /server/ping\` answers \`pong\` while the server is up.

This reference describes the anonymous API. The full generated specification is at [/server/specs/oas](/server/specs/oas).`;

type Operation = Record<string, unknown>;
type PathItem = Record<string, Operation>;
type Spec = Record<string, unknown> & { paths?: Record<string, PathItem> };

const itemsPath = /^\/items\/(?<collection>[^/]+)(?<one>\/\{id\})?$/u;

const groupOf = (collection: string) =>
  docsGroups.find((group) => Object.hasOwn(group.collections, collection));

// The Directus schema name of a collection: ItemsCourseTeaching.
const schemaName = (collection: string) =>
  `Items${collection
    .split('_')
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join('')}`;

const endsSentence = /[.!?]$/u;

// "Mentor (Staff Member). The note." A relation names what it points to;
// a note is the Studio note.
export const fieldDescription = (field: ApiDocsField) => {
  const target = field.related?.label ?? field.related?.collection;
  let text = field.label;
  // A relation named as its target says nothing more by naming it.
  if (target !== undefined && target !== field.label) {
    text +=
      field.related?.many === true ? ` (list of ${target})` : ` (${target})`;
  }
  if (field.note !== undefined) {
    text += `. ${field.note}`;
  }
  return endsSentence.test(text) ? text : `${text}.`;
};

// OpenAPI 3.0 allows `nullable` only beside a `type`: Directus writes it on
// relations (an id or the related item, a `oneOf`) too, where it is dropped.
const fixNullable = (property: JsonSchema): JsonSchema =>
  property['type'] === undefined && 'nullable' in property
    ? Object.fromEntries(
        Object.entries(property).filter(([key]) => key !== 'nullable'),
      )
    : property;

const describeSchemas = (
  schemas: Record<string, JsonSchema>,
  model: ApiDocsModel,
) => {
  const byName = new Map(
    Object.entries(model.collections).map(([collection, entry]) => [
      schemaName(collection),
      entry,
    ]),
  );
  return Object.fromEntries(
    Object.entries(schemas).map(([name, schema]) => {
      const entry = byName.get(name);
      const properties = (schema['properties'] ?? {}) as Record<
        string,
        JsonSchema
      >;
      return [
        name,
        {
          ...schema,
          ...(entry !== undefined && { description: entry.plural }),
          properties: Object.fromEntries(
            Object.entries(properties).map(([field, property]) => {
              const known = entry?.fields[field];
              return [
                field,
                fixNullable(
                  known === undefined
                    ? property
                    : { ...property, description: fieldDescription(known) },
                ),
              ];
            }),
          ),
        },
      ];
    }),
  );
};

// The most keys an object may have before it reads as a map.
const mapKeys = 25;

const typeOf = (value: unknown) => {
  if (Array.isArray(value)) {
    return 'array';
  }
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) ? 'integer' : 'number';
  }
  return typeof value;
};

const mergeSchemas = (left: JsonSchema, right: JsonSchema): JsonSchema => {
  if (left['type'] !== right['type']) {
    return {};
  }
  if (left['type'] === 'array') {
    return {
      items: mergeSchemas(
        (left['items'] ?? {}) as JsonSchema,
        (right['items'] ?? {}) as JsonSchema,
      ),
      type: 'array',
    };
  }
  if (left['type'] !== 'object' || left['properties'] === undefined) {
    return left;
  }
  const leftProperties = left['properties'] as Record<string, JsonSchema>;
  const rightProperties = (right['properties'] ?? {}) as Record<
    string,
    JsonSchema
  >;
  const properties: Record<string, JsonSchema> = { ...leftProperties };
  for (const [key, schema] of Object.entries(rightProperties)) {
    const known = properties[key];
    properties[key] =
      known === undefined ? schema : mergeSchemas(known, schema);
  }
  const rightRequired = new Set((right['required'] ?? []) as string[]);
  return {
    properties,
    required: ((left['required'] ?? []) as string[]).filter((key) =>
      rightRequired.has(key),
    ),
    type: 'object',
  };
};

// The shape of a /catalog file, read from the file itself: the keys every
// row has are required, a value that is sometimes missing or null is not.
// Only the file itself may be a map; a row is a record
// however many keys it has.
export const inferSchema = (value: unknown, top = true): JsonSchema => {
  const type = typeOf(value);
  if (type === 'array') {
    const items = (value as unknown[]).map((item) => inferSchema(item, false));
    const [first = {}, ...others] = items;
    let merged = first;
    for (const item of others) {
      merged = mergeSchemas(merged, item);
    }
    return { items: merged, type: 'array' };
  }
  if (type === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, item]) => item !== null,
    );
    const valueTypes = new Set(entries.map(([, item]) => typeOf(item)));
    if (top && entries.length > mapKeys && valueTypes.size === 1) {
      return {
        additionalProperties: inferSchema(entries[0]?.[1], false),
        type: 'object',
      };
    }
    return {
      properties: Object.fromEntries(
        entries.map(([key, item]) => [key, inferSchema(item, false)]),
      ),
      required: entries.map(([key]) => key),
      type: 'object',
    };
  }
  return type === 'null' ? {} : { type };
};

const catalogPaths = (
  filenames: readonly string[],
  schemas: Readonly<Record<string, JsonSchema>>,
): Record<string, PathItem> =>
  Object.fromEntries<PathItem>(
    filenames.map((filename): [string, PathItem] => [
      `/catalog/${filename}`,
      {
        get: {
          description: catalogFileDescriptions[filename] ?? '',
          operationId: `catalog_${filename.replace('.json', '')}`,
          responses: {
            '200': {
              content: {
                'application/json': { schema: schemas[filename] ?? {} },
              },
              description: 'The file, built from the live data.',
            },
          },
          summary: filename,
          tags: [catalogTag],
        },
      },
    ]),
  );

export const scheduleTag = 'Exam schedules';

const scheduleTagDescription =
  'The schedule file (PDF or Excel) of every exam session and colloquium week. Each session has a stable link, `/exam-sessions/<slug>`, that redirects to its current file, so it keeps working when the file is replaced. The slug is the session name in Latin letters, lowercase, with every run of other characters turned into one dash: "2025/2026 Летен - Прв Колоквиум" is `2025-2026-leten-prv-kolokvium`. Renaming a session changes its slug. The exams inside the Excel schedules are in the `exams` collection.\n\nExample: [`/exam-sessions/2025-2026-juni`](/exam-sessions/2025-2026-juni)';

const sessionSlugParameter = {
  description:
    'The session name in Latin letters, as `/exam-sessions` lists it. Letter case does not matter.',
  example: '2025-2026-juni',
  in: 'path',
  name: 'slug',
  required: true,
  schema: { type: 'string' },
};

const fileIdParameter = {
  description: 'The file id (UUID), as `exam_sessions.file` gives it.',
  example: 'fbfb0e4e-92e0-4820-8bbe-75c08f73556c',
  in: 'path',
  name: 'id',
  required: true,
  schema: { format: 'uuid', type: 'string' },
};

const fileSchema = {
  properties: {
    filename_download: {
      description: 'The file name.',
      example: 'jun_2025_2026.xlsx',
      type: 'string',
    },
    filesize: {
      description: 'The size in bytes, as a string.',
      example: '111511',
      type: 'string',
    },
    id: { description: 'The file id.', format: 'uuid', type: 'string' },
    type: {
      description: 'The MIME type.',
      example: 'application/pdf',
      type: 'string',
    },
  },
  type: 'object',
};

const binary = { schema: { format: 'binary', type: 'string' } };

// The exam schedules beyond /items: the list of sessions with their stable
// links, the links themselves, the public files they redirect to and those
// files' details.
export const schedulePaths: Readonly<Record<string, PathItem>> = {
  '/assets/{id}': {
    get: {
      description:
        "Serves a schedule file. Only the files of the exam sessions are public; any other file answers 403. A session's file id is `file` in `exam_sessions`. A file name may follow the id, `/assets/<id>/<file name>`, for a readable URL: any name works, Directus ignores it. Prefer the session's stable link, which keeps working when the file is replaced.",
      operationId: 'schedule_file',
      parameters: [
        fileIdParameter,
        {
          allowEmptyValue: true,
          description:
            'Present (`?download`) to have browsers save the file rather than open it.',
          in: 'query',
          name: 'download',
          required: false,
          schema: { type: 'boolean' },
        },
      ],
      responses: {
        '200': {
          content: {
            'application/pdf': binary,
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
              binary,
          },
          description: 'The schedule file.',
        },
        '403': { description: 'Not a public schedule file.' },
      },
      summary: 'Download a schedule file',
      tags: [scheduleTag],
    },
  },
  '/exam-sessions': {
    get: {
      description:
        'Every exam session and colloquium week that has a schedule file, with its stable link and the name of its file. The extension of `filename` tells a PDF from an Excel schedule.',
      operationId: 'exam_sessions',
      responses: {
        '200': {
          content: {
            'application/json': {
              schema: {
                items: {
                  properties: {
                    filename: {
                      description: 'The schedule file name.',
                      example: 'jun_2025_2026.xlsx',
                      type: 'string',
                    },
                    link: {
                      description:
                        'The stable link, relative to this server: `/exam-sessions/<slug>`.',
                      example: '/exam-sessions/2025-2026-juni',
                      type: 'string',
                    },
                    name: {
                      description:
                        'The session name, as `exam_sessions` has it.',
                      example: '2025/2026 Јуни',
                      type: 'string',
                    },
                    slug: {
                      description: 'The session name in Latin letters.',
                      example: '2025-2026-juni',
                      type: 'string',
                    },
                  },
                  required: ['filename', 'link', 'name', 'slug'],
                  type: 'object',
                },
                type: 'array',
              },
            },
          },
          description: 'The sessions, in the order they were added.',
        },
      },
      summary: 'List exam sessions with their links',
      tags: [scheduleTag],
    },
  },
  '/exam-sessions/{slug}': {
    get: {
      description:
        "Redirects to the session's current schedule file under `/assets`. Share this link rather than the file's: it follows the session when its file is replaced.",
      operationId: 'exam_session_file',
      parameters: [sessionSlugParameter],
      responses: {
        '302': {
          description: "A redirect to the session's schedule file.",
          headers: {
            Location: {
              description: 'The file, `/assets/<file id>/<file name>`.',
              schema: { type: 'string' },
            },
          },
        },
        '404': { description: 'No session has this slug.' },
      },
      summary: "Open a session's schedule",
      tags: [scheduleTag],
    },
  },
  '/files': {
    get: {
      description:
        'The details of every public file, which are the exam schedule files: id, name, type and size. The REST query parameters apply, such as `filter`, `sort` and `limit` (100 by default, `-1` for all).',
      operationId: 'schedule_files',
      responses: {
        '200': {
          content: {
            'application/json': {
              schema: {
                properties: { data: { items: fileSchema, type: 'array' } },
                type: 'object',
              },
            },
          },
          description: 'The files.',
        },
      },
      summary: 'List schedule files',
      tags: [scheduleTag],
    },
  },
  '/files/{id}': {
    get: {
      description: 'The details of one schedule file.',
      operationId: 'schedule_file_details',
      parameters: [fileIdParameter],
      responses: {
        '200': {
          content: {
            'application/json': {
              schema: { properties: { data: fileSchema }, type: 'object' },
            },
          },
          description: 'The file.',
        },
        '403': { description: 'Not a public schedule file.' },
      },
      summary: 'Get one schedule file',
      tags: [scheduleTag],
    },
  },
};

export const graphqlTag = 'GraphQL';

const graphqlTagDescription =
  'One query can read several public collections with their relations. A collection is a query field of the same name, with the arguments `filter`, `sort`, `limit`, `offset`, `page` and `search`; `<collection>_by_id(id: …)` reads one item and `<collection>_aggregated` counts. Only the public collections and fields are in the schema; asking for any other answers a validation error. The full schema, in SDL, is at [/server/specs/graphql](/server/specs/graphql).';

// GraphQL beside REST: the same public reads in one request.
export const graphqlPaths: Readonly<Record<string, PathItem>> = {
  '/graphql': {
    post: {
      description:
        'Runs a GraphQL query over the public collections. A short query can also be sent as `GET /graphql?query=…`.',
      operationId: 'graphql',
      requestBody: {
        content: {
          'application/json': {
            example: {
              query:
                '{ exam_sessions(limit: 2) { name file { id filename_download } } courses(limit: 1) { name } }',
            },
            schema: {
              properties: {
                operationName: { type: 'string' },
                query: { type: 'string' },
                variables: { type: 'object' },
              },
              required: ['query'],
              type: 'object',
            },
          },
        },
        required: true,
      },
      responses: {
        '200': {
          content: {
            'application/json': {
              schema: {
                properties: {
                  data: { type: 'object' },
                  errors: { items: { type: 'object' }, type: 'array' },
                },
                type: 'object',
              },
            },
          },
          description:
            'The result under `data`, or what went wrong under `errors`.',
        },
      },
      summary: 'Run a GraphQL query',
      tags: [graphqlTag],
    },
  },
};

const tagDescription = (group: DocsGroup) =>
  `${group.description}\n\nExample: [\`${group.example}\`](${group.example})`;

// The anonymous OpenAPI document as the docs show it: only reading the
// public collections, named and described as in Studio and grouped by
// subject, the /catalog files with their shapes, the exam schedules,
// GraphQL, and the schema fixes
// OpenAPI 3.0 validators ask for (a type beside nullable; every operation
// open to anonymous callers).
export const curateSpec = (
  raw: Spec,
  options: {
    readonly catalogFilenames: readonly string[];
    readonly catalogSchemas: Readonly<Record<string, JsonSchema>>;
    readonly model: ApiDocsModel;
    readonly publicUrl: string;
  },
): Spec => {
  const paths: Record<string, PathItem> = {};

  const rawPaths = Object.entries(raw.paths ?? {});

  for (const [path, item] of rawPaths) {
    const match = itemsPath.exec(path);
    const collection = match?.groups?.['collection'];
    const group = collection === undefined ? undefined : groupOf(collection);

    if (
      collection === undefined ||
      group === undefined ||
      item['get'] === undefined
    ) {
      continue;
    }

    const names = options.model.collections[collection];
    const one = match?.groups?.['one'] !== undefined;
    paths[path] = {
      get: {
        ...item['get'],
        description: group.collections[collection],
        summary: one
          ? `Get one ${names?.singular ?? collection}`
          : `List ${names?.plural ?? collection}`,
        tags: [group.name],
      },
    };
  }

  const components = (raw['components'] ?? {}) as Record<string, unknown>;

  return {
    ...raw,
    components: {
      ...components,
      schemas: describeSchemas(
        (components['schemas'] ?? {}) as Record<string, JsonSchema>,
        options.model,
      ),
    },
    info: {
      description,
      title: 'FINKI Hub Data API',
      version: '1',
    },
    paths: {
      ...paths,
      ...catalogPaths(options.catalogFilenames, options.catalogSchemas),
      ...schedulePaths,
      ...graphqlPaths,
    },
    security: [{}],
    servers: [{ url: options.publicUrl }],
    tags: [
      ...docsGroups.map((group) => ({
        description: tagDescription(group),
        name: group.name,
      })),
      { description: 'Ready-made JSON exports.', name: catalogTag },
      { description: scheduleTagDescription, name: scheduleTag },
      { description: graphqlTagDescription, name: graphqlTag },
    ],
  };
};

export const scalarVersion = '1.76.4';
export const scalarScript = `https://cdn.jsdelivr.net/npm/@scalar/api-reference@${scalarVersion}/dist/browser/standalone.js`;

// The page loads the reference script from jsdelivr only; Directus's own
// policy allows its own scripts alone, so the page sends its own.
export const docsContentSecurityPolicy = [
  "default-src 'self'",
  // Cloudflare adds its analytics beacon to the pages it serves.
  `script-src 'self' https://cdn.jsdelivr.net https://static.cloudflareinsights.com`,
  "style-src 'self' 'unsafe-inline' https:",
  "font-src 'self' https: data:",
  "img-src 'self' data: https:",
  "connect-src 'self' https://cloudflareinsights.com",
  "worker-src 'self' blob:",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

export const docsPage = (specPath: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>FINKI Hub Data API</title>
  </head>
  <body>
    <script id="api-reference" data-url="${specPath}"></script>
    <script src="${scalarScript}"></script>
  </body>
</html>
`;
