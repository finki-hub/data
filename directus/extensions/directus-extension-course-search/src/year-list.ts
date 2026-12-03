import type { useApi } from '@directus/extensions-sdk';

import { type Ref, ref } from 'vue';
import { z } from 'zod';

const yearsSchema = z.object({ data: z.array(z.string()) });

// The academic years the Active in list offers, latest first. They are only
// a convenience: when they fail to load the list offers any year alone and
// the rest of Search works.
export const useYears = (
  api: ReturnType<typeof useApi>,
  supported: Readonly<Ref<boolean>>,
) => {
  const years = ref<string[]>([]);
  const load = async (): Promise<void> => {
    if (!supported.value) return;
    try {
      const response = await api.get<unknown>(
        '/finki-hub-course-history/years',
      );
      years.value = yearsSchema.parse(response.data).data;
    } catch {
      years.value = [];
    }
  };
  return { load, years };
};
