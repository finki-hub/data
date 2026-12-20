import { describe, expect, test } from 'vitest';

import {
  sessionLinks,
  type SessionRow,
  sessionSlug,
} from '../directus/extensions/directus-extension-data-operations/src/exams/links.js';

const june = '2025/2026 Јуни';
const juneSlug = '2025-2026-juni';

const row = (id: number, name: string, file = 'f'): SessionRow => ({
  file: { filename_download: `${file}.pdf`, id: file },
  id,
  name,
});

describe('exam session links', () => {
  test('a session name in Latin letters', () => {
    expect(sessionSlug(june)).toBe(juneSlug);
    expect(sessionSlug('2025/2026 Летен - Прв')).toBe('2025-2026-leten-prv');
    expect(sessionSlug('2024/2025 Зимски - Втор')).toBe(
      '2024-2025-zimski-vtor',
    );
    expect(sessionSlug('Ѓ Ќ Џ Ѕ Љ Њ Ж Ч Ш Ц')).toBe(
      'gj-kj-dzh-dz-lj-nj-zh-ch-sh-c',
    );
    expect(sessionSlug('  Септември!  ')).toBe('septemvri');
  });

  test('each session links its current file, its name encoded', () => {
    const links = sessionLinks([
      {
        file: { filename_download: 'Јуни 2026.xlsx', id: 'abc' },
        id: 1,
        name: june,
      },
    ]);

    expect(links.get(juneSlug)).toEqual({
      asset: `/assets/abc/${encodeURIComponent('Јуни 2026.xlsx')}`,
      filename: 'Јуни 2026.xlsx',
      name: june,
      slug: juneSlug,
    });
  });

  test('the first row keeps a shared slug; a later one gets its id', () => {
    const links = sessionLinks([
      row(7, '2025/2026 – Јуни', 'b'),
      row(3, june, 'a'),
    ]);

    expect(links.get(juneSlug)?.asset).toBe('/assets/a/a.pdf');
    expect(links.get('2025-2026-juni-7')?.asset).toBe('/assets/b/b.pdf');
  });

  test('a suffixed slug never takes the slug of another session', () => {
    const links = sessionLinks([
      row(1, june, 'a'),
      row(2, '2025/2026 Јуни 7', 'b'),
      row(7, june, 'c'),
    ]);

    expect(links.get(juneSlug)?.asset).toBe('/assets/a/a.pdf');
    expect(links.get('2025-2026-juni-7')?.asset).toBe('/assets/b/b.pdf');
    expect(links.get('2025-2026-juni-7-7')?.asset).toBe('/assets/c/c.pdf');
  });

  test('a name with no letters or digits is linked by id; a row without a file is not', () => {
    const links = sessionLinks([
      row(4, '—'),
      { file: null, id: 5, name: '2030/2031 Јуни' },
    ]);

    expect(links.keys().toArray()).toEqual(['4']);
  });
});
