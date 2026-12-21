import { defineLayout, useApi } from '@directus/extensions-sdk';
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { z } from 'zod';

import type { MatchMode } from './criteria.js';

import { useCourseOptions } from './course-options.js';
import { failureText } from './failure-text.js';
import { pageSize } from './limits.js';
import { nameWords } from './name-match.js';
import { useNameQuery } from './name-query.js';
import CourseSearch from './search-layout.vue';
import { useGroups, useYears } from './year-list.js';

const personSchema = z.object({
  id: z.union([z.string(), z.number()]),
  Name: z.string(),
  Mail: z.string().nullish(),
  Profile_new: z.string().nullish(),
  Profile_old: z.string().nullish(),
  Courses: z.string().nullish(),
  'Courses Count': z.number().nullish(),
  matched: z.array(z.string()).default([]),
  // The students linked to the account: index number, group and theses.
  students: z
    .array(
      z.object({
        group: z.string(),
        index: z.string(),
        theses: z
          .array(
            z.object({
              kind: z.enum(['bachelor', 'master']),
              title: z.string(),
              year: z.number().nullable(),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
});
const resultsSchema = z.object({
  data: z.array(personSchema),
  total: z.number().int().min(0),
});

export type Person = z.infer<typeof personSchema>;

// The layout's state as its component reads it. The component changes
// the criteria, page and sort only through the setters, never by writing
// to the prop.
export type SearchController = {
  readonly match: MatchMode;
  readonly name: string;
  readonly include: string[];
  readonly exclude: string[];
  readonly page: number;
  readonly sort: 'Name' | 'Courses Count' | '-Courses Count';
  readonly students: boolean;
  // The group a linked student must be of; empty for any group.
  readonly group: string;
  readonly groups: string[];
  readonly groupsError: string | null;
  // The academic year a user must be active in; empty for any year.
  readonly year: string;
  // By course, the required courses only in that year.
  readonly inYear: boolean;
  readonly years: string[];
  readonly courses: string[];
  readonly people: Person[];
  readonly total: number;
  readonly pages: number;
  readonly loading: boolean;
  readonly loadingCourses: boolean;
  readonly error: string | null;
  readonly coursesError: string | null;
  readonly yearsError: string | null;
  readonly supported: boolean;
  readonly hasCriteria: boolean;
  readonly nativeCriteria: readonly string[];
  // The criteria of the search, but the page.
  readonly criteria: Record<string, unknown>;
  readonly reset: () => void;
  readonly loadCourses: () => Promise<void>;
  readonly loadYears: () => Promise<void>;
  readonly loadGroups: () => Promise<void>;
  readonly search: () => Promise<void>;
  readonly refresh: () => Promise<void>;
  readonly setMatch: (match: MatchMode) => void;
  readonly setName: (name: string) => void;
  readonly setInclude: (courses: string[]) => void;
  readonly setExclude: (courses: string[]) => void;
  readonly setPage: (page: number) => void;
  readonly setSort: (sort: SearchController['sort']) => void;
  readonly setStudents: (students: boolean) => void;
  readonly setGroup: (group: string) => void;
  readonly setYear: (year: string) => void;
  readonly setInYear: (inYear: boolean) => void;
};

const layout = defineLayout({
  id: 'finki-hub-course-search',
  name: 'Course history search',
  icon: 'person_search',
  component: CourseSearch,
  slots: { options: () => null, sidebar: () => null, actions: () => null },
  setup(props) {
    const api = useApi();
    // By course unless the user picks Moodle course names.
    const match = ref<MatchMode>('course');
    const include = ref<string[]>([]);
    // A changed name starts again at page 1.
    const { apply: applyName, name, query: nameQuery, set } = useNameQuery();
    const exclude = ref<string[]>([]);
    const people = ref<Person[]>([]);
    const page = ref(1);
    const sort = ref<SearchController['sort']>('Name');
    const students = ref(false);
    const group = ref('');
    const year = ref('');
    const inYear = ref(false);
    const total = ref(0);
    const loading = ref(false);
    const error = ref<string | null>(null);
    const supported = computed(() => props.collection === 'moodle_users');
    const courseList = useCourseOptions(api, supported, match);
    const { courses, loadCourses } = courseList;
    const yearList = useYears(api, supported);
    const groupList = useGroups(api, supported);
    let resultsRequest: AbortController | undefined;
    const criteria = computed(() => ({
      match: match.value,
      name: nameQuery.value,
      include: include.value,
      exclude: exclude.value,
      sort: sort.value,
      students: students.value,
      ...(group.value && { group: group.value }),
      ...(year.value && { inYear: inYear.value, year: year.value }),
      search: props.search,
      filter: props.filter,
    }));

    const search = async (): Promise<void> => {
      if (!supported.value) return;
      resultsRequest?.abort();
      const request = new AbortController();
      resultsRequest = request;
      loading.value = true;
      error.value = null;
      try {
        const response = await api.post<unknown>(
          '/finki-hub-course-history/search',
          { ...criteria.value, page: page.value },
          { signal: request.signal },
        );
        if (request.signal.aborted) return;
        const result = resultsSchema.parse(response.data);
        people.value = result.data;
        total.value = result.total;
      } catch (error_) {
        if (request.signal.aborted) return;
        people.value = [];
        total.value = 0;
        error.value = failureText('Search', error_);
      } finally {
        if (!request.signal.aborted) loading.value = false;
      }
    };

    const reset = (): void => {
      name.value = '';
      applyName();
      include.value = [];
      exclude.value = [];
      students.value = false;
      group.value = '';
      year.value = '';
      inYear.value = false;
      page.value = 1;
    };

    const loadLists = async (): Promise<void> => {
      await Promise.all([
        loadCourses(),
        yearList.loadYears(),
        groupList.loadGroups(),
      ]);
    };

    const refresh = async (): Promise<void> => {
      await Promise.all([loadLists(), search()]);
    };

    // A change of the criteria starts again at page 1; any change searches.
    watch(
      criteria,
      () => {
        page.value = 1;
      },
      { deep: true },
    );
    watch([criteria, page], search, { deep: true, immediate: true });
    onMounted(loadLists);
    onBeforeUnmount(() => {
      resultsRequest?.abort();
      courseList.cancelCourses();
      yearList.cancelYears();
      groupList.cancelGroups();
    });

    return {
      refresh,
      controller: reactive({
        criteria,
        match,
        name,
        include,
        exclude,
        courses,
        people,
        page,
        sort,
        students,
        group,
        groups: groupList.groups,
        groupsError: groupList.groupsError,
        year,
        inYear,
        years: yearList.years,
        total,
        loading,
        loadingCourses: courseList.loadingCourses,
        error,
        coursesError: courseList.coursesError,
        yearsError: yearList.yearsError,
        supported,
        loadCourses,
        loadYears: yearList.loadYears,
        loadGroups: groupList.loadGroups,
        search,
        reset,
        refresh,
        // A picked name means something else in the other mode, so a
        // switch clears both lists and loads the other mode's names.
        setMatch: (value: MatchMode) => {
          if (value === match.value) return;
          include.value = [];
          exclude.value = [];
          courses.value = [];
          match.value = value;
          void loadCourses();
        },
        setName: set,
        setInclude: (value: string[]) => {
          include.value = value;
        },
        setExclude: (value: string[]) => {
          exclude.value = value;
        },
        setPage: (value: number) => {
          applyName();
          page.value = value;
        },
        setSort: (value: SearchController['sort']) => {
          applyName();
          sort.value = value;
        },
        setStudents: (value: boolean) => {
          applyName();
          students.value = value;
        },
        setGroup: (value: string) => {
          applyName();
          group.value = value;
        },
        setYear: (value: string) => {
          applyName();
          year.value = value;
        },
        setInYear: (value: boolean) => {
          applyName();
          inYear.value = value;
        },
        pages: computed(() => Math.max(1, Math.ceil(total.value / pageSize))),
        hasCriteria: computed(
          () =>
            nameWords(name.value).length +
              include.value.length +
              exclude.value.length >
              0 ||
            students.value ||
            group.value !== '' ||
            year.value !== '',
        ),
        // The page header's own criteria that narrow the search too.
        nativeCriteria: computed(() => [
          ...(props.search ? ['search'] : []),
          ...(Object.keys(props.filter ?? {}).length > 0 ? ['filter'] : []),
        ]),
      }),
    };
  },
});

export default layout;
