import { describe, expect, test } from 'vitest';

import { parseBio } from '../directus/extensions/directus-extension-data-operations/src/faculty/parse.js';

// The page's footer, which follows a profile's last tab.
const footer =
  '</div></section><section class="quick-icons"><a class="qi-item" href="/dekanat/">Деканат</a></section>';

describe('the biography of a profile', () => {
  test('ends a last tab at its own closing div, not at the footer', () => {
    expect(
      parseBio(
        `<div class="staff-tabs-content"><div id="tab-resume" class="staff-tab-panel"><div><p>Прв.</p></div><p>Втор.</p></div>${footer}`,
      ),
    ).toBe('Прв.\n\nВтор.');
  });

  test("is null when the tab holds only the site's no-data note", () => {
    expect(
      parseBio(
        `<div class="staff-tabs-content"><div id="tab-resume" class="staff-tab-panel"><p class="staff-empty">Нема внесени податоци.</p></div>${footer}`,
      ),
    ).toBeNull();
  });
});
