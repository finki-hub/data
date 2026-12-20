import {
  type AnnouncedSchedule,
  announcementsPath,
  downloadUrl,
  postLinks,
  scheduleCards,
  type ScheduledSession,
  schedulePagePath,
  schedulePosts,
  sessionKey,
  sessionsOf,
} from './discovery.js';
import { type ExamRow, parseSchedule } from './parse.js';
import { readXlsx } from './xlsx.js';

// Finds the exam schedules the faculty announced and keeps exam_sessions
// in step with them: a schedule for a session that does not exist yet adds
// the session with its file; one whose exams differ from the stored file's
// replaces that file (the faculty's file wins over an upload by hand). The
// schedule page comes first, then the newest announcements; a session is
// taken from the first schedule for it. Nothing is ever removed. A page,
// post or file that cannot be read is reported and the rest go on, except
// a file whose title names only sessions that already have a file: an old
// post whose link stopped working changes nothing.

export type DiscoverySummary = {
  // The sessions added, and those whose file was replaced, by name.
  readonly added: readonly string[];
  readonly failed: readonly string[];
  readonly replaced: readonly string[];
};

// GET of a page as text or of a file as bytes; a failure throws.
export type ScheduleFeed = {
  readonly bytes: (url: string) => Promise<Uint8Array>;
  readonly pause: () => Promise<void>;
  readonly site: string;
  readonly text: (url: string) => Promise<string>;
};

export type ScheduleStore = {
  // Adds a session with the schedule as its file.
  readonly add: (
    name: string,
    filename: string,
    content: Uint8Array,
  ) => Promise<void>;
  readonly read: (file: string) => Promise<Uint8Array>;
  // Stores the schedule as the session's file: in place of the file it has,
  // or as a new one.
  readonly replace: (
    session: StoredSession,
    filename: string,
    content: Uint8Array,
  ) => Promise<void>;
  readonly sessions: () => Promise<readonly StoredSession[]>;
};

export type StoredSession = {
  // The schedule file, or null when the session has none.
  readonly file: null | string;
  readonly id: number;
  readonly name: string;
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// The exams of a workbook, or null when it holds none (or is no workbook).
const examsOf = (content: Uint8Array): null | readonly ExamRow[] => {
  try {
    const { exams } = parseSchedule(readXlsx(content));
    return exams.length === 0 ? null : exams;
  } catch {
    return null;
  }
};

// Every schedule the schedule page and the newest announcements link, the
// page's first, with where each downloads from.
const announcedSchedules = async (
  feed: ScheduleFeed,
  failed: string[],
): Promise<Array<AnnouncedSchedule & { readonly download: string }>> => {
  const found: AnnouncedSchedule[] = [];
  try {
    const page = await feed.text(`${feed.site}${schedulePagePath}`);
    found.push(...scheduleCards(page));
  } catch (error) {
    failed.push(`schedule page: ${messageOf(error)}`);
  }
  let posts: AnnouncedSchedule[] = [];
  try {
    await feed.pause();
    posts = schedulePosts(await feed.text(`${feed.site}${announcementsPath}`));
  } catch (error) {
    failed.push(`announcements: ${messageOf(error)}`);
  }
  for (const post of posts) {
    try {
      await feed.pause();
      const { links } = postLinks(await feed.text(post.href));
      found.push(...links.map((href) => ({ href, title: post.title })));
    } catch (error) {
      failed.push(`${post.title}: ${messageOf(error)}`);
    }
  }
  const seen = new Set<string>();
  return found.flatMap((schedule) => {
    const download = downloadUrl(schedule.href, feed.site);
    if (download === null || seen.has(download)) {
      return [];
    }
    seen.add(download);
    return [{ ...schedule, download }];
  });
};

// The exams of a schedule as one text, in no particular order.
const examsText = (exams: readonly ExamRow[]): string =>
  exams
    .map((exam) => JSON.stringify(exam))
    .toSorted((left, right) => (left < right ? -1 : Number(left > right)))
    .join('\n');

// Whether two schedules hold the same exams, whatever their order.
const sameExams = (
  left: readonly ExamRow[],
  right: null | readonly ExamRow[],
): boolean => right !== null && examsText(left) === examsText(right);

type Downloaded = {
  readonly content: Uint8Array;
  readonly exams: readonly ExamRow[];
};

// A schedule's file and its exams, or why it could not be read.
const downloaded = async (
  feed: ScheduleFeed,
  url: string,
): Promise<Downloaded | { readonly problem: string }> => {
  try {
    await feed.pause();
    const content = await feed.bytes(url);
    const exams = examsOf(content);
    return exams === null
      ? { problem: 'the linked file is not an exam schedule' }
      : { content, exams };
  } catch (error) {
    return { problem: messageOf(error) };
  }
};

export const discoverSchedules = async (
  feed: ScheduleFeed,
  store: ScheduleStore,
): Promise<DiscoverySummary> => {
  const failed: string[] = [];
  const added: string[] = [];
  const replaced: string[] = [];
  const schedules = await announcedSchedules(feed, failed);
  const sessions = await store.sessions();
  const stored = new Map(
    sessions.map((session) => [sessionKey(session.name), session]),
  );
  const handled = new Set<string>();
  // Whether the title alone names sessions that all have a file.
  const kept = (title: string): boolean => {
    const named = sessionsOf(title, []);
    return (
      named.problem === null &&
      named.sessions.every(
        ({ name }) => (stored.get(sessionKey(name))?.file ?? null) !== null,
      )
    );
  };
  // Adds the session, or replaces its file when its exams differ.
  const keep = async (
    { filename, name }: ScheduledSession,
    { content, exams }: Downloaded,
  ): Promise<void> => {
    const session = stored.get(sessionKey(name));
    if (session === undefined) {
      await store.add(name, filename, content);
      added.push(name);
      return;
    }
    if (
      session.file !== null &&
      sameExams(exams, examsOf(await store.read(session.file)))
    ) {
      return;
    }

    await store.replace(session, filename, content);
    replaced.push(session.name);
  };
  // Keeps a session the first schedule for it names, reporting a failed
  // write.
  const keepOnce = async (
    session: ScheduledSession,
    file: Downloaded,
  ): Promise<void> => {
    const key = sessionKey(session.name);
    if (handled.has(key)) {
      return;
    }
    handled.add(key);
    try {
      await keep(session, file);
    } catch (error) {
      failed.push(`${session.name}: ${messageOf(error)}`);
    }
  };
  for (const { download, title } of schedules) {
    const file = await downloaded(feed, download);
    if ('problem' in file) {
      if (!kept(title)) {
        failed.push(`${title}: ${file.problem}`);
      }
      continue;
    }
    const named = sessionsOf(title, file.exams);
    if (named.problem !== null) {
      failed.push(`${title}: ${named.problem}`);
      continue;
    }
    for (const session of named.sessions) {
      await keepOnce(session, file);
    }
  }
  return { added, failed, replaced };
};
