import type { useApi } from '@directus/extensions-sdk';

import { describe, expect, test } from 'vitest';
import { ref } from 'vue';

import { useYears } from '../directus/extensions/directus-extension-course-search/src/year-list.js';

type Api = ReturnType<typeof useApi>;

// An API whose answers the test settles one by one, in any order.
const pendingApi = () => {
  const calls: Array<{
    reject: (error: unknown) => void;
    resolve: (data: unknown) => void;
  }> = [];
  const api = {
    get: async (_url: string, options: { signal: AbortSignal }) =>
      new Promise((resolve, reject) => {
        calls.push({
          reject,
          resolve: (data) => {
            resolve({ data });
          },
        });
        options.signal.addEventListener('abort', () => {
          reject(new Error('canceled'));
        });
      }),
  } as unknown as Api;
  return { api, calls };
};

describe('Search year list', () => {
  test('names a failed load, then clears it on a successful retry', async () => {
    const { api, calls } = pendingApi();
    const { loadYears, years, yearsError } = useYears(api, ref(true));

    const failed = loadYears();
    calls[0]?.reject(new Error('Network Error'));
    await failed;

    expect(years.value).toStrictEqual([]);
    expect(yearsError.value).toBe('Year list failed: no response');

    const retried = loadYears();
    calls[1]?.resolve({ data: ['2025/26', '2024/25'] });
    await retried;

    expect(years.value).toStrictEqual(['2025/26', '2024/25']);
    expect(yearsError.value).toBeNull();
  });

  test('keeps the newer answer when an older load fails late', async () => {
    const { api, calls } = pendingApi();
    const { loadYears, years, yearsError } = useYears(api, ref(true));

    const older = loadYears();
    const newer = loadYears();
    calls[1]?.resolve({ data: ['2025/26'] });
    await Promise.all([older, newer]);

    expect(years.value).toStrictEqual(['2025/26']);
    expect(yearsError.value).toBeNull();
  });

  test('names an answer of another shape', async () => {
    const { api, calls } = pendingApi();
    const { loadYears, yearsError } = useYears(api, ref(true));

    const load = loadYears();
    calls[0]?.resolve({ data: [2_025] });
    await load;

    expect(yearsError.value).toBe('Year list failed: invalid response');
  });

  test('loads nothing outside Moodle users', async () => {
    const { api, calls } = pendingApi();
    const { loadYears, yearsError } = useYears(api, ref(false));

    await loadYears();

    expect(calls).toHaveLength(0);
    expect(yearsError.value).toBeNull();
  });
});
