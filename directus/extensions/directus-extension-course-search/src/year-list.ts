import type { useApi } from '@directus/extensions-sdk';

import { type Ref, ref } from 'vue';
import { z } from 'zod';

import { failureText } from './failure-text.js';

const namesSchema = z.object({ data: z.array(z.string()) });

// A list of names a narrowing offers: the academic years of Active in,
// latest first, and the groups of Group. They are only a convenience: when
// a list fails to load it offers "any" alone, the rest of Search works, and
// the error says why the list is short. A new load cancels the one before,
// so a late answer cannot overwrite a newer one.
const useNameList = (
  api: ReturnType<typeof useApi>,
  supported: Readonly<Ref<boolean>>,
  { path, what }: { readonly path: string; readonly what: string },
) => {
  const names = ref<string[]>([]);
  const error = ref<null | string>(null);
  let request: AbortController | undefined;
  const load = async (): Promise<void> => {
    if (!supported.value) return;
    request?.abort();
    const current = new AbortController();
    request = current;
    error.value = null;
    try {
      const response = await api.get<unknown>(path, {
        signal: current.signal,
      });
      if (current.signal.aborted) return;
      names.value = namesSchema.parse(response.data).data;
    } catch (error_) {
      if (current.signal.aborted) return;
      names.value = [];
      error.value = failureText(what, error_);
    }
  };
  const cancel = (): void => {
    request?.abort();
  };
  return { cancel, error, load, names };
};

export const useYears = (
  api: ReturnType<typeof useApi>,
  supported: Readonly<Ref<boolean>>,
) => {
  const { cancel, error, load, names } = useNameList(api, supported, {
    path: '/finki-hub-course-history/years',
    what: 'Year list',
  });
  return {
    cancelYears: cancel,
    loadYears: load,
    years: names,
    yearsError: error,
  };
};

export const useGroups = (
  api: ReturnType<typeof useApi>,
  supported: Readonly<Ref<boolean>>,
) => {
  const { cancel, error, load, names } = useNameList(api, supported, {
    path: '/finki-hub-course-history/groups',
    what: 'Group list',
  });
  return {
    cancelGroups: cancel,
    groups: names,
    groupsError: error,
    loadGroups: load,
  };
};
