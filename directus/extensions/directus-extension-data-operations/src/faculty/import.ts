import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';

import type { SqlClient, SqlDatabase } from '../coordination/sql-port.js';
import type { Log } from '../teaching-rebuild.js';

import { affected, json, openGuard, run } from '../coordination/sql-run.js';
import {
  allocationSemester,
  parseAllocation,
  parseAllocationList,
} from './allocations.js';
import { parseCalendarFeed, parseCalendarPage } from './calendar.js';
import { type ConsultationsRead, parseConsultations } from './consultations.js';
import { UnrecognizedPageError } from './html.js';
import { matcherOf, type StaffRef } from './match.js';
import {
  type Book,
  isMissingSyllabus,
  parseBio,
  parseCenters,
  parseCouncil,
  parseDeanOffice,
  parseDefences,
  parseInstitute,
  parseInstituteIndex,
  parseKadarList,
  parseLiterature,
  parseMedia,
  parsePartners,
} from './parse.js';
import {
  type Allocation,
  type AllocationsRead,
  buildPlan,
  type CalendarRead,
  type IssueRow,
  type Pages,
  type Plan,
  type TermHolder,
} from './plan.js';
import { parseProject, parseProjectList, type Project } from './projects.js';
import {
  parseRepositoryPage,
  planDissertations,
  type RepositoryDissertation,
  repositoryPageUrl,
} from './repository.js';
import {
  clearAllocationCoursesSql,
  clearAllocationsSql,
  clearConsultationsSql,
  clearPartnersSql,
  clearProjectsSql,
  clearStructureSql,
  currentTermSql,
  facultyLockSql,
  fillDissertationsSql,
  flaggedSyllabiSql,
  insertAllocationCoursesSql,
  insertAllocationsSql,
  insertAllocationStaffSql,
  insertBodyMembersSql,
  insertCentersSql,
  insertConsultationsSql,
  insertDefencesSql,
  insertDissertationsSql,
  insertInstitutesSql,
  insertIssuesSql,
  insertMembersSql,
  insertPartnersSql,
  insertProjectMembersSql,
  insertProjectsSql,
  linkDissertationStaffSql,
  replaceCalendarSql,
  staffRefsSql,
  storedDissertationsSql,
  syllabusLinksSql,
  updateLiteratureSql,
  updateProfilesSql,
} from './sql.js';
import {
  allocationListUrl,
  allocationUrl,
  bodyNames,
  calendarPagePath,
  centersPagePath,
  councilPagePath,
  deanPagePath,
  defaultFacultySite,
  defaultRepositorySite,
  defencesPagePath,
  dissertationCollections,
  institutesPagePath,
  partnersPageUrl,
  projectListUrl,
  projectUrl,
  syllabusPath,
} from './vocabulary.js';

// The faculty structure import: reads the dean's office, council,
// institutes, centers and academic calendar pages of finki.ukim.mk (and the
// calendar feeds the last links), the partners portal and the staff profiles, matches
// the people to staff and replaces the structure tables (and the partners
// and the calendar) with the result, all in one transaction after every
// page was read. It also adds the announced doctoral defences and the
// faculty's dissertations in the UKIM repository. A page whose
// structure the parsers do not recognise fails the run, which keeps the
// previous data.

// How many items the WordPress REST API lists per page (its maximum), and
// so how many media ids one request names.
const listPageSize = 100;

// The pause between two page requests, so a run of some two hundred pages
// stays polite to the faculty's site.
export const defaultPauseMs = 200;

// How often a syllabus page is asked for before it is left unchecked, and
// how many pauses come before each retry: the site answers bursts with 503.
const syllabusAttempts = 3;
const retryPauses = 5;

// Where the import reads the pages: the site and the UKIM repository over
// a source, pausing between requests.
export type FacultyFeed = {
  readonly pause: () => Promise<void>;
  readonly repository: string;
  readonly site: string;
  readonly source: FacultySource;
};

export type FacultyImportSummary = {
  // The subjects of the teaching allocation written by this run.
  readonly allocations: number;
  readonly bios: number;
  // The academic calendar events written by this run, of every cycle.
  readonly calendar: number;
  readonly centers: number;
  // The weekly consultation slots written by this run.
  readonly consultations: number;
  readonly council: number;
  // The defences added to doctoral_dissertations by this run.
  readonly defences: number;
  // The repository's dissertations this run added to doctoral_dissertations,
  // and the rows whose empty fields it filled from it.
  readonly dissertations: {
    readonly added: number;
    readonly filled: number;
  };
  readonly institutes: number;
  readonly issues: number;
  readonly members: number;
  readonly partners: number;
  readonly photos: number;
  // The research projects written by this run.
  readonly projects: number;
  // The syllabus pages of the published curricula: how many were read, how
  // many list literature, and how many could not be read (a failure there
  // never fails the import).
  readonly syllabi: {
    readonly checked: number;
    readonly literature: number;
    readonly unchecked: number;
  };
  readonly unmatched: ReadonlyArray<{
    readonly body: string;
    readonly name: string;
  }>;
};

// GET of a URL, as text or as JSON.
export type FacultySource = {
  readonly json: (url: string) => Promise<unknown>;
  readonly text: (url: string) => Promise<string>;
};

const staffRows = z.array(
  z.object({
    email: z.string().nullable(),
    id: z.coerce.number().int(),
    name: z.string(),
    profile: z.string().nullable(),
  }),
);

const syllabusRows = z.array(
  z.object({ entries: z.string(), url: z.string() }),
);

const flaggedRows = z.array(z.object({ detail: z.string().nullable() }));

const termRows = z.array(
  z.object({
    name: z.string(),
    position: z.string(),
    staff: z.coerce.number().int(),
    year: z.coerce.number().int(),
  }),
);

// A refusal of the import, with a code the Flow answers and, for an HTTP
// answer that is not OK, its status.
export class FacultyImportError extends Error {
  public readonly code: string;
  public override readonly name = 'FacultyImportError';
  public readonly status: number | undefined;

  public constructor(
    message: string,
    options: ErrorOptions & { readonly code: string; readonly status?: number },
  ) {
    super(message, options);
    this.code = options.code;
    this.status = options.status;
  }
}

const root = (base: string): string =>
  base.endsWith('/') ? base.slice(0, -1) : base;

// The feed with a pause before every request but the first.
const spaced = (feed: FacultyFeed): FacultySource => {
  const requests = { made: 0 };
  const wait = async (): Promise<void> => {
    const earlier = requests.made;
    requests.made += 1;
    if (earlier > 0) {
      await feed.pause();
    }
  };
  return {
    json: async (url) => {
      await wait();
      return feed.source.json(url);
    },
    text: async (url) => {
      await wait();
      return feed.source.text(url);
    },
  };
};

// A page that is not worth failing the structure import, or why it could
// not be read: a page that fails or changed shape keeps what the last run
// wrote and is listed in Needs attention.
const readOptional = async <Value>(
  source: FacultySource,
  url: string,
  parse: (html: string) => Value,
): Promise<Value | { readonly failed: string }> => {
  try {
    return parse(await source.text(url));
  } catch (error) {
    if (
      error instanceof UnrecognizedPageError ||
      error instanceof FacultyImportError
    ) {
      return { failed: error.message };
    }
    throw error;
  }
};

// The calendar page and the feed of each cycle it links (published from
// the faculty's Outlook),
// or why the page could not be read. A feed that fails or changed shape
// keeps its cycle's events.
const readCalendar = async (
  source: FacultySource,
  site: string,
): Promise<Pages['calendar']> => {
  const page = await readOptional(
    source,
    `${site}${calendarPagePath}`,
    parseCalendarPage,
  );
  if ('failed' in page) {
    return page;
  }
  const feeds: CalendarRead[] = [];
  for (const { cycle, url } of page) {
    const read = await readOptional(source, url, parseCalendarFeed);
    feeds.push('failed' in read ? { cycle, ...read } : { cycle, events: read });
  }
  return { feeds };
};

// The faculty's dissertations in every dissertation collection of the
// repository, or why they could not be read: the repository is not worth
// failing the structure import.
const readRepository = async (
  source: FacultySource,
  repository: string,
): Promise<RepositoryDissertation[] | { readonly failed: string }> => {
  const found: RepositoryDissertation[] = [];
  try {
    for (const collection of dissertationCollections) {
      for (let page = 0, pages = 1; page < pages; page++) {
        const read = parseRepositoryPage(
          repository,
          await source.json(repositoryPageUrl(repository, collection, page)),
        );
        found.push(...read.dissertations);
        ({ pages } = read);
      }
    }
  } catch (error) {
    if (
      error instanceof UnrecognizedPageError ||
      error instanceof FacultyImportError
    ) {
      return { failed: error.message };
    }
    throw error;
  }
  return found;
};

// The answers that say a page is not there: no retry changes them.
const goneStatuses: ReadonlySet<number> = new Set([404, 410]);

type PageRead =
  { readonly html: string; readonly kind: 'page' } | { readonly kind: 'gone' };

// A page read with retries, gone when the site answers it is not there, or
// null when every try failed: the site answers bursts with 503.
const readWithRetries = async (
  feed: FacultyFeed,
  source: FacultySource,
  url: string,
): Promise<null | PageRead> => {
  for (let attempt = 1; attempt <= syllabusAttempts; attempt++) {
    if (attempt > 1) {
      for (let pause = 0; pause < retryPauses; pause++) {
        await feed.pause();
      }
    }
    try {
      return { html: await source.text(url), kind: 'page' };
    } catch (error) {
      if (!(error instanceof FacultyImportError)) {
        throw error;
      }
      if (error.status !== undefined && goneStatuses.has(error.status)) {
        return { kind: 'gone' };
      }
    }
  }
  return null;
};

// What a site next to the main one lists, or why it could not be read: none
// of them is worth failing the structure import.
const readSite = async <T>(
  feed: FacultyFeed,
  source: FacultySource,
  read: (pageOf: (url: string) => Promise<string>) => Promise<T>,
): Promise<T | { readonly failed: string }> => {
  try {
    // One dropped request of many is not worth a day of all the data.
    return await read(async (url) => {
      const answer = await readWithRetries(feed, source, url);
      if (answer?.kind !== 'page') {
        throw new UnrecognizedPageError(`${url}: could not be read`);
      }
      return answer.html;
    });
  } catch (error) {
    if (
      error instanceof UnrecognizedPageError ||
      error instanceof FacultyImportError
    ) {
      return { failed: error.message };
    }
    throw error;
  }
};

// The research projects. A list shorter than the count it gives is not
// trusted.
export const readProjects = async (
  feed: FacultyFeed,
  source: FacultySource,
): Promise<Project[] | { readonly failed: string }> =>
  readSite(feed, source, async (pageOf) => {
    const ids = new Set<number>();
    let total = Infinity;
    let page = 0;
    while (ids.size < total) {
      page += 1;
      const listed = parseProjectList(await pageOf(projectListUrl(page)));
      const before = ids.size;
      for (const id of listed.ids) {
        ids.add(id);
      }
      // The count changing between pages means the list did too.
      if (
        ids.size === before ||
        ids.size > listed.total ||
        (page > 1 && listed.total !== total)
      ) {
        throw new UnrecognizedPageError(
          `projects: ${String(ids.size)} of ${String(listed.total)} listed`,
        );
      }
      ({ total } = listed);
    }
    const projects: Project[] = [];
    for (const id of ids) {
      projects.push(parseProject(await pageOf(projectUrl(id)), id));
    }
    return projects;
  });

// The teaching allocation of the semesters its site lists. One that cannot
// be read, such as a draft without teachers, does not hold back the others.
export const readAllocations = async (
  feed: FacultyFeed,
  source: FacultySource,
): Promise<AllocationsRead> => {
  const links = await readSite(feed, source, async (pageOf) =>
    parseAllocationList(await pageOf(allocationListUrl)),
  );
  if ('failed' in links) {
    return { read: [], unreadable: [links.failed] };
  }
  const read: Allocation[] = [];
  const unreadable: string[] = [];
  for (const { id, semester } of links) {
    const page = allocationUrl(id);
    const found = await readSite(feed, source, async (pageOf) => {
      if (links.filter((link) => link.semester === semester).length > 1) {
        throw new UnrecognizedPageError(
          `allocations: ${semester} is listed twice`,
        );
      }
      const when = allocationSemester(semester);
      return when === null
        ? null
        : {
            ...when,
            page,
            semester,
            subjects: parseAllocation(await pageOf(page), semester),
          };
    });
    if (found !== null && 'failed' in found) {
      unreadable.push(found.failed);
    } else if (found !== null) {
      read.push(found);
    }
  }
  return { read, unreadable: [...new Set(unreadable)] };
};

// Reads every page the import needs. Only addresses on the site are
// fetched (and the partners portal, the projects and allocation sites, the calendar feeds its calendar page
// links and the UKIM repository): a link of a
// page that leads elsewhere is a page the parsers do not know.
export const readPages = async (feed: FacultyFeed): Promise<Pages> => {
  const site = root(feed.site);
  const source = spaced(feed);
  const onSite = (url: string): string => {
    if (!url.startsWith(`${site}/`)) {
      throw new UnrecognizedPageError(`${url}: not a page of the site`);
    }
    return url;
  };
  const dean = parseDeanOffice(await source.text(`${site}${deanPagePath}`));
  const council = parseCouncil(await source.text(`${site}${councilPagePath}`));
  const links = parseInstituteIndex(
    await source.text(`${site}${institutesPagePath}`),
    institutesPagePath,
  );
  const institutes: Array<Pages['institutes'][number]> = [];
  for (const link of links) {
    institutes.push({
      link,
      page: parseInstitute(await source.text(onSite(link.page))),
    });
  }
  const centers = parseCenters(await source.text(`${site}${centersPagePath}`));
  const partners = await readOptional(source, partnersPageUrl, parsePartners);
  const defences = await readOptional(
    source,
    `${site}${defencesPagePath}`,
    parseDefences,
  );
  const calendar = await readCalendar(source, site);

  const projects = await readProjects(feed, source);
  const allocations = await readAllocations(feed, source);

  const repository = await readRepository(source, root(feed.repository));

  const kadar: ReturnType<typeof parseKadarList> = [];
  for (let page = 1; ; page++) {
    const listed = parseKadarList(
      await source.json(
        `${site}/wp-json/wp/v2/nastaven_kadar?per_page=${String(listPageSize)}&page=${String(page)}&_fields=id,link,featured_media,title`,
      ),
    );
    kadar.push(...listed);
    if (listed.length < listPageSize) {
      break;
    }
  }
  if (kadar.length === 0) {
    throw new UnrecognizedPageError('profile list: no profiles');
  }

  const media = [
    ...new Set(kadar.flatMap(({ media: id }) => (id === null ? [] : [id]))),
  ];
  const photos = new Map<number, string>();
  for (let from = 0; from < media.length; from += listPageSize) {
    const ids = media.slice(from, from + listPageSize).join(',');
    const listed = parseMedia(
      await source.json(
        `${site}/wp-json/wp/v2/media?per_page=${String(listPageSize)}&include=${ids}&_fields=id,source_url`,
      ),
    );
    for (const [id, url] of listed) {
      photos.set(id, url);
    }
  }

  const bios = new Map<number, null | string>();
  const consultations = new Map<number, ConsultationsRead>();
  for (const entry of kadar) {
    const page = await source.text(onSite(entry.link));
    bios.set(entry.id, parseBio(page));
    consultations.set(entry.id, parseConsultations(page));
  }
  return {
    allocations,
    bios,
    calendar,
    centers,
    consultations,
    council,
    dean,
    defences,
    institutes,
    kadar,
    partners,
    photos,
    projects,
    repository,
  };
};

// The code a syllabus link names, or null for a link that is not a
// syllabus page of the site.
const trailingSlash = /\/$/u;
const codeOf = (base: string, url: string): null | string => {
  if (!url.startsWith(base)) {
    return null;
  }
  const code = url.slice(base.length).replace(trailingSlash, '');
  return code === '' || code.includes('/') ? null : code;
};

export type SyllabusCheck = {
  readonly checked: number;
  readonly issues: readonly IssueRow[];
  // The literature of every page read that lists books.
  readonly literature: ReadonlyArray<{
    readonly books: readonly Book[];
    readonly url: string;
  }>;
  // The links whose page failed every try.
  readonly unchecked: readonly SyllabusLink[];
};

type SyllabusLink = { readonly entries: string; readonly url: string };

const syllabusIssue = ({ entries, url }: SyllabusLink): IssueRow => ({
  body: bodyNames.curricula,
  detail: url,
  email: null,
  kind: 'missing_syllabus',
  name: entries,
  profile: null,
});

// The syllabus pages the published curricula link: the ones the site does
// not know (isMissingSyllabus) or answers are not there (404, 410), one
// issue each, naming the entries that link it, and the literature of every
// page read that lists books. Only pages under the site's syllabus path are
// read; a page that still fails after the retries is left unchecked, not
// reported. An entry whose page lists no books keeps the literature it had,
// which may come from another source, such as the accreditation's syllabi.
export const readSyllabi = async (
  feed: FacultyFeed,
  links: readonly SyllabusLink[],
): Promise<SyllabusCheck> => {
  const base = `${root(feed.site)}${syllabusPath}`;
  const source = spaced(feed);
  const issues: IssueRow[] = [];
  const unchecked: SyllabusLink[] = [];
  const literature: Array<{ books: Book[]; url: string }> = [];
  let checked = 0;
  for (const link of links) {
    const code = codeOf(base, link.url);
    if (code === null) {
      continue;
    }
    const read = await readWithRetries(feed, source, link.url);
    if (read === null) {
      unchecked.push(link);
      continue;
    }
    checked += 1;
    const books =
      read.kind === 'gone' || isMissingSyllabus(read.html, code)
        ? undefined
        : parseLiterature(read.html);
    if (books === undefined) {
      issues.push(syllabusIssue(link));
    }
    if (books !== undefined && books.length > 0) {
      literature.push({ books, url: link.url });
    }
  }
  return { checked, issues, literature, unchecked };
};

// The unchecked links the last run reported missing, reported again: an
// issue stays listed until a run reads its page.
const keptSyllabusIssues = (
  flagged: ReadonlyArray<{ readonly detail: null | string }>,
  unchecked: readonly SyllabusLink[],
): IssueRow[] => {
  const urls = new Set(flagged.map(({ detail }) => detail));
  return unchecked.filter(({ url }) => urls.has(url)).map(syllabusIssue);
};

const storedRows = z.array(
  z.object({
    id: z.coerce.number().int(),
    student_name: z.string(),
    title: z.string().nullable(),
    year: z.coerce.number().int(),
  }),
);

// Adds the repository's dissertations the table does not have and fills
// the empty fields of the ones it does, after the defences were added.
const writeDissertations = async (
  client: SqlClient,
  pages: Pages,
  staff: readonly StaffRef[],
): Promise<FacultyImportSummary['dissertations']> => {
  if ('failed' in pages.repository) {
    return { added: 0, filled: 0 };
  }
  const matcher = matcherOf(staff);
  const storedRead = await run(client, storedDissertationsSql);
  const plan = planDissertations(
    pages.repository,
    storedRows.parse(storedRead.rows),
    (name) => matcher({ email: null, name, profile: null })?.staff ?? null,
  );
  return {
    added:
      plan.insert.length === 0
        ? 0
        : await affected(client, insertDissertationsSql, [json(plan.insert)]),
    filled:
      plan.fill.length === 0
        ? 0
        : await affected(client, fillDissertationsSql, [json(plan.fill)]),
  };
};

const writePlan = async (client: SqlClient, plan: Plan): Promise<void> => {
  for (const statement of clearStructureSql) {
    await run(client, statement);
  }
  await run(client, insertInstitutesSql, [json(plan.institutes)]);
  await run(client, insertMembersSql, [json(plan.members)]);
  await run(client, insertCentersSql, [json(plan.centers)]);
  await run(client, insertIssuesSql, [json(plan.issues)]);
  await run(client, updateProfilesSql, [json(plan.profiles)]);
  await run(client, insertBodyMembersSql, [json(plan.bodyMembers)]);
  const [clearCalendar = '', insertCalendar = ''] = replaceCalendarSql;
  for (const { cycle, events } of plan.calendar) {
    await run(client, clearCalendar, [cycle]);
    await run(client, insertCalendar, [cycle, json(events)]);
  }
  if (plan.consultations !== null) {
    await run(client, clearConsultationsSql);
    await run(client, insertConsultationsSql, [json(plan.consultations)]);
  }
  if (plan.projects !== null) {
    await run(client, clearProjectsSql);
    await run(client, insertProjectsSql, [json(plan.projects.rows)]);
    await run(client, insertProjectMembersSql, [json(plan.projects.members)]);
  }
  // The courses are linked again for the stored semesters too, whether or not
  // the site was read: a course or an alias can be newer than they are.
  await run(client, clearAllocationsSql, [json(plan.allocations.semesters)]);
  await run(client, insertAllocationsSql, [json(plan.allocations.rows)]);
  await run(client, clearAllocationCoursesSql);
  await run(client, insertAllocationCoursesSql);
  await run(client, insertAllocationStaffSql, [json(plan.allocations.staff)]);
  if (plan.partners === null) {
    return;
  }

  await run(client, clearPartnersSql);
  await run(client, insertPartnersSql, [json(plan.partners)]);
};

export const runFacultyImport = async (
  database: SqlDatabase,
  feed: FacultyFeed,
): Promise<FacultyImportSummary> => {
  let pages: Pages;
  try {
    pages = await readPages(feed);
  } catch (error) {
    if (error instanceof UnrecognizedPageError) {
      throw new FacultyImportError(error.message, {
        cause: error,
        code: 'FACULTY_PAGE_INVALID',
      });
    }
    throw error;
  }
  const linkRead = await run(database, syllabusLinksSql);
  const links = syllabusRows.parse(linkRead.rows);
  const syllabi = await readSyllabi(feed, links);
  return database.transaction(async (client) => {
    await run(client, facultyLockSql);
    await openGuard(client, 'institutes');
    const staffRead = await run(client, staffRefsSql);
    const termRead = await run(client, currentTermSql);
    const staff: StaffRef[] = staffRows.parse(staffRead.rows);
    const term: TermHolder[] = termRows.parse(termRead.rows);
    const flaggedRead = await run(client, flaggedSyllabiSql);
    const kept = keptSyllabusIssues(
      flaggedRows.parse(flaggedRead.rows),
      syllabi.unchecked,
    );
    const built = buildPlan(pages, staff, term);
    const plan = {
      ...built,
      issues: [...built.issues, ...syllabi.issues, ...kept],
    };
    await writePlan(client, plan);
    await run(client, updateLiteratureSql, [
      json(
        syllabi.literature.map(({ books, url }) => ({
          literature: books,
          url,
        })),
      ),
    ]);
    const defences =
      plan.defences === null
        ? 0
        : await affected(client, insertDefencesSql, [json(plan.defences)]);
    const dissertations = await writeDissertations(client, pages, staff);
    await run(client, linkDissertationStaffSql);
    return {
      allocations: plan.allocations.rows.length,
      bios: plan.profiles.filter(({ bio }) => bio !== null).length,
      calendar: plan.calendar.reduce(
        (total, { events }) => total + events.length,
        0,
      ),
      centers: plan.centers.length,
      consultations: plan.consultations?.length ?? 0,
      council: plan.bodyMembers.filter(({ body }) => body === 'council').length,
      defences,
      dissertations,
      institutes: plan.institutes.length,
      issues: plan.issues.length,
      members: plan.members.length,
      partners: plan.partners?.length ?? 0,
      photos: plan.profiles.filter(({ photo }) => photo !== null).length,
      projects: plan.projects?.rows.length ?? 0,
      syllabi: {
        checked: syllabi.checked,
        literature: syllabi.literature.length,
        unchecked: syllabi.unchecked.length,
      },
      unmatched: plan.issues
        .filter(({ kind }) => kind === 'unmatched_person')
        .map(({ body, name }) => ({ body, name })),
    };
  });
};

// An error with the causes under it: what a failed request names is in the
// cause (a timeout, a reset connection).
const failureText = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const code =
    'code' in error && typeof error.code === 'string' ? ` [${error.code}]` : '';
  const text = `${error.message}${code}`;
  return error.cause === undefined
    ? text
    : `${text}: ${failureText(error.cause)}`;
};

// The import with its failure written to the log, because a Flow keeps no
// record of why a scheduled run failed. The failure still fails the run.
export const runLoggedFacultyImport = async (
  database: SqlDatabase,
  feed: FacultyFeed,
  log: Log,
): Promise<FacultyImportSummary> => {
  try {
    return await runFacultyImport(database, feed);
  } catch (error) {
    log.error(`Faculty structure import failed: ${failureText(error)}`);
    throw error;
  }
};

const unreachable = (url: string, cause: unknown): FacultyImportError =>
  new FacultyImportError(`${url}: unreachable or too slow`, {
    cause,
    code: 'FACULTY_SITE_FAILED',
  });

const fetchOrRefuse = async (
  fetcher: typeof fetch,
  url: string,
  accept: string,
): Promise<Response> => {
  try {
    return await fetcher(url, {
      headers: {
        Accept: accept,
        'User-Agent': 'finki-hub-data (faculty structure import)',
      },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw unreachable(url, error);
  }
};

// The body of an answer: the connection can still drop or time out here.
const bodyOrRefuse = async (
  response: Response,
  url: string,
): Promise<string> => {
  try {
    return await response.text();
  } catch (error) {
    throw unreachable(url, error);
  }
};

const failed = (url: string, status: number): FacultyImportError =>
  new FacultyImportError(`${url}: HTTP ${String(status)}`, {
    code: 'FACULTY_SITE_FAILED',
    status,
  });

// WordPress answers a page past the last with this code.
const pastTheEnd = 'rest_post_invalid_page_number';

// The source over HTTP: a page within thirty seconds; any failure answers
// FACULTY_SITE_FAILED. A list page past the end of a REST list is an empty
// list.
export const httpFacultySource = (
  fetcher: typeof fetch = fetch,
): FacultySource => ({
  json: async (url) => {
    const response = await fetchOrRefuse(fetcher, url, 'application/json');
    const body = await bodyOrRefuse(response, url);
    if (response.status === 400 && body.includes(pastTheEnd)) {
      return [];
    }
    if (!response.ok) {
      throw failed(url, response.status);
    }
    try {
      return JSON.parse(body) as unknown;
    } catch (error) {
      throw new FacultyImportError(`${url}: not JSON`, {
        cause: error,
        code: 'FACULTY_SITE_FAILED',
      });
    }
  },
  text: async (url) => {
    const response = await fetchOrRefuse(fetcher, url, 'text/html');
    if (!response.ok) {
      throw failed(url, response.status);
    }
    return bodyOrRefuse(response, url);
  },
});

export const httpFacultyFeed = (
  site: string = defaultFacultySite,
  fetcher: typeof fetch = fetch,
  repository: string = defaultRepositorySite,
): FacultyFeed => ({
  pause: () => sleep(defaultPauseMs),
  repository,
  site,
  source: httpFacultySource(fetcher),
});
