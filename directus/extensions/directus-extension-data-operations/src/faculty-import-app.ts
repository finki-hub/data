import { defineOperationApp } from '@directus/extensions-sdk';

// Studio definition of the faculty structure import operation; the API side
// is faculty-import.ts.
export default defineOperationApp({
  description:
    'Imports the faculty structure and staff profiles from finki.ukim.mk, the research projects from proekti.finki.ukim.mk, the teaching allocation from raspredelba.finki.ukim.mk, and the doctoral dissertations from the UKIM repository. Answer: { allocations, bios, calendar, centers, consultations, council, defences, dissertations, institutes, issues, members, photos, projects, syllabi, unmatched }.',
  icon: 'account_tree',
  id: 'finki-hub-faculty-import',
  name: 'FINKI Hub faculty structure import',
  options: [],
  overview: () => [],
});
