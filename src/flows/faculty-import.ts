import { flowFamilyCodes, type FlowTemplate } from './flow-template.js';
import { importFlows } from './import-flows.js';

// The faculty structure import family: the button on the Data operations
// dashboard and the daily schedule, both running the import operation.

// Daily at 05:30 (the schedule's six-field cron, seconds first), after the
// thesis import.
export const facultyImportCron = '0 30 5 * * *';

const does =
  'Imports the faculty structure and staff profiles from finki.ukim.mk, the research projects from proekti.finki.ukim.mk, the teaching allocation from raspredelba.finki.ukim.mk, and the doctoral dissertations from the UKIM repository';

export const [facultyImportFlow, facultyScheduleFlow] = importFlows({
  answers: [
    'allocations',
    'bios',
    'calendar',
    'centers',
    'consultations',
    'council',
    'defences',
    'dissertations',
    'institutes',
    'issues',
    'members',
    'photos',
    'projects',
    'unmatched',
  ],
  confirmation: 'Import the faculty structure now?',
  cron: facultyImportCron,
  does,
  failure: {
    code: 'FACULTY_IMPORT_FAILED',
    message: 'Faculty structure import failed: {{ import.message }}',
  },
  family: flowFamilyCodes.faculty,
  fields: [],
  icon: 'account_tree',
  manualOptions: {},
  name: 'Data / Import faculty structure',
  note: 'Replaces the institutes, their members, the centers, the academic calendar, the consultation hours of staff, the research projects, the teaching allocation and the import issues, sets the photo, biography and council flag of staff, and adds the doctoral dissertations from the UKIM repository',
  operation: 'finki-hub-faculty-import',
  scheduleDoes: `${does} every day at 05:30`,
  scheduleOptions: {},
  stepLabel: 'Import the faculty structure',
});

export const facultyImportFlows: readonly FlowTemplate[] = [
  facultyImportFlow,
  facultyScheduleFlow,
];
