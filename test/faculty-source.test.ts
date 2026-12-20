import { describe, expect, test } from 'vitest';

import {
  FacultyImportError,
  httpFacultySource,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/import.js';

// The faculty structure import's source over HTTP: what a read of
// finki.ukim.mk answers and how it refuses.

const answerWith =
  (status: number, body: string): typeof fetch =>
  () =>
    Promise.resolve(new Response(body, { status }));

// The error a read of the source ends with.
const failure = async (
  fetcher: typeof fetch,
  read: 'json' | 'text',
): Promise<unknown> => {
  try {
    await httpFacultySource(fetcher)[read]('https://x.test/');
  } catch (error) {
    return error;
  }
  return null;
};

describe('the HTTP source', () => {
  test('reads text and JSON, and sends a descriptive User-Agent with a timeout', async () => {
    const seen: Array<Parameters<typeof fetch>[1]> = [];
    const fetcher = ((_url: string, init: Parameters<typeof fetch>[1]) => {
      seen.push(init);
      return Promise.resolve(new Response('[1]'));
    }) as typeof fetch;
    const source = httpFacultySource(fetcher);

    await expect(source.json('https://x.test/a')).resolves.toEqual([1]);
    await expect(source.text('https://x.test/b')).resolves.toBe('[1]');
    expect(seen[0]?.headers).toMatchObject({
      'User-Agent': expect.stringContaining('finki-hub') as string,
    });
    expect(seen[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  test('treats a list page past the end as an empty list', async () => {
    await expect(
      httpFacultySource(
        answerWith(400, '{"code":"rest_post_invalid_page_number"}'),
      ).json('https://x.test/'),
    ).resolves.toEqual([]);
  });

  test('names the page when the connection drops during the answer', async () => {
    const cutOff = (() =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start: (controller) => {
              controller.error(new Error('terminated'));
            },
          }),
        ),
      )) as typeof fetch;
    const refusal = {
      code: 'FACULTY_SITE_FAILED',
      message: 'https://x.test/a: unreachable or too slow',
    };

    await expect(
      httpFacultySource(cutOff).text('https://x.test/a'),
    ).rejects.toMatchObject(refusal);
    await expect(
      httpFacultySource(cutOff).json('https://x.test/a'),
    ).rejects.toMatchObject(refusal);
  });

  test('answers FACULTY_SITE_FAILED for an error status, bad JSON or no answer', async () => {
    const unreachable = (() =>
      Promise.reject(new Error('down'))) as typeof fetch;

    const errors = await Promise.all([
      failure(answerWith(500, ''), 'json'),
      failure(answerWith(404, ''), 'text'),
      failure(answerWith(400, 'other'), 'json'),
      failure(answerWith(200, '<html>'), 'json'),
      failure(unreachable, 'text'),
    ]);

    for (const error of errors) {
      expect(error).toBeInstanceOf(FacultyImportError);
      expect(error).toMatchObject({ code: 'FACULTY_SITE_FAILED' });
    }
  });
});
