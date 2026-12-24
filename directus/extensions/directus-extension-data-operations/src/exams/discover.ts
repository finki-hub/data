import {
  type AnnouncedSchedule,
  announcementsPath,
  bannerSchedules,
  downloadUrl,
  homePath,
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
// over an upload by hand, unless it has sheets the import cannot read).
// The schedule page comes first, then the home page's banner, then the
// newest announcements; a session is taken from the first schedule that names it.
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
  // The sheets of the file that are neither a day nor the exams by
  // arrangement.
  readonly skipped: readonly string[];
};

// A link as found on a page, with the page it is read against.
type Found = AnnouncedSchedule & { readonly base: string };

type Problem = { readonly problem: string };

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// The schedule of a workbook, or null when it holds no exams (or is no
// workbook).
const scheduleOf = (
  content: Uint8Array,
): null | Pick<Downloaded, 'exams' | 'skipped'> => {
  try {
    const { exams, skipped } = parseSchedule(readXlsx(content));
    return exams.length === 0 ? null : { exams, skipped };
  } catch {
    return null;
  }
};

const byText = (left: string, right: string): number =>
  left < right ? -1 : Number(left > right);

// An exam's rooms in a fixed order: a schedule saved again may list the
// same rooms of an exam in another order.
const sortedRooms = (rooms: null | string): null | string =>
  rooms === null
    ? null
    : rooms
        .split(',')
        .map((room) => room.trim())
        .toSorted(byText)
        .join(', ');

// The exams of a schedule as one text, in no particular order.
const examsText = (exams: readonly ExamRow[]): string =>
  exams
    .map((exam) => JSON.stringify({ ...exam, rooms: sortedRooms(exam.rooms) }))
    .toSorted(byText)
    .join('\n');

// Whether two schedules hold the same exams, whatever the order of the
// exams or of an exam's rooms.
export const sameExams = (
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
  // The problems found, judged once every schedule was kept: a session a
  // later schedule gave a file makes its own problems moot.
  private readonly problems: Array<{ problem: string; title: string }> = [];
  // The sessions each readable title named.
  private readonly resolved = new Map<string, readonly string[]>();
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

  // Every schedule the schedule page, the home page's banner and the newest
  // announcements link, in that order, each link once per title.
  public async announced(): Promise<Candidate[]> {
    const { feed } = this;
    const found = await this.linked(
      'schedule page',
      schedulePagePath,
      scheduleCards,
    );
    await feed.pause();
    found.push(...(await this.linked('home page', homePath, bannerSchedules)));
    let posts: AnnouncedSchedule[] = [];
    const boardUrl = `${feed.site}${announcementsPath}`;
    try {
      await feed.pause();
      posts = schedulePosts(await feed.text(boardUrl));
    } catch (error) {
      this.failed.push(`announcements: ${messageOf(error)}`);
    }
    for (const post of posts) {
      found.push(...(await this.postSchedules(post, boardUrl)));
    }
    const seen = new Set<string>();
    return found.flatMap(({ base, href, title }) => {
      const download = downloadUrl(href, base);
      const key = `${download ?? ''}\n${title}`;
      if (download === null || seen.has(key)) {
        return [];
      }
      seen.add(key);
      return [{ download, href, title }];
    });
  }

  // The problems that stand: those of a schedule whose sessions did not all
  // get a file.
  public finish(): void {
    for (const { problem, title } of this.problems) {
      const names =
        this.resolved.get(title) ??
        sessionsOf(title, []).sessions.map(({ name }) => sessionKey(name));
      const kept =
        names.length > 0 && names.every((key) => this.withFile.has(key));
      if (!kept) {
        this.failed.push(`${title}: ${problem}`);
      }
    }
  }

  // Keeps every session a schedule names that no earlier schedule did.
  public async keepAll({ download, title }: Candidate): Promise<void> {
    const file = await this.download(download);
    if ('problem' in file) {
      this.report(title, file.problem);
      // The sessions the title names are taken: a later, older schedule
      // must not stand in for the one that failed.
      for (const { name } of sessionsOf(title, []).sessions) {
        this.handled.add(sessionKey(name));
      }
      return;
    }
    const named = sessionsOf(title, file.exams);
    if (named.problem !== null) {
      this.failed.push(`${title}: ${named.problem}`);
      return;
    }
    this.resolved.set(
      title,
      named.sessions.map(({ name }) => sessionKey(name)),
    );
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
      const schedule = scheduleOf(content);
      return schedule === null
        ? { problem: 'the linked file is not an exam schedule' }
        : { content, ...schedule };
    } catch (error) {
      return { problem: messageOf(error) };
    }
  }

  // Adds the session, or gives it the file when its exams differ. A file
  // with sheets the import cannot read never replaces one: the exams on
  // them would be lost.
  private async keep(
    { filename, name }: ScheduledSession,
    { content, exams, skipped }: Downloaded,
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
      if (session.file !== null && skipped.length > 0) {
        throw new Error(
          `the faculty's file has sheets the import cannot read (${skipped.join(', ')}); the stored file is kept`,
        );
      }
      await this.store.replace(session, filename, content);
      this.replaced.push(session.name);
    }
    this.withFile.add(key);
  }

  // The schedules a page of the site links itself; a page that cannot be
  // read, or a schedule with no Excel or PDF link, is reported.
  private async linked(
    label: string,
    path: string,
    read: (html: string) => AnnouncedSchedule[],
  ): Promise<Found[]> {
    const base = `${this.feed.site}${path}`;
    try {
      const schedules = read(await this.feed.text(base));
      for (const { href, title } of schedules) {
        if (downloadUrl(href, base) === null && !isPdfLink(href, base)) {
          this.report(title, 'no link to an Excel or PDF schedule');
        }
      }
      return schedules.map((schedule) => ({ ...schedule, base }));
    } catch (error) {
      this.failed.push(`${label}: ${messageOf(error)}`);
      return [];
    }
  }

  // The schedule links of a post of the site, under its title, each read
  // against the post; a post with no Excel or PDF link is reported.
  private async postSchedules(
    post: AnnouncedSchedule,
    boardUrl: string,
  ): Promise<Found[]> {
    const { feed } = this;
    try {
      const address = new URL(post.href, boardUrl);
      if (address.origin !== new URL(feed.site).origin) {
        return [];
      }
      await feed.pause();
      const base = address.href;
      const links = postLinks(await feed.text(base));
      const excel = links.filter((href) => downloadUrl(href, base) !== null);
      if (excel.length === 0 && links.every((href) => !isPdfLink(href, base))) {
        this.report(post.title, 'no link to an Excel or PDF schedule');
      }
      return excel.map((href) => ({ base, href, title: post.title }));
    } catch (error) {
      this.report(post.title, messageOf(error));
      return [];
    }
  }

  // Notes a problem with a schedule, judged when the discovery finishes.
  private report(title: string, problem: string): void {
    this.problems.push({ problem, title });
  }

  // The exams of a stored file, or null when it cannot be read (or is no
  // schedule): the faculty's file then takes its place.
  private async storedExams(file: string): Promise<null | readonly ExamRow[]> {
    try {
      return scheduleOf(await this.store.read(file))?.exams ?? null;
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
  discovery.finish();
  return {
    added: discovery.added,
    failed: discovery.failed,
    replaced: discovery.replaced,
  };
};
