import type { OperationContext } from '@directus/types';

import { Readable } from 'node:stream';
import { z } from 'zod';

import type { ScheduleFeed, ScheduleStore } from './discover.js';

import { sharepointHost } from './discovery.js';
import { examFiles } from './files.js';
import { examScheduleFolder } from './links.js';

// The faculty's site and the stores of the exam schedule discovery
// (discover.ts): the site over HTTP, the sessions and their files through
// Directus's services as the system. A file is stored in the public
// schedule folder, on the first storage location, and no write emits
// events: the import that follows the discovery reads every file anyway.
// A replaced schedule is a new file: the session is linked to it, and the
// old file is deleted when no other session links it (sessions share a
// file, as a June and September schedule may).

export const defaultScheduleSite = 'https://finki.ukim.mk';

const excelType =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// A page or file within thirty seconds; a schedule is at most 20 MB.
const timeoutMs = 30_000;
const largestFile = 20 * 1_024 * 1_024;
const pauseMs = 200;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

const redirects = 5;

// A GET of an address, as fetch does it.
export type Fetcher = (
  url: string,
  init: NonNullable<Parameters<typeof fetch>[1]>,
) => Promise<Response>;

// Where the feed may read from: the site and the SharePoint the faculty
// shares its files from, over HTTPS.
const allowed = (url: URL, site: string): boolean =>
  url.protocol === 'https:' &&
  (url.origin === new URL(site).origin || sharepointHost.test(url.hostname));

// A GET that follows at most five redirects, each to an address the feed
// may read from, and answers an OK response.
const fetchOk = async (
  fetcher: Fetcher,
  site: string,
  address: string,
): Promise<Response> => {
  let url = new URL(address);
  for (let hop = 0; hop <= redirects; hop++) {
    if (!allowed(url, site)) {
      throw new Error(`${url.href}: not the faculty's site or SharePoint`);
    }
    const response = await fetcher(url.href, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location !== null) {
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) {
      throw new Error(`${url.href} answered ${String(response.status)}`);
    }
    return response;
  }
  throw new Error(`${address}: too many redirects`);
};

// A response's body, refused once it grows past the largest file.
const boundedBody = async (
  response: Response,
  url: string,
): Promise<Uint8Array> => {
  const length = Number(response.headers.get('content-length') ?? '0');
  if (length > largestFile) {
    throw new Error(`${url}: larger than 20 MB`);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (response.body !== null) {
    const body = response.body as AsyncIterable<Uint8Array>;
    for await (const chunk of body) {
      size += chunk.byteLength;
      if (size > largestFile) {
        await response.body.cancel();
        throw new Error(`${url}: larger than 20 MB`);
      }
      chunks.push(chunk);
    }
  }
  return new Uint8Array(Buffer.concat(chunks));
};

export const httpScheduleFeed = (
  site: string = defaultScheduleSite,
  fetcher: Fetcher = fetch,
): ScheduleFeed => ({
  bytes: async (url) => boundedBody(await fetchOk(fetcher, site, url), url),
  pause: () => sleep(pauseMs),
  site,
  text: async (url) => {
    const body = await boundedBody(await fetchOk(fetcher, site, url), url);
    return new TextDecoder().decode(body);
  },
});

type StoreContext = Pick<
  OperationContext,
  'database' | 'env' | 'getSchema' | 'services'
>;

const sessionRows = z.array(
  z.object({
    file: z.string().nullable(),
    id: z.coerce.number().int(),
    name: z.string(),
  }),
);

const folderRows = z.array(z.object({ id: z.string() }));
const countRows = z.array(z.object({ count: z.coerce.number().int() }));

// The first storage location, where Directus stores an upload by default:
// the setting is a list, or its comma-separated text.
const storageOf = (env: Record<string, unknown>): string => {
  const locations: unknown = env['STORAGE_LOCATIONS'];
  let first: unknown = Array.isArray(locations) ? locations[0] : locations;
  if (typeof first === 'string' && first.includes(',')) {
    first = first.slice(0, first.indexOf(','));
  }
  return typeof first === 'string' && first.trim() !== ''
    ? first.trim()
    : 'local';
};

export const directusScheduleStore = (context: StoreContext): ScheduleStore => {
  const { database, env, getSchema, services } = context;
  const folder = async (): Promise<string> => {
    const found: unknown = await database
      .select('id')
      .from('directus_folders')
      .where('name', examScheduleFolder);
    const rows = folderRows.parse(found);
    if (rows.length !== 1 || rows[0] === undefined) {
      throw new Error(`no single "${examScheduleFolder}" folder`);
    }
    return rows[0].id;
  };
  const fileService = async () => {
    const schema = await getSchema({ database });
    return new services.FilesService({
      accountability: null,
      knex: database,
      schema,
    });
  };
  // Deletes a file no session links, leaving it when that fails: a stray
  // file is not worth failing a run that stored the new one.
  const deleteUnlinked = async (file: string): Promise<void> => {
    try {
      const found: unknown = await database('exam_sessions')
        .count({ count: '*' })
        .where('file', file);
      if ((countRows.parse(found)[0]?.count ?? 0) === 0) {
        const files = await fileService();
        await files.deleteOne(file, { emitEvents: false });
      }
    } catch {
      // Left for an editor to delete.
    }
  };
  // A new session with its file, or with none when the session cannot be
  // written: the file uploaded for it is deleted again.
  const linkFile = async (
    file: string,
    write: () => Promise<unknown>,
  ): Promise<void> => {
    try {
      await write();
    } catch (error) {
      try {
        const files = await fileService();
        await files.deleteOne(file, { emitEvents: false });
      } catch {
        // The write's own failure is the one reported.
      }
      throw error;
    }
  };
  // Uploads the schedule as a new file and answers its id.
  const upload = async ({
    content,
    filename,
    title,
  }: {
    readonly content: Uint8Array;
    readonly filename: string;
    readonly title: string;
  }): Promise<string> => {
    const files = await fileService();
    const key = await files.uploadOne(
      Readable.from([Buffer.from(content)]),
      {
        filename_download: filename,
        folder: await folder(),
        storage: storageOf(env),
        title,
        type: excelType,
      },
      undefined,
      { emitEvents: false },
    );
    return String(key);
  };
  const sessionItems = async () => {
    const schema = await getSchema({ database });
    return new services.ItemsService('exam_sessions', {
      accountability: null,
      knex: database,
      schema,
    });
  };
  const readSessions = async () => {
    const rows: unknown = await database
      .select('id', 'name', 'file')
      .from('exam_sessions')
      .orderBy('id');
    return sessionRows.parse(rows);
  };
  return {
    add: async (name, filename, content) => {
      const file = await upload({ content, filename, title: name });
      const items = await sessionItems();
      await linkFile(file, () =>
        items.createOne({ file, name }, { emitEvents: false }),
      );
    },
    read: examFiles(context),
    replace: async (session, filename, content) => {
      const file = await upload({ content, filename, title: session.name });
      const items = await sessionItems();
      await linkFile(file, () =>
        items.updateOne(session.id, { file }, { emitEvents: false }),
      );
      if (session.file !== null) {
        await deleteUnlinked(session.file);
      }
    },
    sessions: readSessions,
  };
};
