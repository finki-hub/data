import { defineOperationApp } from '@directus/extensions-sdk';

// Studio definition of the exam schedule import operation; the API side
// is exam-import.ts.
export default defineOperationApp({
  description:
    'Reads the Excel file of every exam session into exams and matches them to courses. Answer: { sessions, exams, unmatched, failed }.',
  icon: 'event_available',
  id: 'finki-hub-exam-import',
  name: 'FINKI Hub exam schedule import',
  options: [],
  overview: () => [],
});
