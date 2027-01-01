import { z } from 'zod';

import type { DirectusRequest } from '../directus-request.js';
import type { ModelCollectionKey } from '../schema.js';

import { examScheduleFolder } from '../../directus/extensions/directus-extension-data-operations/src/exams/links.js';
import { dataModelCollectionKeys } from './collections.js';

// Who may read what without signing in: the public policy and the MCP
// read-only policy (the role of the MCP server's static token) read exactly
// these collections and fields. Everything else (the Moodle users and their
// mappings, every student outside the council, the council members' index
// numbers, the operations bookkeeping) stays private. Setup creates a
// missing read permission and sets an existing one's fields to the list
// declared here.

export type PublicRead = {
  readonly collection: ModelCollectionKey;
  // The readable fields, or every field.
  readonly fields: '*' | readonly string[];
  readonly filter?: Readonly<Record<string, unknown>>;
};

export const publicReads: readonly PublicRead[] = [
  // Not the Moodle mappings of a year.
  {
    collection: 'academic_years',
    fields: ['id', 'label', 'published', 'enrollments'],
  },
  { collection: 'academic_calendar', fields: '*' },
  { collection: 'anto_quotes', fields: '*' },
  { collection: 'bachelor_thesis_staff', fields: '*' },
  { collection: 'bachelor_thesis_stages', fields: '*' },
  { collection: 'bachelor_theses', fields: '*' },
  { collection: 'course_accreditation_staff', fields: '*' },
  { collection: 'course_curricula', fields: '*' },
  // Not the calculation's internal revision.
  {
    collection: 'course_enrollments',
    fields: ['id', 'course', 'academic_year', 'count', 'computed_at'],
  },
  { collection: 'course_equivalencies', fields: '*' },
  { collection: 'course_equivalency_members', fields: '*' },
  { collection: 'course_past_teaching', fields: '*' },
  { collection: 'course_teaching', fields: '*' },
  // Not the Moodle mappings and history lines of a course.
  {
    collection: 'courses',
    fields: [
      'id',
      'name',
      'name_en',
      'status',
      'tags',
      'curricula',
      'enrollments',
      'equivalencies',
      'assignments',
      'overview',
      'curriculum',
      'staff',
      'enrollment',
      'discord_channels',
      'abbreviation',
      'degree_cycle',
      'objectives',
      'objectives_en',
      'content',
      'content_en',
      'syllabus',
      'teaching',
      'past_teaching',
      'accreditation_staff',
      'slots',
      'slot_links',
      'allocations',
      'degree_programs',
    ],
  },
  {
    collection: 'curriculum_entries',
    fields: [
      'id',
      'generation',
      'name',
      'catalog_order',
      'url',
      'code',
      'semester',
      'prerequisites',
      'literature',
      'channel',
      'program_states',
      'equivalency_memberships',
      'course_links',
    ],
  },
  { collection: 'curriculum_entry_program_states', fields: '*' },
  {
    collection: 'curriculum_generations',
    fields: ['id', 'code', 'label', 'has_curriculum', 'published', 'programs'],
  },
  { collection: 'deans_office', fields: '*' },
  { collection: 'degree_program_courses', fields: '*' },
  { collection: 'degree_program_slots', fields: '*' },
  { collection: 'degree_programs', fields: '*' },
  { collection: 'discord_channel_courses', fields: '*' },
  { collection: 'discord_channels', fields: '*' },
  { collection: 'doctoral_dissertations', fields: '*' },
  { collection: 'exam_change_courses', fields: '*' },
  { collection: 'exam_changes', fields: '*' },
  { collection: 'exam_courses', fields: '*' },
  { collection: 'exam_rooms', fields: '*' },
  { collection: 'exam_sessions', fields: '*' },
  { collection: 'exams', fields: '*' },
  { collection: 'faculty_body_members', fields: '*' },
  { collection: 'faculty_centers', fields: '*' },
  { collection: 'institute_members', fields: '*' },
  { collection: 'institutes', fields: '*' },
  { collection: 'master_thesis_staff', fields: '*' },
  { collection: 'master_theses', fields: '*' },
  { collection: 'partners', fields: '*' },
  { collection: 'research_project_members', fields: '*' },
  { collection: 'research_projects', fields: '*' },
  { collection: 'room_aliases', fields: '*' },
  { collection: 'rooms', fields: '*' },
  { collection: 'staff', fields: '*' },
  { collection: 'staff_consultations', fields: '*' },
  { collection: 'staff_openalex_profiles', fields: '*' },
  // The student assembly by year, position and member, without index
  // numbers: an assembly listing names its members, nothing reads the
  // number, and it identifies a student in the faculty's systems.
  {
    collection: 'student_council',
    fields: ['id', 'year', 'position', 'student'],
  },
  // Council members only, by name.
  {
    collection: 'students',
    fields: ['id', 'name', 'council_memberships'],
    filter: { council_memberships: { _some: { id: { _nnull: true } } } },
  },
  { collection: 'study_programs', fields: '*' },
  { collection: 'teaching_allocation_courses', fields: '*' },
  { collection: 'teaching_allocation_staff', fields: '*' },
  { collection: 'teaching_allocations', fields: '*' },
  { collection: 'teaching_assignments', fields: '*' },
  { collection: 'timetable_lessons', fields: '*' },
  { collection: 'timetable_slot_courses', fields: '*' },
  { collection: 'timetable_slot_staff', fields: '*' },
  { collection: 'timetable_slots', fields: '*' },
  { collection: 'timetables', fields: '*' },
];

// The exam schedules are public files: only those in their folder are
// readable, so no other upload (the Moodle snapshots) ever is.
export const examScheduleFiles = {
  collection: 'directus_files',
  fields: ['id', 'filename_download', 'type', 'filesize'],
  filter: { folder: { name: { _eq: examScheduleFolder } } },
} as const;

type InstalledRead =
  | (Omit<PublicRead, 'collection'> & {
      readonly collection: 'directus_files';
    })
  | PublicRead;

// Every read setup installs: the collections, then the schedule files.
export const installedReads: readonly InstalledRead[] = [
  ...publicReads,
  examScheduleFiles,
];

// The policy and role of the MCP server's token.
export const mcpAccess = {
  icon: 'smart_toy',
  policy: 'MCP read-only',
  role: 'MCP',
} as const;

// The policy of the people who may read every collection in the app but
// change nothing. It is made by hand (its users sign in with SSO); setup
// only keeps it reading every collection of the model, so a collection
// added later is never missing from it.
export const viewerAccess = { policy: 'Viewer' } as const;

// What the Viewer policy reads: every field of every collection.
export const viewerReads: readonly PublicRead[] = dataModelCollectionKeys.map(
  (collection) => ({ collection, fields: '*' }),
);

export type AccessInstallSummary = {
  readonly created: readonly string[];
  readonly skipped: readonly string[];
  readonly updated: readonly string[];
};

const idRows = z.array(z.object({ id: z.string() }));
const policyRows = z.array(z.object({ policy: z.string() }));
const permissionRows = z.array(
  z.object({
    collection: z.string(),
    fields: z.array(z.string()).nullable().optional(),
    id: z.union([z.number(), z.string()]),
  }),
);

// Whether a permission's fields are those a read declares, in any order.
const sameFields = (
  fields: null | readonly string[] | undefined,
  read: InstalledRead,
): boolean => {
  const wanted = read.fields === '*' ? ['*'] : read.fields;
  const have = new Set(fields);
  return have.size === new Set(wanted).size && wanted.every((f) => have.has(f));
};

const firstId = async (
  request: DirectusRequest,
  path: string,
): Promise<string | undefined> => idRows.parse(await request(path))[0]?.id;

// The policy Directus applies to anonymous requests.
const publicPolicy = async (request: DirectusRequest): Promise<string> => {
  const [row] = policyRows.parse(
    await request(
      '/access?fields=policy&limit=1&filter[role][_null]=true&filter[user][_null]=true',
    ),
  );
  if (row === undefined) {
    throw new Error('Directus has no public policy');
  }
  return row.policy;
};

// The MCP policy, created with its role when missing.
const mcpPolicy = async (
  request: DirectusRequest,
  created: string[],
): Promise<string> => {
  const name = encodeURIComponent(mcpAccess.policy);
  const existing = await firstId(
    request,
    `/policies?fields=id&limit=1&filter[name][_eq]=${name}`,
  );
  if (existing !== undefined) {
    return existing;
  }
  const roleName = encodeURIComponent(mcpAccess.role);
  const role =
    (await firstId(
      request,
      `/roles?fields=id&limit=1&filter[name][_eq]=${roleName}`,
    )) ??
    z.object({ id: z.string() }).parse(
      await request('/roles', {
        body: JSON.stringify({ icon: mcpAccess.icon, name: mcpAccess.role }),
        method: 'POST',
      }),
    ).id;
  const policy = z.object({ id: z.string() }).parse(
    await request('/policies', {
      body: JSON.stringify({
        admin_access: false,
        app_access: false,
        icon: mcpAccess.icon,
        name: mcpAccess.policy,
      }),
      method: 'POST',
    }),
  ).id;
  await request('/access', {
    body: JSON.stringify({ policy, role }),
    method: 'POST',
  });
  created.push(`policy ${mcpAccess.policy}`);
  return policy;
};

const permissionOf = (policy: string, read: InstalledRead) => ({
  action: 'read',
  collection: read.collection,
  fields: read.fields === '*' ? ['*'] : [...read.fields],
  permissions: read.filter ?? {},
  policy,
  validation: {},
});

// Creates every missing public, MCP and Viewer read permission, and brings
// the fields of an existing one up to the declared list (a field the model
// gains, such as an alias, is readable once setup has run). A project
// without a Viewer policy is left without one.
export const installPublicAccess = async (
  request: DirectusRequest,
): Promise<AccessInstallSummary> => {
  const created: string[] = [];
  const skipped: string[] = [];
  const updated: string[] = [];
  const viewer = await firstId(
    request,
    `/policies?fields=id&limit=1&filter[name][_eq]=${encodeURIComponent(viewerAccess.policy)}`,
  );
  const policies: Array<{
    readonly label: string;
    readonly policy: string;
    readonly reads: readonly InstalledRead[];
  }> = [
    {
      label: 'public',
      policy: await publicPolicy(request),
      reads: installedReads,
    },
    {
      label: 'mcp',
      policy: await mcpPolicy(request, created),
      reads: installedReads,
    },
    ...(viewer === undefined
      ? []
      : [{ label: 'viewer', policy: viewer, reads: viewerReads }]),
  ];
  for (const { label, policy, reads } of policies) {
    const existing = new Map(
      permissionRows
        .parse(
          await request(
            `/permissions?fields=id,collection,fields&limit=-1&filter[policy][_eq]=${policy}&filter[action][_eq]=read`,
          ),
        )
        .map((row) => [row.collection, row]),
    );
    const missing = reads.filter(({ collection }) => !existing.has(collection));
    for (const read of reads) {
      const row = existing.get(read.collection);
      if (row === undefined) {
        created.push(`${label} ${read.collection}`);
      } else if (sameFields(row.fields, read)) {
        skipped.push(`${label} ${read.collection}`);
      } else {
        await request(`/permissions/${row.id}`, {
          body: JSON.stringify({ fields: permissionOf(policy, read).fields }),
          method: 'PATCH',
        });
        updated.push(`${label} ${read.collection}`);
      }
    }
    if (missing.length > 0) {
      await request('/permissions', {
        body: JSON.stringify(missing.map((read) => permissionOf(policy, read))),
        method: 'POST',
      });
    }
  }
  return { created, skipped, updated };
};
