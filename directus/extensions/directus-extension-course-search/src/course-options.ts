import type { useApi } from '@directus/extensions-sdk';

import { type Ref, ref } from 'vue';
import { z } from 'zod';

import type { MatchMode } from './criteria.js';

import { failureText } from './failure-text.js';

const optionsSchema = z.object({ data: z.array(z.string()) });

// The names the course pickers offer in the current match mode. A new load
// cancels the one before, so a late answer cannot overwrite a newer one.
export const useCourseOptions = (
  api: ReturnType<typeof useApi>,
  supported: Readonly<Ref<boolean>>,
  match: Readonly<Ref<MatchMode>>,
) => {
  const courses = ref<string[]>([]);
  const loading = ref(false);
  const error = ref<null | string>(null);
  let request: AbortController | undefined;
  const load = async (): Promise<void> => {
    if (!supported.value) return;
    request?.abort();
    const current = new AbortController();
    request = current;
    loading.value = true;
    error.value = null;
    try {
      const response = await api.get<unknown>(
        '/finki-hub-course-history/options',
        { params: { match: match.value }, signal: current.signal },
      );
      if (!current.signal.aborted)
        courses.value = optionsSchema.parse(response.data).data;
    } catch (error_) {
      if (current.signal.aborted) return;
      error.value = failureText('Course list', error_);
    } finally {
      if (!current.signal.aborted) loading.value = false;
    }
  };
  const cancel = (): void => {
    request?.abort();
  };
  return {
    cancelCourses: cancel,
    courses,
    coursesError: error,
    loadCourses: load,
    loadingCourses: loading,
  };
};
