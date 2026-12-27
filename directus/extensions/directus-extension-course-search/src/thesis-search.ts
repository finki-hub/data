import { defineLayout, useApi } from '@directus/extensions-sdk';
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue';
import { z } from 'zod';

import type { ThesisKind } from './students.js';

import { failureText } from './failure-text.js';
import { pageSize } from './limits.js';
import {
  findTheses,
  type IndexedThesis,
  indexThesis,
  isThesisCollection,
  kinds,
  readTheses,
  sources,
  thesesCsv,
  type Thesis,
  type ThesisCriteria,
  thesisYears,
} from './theses.js';
import ThesisLayout from './thesis-layout.vue';

const answer = z.object({ data: z.array(z.unknown()) });

const refused = z.object({ response: z.object({ status: z.literal(403) }) });

const noCriteria: ThesisCriteria = {
  kind: '',
  oldestFirst: false,
  person: '',
  role: '',
  text: '',
  yearFrom: '',
  yearTo: '',
};

// The layout's state as its component reads it; the component changes the
// criteria and page only through the setters.
export type ThesisController = {
  readonly criteria: ThesisCriteria;
  readonly csv: () => string;
  readonly error: null | string;
  readonly filtered: boolean;
  readonly hasCriteria: boolean;
  readonly load: () => Promise<void>;
  readonly loading: boolean;
  readonly page: number;
  readonly pages: number;
  readonly reset: () => void;
  readonly set: (change: Partial<ThesisCriteria>) => void;
  readonly setPage: (page: number) => void;
  readonly supported: boolean;
  readonly theses: Thesis[];
  readonly total: number;
  readonly years: string[];
};

const layout = defineLayout({
  component: ThesisLayout,
  icon: 'manage_search',
  id: 'finki-hub-thesis-search',
  name: 'Thesis search',
  setup(props) {
    const api = useApi();
    const all = shallowRef<IndexedThesis[]>([]);
    const criteria = ref<ThesisCriteria>(noCriteria);
    const page = ref(1);
    const loading = ref(false);
    const error = ref<null | string>(null);
    const supported = computed(() => isThesisCollection(props.collection));
    let request: AbortController | undefined;

    const readKind = async (
      kind: ThesisKind,
      signal: AbortSignal,
    ): Promise<IndexedThesis[]> => {
      const { collection, fields, students } = sources[kind];
      const read = async (path: string, names: readonly string[]) => {
        const response = await api.get<unknown>(`/items/${path}`, {
          params: { fields: names.join(','), limit: -1 },
          signal,
        });
        return answer.parse(response.data).data;
      };
      // The students are private: who may not read them searches without.
      const readStudents = async () => {
        try {
          return await read(students, [
            'thesis',
            'student.id',
            'student.index_number',
          ]);
        } catch (error_) {
          if (refused.safeParse(error_).success) return [];
          throw error_;
        }
      };
      const [rows, links] = await Promise.all([
        read(collection, fields),
        readStudents(),
      ]);
      return readTheses(kind, rows, links).map(indexThesis);
    };

    const load = async (): Promise<void> => {
      if (!supported.value) return;
      request?.abort();
      const current = new AbortController();
      request = current;
      loading.value = true;
      error.value = null;
      try {
        const read = await Promise.all(
          kinds.map((kind) => readKind(kind, current.signal)),
        );
        if (current.signal.aborted) return;
        all.value = read.flat();
      } catch (error_) {
        if (current.signal.aborted) return;
        error.value = failureText('Theses', error_);
      } finally {
        if (request === current) loading.value = false;
      }
    };

    // The page header's own search narrows by the same text.
    const found = computed(() =>
      findTheses(all.value, {
        ...criteria.value,
        text: `${criteria.value.text} ${props.search ?? ''}`,
      }),
    );
    watch(found, () => {
      page.value = 1;
    });
    onMounted(load);
    onBeforeUnmount(() => {
      request?.abort();
    });

    return {
      controller: reactive({
        criteria,
        csv: () => thesesCsv(found.value),
        error,
        filtered: computed(() => Object.keys(props.filter ?? {}).length > 0),
        hasCriteria: computed(() =>
          Object.entries(criteria.value).some(
            ([name, value]) => name !== 'oldestFirst' && value !== '',
          ),
        ),
        load,
        loading,
        page,
        pages: computed(() =>
          Math.max(1, Math.ceil(found.value.length / pageSize)),
        ),
        reset: () => {
          criteria.value = noCriteria;
        },
        set: (change: Partial<ThesisCriteria>) => {
          criteria.value = { ...criteria.value, ...change };
        },
        setPage: (value: number) => {
          page.value = value;
        },
        supported,
        theses: computed(() =>
          found.value.slice((page.value - 1) * pageSize, page.value * pageSize),
        ),
        total: computed(() => found.value.length),
        years: computed(() => thesisYears(all.value)),
      }),
      refresh: load,
    };
  },
  slots: { actions: () => null, options: () => null, sidebar: () => null },
});

export default layout;
