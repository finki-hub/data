import { defineOperationApp } from '@directus/extensions-sdk';

// Studio definition of the faculty structure import operation; the API side
// is faculty-import.ts.
export default defineOperationApp({
  description:
    'Imports the faculty structure and staff profiles from finki.ukim.mk. Answer: { bios, calendar, centers, council, defences, institutes, issues, members, photos, syllabi, unmatched }.',
  icon: 'account_tree',
  id: 'finki-hub-faculty-import',
  name: 'FINKI Hub faculty structure import',
  options: [],
  overview: () => [],
});
