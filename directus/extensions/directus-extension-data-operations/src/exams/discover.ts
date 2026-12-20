import {
  type AnnouncedSchedule,
  announcementsPath,
  downloadUrl,
  isPdfLink,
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
// (or whose file cannot be read) gets the faculty's file instead (it wins
// over an upload by hand). The schedule page comes first, then the newest
// announcements; a session is taken from the first schedule that names it.
// Nothing is ever removed. A page, post or file that cannot be read is
// reported and the rest go on, except one whose title names only sessions
// that have a file: an old post whose link stopped working changes
// nothing.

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
  // Gives the session the schedule as a new file, in place of the one it
  // has (if any).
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

type Candidate = AnnouncedSchedule & { readonly download: string };

type Downloaded = {
  readonly content: Uint8Array;
  readonly exams: readonly ExamRow[];
};

type Problem = { readonly problem: string };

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

// The state of one discovery: what it found and did, and which sessions
// have a file (those stored with one, and those it gave one).
class Discovery {
  public readonly added: string[] = [];
  public readonly failed: string[] = [];
  public readonly replaced: string[] = [];
  private readonly downloads = new Map<string, Promise<Downloaded | Problem>>();
  private readonly handled = new Set<string>();
  private readonly stored: ReadonlyMap<string, StoredSession>;
  private readonly withFile: Set<string>;

  public constructor(
    private readonly feed: ScheduleFeed,
    private readonly store: ScheduleStore,
    sessions: readonly StoredSession[],
  ) {
    this.stored = new Map(
      sessions.map((session) => [sessionKey(session.name), session]),
    );
    this.withFile = new Set(
      sessions
        .filter((session) => session.file !== null)
        .map((session) => sessionKey(session.name)),
    );
  }

  // Every schedule the schedule page and the newest announcements link, the
  // page's first, each link once per title.
  public async announced(): Promise<Candidate[]> {
    const { feed } = this;
    const found: AnnouncedSchedule[] = [];
    try {
      const page = await feed.text(`${feed.site}${schedulePagePath}`);
      found.push(...scheduleCards(page));
    } catch (error) {
      this.failed.push(`schedule page: ${messageOf(error)}`);
    }
    let posts: AnnouncedSchedule[] = [];
    try {
      await feed.pause();
      const board = await feed.text(`${feed.site}${announcementsPath}`);
      posts = schedulePosts(board);
    } catch (error) {
      this.failed.push(`announcements: ${messageOf(error)}`);
    }
    for (const post of posts) {
      found.push(...(await this.postSchedules(post)));
    }
    const seen = new Set<string>();
    return found.flatMap((schedule) => {
      const download = downloadUrl(schedule.href, feed.site);
      const key = `${download ?? ''}\n${schedule.title}`;
      if (download === null || seen.has(key)) {
        return [];
      }
      seen.add(key);
      return [{ ...schedule, download }];
    });
  }

  // Keeps every session a schedule names that no earlier schedule did.
  public async keepAll({ download, title }: Candidate): Promise<void> {
    const file = await this.download(download);
    if ('problem' in file) {
      this.report(title, file.problem);
      return;
    }
    const named = sessionsOf(title, file.exams);
    if (named.problem !== null) {
      this.failed.push(`${title}: ${named.problem}`);
      return;
    }
    for (const session of named.sessions) {
      const key = sessionKey(session.name);
      if (this.handled.has(key)) {
        continue;
      }
      this.handled.add(key);
      try {
        await this.keep(session, file);
      } catch (error) {
        this.failed.push(`${session.name}: ${messageOf(error)}`);
      }
    }
  }

  // A schedule's file and its exams, or why it could not be read; each
  // address is downloaded once.
  private download(url: string): Promise<Downloaded | Problem> {
    let downloaded = this.downloads.get(url);
    if (downloaded === undefined) {
      downloaded = this.fetchSchedule(url);
      this.downloads.set(url, downloaded);
    }
    return downloaded;
  }

  private async fetchSchedule(url: string): Promise<Downloaded | Problem> {
    try {
      await this.feed.pause();
      const content = await this.feed.bytes(url);
      const exams = examsOf(content);
      return exams === null
        ? { problem: 'the linked file is not an exam schedule' }
        : { content, exams };
    } catch (error) {
      return { problem: messageOf(error) };
    }
  }

  // Adds the session, or gives it the file when its exams differ.
  private async keep(
    { filename, name }: ScheduledSession,
    { content, exams }: Downloaded,
  ): Promise<void> {
    const key = sessionKey(name);
    const session = this.stored.get(key);
    if (session === undefined) {
      await this.store.add(name, filename, content);
      this.added.push(name);
    } else if (
      session.file === null ||
      !sameExams(exams, await this.storedExams(session.file))
    ) {
      await this.store.replace(session, filename, content);
      this.replaced.push(session.name);
    }
    this.withFile.add(key);
  }

  // The schedule links of a post of the site, under its title; a post with
  // no Excel or PDF link is reported.
  private async postSchedules(
    post: AnnouncedSchedule,
  ): Promise<AnnouncedSchedule[]> {
    const { feed } = this;
    try {
      const address = new URL(post.href, feed.site);
      if (address.origin !== new URL(feed.site).origin) {
        return [];
      }
      await feed.pause();
      const links = postLinks(await feed.text(address.href));
      const excel = links.filter(
        (href) => downloadUrl(href, feed.site) !== null,
      );
      if (
        excel.length === 0 &&
        links.every((href) => !isPdfLink(href, feed.site))
      ) {
        this.report(post.title, 'no link to an Excel or PDF schedule');
      }
      return excel.map((href) => ({ href, title: post.title }));
    } catch (error) {
      this.report(post.title, messageOf(error));
      return [];
    }
  }

  // Reports a problem with a schedule, unless its title names only
  // sessions that have a file.
  private report(title: string, problem: string): void {
    const named = sessionsOf(title, []);
    const kept =
      named.problem === null &&
      named.sessions.length > 0 &&
      named.sessions.every(({ name }) => this.withFile.has(sessionKey(name)));
    if (!kept) {
      this.failed.push(`${title}: ${problem}`);
    }
  }

  // The exams of a stored file, or null when it cannot be read (or is no
  // schedule): the faculty's file then takes its place.
  private async storedExams(file: string): Promise<null | readonly ExamRow[]> {
    try {
      return examsOf(await this.store.read(file));
    } catch {
      return null;
    }
  }
}

export const discoverSchedules = async (
  feed: ScheduleFeed,
  store: ScheduleStore,
): Promise<DiscoverySummary> => {
  const discovery = new Discovery(feed, store, await store.sessions());
  const schedules = await discovery.announced();
  for (const schedule of schedules) {
    await discovery.keepAll(schedule);
  }
  return {
    added: discovery.added,
    failed: discovery.failed,
    replaced: discovery.replaced,
  };
};
