// The vocabularies of the faculty structure import, declared once: the data
// model (src/data-model/faculty-collections.ts) and the import read them
// from here. Pure: it imports nothing.

// Where the faculty publishes its structure and staff profiles.
export const defaultFacultySite = 'https://finki.ukim.mk';

// The bodies of the structure page, each a page under this path of the
// site.
export const structurePath = '/za-nas/rakovodstvo-i-organizacija/';
export const deanPagePath = `${structurePath}dekanatska-uprava/`;
export const councilPagePath = `${structurePath}nastavno-nauchen-sovet/`;
export const institutesPagePath = `${structurePath}instituti-i-centri/instituti/`;
export const centersPagePath = `${structurePath}instituti-i-centri/centri/`;

// The partners portal: every partner company and institution, grouped by the
// tier of its memorandum. An internship counts only at a partner registered
// here; the partners page of finki.ukim.mk lags behind it.
export const partnersPageUrl = 'https://partneri.finki.ukim.mk/partners';

// The faculty's public site of research projects: a paged list, and a page
// per project.
export const projectsSite = 'https://proekti.finki.ukim.mk';
export const projectListUrl = (page: number): string =>
  `${projectsSite}/public/projects?pageNum=${String(page)}`;
export const projectUrl = (id: number): string =>
  `${projectsSite}/project/${String(id)}`;

// The faculty's public site of who teaches what: a list of the latest
// semesters, and a page per semester.
export const allocationsSite = 'https://raspredelba.finki.ukim.mk';
export const allocationListUrl = `${allocationsSite}/`;
export const allocationUrl = (id: string): string =>
  `${allocationsSite}/allocation/${id}`;

export const projectRoles = ['coordinator', 'member'] as const;

export type ProjectRole = (typeof projectRoles)[number];

// The doctoral studies page's tab of announced public defences of doctoral
// dissertations.
export const defencesPagePath =
  '/studii-2/vidovi-studii/doktorski-studii/javni-odbrani-na-doktorski-disertacii/';

// The academic calendar page: a tab per cycle of study, each linking the
// faculty's published Outlook calendar of that cycle as an ICS feed.
export const calendarPagePath =
  '/studii-2/akademski-resursi-i-raspored/akademski-kalendar/';

// Where the faculty publishes its calendars: a feed the page links
// elsewhere is not read.
export const calendarFeedPrefix = 'https://outlook.office365.com/owa/calendar/';

export const calendarCycles = ['first', 'second'] as const;

export type CalendarCycle = (typeof calendarCycles)[number];

// The cycle of each tab of the calendar page, by its slug.
export const calendarTabs: Readonly<Record<string, CalendarCycle>> = {
  'prv-ciklus-studii': 'first',
  'vtor-ciklus-studii': 'second',
};

// The UKIM repository (DSpace), whose dissertation collections hold the
// doctoral dissertations defended at the faculty, with their full text:
// those before the Doctoral School and those of it. The faculty's own list
// of defended dissertations starts in 2019.
export const defaultRepositorySite = 'https://repository.ukim.mk';
export const dissertationCollections = [
  '94452d4b-9a55-4f49-8267-1d1bf3570cf1',
  'f22c3bad-a210-4110-8553-bee9b40fcb8a',
] as const;

// The tiers of the partners, in the page's order.
export const partnerTiers = [
  'supported_by',
  'gold',
  'silver',
  'basic',
  'startup',
  'public_institution',
  'ngo',
  'industrial',
] as const;

export type PartnerTier = (typeof partnerTiers)[number];

// The tier of each group after the sponsors, by the group's heading.
export const partnerGroups: ReadonlyMap<string, PartnerTier> = new Map([
  ['Златни партнери', 'gold'],
  ['Јавни институции', 'public_institution'],
  ['Невладини организации', 'ngo'],
  ['Партнери', 'basic'],
  ['Соработници од индустрија', 'industrial'],
  ['Сребрени партнери', 'silver'],
  ['Стартап', 'startup'],
]);

// The kinds of attention the import records for the dashboard.
export const issueKinds = [
  'allocations_page',
  'calendar_page',
  'consultations',
  'deans_office',
  'defences_page',
  'missing_syllabus',
  'partners_page',
  'projects_page',
  'repository',
  'unmatched_person',
] as const;

export type IssueKind = (typeof issueKinds)[number];

// The bodies whose current members the import keeps, in faculty_body_members.
export const facultyBodies = ['management_board', 'council'] as const;

export type FacultyBody = (typeof facultyBodies)[number];

// The names the import gives the bodies it reads, as the dashboard lists
// them.
export const bodyNames = {
  allocations: 'Teaching allocation',
  calendar: 'Academic calendar',
  centers: 'Centers',
  consultations: 'Consultation hours',
  council: 'Teaching and research council',
  curricula: 'Curricula',
  dean: 'Management board',
  defences: 'Doctoral defences',
  institutes: 'Institutes',
  partners: 'Partners',
  projects: 'Research projects',
  repository: 'UKIM repository',
} as const;

export type BodyName = (typeof bodyNames)[keyof typeof bodyNames];

// Where the site serves a course's syllabus, the code last: /subject/F18L3W043.
export const syllabusPath = '/subject/';

// FINKI's placeholder for a profile without a photo; never stored.
export const defaultPhotoName = 'finki-default-featured-image';
