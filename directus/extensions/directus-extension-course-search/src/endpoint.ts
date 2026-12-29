import type {
  Accountability,
  ApiExtensionContext,
  Filter,
  Query,
} from '@directus/types';

import { defineEndpoint } from '@directus/extensions-sdk';
import { z } from 'zod';

import { countOf, readAll, readPage } from './count-order.js';
import {
  criteriaProblem,
  criteriaSchema,
  exportCriteriaSchema,
  invalidCriteria,
  type MatchMode,
  matchModes,
} from './criteria.js';
import { toCsv } from './csv.js';
import { filterPathProblem, relationalDepthLimit } from './filter-paths.js';
import {
  countedCourseCondition,
  countedForAny,
  courseCondition,
  entryCondition,
  splitHistory,
} from './history.js';
import { mailName, nameMatcher, nameWords } from './name-match.js';
import {
  activeInYearsCondition,
  courseYears,
  linesInYears,
  studentsOnlyCondition,
  yearNames,
} from './narrowing.js';
import { newestFirst } from './option-order.js';
import {
  groupCondition,
  groupNames,
  indexMatchIds,
  isForbidden,
  isIndexQuery,
  type StudentOf,
  studentOfSchema,
  studentsOf,
  type ThesisReaders,
  withStudents,
} from './students.js';

declare global {
  namespace Express {
    interface Request {
      accountability?: Accountability;
    }
  }
}

const historyRows = z.array(z.object({ Courses: z.string().nullish() }));
const courseRows = z.array(z.object({ name: z.string().nullish() }));
const nameRows = z.array(
  z.object({
    id: z.union([z.string(), z.number()]),
    Mail: z.string().nullish(),
    Name: z.string().nullish(),
  }),
);
const matchedRows = z.array(
  z
    .object({
      Courses: z.string().nullish(),
      history_memberships: z
        .array(z.object({ entry: z.object({ label: z.string() }).nullish() }))
        .optional(),
    })
    .loose(),
);
const resultFields = [
  'id',
  'Name',
  'Mail',
  'Profile_new',
  'Profile_old',
  'Courses',
  'Courses Count',
] as const;

type CourseSearchQuery = {
  readonly filter: Filter;
  readonly search?: string;
};

type SearchCriteria = {
  readonly exclude: readonly string[];
  readonly filter?: Filter | null | undefined;
  readonly group?: null | string | undefined;
  readonly include: readonly string[];
  readonly inYear?: boolean;
  readonly match?: MatchMode;
  readonly search?: null | string | undefined;
  readonly students?: boolean;
  readonly years?: readonly string[];
};

// Directus's own error body: one error, its code in `extensions`.
const errorBody = (code: string, message: string) => ({
  errors: [{ extensions: { code }, message }],
});

// The users a name query picks, or undefined when it names no word. A
// query word may start a word of the name or of the mail address before
// its @. The
// names are matched here, not by a filter, because a Latin query reads a
// Cyrillic name in more spellings than a filter can list.
export const nameMatchIds = async (
  read: Reader,
  name: null | string | undefined,
): Promise<Array<number | string> | undefined> => {
  if (nameWords(name).length === 0) return undefined;
  const matches = nameMatcher(name ?? '');
  const ids: Array<number | string> = [];
  // Read on until a page comes back empty: QUERY_LIMIT_MAX may cut a page
  // of limit -1 short.
  for (let offset = 0; ;) {
    const rows = nameRows.parse(
      await read({
        fields: ['id', 'Name', 'Mail'],
        limit: -1,
        offset,
        sort: ['id'],
      }),
    );
    if (rows.length === 0) return ids;
    for (const row of rows)
      if (matches(`${row.Name ?? ''} ${mailName(row.Mail)}`)) ids.push(row.id);
    offset += rows.length;
  }
};

// The history lines of each required course in the criteria's years
// (courseYears).
type YearLines = ReadonlyMap<string, ReadonlyArray<number | string>>;

// The search query, narrowed to `ids` when a name query picked them. With
// `yearLines`, a required course matches only through its lines of those
// years.
export const buildSearchQuery = (
  criteria: SearchCriteria,
  {
    ids,
    yearLines,
  }: {
    readonly ids?: ReadonlyArray<number | string> | undefined;
    readonly yearLines?: undefined | YearLines;
  } = {},
): CourseSearchQuery => {
  const required = (course: string): Filter => {
    if (yearLines) return entryCondition(yearLines.get(course) ?? []);
    return criteria.match === 'course'
      ? countedCourseCondition(course)
      : courseCondition(course);
  };
  const excluded = (course: string): Filter =>
    criteria.match === 'course'
      ? countedCourseCondition(course, true)
      : courseCondition(course, true);
  return {
    filter: {
      _and: [
        ...(criteria.filter ? [criteria.filter] : []),
        ...(ids ? [{ id: { _in: [...ids] } }] : []),
        ...(criteria.students ? [studentsOnlyCondition] : []),
        ...(criteria.group ? [groupCondition(criteria.group)] : []),
        ...(criteria.years && criteria.years.length > 0
          ? [activeInYearsCondition(criteria.years)]
          : []),
        ...criteria.include.map(required),
        ...criteria.exclude.map(excluded),
      ],
    },
    ...(criteria.search && { search: criteria.search }),
  };
};

type MatchCriteria = Pick<SearchCriteria, 'include' | 'match'>;

// The fields and deep query of a result page. By course, they also bring
// each user's memberships whose line counts for a picked course (in the
// years, with `yearLines`), so the page can mark the lines that matched.
export const matchedLinesQuery = (
  criteria: MatchCriteria,
  yearLines?: YearLines,
): { readonly deep?: Query['deep']; readonly fields: string[] } =>
  criteria.match === 'course' && criteria.include.length > 0
    ? {
        deep: {
          history_memberships: {
            _filter: yearLines
              ? { entry: { _in: yearLines.values().toArray().flat() } }
              : countedForAny(criteria.include),
            _limit: -1,
          },
        },
        fields: [...resultFields, 'history_memberships.entry.label'],
      }
    : { fields: [...resultFields] };

// Each row with `matched`, the history lines the picked courses matched in
// history order, and without the memberships read to find them.
export const withMatchedLines = (
  rows: readonly unknown[],
  criteria: MatchCriteria,
): Array<Record<string, unknown>> =>
  matchedRows.parse(rows).map(({ history_memberships = [], ...row }) => {
    const picked = new Set(
      criteria.match === 'course'
        ? history_memberships.flatMap(({ entry }) =>
            entry ? [entry.label] : [],
          )
        : criteria.include,
    );
    return {
      ...row,
      matched: splitHistory(row.Courses).filter((line) => picked.has(line)),
    };
  });

type Reader = (query: Record<string, unknown>) => Promise<readonly unknown[]>;

// The names a picker offers: every course the last count counted a line
// for, or every line of the Moodle users' histories.
export const optionNames = async (
  read: Reader,
  match: MatchMode,
): Promise<Set<string>> => {
  const names = new Set<string>();
  if (match === 'course') {
    const rows = courseRows.parse(
      await read({
        fields: ['name'],
        filter: { counted_lines: { id: { _nnull: true } } },
        limit: -1,
      }),
    );
    for (const { name } of rows) if (name) names.add(name);
    return names;
  }
  for (let offset = 0; ; offset += 500) {
    const rows = historyRows.parse(
      await read({ fields: ['Courses'], limit: 500, offset, sort: ['id'] }),
    );
    for (const row of rows)
      for (const course of splitHistory(row.Courses)) names.add(course);
    if (rows.length < 500) return names;
  }
};

const optionsMatch = z.enum(matchModes).catch('line');

type Criteria = z.infer<typeof exportCriteriaSchema>;

export const exportRows = z.array(
  z
    .object({
      Courses: z.string().nullish(),
      'Courses Count': z.number().nullish(),
      Mail: z.string().nullish(),
      matched: z.array(z.string()),
      Name: z.string(),
      Profile_new: z.string().nullish(),
      Profile_old: z.string().nullish(),
      students: z.array(studentOfSchema),
    })
    .loose(),
);

// The criteria of a request, or the line that refuses them. A filter path
// that names more fields than REST allows is refused like an unsupported
// filter, with its own reason.
export const acceptCriteria = <T extends Criteria>(
  schema: z.ZodType<T>,
  body: unknown,
  maxDepth: number,
): { readonly criteria: T } | { readonly problem: string } => {
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { problem: criteriaProblem(parsed.error) };
  const pathProblem = filterPathProblem(parsed.data.filter, maxDepth);
  return pathProblem === undefined
    ? { criteria: parsed.data }
    : { problem: invalidCriteria('filter', pathProblem) };
};

// Index numbers in Search: the users an index number picks and the
// students of each result, read with the caller's access.
const studentLookups = ({
  getSchema,
  services,
}: Pick<ApiExtensionContext, 'getSchema' | 'services'>) => {
  // A reader of the students' links, or undefined where they are not
  // installed (Search then finds and shows no index numbers).
  const linksReader = async (
    accountability: Accountability | undefined,
  ): Promise<Reader | undefined> => {
    const schema = await getSchema();
    if (!Object.hasOwn(schema.collections, 'student_moodle_links'))
      return undefined;
    const links = new services.ItemsService('student_moodle_links', {
      accountability,
      schema,
    });
    return (query) => links.readByQuery(query);
  };

  // A reader of each kind's thesis students that the user may read: a
  // user without the permission sees no theses rather than a failed
  // search.
  const thesisReaders = async (
    accountability: Accountability | undefined,
  ): Promise<ThesisReaders> => {
    const schema = await getSchema();
    const readers: ThesisReaders = {};
    for (const [kind, collection] of [
      ['bachelor', 'bachelor_thesis_students'],
      ['master', 'master_thesis_students'],
      ['doctoral', 'doctoral_dissertation_students'],
    ] as const) {
      if (!Object.hasOwn(schema.collections, collection)) continue;
      const items = new services.ItemsService(collection, {
        accountability,
        schema,
      });
      readers[kind] = async (query) => {
        try {
          return await items.readByQuery(query);
        } catch (error) {
          if (isForbidden(error)) return [];
          throw error;
        }
      };
    }
    return readers;
  };

  // The rows of a page or an export with the students linked to each.
  const addStudents = async <T extends { readonly id?: unknown }>(
    accountability: Accountability | undefined,
    rows: readonly T[],
  ): Promise<Array<T & { readonly students: readonly StudentOf[] }>> => {
    const read = await linksReader(accountability);
    const ids = rows.flatMap(({ id }) =>
      typeof id === 'number' || typeof id === 'string' ? [id] : [],
    );
    return withStudents(
      rows,
      read === undefined
        ? new Map()
        : await studentsOf(read, ids, await thesisReaders(accountability)),
    );
  };

  // The users a name query picks: by index number when it is one (none
  // where the links are not installed), by name otherwise.
  const pickedIds = async (
    accountability: Accountability | undefined,
    users: Reader,
    name: null | string | undefined,
  ): Promise<Array<number | string> | undefined> => {
    if (!isIndexQuery(name)) return nameMatchIds(users, name);
    const read = await linksReader(accountability);
    return read === undefined ? [] : indexMatchIds(read, name ?? '');
  };
  return { addStudents, pickedIds };
};

export default defineEndpoint((router, { env, getSchema, services }) => {
  const maxDepth = relationalDepthLimit(env);
  const { addStudents, pickedIds } = studentLookups({ getSchema, services });
  router.use((request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    if (!request.accountability?.user) {
      response
        .status(403)
        .json(errorBody('FORBIDDEN', 'Authentication required'));
      return;
    }
    next();
  });

  router.get('/options', async (request, response, next) => {
    try {
      const match = optionsMatch.parse(request.query['match']);
      const items = new services.ItemsService(
        match === 'course' ? 'courses' : 'moodle_users',
        { accountability: request.accountability, schema: await getSchema() },
      );
      const courses = await optionNames(
        (query) => items.readByQuery(query),
        match,
      );
      response.json({
        data: newestFirst(courses),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/years', async (request, response, next) => {
    try {
      const items = new services.ItemsService('academic_years', {
        accountability: request.accountability,
        schema: await getSchema(),
      });
      response.json({
        data: await yearNames((query) => items.readByQuery(query)),
      });
    } catch (error) {
      next(error);
    }
  });

  // The groups the Group list offers; none while the students' links are
  // not installed.
  router.get('/groups', async (request, response, next) => {
    try {
      const schema = await getSchema();
      if (!Object.hasOwn(schema.collections, 'students')) {
        response.json({ data: [] });
        return;
      }
      const items = new services.ItemsService('students', {
        accountability: request.accountability,
        schema,
      });
      response.json({
        data: await groupNames((query) => items.readByQuery(query)),
      });
    } catch (error) {
      next(error);
    }
  });

  // The history lines of each required course in the criteria's years, or
  // undefined when the criteria do not ask for one.
  const readYearLines = async (
    accountability: Accountability | undefined,
    criteria: Criteria,
  ): Promise<undefined | YearLines> => {
    const years = courseYears(criteria);
    if (years === undefined) return undefined;
    const lines = new services.ItemsService('moodle_counted_lines', {
      accountability,
      schema: await getSchema(),
    });
    return linesInYears(
      (query) => lines.readByQuery(query),
      criteria.include,
      years,
    );
  };

  // The caller's Moodle users, the query of the criteria and the years'
  // lines, or undefined when a name query picks no one or a required course
  // has no line in the years.
  const searchQuery = async (
    accountability: Accountability | undefined,
    criteria: Criteria,
  ) => {
    const items = new services.ItemsService('moodle_users', {
      accountability,
      schema: await getSchema(),
    });
    const ids = await pickedIds(
      accountability,
      (nameQuery) => items.readByQuery(nameQuery),
      criteria.name,
    );
    const nobody = ids?.length === 0;
    const yearLines = nobody
      ? undefined
      : await readYearLines(accountability, criteria);
    const missing = criteria.include.some(
      (course) => yearLines !== undefined && !yearLines.has(course),
    );
    return nobody || missing
      ? undefined
      : {
          items,
          query: buildSearchQuery(criteria, { ids, yearLines }),
          yearLines,
        };
  };

  router.post('/search', async (request, response, next) => {
    try {
      const accepted = acceptCriteria(criteriaSchema, request.body, maxDepth);
      if ('problem' in accepted) {
        response
          .status(400)
          .json(errorBody('INVALID_PAYLOAD', accepted.problem));
        return;
      }
      const { criteria } = accepted;
      const search = await searchQuery(request.accountability, criteria);
      if (search === undefined) {
        response.json({ data: [], total: 0 });
        return;
      }
      const { items, query } = search;
      const [rows, counts] = await Promise.all([
        readPage(items, {
          ...matchedLinesQuery(criteria, search.yearLines),
          page: criteria.page,
          query,
          sort: criteria.sort,
        }),
        items.readByQuery({ ...query, aggregate: { count: ['id'] } }),
      ]);
      response.json({
        data: await addStudents(
          request.accountability,
          withMatchedLines(rows, criteria),
        ),
        total: countOf(counts),
      });
    } catch (error) {
      next(error);
    }
  });

  // Every matching user as CSV, in the order of the search.
  router.post('/export', async (request, response, next) => {
    try {
      const accepted = acceptCriteria(
        exportCriteriaSchema,
        request.body,
        maxDepth,
      );
      if ('problem' in accepted) {
        response
          .status(400)
          .json(errorBody('INVALID_PAYLOAD', accepted.problem));
        return;
      }
      const { criteria } = accepted;
      const search = await searchQuery(request.accountability, criteria);
      const rows =
        search === undefined
          ? []
          : await readAll(search.items, {
              ...matchedLinesQuery(criteria, search.yearLines),
              query: search.query,
              sort: criteria.sort,
            });
      response
        .type('text/csv; charset=utf-8')
        .attachment('moodle-users.csv')
        .send(
          toCsv(
            exportRows.parse(
              await addStudents(
                request.accountability,
                withMatchedLines(rows, criteria),
              ),
            ),
          ),
        );
    } catch (error) {
      next(error);
    }
  });
});
