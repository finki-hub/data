import { describe, expect, test } from 'vitest';

import {
  labelYear,
  newestFirst,
} from '../directus/extensions/directus-extension-course-search/src/option-order.js';

describe('course picker order', () => {
  test('reads the starting year in every way a label writes it', () => {
    expect(labelYear('Агентно-базирани системи-2024/2025/L')).toBe(2_024);
    expect(labelYear('Дигитизација / Digitization [2026-2027]')).toBe(2_026);
    expect(labelYear('Applied Cryptography-20262027-Z')).toBe(2_026);
    expect(labelYear('Microprocessor Systems Fall 2015')).toBe(2_015);
    expect(labelYear('Компјутерска графика 25-26')).toBe(2_025);
    expect(labelYear('EMT-21/22')).toBe(2_021);
    expect(labelYear('Querying Microsoft SQL Server 2014 - 2017/2018/Z')).toBe(
      2_017,
    );
    expect(labelYear('ФИНКИ')).toBeNull();
    expect(labelYear('Алгоритми и податочни структури')).toBeNull();
  });

  test('puts the newest year first, alphabetical within a year, undated last', () => {
    expect(
      newestFirst([
        'ФИНКИ',
        'Агентно-базирани системи-2020/2021/L',
        'Мултимедијални технологии-2026/2027/Z',
        'Агентно-базирани системи-2025/2026/L',
        'Applied Cryptography-20262027-Z',
        'Дигитизација / Digitization [2026-2027]',
        'ВЕЗИЛКА',
      ]),
    ).toEqual([
      'Дигитизација / Digitization [2026-2027]',
      'Мултимедијални технологии-2026/2027/Z',
      'Applied Cryptography-20262027-Z',
      'Агентно-базирани системи-2025/2026/L',
      'Агентно-базирани системи-2020/2021/L',
      'ВЕЗИЛКА',
      'ФИНКИ',
    ]);
  });

  test('keeps course names without years alphabetical', () => {
    expect(newestFirst(['Бази на податоци', 'Алгоритми'])).toEqual([
      'Алгоритми',
      'Бази на податоци',
    ]);
  });
});
