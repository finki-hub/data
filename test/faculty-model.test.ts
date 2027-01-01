import { describe, expect, test } from 'vitest';

import { publicReads } from '../src/data-model/access.js';
import { facultyKeys } from '../src/data-model/faculty-collections.js';
import {
  facultyImportCron,
  facultyImportFlow,
  facultyScheduleFlow,
} from '../src/flows/faculty-import.js';
import {
  findCollection,
  findField,
  keyText,
} from './data-model-test-helpers.js';

// The data model and the Flows of the faculty structure import.

describe('the faculty structure model', () => {
  test('keeps one member per institute and index by staff', () => {
    expect(facultyKeys.map(keyText)).toEqual([
      'unique institute_members (institute, staff)',
      'index institute_members (staff)',
      'unique faculty_body_members (body, staff)',
      'unique research_project_members (project, staff)',
      'index research_project_members (staff)',
      'unique teaching_allocation_courses (allocation, course)',
      'index teaching_allocation_courses (course)',
      'index teaching_allocation_staff (allocation)',
      'index teaching_allocation_staff (staff)',
    ]);
  });

  test('writes the staff columns only by the import: Studio shows them read-only', () => {
    for (const field of ['photo', 'bio']) {
      expect(findField('staff', field)).toMatchObject({ readOnly: true });
    }

    for (const collection of [
      'institutes',
      'institute_members',
      'faculty_centers',
      'faculty_body_members',
      'faculty_import_issues',
      'partners',
      'staff_consultations',
      'research_projects',
      'research_project_members',
      'teaching_allocations',
      'teaching_allocation_courses',
      'teaching_allocation_staff',
    ]) {
      expect(
        findCollection(collection).fields.every(
          (field) => field.readOnly === true,
        ),
      ).toBeTruthy();
    }
  });

  test('publishes the structure but not the import issues', () => {
    const published = publicReads.map(({ collection }) => collection);

    expect(published).toEqual(
      expect.arrayContaining([
        'institutes',
        'institute_members',
        'faculty_centers',
        'partners',
        'staff_consultations',
        'research_projects',
        'research_project_members',
        'teaching_allocations',
        'teaching_allocation_courses',
        'teaching_allocation_staff',
      ]),
    );
    expect(published).not.toContain('faculty_import_issues');
  });

  test('runs daily at 05:30 as a button and a schedule', () => {
    expect(facultyImportFlow.trigger).toBe('manual');
    expect(facultyScheduleFlow.options).toEqual({ cron: facultyImportCron });
    expect(facultyImportCron).toBe('0 30 5 * * *');
    expect(facultyImportFlow.name).toBe('Data / Import faculty structure');
    expect(facultyScheduleFlow.name).toBe(
      'Data / Import faculty structure daily',
    );
  });
});
