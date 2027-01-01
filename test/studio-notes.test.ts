import { describe, expect, test } from 'vitest';

import {
  dataModelCollections,
  findModelCollection,
} from '../src/data-model/collections.js';
import { toCollectionPayload } from '../src/data-model/install.js';
import { presentationFieldPatches } from '../src/data-model/presentation/fields.js';
import { fieldGroups } from '../src/data-model/presentation/groups.js';
import { folders } from '../src/data-model/presentation/navigation.js';
import { presetDefinitions } from '../src/data-model/presentation/presets.js';
import { aliasesFor } from '../src/data-model/relations.js';
import { effectiveFieldMeta } from './presentation-test-helpers.js';

// The Studio notes: only where a label cannot carry a rule, each one or two
// short sentences. Every other collection, field, alias, presentation and
// group note is gone. A sidebar folder has no note at all (`Folder`
// declares none; presentation.test.ts checks the folder bodies).

// The model fields and aliases of a collection, in installation order.
const fieldsOf = (collection: string): readonly string[] => {
  const model = findModelCollection(collection);
  return model === undefined
    ? []
    : [
        ...model.fields.map(({ field }) => field),
        ...aliasesFor(model.collection).map(({ alias }) => alias.field),
      ];
};

// Every note a fresh project shows, as `<place>: <note>` in model order:
// the collection's, then each field's and alias's (the installer's meta
// with the presentation patch over it), then each form group's.
const declaredNotes = (): readonly string[] =>
  dataModelCollections.flatMap((model) => {
    const { collection } = model;
    const { meta } = toCollectionPayload(model);
    return [
      ...(meta.note === undefined ? [] : [`${collection}: ${meta.note}`]),
      ...fieldsOf(collection).flatMap((field) => {
        const { note } = effectiveFieldMeta(collection, field);
        return typeof note === 'string'
          ? [`${collection}.${field}: ${note}`]
          : [];
      }),
      ...fieldGroups
        .filter((group) => group.collection === collection)
        .flatMap(({ field, note }) =>
          note === undefined ? [] : [`${collection} group ${field}: ${note}`],
        ),
    ];
  });

const remainingNotes = [
  'courses.status: All professors publishes "Сите професори" as professors.',
  'courses.pattern_mappings: A new course gets <name>- with the default year pattern. A renamed course keeps its mappings; a new Moodle name needs its own pattern.',
  'staff.finki: Off for other faculties, visiting professors and external collaborators: they stay active unless there is a reason not to.',
  'staff.email: Leave empty when the address is not known; never guess one.',
  "staff.doctoral_mentor: Accredited to mentor doctoral students, as the faculty's list of accredited mentors names them.",
  "staff.photo: The address of the photo on the faculty's site; empty when the profile only has the faculty's default image.",
  'discord_channels.chat_channel_id: The Discord ID of the #чет channel this role opens on the FINKI Hub server.',
  'discord_channels.materials_channel_id: The Discord ID of the #материјали channel this role opens; empty when there is none.',
  'exam_sessions.file: The PDF or Excel schedule, published under its file name.',
  'curriculum_entries.code: The digit after L is the level: F18L3W055 is level 3. 2011 (ETF061Z01) and 2013 (CSEW505) codes have none.',
  "curriculum_entries.channel: Published as channel. Independent of the course's Discord channel.",
  "curriculum_entries.program_states: Programs of the entry's generation; locked until a generation is set. The fields below State edit the program itself.",
  "course_curricula.entry: Entries of the row's generation only; locked until a generation is set.",
  "curriculum_generations.code: Prefixes the generation's keys in courses.json, such as 2023-name.",
  'curriculum_generations.has_curriculum: Off for a generation known only from equivalency labels, such as 2013.',
  "study_programs.code: Names the program's state key in courses.json, such as 2023-state-kn.",
  'degree_programs.code: As finki.ukim.mk names the program, such as KN23_3.',
  'degree_programs.accreditation: The year of the accreditation, such as 2023.',
  'degree_programs.active: Off for a program of a deactivated accreditation, such as 2013.',
  'degree_programs.language: Only when an official page states it.',
  'degree_programs.title: The title awarded on completion, as the program page writes it.',
  'degree_programs.ects: The credits the program awards in total.',
  'degree_programs.description: In the language the program page has it.',
  'degree_programs.rules: Course counts, elective limits and extracurricular credits, as the program page states them.',
  "degree_programs.learning_outcomes: The program's specific qualification descriptors as its accreditation states them, in the program's language: each descriptor type on a line ending in a colon, its items below as lines starting with '- ', types separated by a blank line.",
  'degree_programs.curriculum_program: The curriculum column whose course states apply; first cycle only.',
  'degree_program_courses.code: As the program page lists it, such as DCS-Z-02.',
  'degree_program_courses.semester: Of a mandatory course; the recommended one of an elective.',
  'degree_program_courses.group: Empty for a mandatory course.',
  'degree_program_courses.group_name: As the program page names the group.',
  'degree_program_courses.requires: As the program page writes them.',
  "course_equivalency_members.entry: Entries of the row's generation only; locked until a generation is set.",
  'moodle_import_rows: Written only by the Moodle snapshot import; nothing else reads it.',
  'moodle_course_entries.first_seen: When the history index first created this line.',
  'moodle_course_entries.mappings: A Moodle course link replaces every pattern for this Moodle course.',
  'moodle_left_uncounted: Moodle courses named like a course that are another one; Needs attention stops listing them.',
  'moodle_pattern_mappings.pattern: Regular expression tested against each Moodle course name; ^ matches the start of the name.',
  'moodle_pattern_mappings.year_pattern: Group start or end captures the year the academic year starts or ends, in 2 or 4 digits (2 digits mean 20xx). A line without such a year is not counted.',
  "moodle_pattern_mappings.only_in_year: Counts the pattern only in this year, in place of the course's all-years mappings there.",
  'data_operations.claim_heartbeat_at: A stale heartbeat releases the claim as abandoned.',
  'data_operations.import_backup_file: Kept until deleted by hand.',
  'data_operations.import_promoted_fingerprint: Active rows that no longer match it were changed outside the snapshot import.',
  'data_operations group failure: Kept after later successes; blocks processing while the source and Flows are at its revision.',
  'timetables.main: The last timetable of its semester; only main timetables count.',
  'timetables.recent: One of the six latest main timetables, the three years courses.json reads its teaching staff from.',
  'timetables.checked_at: Every successful import sets it on each listed timetable; the host alerts when it gets old.',
  'timetable_lessons.subject: As the timetable names it, without the class type.',
  'timetable_lessons.kind: п lecture, ав exercises; empty before summer 2022/23.',
  "course_past_teaching.academic_year: A year no timetable lists the course in. The professor is in the course's Moodle page in at least 4 of the 5 years around it, or in all 3 it ran (about 97% right).",
  'timetable_slots.subject: As the timetable names it, without the class type.',
  'timetable_slots.course: Empty when the subject stands for no course or for several.',
  'timetable_slots.day: 1 Monday to 5 Friday.',
  'timetable_slots.teachers: As the timetable names them.',
  'timetable_slots.groups: The timetable classes that attend, such as 4г-СИИС.',
  'timetable_slots.classroom: As the timetable names the room.',
  'timetable_slot_staff.teacher: As the timetable names them.',
  'course_aliases.name: As the timetables name the subject, without the class type. A combined slot takes one row per course.',
  'course_aliases.course: Empty: the name is ignored.',
  'staff_aliases.staff: Empty: the name is ignored, such as a demonstrator slot.',
  'timetable_staff_names.name: Such as Демонстратор 1. It goes before the same name in Staff names, in this timetable only.',
  'timetable_staff_names.note: What shows who it is.',
  'staff_openalex_profiles.openalex_id: The author id, such as A5026548328. A staff member can have several.',
  'staff_openalex_profiles.written_name: Empty: every FINKI paper of the profile counts. Set for a profile that mixes people: only papers written this way count.',
  'room_aliases.room: Empty: the name is ignored, such as online.',
  'exams.title: As the schedule names the exam.',
  'exams.subject: The title without its notes in parentheses; matched to courses.',
  'exams.course: Empty when the subject stands for no course or for several.',
  'exams.date: YYYY-MM-DD; empty for an exam by arrangement.',
  'exams.rooms: As the schedule heads them, joined with commas; matched to rooms in exam_rooms.',
  'exams.by_arrangement: Listed under "По договор": no day, time or room.',
  'exam_rooms.name: As the schedule heads the room.',
  'exam_changes.subject: The title without its notes in parentheses; matched to courses.',
  'exam_changes.date_before: YYYY-MM-DD; empty for an added exam and one by arrangement.',
  'exam_changes.date: YYYY-MM-DD; empty for a removed exam and one by arrangement.',
  'exam_changes.changed_at: When the new schedule was imported.',
  'bachelor_theses.status: The step the thesis is at, as the faculty system names it.',
  'bachelor_theses.staff: The student, where they teach or taught at the faculty: matched by name when they graduated shortly before and no namesake is possible.',
  'bachelor_theses.submitted: YYYY-MM-DD.',
  'bachelor_theses.year: The year it was submitted, for grouping.',
  'bachelor_theses.file_id: The id theses-listing downloads the document by.',
  'bachelor_theses.imported_at: Every import replaces every thesis; the host alerts when it gets old.',
  'bachelor_thesis_staff.name: As the thesis names the staff member; the public thesis files publish the staff name instead.',
  "bachelor_thesis_staff.year: The thesis's year, for grouping.",
  'bachelor_thesis_stages.submitted: YYYY-MM-DD.',
  'bachelor_thesis_stages.status: The step the thesis was at, as the faculty system names it.',
  'bachelor_thesis_stages.since: YYYY-MM-DD, the day an import first saw the thesis at the step; empty for the first step recorded.',
  'master_theses.status: The step the thesis is at, as the faculty system names it.',
  'master_theses.staff: The student, where they teach or taught at the faculty, matched by name.',
  "master_theses.matched_index: The student's index number where the faculty gives only the name, found by matching the name: likely, not confirmed by the faculty.",
  'master_theses.presented: YYYY-MM-DD; empty until it is set.',
  'master_theses.year: The year it was defended, for grouping.',
  'master_theses.file_id: The id theses-listing downloads the document by.',
  'master_theses.imported_at: Every import replaces every thesis; the host alerts when it gets old.',
  'master_thesis_staff.name: As the thesis names the staff member; the public thesis files publish the staff name instead.',
  "master_thesis_staff.year: The thesis's year, for grouping.",
  'doctoral_dissertations.staff: The candidate, where they teach or taught at the faculty. The faculty structure import fills it when one staff member has the same name.',
  'doctoral_dissertations.title: As the defence announcement writes it; empty when none is known.',
  'doctoral_dissertations.program: The doctoral program as the faculty names it: Информатика or Компјутерски науки и инженерство.',
  'doctoral_dissertations.mentor_name: As the faculty names the mentor.',
  'doctoral_dissertations.presented: YYYY-MM-DD, or YYYY when only the year is known.',
  'doctoral_dissertations.year: The year it was defended, for grouping.',
  'doctoral_dissertations.abstract: As the UKIM repository gives it.',
  "doctoral_dissertations.repository: The dissertation's page in the UKIM repository.",
  'doctoral_dissertations.document: The full text (PDF), from the UKIM repository or the defence announcement.',
  "institutes.head: As the management board (Деканатска управа) page names the head of the institute; the institute's own page can disagree.",
  'institutes.imported_at: Every import replaces the structure; the host alerts when it gets old.',
  'academic_calendar.starts: YYYY-MM-DD, the first day.',
  'academic_calendar.ends: YYYY-MM-DD, the last day (included).',
  'staff_consultations.day: 1 Monday to 7 Sunday.',
  'staff_consultations.place: As the profile page names the room; empty when online only.',
  'staff_consultations.online: It can be attended online.',
  'research_projects.funder: Who gives the grant.',
  'research_projects.changed: YYYY-MM-DD, the day the projects site last changed it.',
  'research_project_members.staff: Empty for someone who is not in Staff.',
  'teaching_allocations.subject: As the allocation site names it.',
  'teaching_allocations.semester: As the allocation site names it: 2026-27-W.',
  'teaching_allocations.first_time: How many take it for the first time, as the site counts them; empty when it does not say.',
  'teaching_allocation_staff.staff: Empty while the allocation names no one: Демонстратор 1, Индустрија 1.',
  'teaching_allocation_staff.lectures: Groups, a part of one when it is shared.',
  'teaching_allocation_staff.exercises: Groups, a part of one when it is shared.',
  'teaching_allocation_staff.labs: Groups, a part of one when it is shared.',
  'student_moodle_links.moodle_user: Empty while the student waits for a person, or has no account.',
  'student_moodle_links.match: How the account was found, or why the student has none yet.',
  "student_moodle_links.score: How well the account's years fit the index number: up to 5 when the year it was made and the year its course history starts both match.",
  "student_moodle_links.candidates: The accounts that could be the student's, best first. Add a manual link to settle it.",
  'student_moodle_links.last_profile: The profile number of the account linked now, or of the last one. A student without an account who had one is listed in Needs attention.',
  'student_moodle_overrides.moodle_id: The number at the end of the profile link on courses.finki.ukim.mk (profile.php?id=…). Empty: the student has no account.',
  "student_moodle_overrides.shared: Tick it when this is one person's second index number: the other one keeps the account. Unticked, the account is taken from whoever the matching gave it to.",
  'student_moodle_overrides.note: What shows the account is theirs, so someone else can check it.',
  "staff_moodle_links.moodle_user: The courses in its history are those the person was in, not proof that they taught them. To fix a wrong or missing account, set the staff member's Moodle profile.",
  'master_thesis_students.student: Empty while the thesis waits for a person, or no student record carries the name.',
  "master_thesis_students.match: How the student was found: the thesis's index number, or the name with the index number's year 1 to 4 years before the defence; several are told apart by master's courses in Moodle, their own bachelor's theses, or (a hint only) their bachelor's mentor. Name only: the one student of the name who enrolled before the defence, often by their bachelor's index number.",
  'master_thesis_students.candidates: The students that could be the one, with their index number and group. Add a manual thesis student to settle it.',
  'bachelor_thesis_students.student: Empty while several students fit, or no student record carries the name.',
  "bachelor_thesis_students.match: How the student was found: the thesis's index number, or the name with the index number's year 2 to 10 years before the submission; a student with another bachelor's thesis of their own is not its student.",
  'bachelor_thesis_students.candidates: The students that could be the one, with their index number and group. Add a manual bachelor thesis student to settle it.',
  'doctoral_dissertation_students.student: Empty while several students fit, or no doctoral or master student carries the name.',
  "doctoral_dissertation_students.match: How the student was found: the doctoral student of the name (0 as the index number's third digit) who enrolled before the defence, the only one with a similar name, or else the master's student of the name who enrolled at least 3 years before it.",
  'doctoral_dissertation_students.candidates: The students that could be the one, with their index number and group.',
  'student_earlier_records.match: The same Moodle account, or the only earlier student of the name, who defended a thesis before the later index number (about 95% are right).',
  "master_thesis_student_overrides.student_name: As the master's thesis gives it, in any word order; every thesis of the name whose index number finds no student sharing a word of it.",
  'master_thesis_student_overrides.student: Empty: no student record is theirs.',
  "bachelor_thesis_student_overrides.student_name: As the bachelor's thesis gives it, in any word order; every thesis of the name whose index number finds no student sharing a word of it.",
  'bachelor_thesis_student_overrides.student: Empty: no student record is theirs.',
];

// Every Studio name, note and template of the model and the presentation,
// by place: collections with their fields, aliases and choices, the field
// patches, form groups, sidebar folders and every bookmark.
const studioTexts = (): ReadonlyArray<readonly [string, unknown]> => [
  ...dataModelCollections.map(
    (model) => [model.collection, toCollectionPayload(model)] as const,
  ),
  ...presentationFieldPatches.map(
    (patch) => [`${patch.collection}.${patch.field}`, patch.meta] as const,
  ),
  ...fieldGroups.map(
    (group) => [`${group.collection} group ${group.field}`, group] as const,
  ),
  ...folders.map((folder) => [`folder ${folder.collection}`, folder] as const),
  ...presetDefinitions.map(
    (preset) =>
      [`preset ${preset.collection} ${preset.bookmark ?? ''}`, preset] as const,
  ),
];

const saysReview = /review/iu;

describe('the Studio notes', () => {
  test('are exactly the short notes a label cannot carry', () => {
    // Each patch is on a model field or alias, so its note is read above.
    expect(
      presentationFieldPatches
        .filter(
          ({ collection, field }) => !fieldsOf(collection).includes(field),
        )
        .map(({ collection, field }) => `${collection}.${field}`),
    ).toEqual([]);
    expect(declaredNotes()).toEqual(remainingNotes);
  });

  test('never say review, nor does any label, template, group, folder or bookmark name', () => {
    expect(
      studioTexts()
        .filter(([, text]) => saysReview.test(JSON.stringify(text)))
        .map(([place]) => place),
    ).toEqual([]);
  });
});
