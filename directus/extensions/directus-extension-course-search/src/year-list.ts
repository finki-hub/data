import type { useApi } from '@directus/extensions-sdk';

import { type Ref, ref } from 'vue';
import { z } from 'zod';

import { failureText } from './failure-text.js';

const yearsSchema = z.object({ data: z.array(z.string()) });

// The academic years the Active in list offers, latest first. They are only
// a convenience: when they fail to load the list offers any year alone, the
// rest of Search works, and the error says why the list is short. A new load
// cancels the one before, so a late answer cannot overwrite a newer one.
export const useYears = (
  api: ReturnType<typeof useApi>,
  supported: Readonly<Ref<boolean>>,
) => {
  const years = ref<string[]>([]);
  const error = ref<null | string>(null);
  let request: AbortController | undefined;
  const load = async (): Promise<void> => {
    if (!supported.value) return;
    request?.abort();
    const current = new AbortController();
    request = current;
    error.value = null;
    try {
      const response = await api.get<unknown>(
        '/finki-hub-course-history/years',
        { signal: current.signal },
      );
      if (current.signal.aborted) return;
      years.value = yearsSchema.parse(response.data).data;
    } catch (error_) {
      if (current.signal.aborted) return;
      years.value = [];
      error.value = failureText('Year list', error_);
    }
  };
  const cancel = (): void => {
    request?.abort();
  };
  return { cancelYears: cancel, loadYears: load, years, yearsError: error };
};
