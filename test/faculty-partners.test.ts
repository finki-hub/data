import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import { UnrecognizedPageError } from '../directus/extensions/directus-extension-data-operations/src/faculty/html.js';
import { parsePartners } from '../directus/extensions/directus-extension-data-operations/src/faculty/parse.js';

// The partners portal, read by the faculty structure import. The fixture is
// an excerpt of the page: the sponsor's logo, two tiers of cards, one without
// a site, and the list of industry collaborators.
const partnersPage =
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
  readFileSync(
    new URL('fixtures/faculty/partneri.html', import.meta.url),
    'utf8',
  );

describe('the partners portal', () => {
  test('reads the partners of each tier in page order, with the site each links', () => {
    expect(parsePartners(partnersPage)).toEqual([
      { name: 'A1', tier: 'supported_by', website: 'https://a1.mk' },
      { name: 'ЛОКА СЕРВИСЕС', tier: 'gold', website: 'https://loka.com' },
      {
        name: 'Основен кривичен суд Скопје',
        tier: 'public_institution',
        website: null,
      },
      {
        name: 'Агенција за администрација',
        tier: 'public_institution',
        website: 'https://aa.mk/',
      },
      { name: 'Пабау ДОО', tier: 'industrial', website: 'https://pabau.com' },
      { name: 'ПРОТОНСОН ДОО Скопје', tier: 'industrial', website: null },
    ]);
  });

  test('reads cards, groups and tier labels that have other classes too', () => {
    const styled = partnersPage
      .replace('class="card border-0"', 'class="featured card border-0"')
      .replaceAll('class="view-header mt-3"', 'class="mt-3 view-header"')
      .replace('class="tag"', 'class="tag gold"')
      .replace('href="https://aa.mk/"', 'href=" https://aa.mk/ "');

    expect(parsePartners(styled)).toEqual(parsePartners(partnersPage));
  });

  test.each([
    ['no <main', '<div>no partners</div>'],
    ['partners: no sponsors', '<main>no partners</main>'],
    [
      'partners: sponsor without a site',
      partnersPage.replace('https://a1.mk', '#'),
    ],
    [
      'partners: no groups',
      partnersPage.replaceAll('view-header', 'group-header'),
    ],
    [
      'partners: unknown group Платинести партнери',
      partnersPage.replace('Златни партнери', 'Платинести партнери'),
    ],
    [
      'partners: Златни партнери has no partners',
      partnersPage.replaceAll('class="card border-0"', 'class="tile"'),
    ],
    [
      'partners: Златни партнери partner without name',
      partnersPage.replace('>ЛОКА СЕРВИСЕС<', '><'),
    ],
    [
      'partners: no partner links a site',
      partnersPage.replaceAll(/href="(?!https:\/\/a1)/gu, 'data-href="'),
    ],
  ])('fails on a page it does not know: %s', (message, page) => {
    expect(() => parsePartners(page)).toThrow(
      new UnrecognizedPageError(message),
    );
  });
});
