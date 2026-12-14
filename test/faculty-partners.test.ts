import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import { UnrecognizedPageError } from '../directus/extensions/directus-extension-data-operations/src/faculty/html.js';
import { parsePartners } from '../directus/extensions/directus-extension-data-operations/src/faculty/parse.js';

// The partners page, read by the faculty structure import. The fixture is
// an excerpt of the page: three tiers, a card without a site, and the
// repeated grid after the sections, which is not read.
const partnersPage =
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
  readFileSync(
    new URL('fixtures/faculty/partnerstva.html', import.meta.url),
    'utf8',
  );

describe('the partners page', () => {
  test('reads the partners of each tier in page order, with the site a card opens', () => {
    expect(parsePartners(partnersPage)).toEqual([
      { name: 'A1', tier: 'supported_by', website: 'https://a1.mk' },
      { name: 'Валтек', tier: 'gold', website: 'https://www.valtech.com' },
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
    ]);
  });

  test('reads a card that has other classes too', () => {
    const featured = partnersPage.replace(
      'class="partner-card__inner"',
      'class="partner-card__inner is-featured"',
    );

    expect(parsePartners(featured)).toEqual(parsePartners(partnersPage));
  });

  test('reads the site of a card that quotes it with double quotes', () => {
    const quoted = partnersPage.replace(
      `window.open('https://a1.mk', '_blank')`,
      'window.open(&quot;https://a1.mk&quot;, &quot;_blank&quot;)',
    );

    expect(parsePartners(quoted)[0]).toEqual({
      name: 'A1',
      tier: 'supported_by',
      website: 'https://a1.mk',
    });
  });

  test('fails on a page whose structure it does not know', () => {
    expect(() => parsePartners('<main>no partners</main>')).toThrow(
      UnrecognizedPageError,
    );
    expect(() =>
      parsePartners(
        partnersPage.replace('partners-group-gold', 'partners-group-platinum'),
      ),
    ).toThrow('partners: unknown group platinum');
    expect(() =>
      parsePartners(partnersPage.replace('>Валтек</h3>', '></h3>')),
    ).toThrow('partners: gold card without name');
    expect(() =>
      parsePartners(partnersPage.replaceAll('onclick=', 'data-open=')),
    ).toThrow('partners: no card opens a site');
    expect(() =>
      parsePartners(
        partnersPage.replaceAll('partner-card__inner', 'partner-tile'),
      ),
    ).toThrow('partners: supported-by has no cards');
  });
});
