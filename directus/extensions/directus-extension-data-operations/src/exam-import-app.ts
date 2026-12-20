import { defineOperationApp } from '@directus/extensions-sdk';

// Studio definition of the exam schedule import operation; the API side
// is exam-import.ts.
export default defineOperationApp({
  description:
    'Adds the exam sessions of the schedules the faculty announced (or replaces their file when the exams changed), then reads the Excel file of every exam session into exams and matches them to courses. Answer: { added, replaced, sessions, exams, unmatched, failed }.',
  icon: 'event_available',
  id: 'finki-hub-exam-import',
  name: 'FINKI Hub exam schedule import',
  options: [],
  overview: () => [],
});
