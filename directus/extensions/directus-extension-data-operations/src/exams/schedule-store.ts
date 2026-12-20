import type { OperationContext } from '@directus/types';

import { Readable } from 'node:stream';
import { z } from 'zod';

import type { ScheduleFeed, ScheduleStore } from './discover.js';

import { examFiles } from './files.js';
import { examScheduleFolder } from './links.js';

// The faculty's site and the stores of the exam schedule discovery
// (discover.ts): the site over HTTP, the sessions and their files through
// Directus's services as the system. A file is stored in the public
// schedule folder, on the first storage location, and no write emits
// events: the import that follows the discovery reads every file anyway.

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

const fetchOk = async (
  fetcher: typeof fetch,
  url: string,
): Promise<Response> => {
  const response = await fetcher(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`${url} answered ${String(response.status)}`);
  }
  return response;
};

export const httpScheduleFeed = (
  site: string = defaultScheduleSite,
  fetcher: typeof fetch = fetch,
): ScheduleFeed => ({
  bytes: async (url) => {
    const response = await fetchOk(fetcher, url);
    const content = new Uint8Array(await response.arrayBuffer());
    if (content.byteLength > largestFile) {
      throw new Error(`${url}: larger than 20 MB`);
    }
    return content;
  },
  pause: () => sleep(pauseMs),
  site,
  text: async (url) => {
    const response = await fetchOk(fetcher, url);
    return response.text();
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
  // Uploads the schedule, in place of a file when one is given, and
  // answers its id.
  const upload = async ({
    content,
    file,
    filename,
    title,
  }: {
    readonly content: Uint8Array;
    readonly file?: string;
    readonly filename: string;
    readonly title: string;
  }): Promise<string> => {
    const schema = await getSchema({ database });
    const files = new services.FilesService({
      accountability: null,
      knex: database,
      schema,
    });
    const key = await files.uploadOne(
      Readable.from([Buffer.from(content)]),
      {
        filename_download: filename,
        folder: await folder(),
        storage: storageOf(env),
        title,
        type: excelType,
      },
      file,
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
      await items.createOne({ file, name }, { emitEvents: false });
    },
    read: examFiles(context),
    replace: async (session, filename, content) => {
      const title = session.name;
      if (session.file !== null) {
        await upload({ content, file: session.file, filename, title });
        return;
      }
      const file = await upload({ content, filename, title });
      const items = await sessionItems();
      await items.updateOne(session.id, { file }, { emitEvents: false });
    },
    sessions: readSessions,
  };
};
