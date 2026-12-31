import type { AllocatedSubject, AllocationSemester } from './allocations.js';
import type { CalendarEvent } from './calendar.js';
import type { ConsultationSlot, ConsultationsRead } from './consultations.js';
import type {
  Center,
  DeanOffice,
  DefencesPage,
  InstituteLink,
  InstitutePage,
  KadarEntry,
  Partner,
} from './parse.js';
import type { Project } from './projects.js';
import type { RepositoryDissertation } from './repository.js';

import {
  matcherOf,
  normalizeName,
  normalizeProfile,
  type Person,
  type StaffRef,
} from './match.js';
import {
  type BodyName,
  bodyNames,
  type CalendarCycle,
  type FacultyBody,
  type IssueKind,
  type ProjectRole,
  projectUrl,
} from './vocabulary.js';

// What the import derives from the pages it read and from the staff and
// dean's office it matches them to. Pure: the parsed pages in, the rows
// out.

// The teaching allocation of a semester.
export type Allocation = AllocationSemester & {
  readonly page: string;
  readonly subjects: readonly AllocatedSubject[];
};

// A cycle's calendar feed: its events, or why it could not be read.
export type CalendarRead =
  | {
      readonly cycle: CalendarCycle;
      readonly events: readonly CalendarEvent[];
    }
  | { readonly cycle: CalendarCycle; readonly failed: string };

export type IssueRow = {
  readonly body: BodyName;
  readonly detail: null | string;
  readonly email: null | string;
  readonly kind: IssueKind;
  readonly name: string;
  readonly profile: null | string;
};

export type Pages = {
  // The teaching allocations, or why their site could not be read: then
  // they stay as the last run left them.
  readonly allocations: readonly Allocation[] | { readonly failed: string };
  // The biography of each profile, by the id of its list entry.
  readonly bios: ReadonlyMap<number, null | string>;
  // The feed of each cycle the calendar page links, or why the page could
  // not be read.
  readonly calendar:
    { readonly failed: string } | { readonly feeds: readonly CalendarRead[] };
  readonly centers: readonly Center[];
  // The consultation hours of each profile, by the id of its list entry.
  readonly consultations: ReadonlyMap<number, ConsultationsRead>;
  readonly council: readonly Person[];
  readonly dean: DeanOffice;
  // The announced defences, or why the defences page could not be read.
  readonly defences: DefencesPage | { readonly failed: string };
  readonly institutes: ReadonlyArray<{
    readonly link: InstituteLink;
    readonly page: InstitutePage;
  }>;
  readonly kadar: readonly KadarEntry[];
  // The partners, or why the partners page could not be read: then the
  // partners stay as the last run left them.
  readonly partners: readonly Partner[] | { readonly failed: string };
  // The photo address of each media id.
  readonly photos: ReadonlyMap<number, string>;
  // The research projects, or why their site could not be read: then they
  // stay as the last run left them.
  readonly projects: readonly Project[] | { readonly failed: string };
  // The faculty's dissertations in the UKIM repository, or why it could not
  // be read: then no dissertation is added or filled from it.
  readonly repository:
    readonly RepositoryDissertation[] | { readonly failed: string };
};

export type Plan = {
  // The subjects of the teaching allocation and their teachers, or null to
  // keep the ones the last run wrote.
  readonly allocations: null | {
    readonly rows: ReadonlyArray<{
      readonly academic_year: string;
      readonly code: string;
      readonly first_time: null | number;
      readonly page: string;
      readonly subject: string;
      readonly term: AllocationSemester['term'];
    }>;
    // The semesters that were read: only these are replaced.
    readonly semesters: ReadonlyArray<{
      readonly academic_year: string;
      readonly page: string;
      readonly term: AllocationSemester['term'];
    }>;
    readonly staff: ReadonlyArray<{
      readonly english: boolean;
      readonly exercises: number;
      readonly labs: number;
      readonly lectures: number;
      readonly mentoring: boolean;
      readonly name: string;
      readonly page: string;
      readonly staff: null | number;
      readonly subject: string;
    }>;
  };
  // The current members of the management board and the council, in page
  // order (`sort` is the place on the page).
  readonly bodyMembers: ReadonlyArray<{
    readonly body: FacultyBody;
    readonly position: null | string;
    readonly sort: number;
    readonly staff: number;
  }>;
  // The events of each cycle whose feed was read and lists any, by start
  // (`sort`): a cycle left out keeps the events the last run wrote.
  readonly calendar: ReadonlyArray<{
    readonly cycle: CalendarCycle;
    readonly events: ReadonlyArray<CalendarEvent & { readonly sort: number }>;
  }>;
  readonly centers: ReadonlyArray<{
    readonly head: null | number;
    readonly name: string;
    readonly page: null | string;
  }>;
  // The weekly consultation slots of the staff, or null when no profile
  // lists any: then the ones the last run wrote stay.
  readonly consultations: null | ReadonlyArray<
    ConsultationSlot & { readonly staff: number }
  >;
  // The announced defences with the staff member of their mentor (when
  // exactly one of the mentors matches), or null when the page could not
  // be read.
  readonly defences: null | ReadonlyArray<{
    readonly candidate: string;
    readonly date: string;
    readonly document: null | string;
    readonly mentor: null | number;
    readonly mentor_name: null | string;
    readonly title: string;
  }>;
  readonly institutes: ReadonlyArray<{
    readonly head: null | number;
    readonly name: string;
    readonly page: string;
  }>;
  readonly issues: readonly IssueRow[];
  readonly members: ReadonlyArray<{
    readonly institute: string;
    readonly staff: number;
  }>;
  // The partners in page order (`sort` is the place on the page), or null
  // to keep the ones the last run wrote.
  readonly partners: null | ReadonlyArray<Partner & { readonly sort: number }>;
  readonly profiles: ReadonlyArray<{
    readonly bio: null | string;
    readonly id: number;
    readonly photo: null | string;
  }>;
  // The research projects and the people on them, or null to keep the ones
  // the last run wrote.
  readonly projects: null | {
    readonly members: ReadonlyArray<{
      readonly name: string;
      readonly project: number;
      readonly role: ProjectRole;
      readonly staff: null | number;
    }>;
    readonly rows: ReadonlyArray<
      Omit<Project, 'team'> & { readonly page: string }
    >;
  };
};

// The holder of a position in the latest term of the dean's office.
export type TermHolder = {
  readonly name: string;
  readonly position: string;
  readonly staff: number;
  readonly year: number;
};

const spaces = /\s+/gu;
const facultyMail = '@finki.ukim.mk';
const studentMail = '@students.finki.ukim.mk';

const collapse = (value: string): string =>
  value.replaceAll(spaces, ' ').trim().toLowerCase();

// The last segment of a profile address, for a person a page names only
// by a link.
const slugOf = (profile: null | string): null | string =>
  profile?.split('/').findLast((segment) => segment !== '') ?? null;

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];

const present = (id: null | number): id is number => id !== null;

// Resolving the people of the pages to staff, and recording the ones left
// over.
const resolverOf = (
  staff: readonly StaffRef[],
  kadar: readonly KadarEntry[],
) => {
  const match = matcherOf(staff);
  const issues: IssueRow[] = [];
  const names = new Map(
    kadar.flatMap(({ link, name }) => {
      const key = normalizeProfile(link);
      return key === null ? [] : [[key, name] as const];
    }),
  );
  // The profile links of matched people: another page naming the same link
  // inherits the match, however the first one was matched.
  const learned = new Map<string, number>();
  const resolved = new Map<Person, null | number>();
  const seen = new Set<string>();

  const resolve = (person: Person): null | number => {
    const known = resolved.get(person);
    if (known !== undefined) {
      return known;
    }
    const found = match(person)?.staff ?? null;
    resolved.set(person, found);
    const link = normalizeProfile(person.profile);
    if (found !== null && link !== null && !learned.has(link)) {
      learned.set(link, found);
    }
    return found;
  };

  const displayName = (person: Person): string =>
    person.name === ''
      ? (names.get(normalizeProfile(person.profile) ?? '') ??
        slugOf(person.profile) ??
        person.email ??
        '')
      : person.name;

  // Records a person no staff member stands for, once per body and place.
  const unmatched = (
    body: BodyName,
    person: Person,
    detail: null | string,
  ): void => {
    const who =
      normalizeProfile(person.profile) ??
      person.email ??
      normalizeName(person.name);
    const key = [body, detail ?? '', who].join('|');
    if (seen.has(key)) {
      return;
    }

    seen.add(key);
    issues.push({
      body,
      detail,
      email: person.email,
      kind: 'unmatched_person',
      name: displayName(person),
      profile: person.profile,
    });
  };

  const staffOf = (
    body: BodyName,
    person: Person,
    detail: null | string = null,
  ): null | number => {
    const id = resolve(person);
    if (id === null) {
      unmatched(body, person, detail);
    }
    return id;
  };

  return { displayName, issues, learned, match, resolve, staffOf };
};

type Resolver = ReturnType<typeof resolverOf>;

// The heads, as the dean's office page names them: it is authoritative,
// the institutes' own pages can disagree. A head of an institute the list
// does not have is flagged.
const headsOf = (
  { dean, institutes }: Pages,
  { issues, staffOf }: Resolver,
): Map<string, null | number> => {
  const headOf = new Map<string, null | number>();
  for (const { institute, person } of dean.heads) {
    const id = staffOf(bodyNames.dean, person, `Head of ${institute}`);
    const key = collapse(`институт ${institute}`);
    if (institutes.some(({ link }) => collapse(link.name) === key)) {
      headOf.set(key, id);
    } else {
      issues.push({
        body: bodyNames.dean,
        detail: `The page names a head of "${institute}", which is no listed institute.`,
        email: null,
        kind: 'deans_office',
        name: `Head of institute ${institute}`,
        profile: null,
      });
    }
  }
  return headOf;
};

// The dean and vice deans of the page against the latest term of the
// dean's office, which stays hand-kept: a difference is only flagged.
const flagTerm = (
  { dean }: Pages,
  term: readonly TermHolder[],
  { displayName, issues, staffOf }: Resolver,
): void => {
  for (const { person, position } of dean.officers) {
    const onPage = staffOf(bodyNames.dean, person, position);
    const holder = term.find((entry) => entry.position === position);
    if (onPage === null || holder?.staff === onPage) {
      continue;
    }
    issues.push({
      body: bodyNames.dean,
      detail:
        holder === undefined
          ? `The page names ${displayName(person)}; the dean's office has no holder of it in its latest term.`
          : `The page names ${displayName(person)}; the dean's office has ${holder.name} in ${String(holder.year)}.`,
      email: null,
      kind: 'deans_office',
      name: position,
      profile: person.profile,
    });
  }
};

// The staff member of a profile: by the link another page matched, then by
// its own link and name.
const profileStaff = (
  entry: KadarEntry,
  { learned, match }: Resolver,
): number | undefined => {
  const link = normalizeProfile(entry.link);
  return (
    (link === null ? undefined : learned.get(link)) ??
    match({ email: null, name: entry.name, profile: entry.link })?.staff
  );
};

// The consultation slots of every profile that stands for a staff member;
// the first profile of a member that lists any wins. A profile with slots
// that stands for no one, and an item that could not be read, are recorded.
const consultationsOf = (
  { consultations, kadar }: Pages,
  resolver: Resolver,
): Plan['consultations'] => {
  const { issues, staffOf } = resolver;
  const slotsOf = new Map<number, readonly ConsultationSlot[]>();
  const report = (name: string, detail: string, profile: null | string) => {
    issues.push({
      body: bodyNames.consultations,
      detail,
      email: null,
      kind: 'consultations',
      name,
      profile,
    });
  };
  let listed = 0;
  for (const entry of kadar) {
    const { slots = [], unreadable = [] } = consultations.get(entry.id) ?? {};
    for (const text of unreadable) {
      report(entry.name, `A slot that could not be read: ${text}`, entry.link);
    }
    if (slots.length === 0) {
      continue;
    }
    listed += slots.length;
    const id =
      profileStaff(entry, resolver) ??
      staffOf(bodyNames.consultations, {
        email: null,
        name: entry.name,
        profile: entry.link,
      });
    if (id !== null && !slotsOf.has(id)) {
      slotsOf.set(id, slots);
    }
  }
  if (listed === 0) {
    report('Consultation hours', 'No staff profile lists any.', null);
    return null;
  }
  return [...slotsOf].flatMap(([staff, slots]) =>
    slots.map((slot) => ({ ...slot, staff })),
  );
};

// The photo and biography of every profile that stands for a staff
// member; the first profile of a member wins. FINKI sets one featured
// image on several unrelated profiles, and nothing says whose it is, so a
// media id shared by more than one member is no photo for any of them.
const profilesOf = (
  { bios, kadar, photos }: Pages,
  resolver: Resolver,
): Plan['profiles'] => {
  const profiles = new Map<
    number,
    { entry: Pages['kadar'][number]; id: number }
  >();
  // Unmatched profiles count as owners too, keyed by their own page.
  const owners = new Map<number, Set<string>>();
  for (const entry of kadar) {
    const id = profileStaff(entry, resolver);
    if (entry.media !== null) {
      const owner = id === undefined ? `page:${entry.id}` : `staff:${id}`;
      owners.set(
        entry.media,
        (owners.get(entry.media) ?? new Set()).add(owner),
      );
    }
    if (id !== undefined && !profiles.has(id)) {
      profiles.set(id, { entry, id });
    }
  }
  return profiles
    .values()
    .map(({ entry, id }) => ({
      bio: bios.get(entry.id) ?? null,
      id,
      photo:
        entry.media === null || (owners.get(entry.media)?.size ?? 0) > 1
          ? null
          : (photos.get(entry.media) ?? null),
    }))
    .toArray();
};

// The projects and their teams. Someone of the faculty who is no staff
// member is recorded; a collaborator from elsewhere is only kept by name; a
// student is left out, since students are not public. A
// person listed twice is on a project once.
const projectsOf = (
  { projects }: Pages,
  { issues, resolve, staffOf }: Resolver,
): Plan['projects'] => {
  if ('failed' in projects) {
    issues.push({
      body: bodyNames.projects,
      detail: projects.failed,
      email: null,
      kind: 'projects_page',
      name: 'Research projects',
      profile: null,
    });
    return null;
  }
  const members = projects.flatMap(({ id, team }) => {
    const seen = new Set<number | string>();
    return team.flatMap(({ person, role }) => {
      if (person.email?.toLowerCase().endsWith(studentMail) === true) {
        return [];
      }
      const staff =
        person.email?.toLowerCase().endsWith(facultyMail) === true
          ? staffOf(bodyNames.projects, person)
          : resolve(person);
      const who = staff ?? normalizeName(person.name);
      if (seen.has(who)) {
        return [];
      }
      seen.add(who);
      return [{ name: person.name, project: id, role, staff }];
    });
  });
  return {
    members,
    rows: projects.map((project) => ({
      call: project.call,
      changed: project.changed,
      funder: project.funder,
      goals: project.goals,
      id: project.id,
      keywords: project.keywords,
      name: project.name,
      page: projectUrl(project.id),
      programme: project.programme,
      publications: project.publications,
      results: project.results,
      status: project.status,
    })),
  };
};

// Hours no one is named for yet: "Демонстратор 3", "Индустрија 1".
const placeholderTeacher = /^(?:Демонстратор|Индустрија) \d+$/u;
// What the site names a teacher whose account it cannot find.
const invalidAccount = 'invalid account';

const allocationsOf = (
  { allocations }: Pages,
  { issues, staffOf }: Resolver,
  staff: readonly StaffRef[],
): Plan['allocations'] => {
  if ('failed' in allocations) {
    issues.push({
      body: bodyNames.allocations,
      detail: allocations.failed,
      email: null,
      kind: 'allocations_page',
      name: 'Teaching allocation',
      profile: null,
    });
    return null;
  }
  const names = new Map(staff.map(({ id, name }) => [id, name]));
  return {
    rows: allocations.flatMap(({ academicYear, page, subjects, term }) =>
      subjects.map(({ code, firstTime, subject }) => ({
        academic_year: academicYear,
        code,
        first_time: firstTime,
        page,
        subject,
        term,
      })),
    ),
    semesters: allocations.map(({ academicYear, page, term }) => ({
      academic_year: academicYear,
      page,
      term,
    })),
    staff: allocations.flatMap(({ page, subjects }) =>
      subjects.flatMap(({ subject, teachers }) =>
        teachers.map(({ person, ...hours }) => {
          const member = placeholderTeacher.test(person.name)
            ? null
            : staffOf(bodyNames.allocations, person);
          return {
            ...hours,
            name:
              person.name === invalidAccount && member !== null
                ? (names.get(member) ?? person.name)
                : person.name,
            page,
            staff: member,
            subject,
          };
        }),
      ),
    ),
  };
};

export const buildPlan = (
  pages: Pages,
  staff: readonly StaffRef[],
  term: readonly TermHolder[],
): Plan => {
  const resolver = resolverOf(staff, pages.kadar);
  const { issues, staffOf } = resolver;
  const headOf = headsOf(pages, resolver);

  const institutes = pages.institutes.map(({ link }) => ({
    head: headOf.get(collapse(link.name)) ?? null,
    name: link.name,
    page: link.page,
  }));

  // The members of an institute: its own page lists them, the head of the
  // dean's office page is one of them.
  const members = pages.institutes.flatMap(({ link, page }) => {
    const head = headOf.get(collapse(link.name)) ?? null;
    const people =
      page.head === null ? page.members : [page.head, ...page.members];
    const ids = people.map((person) =>
      staffOf(bodyNames.institutes, person, `Member of ${link.name}`),
    );
    return unique([head, ...ids].filter(present)).map((id) => ({
      institute: link.name,
      staff: id,
    }));
  });

  const centers = pages.centers.map((center) => ({
    head:
      center.head === null
        ? null
        : staffOf(bodyNames.centers, center.head, `Head of ${center.name}`),
    name: center.name,
    page: center.page,
  }));

  // The people of both pages in page order; a person is on a body once.
  // The unmatched ones are already recorded (heads and officers above).
  const bodyMembers = [
    ...pages.dean.members.map(({ person, position }) => ({
      body: 'management_board' as const,
      id: resolver.resolve(person),
      position,
    })),
    ...pages.council.map((person) => ({
      body: 'council' as const,
      id: staffOf(bodyNames.council, person),
      position: null,
    })),
  ].flatMap(({ body, id, position }, index, all) => {
    const earlier = all
      .slice(0, index)
      .some((other) => other.body === body && other.id === id);
    const sort = index - all.findIndex((other) => other.body === body) + 1;
    return id === null || earlier ? [] : [{ body, position, sort, staff: id }];
  });

  if ('failed' in pages.partners) {
    issues.push({
      body: bodyNames.partners,
      detail: pages.partners.failed,
      email: null,
      kind: 'partners_page',
      name: 'Partners page',
      profile: null,
    });
  }

  const unreadDefences =
    'failed' in pages.defences
      ? [pages.defences.failed]
      : pages.defences.unreadable.map(
          (text) => `defences: an announcement that could not be read: ${text}`,
        );
  for (const detail of unreadDefences) {
    issues.push({
      body: bodyNames.defences,
      detail,
      email: null,
      kind: 'defences_page',
      name: 'Doctoral defences page',
      profile: null,
    });
  }

  const unreadCalendar =
    'failed' in pages.calendar
      ? [pages.calendar.failed]
      : pages.calendar.feeds.flatMap((feed) =>
          'failed' in feed ? [`${feed.cycle} cycle: ${feed.failed}`] : [],
        );
  for (const detail of unreadCalendar) {
    issues.push({
      body: bodyNames.calendar,
      detail,
      email: null,
      kind: 'calendar_page',
      name: 'Academic calendar',
      profile: null,
    });
  }

  if ('failed' in pages.repository) {
    issues.push({
      body: bodyNames.repository,
      detail: pages.repository.failed,
      email: null,
      kind: 'repository',
      name: 'UKIM repository',
      profile: null,
    });
  }

  flagTerm(pages, term, resolver);
  const consultations = consultationsOf(pages, resolver);
  const projects = projectsOf(pages, resolver);
  const allocations = allocationsOf(pages, resolver, staff);

  return {
    allocations,
    bodyMembers,
    calendar:
      'failed' in pages.calendar
        ? []
        : pages.calendar.feeds.flatMap((feed) =>
            'failed' in feed || feed.events.length === 0
              ? []
              : [
                  {
                    cycle: feed.cycle,
                    events: feed.events.map((event, index) => ({
                      ...event,
                      sort: index + 1,
                    })),
                  },
                ],
          ),
    centers,
    consultations,
    defences:
      'failed' in pages.defences
        ? null
        : pages.defences.defences.map(
            ({ candidate, date, document, mentors, title }) => {
              const linked = new Set(
                mentors.flatMap((name) => {
                  const id = resolver.match({
                    email: null,
                    name,
                    profile: null,
                  })?.staff;
                  return id === undefined ? [] : [id];
                }),
              );
              return {
                candidate,
                date,
                document,
                mentor: linked.size === 1 ? ([...linked][0] ?? null) : null,
                mentor_name: mentors.length === 0 ? null : mentors.join(', '),
                title,
              };
            },
          ),
    institutes,
    issues,
    members,
    partners:
      'failed' in pages.partners
        ? null
        : pages.partners.map((partner, index) => ({
            ...partner,
            sort: index + 1,
          })),
    profiles: profilesOf(pages, resolver),
    projects,
  };
};
