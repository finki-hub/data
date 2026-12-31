import type { Person } from './match.js';
import type { ProjectRole } from './vocabulary.js';

import {
  attribute,
  elements,
  innerOf,
  region,
  textOf,
  UnrecognizedPageError,
} from './html.js';

// The research projects of the faculty, from its public projects site
// (proekti.finki.ukim.mk): a paged list of links and a page per project.
// Pure: the pages in, plain values out.

export type Project = {
  // The call it was funded under, when it has one.
  readonly call: null | string;
  // YYYY-MM-DD, the day the site last changed it.
  readonly changed: null | string;
  readonly funder: null | string;
  readonly goals: null | string;
  // The number the site gives it.
  readonly id: number;
  readonly keywords: null | string;
  readonly name: string;
  readonly programme: null | string;
  // As the authors list them, a line each.
  readonly publications: null | string;
  readonly results: null | string;
  // As the page names it: "Активен".
  readonly status: string;
  // The coordinator first.
  readonly team: readonly ProjectMember[];
};

export type ProjectLinks = {
  readonly ids: readonly number[];
  // How many projects the site says it lists.
  readonly total: number;
};

export type ProjectMember = {
  readonly person: Person;
  readonly role: ProjectRole;
};

const projectLink = /^\/project\/(?<id>\d{1,9})$/u;
const address = /^[^\s@]+@[^\s@]+\.[a-z]+$/u;
const memberTag = /<li[\s>]/gu;
const leadingNumber = /^\d+/u;
const changedAt = /^(?<day>\d{2})\.(?<month>\d{2})\.(?<year>\d{4})\b/u;
// Headings with their tag: a project's own text can name them too.
const teamStart = '>Тим на проектот<';
const membersStart = '>Членови на тимот:';
const changedStart = '>Последна измена:';

// What the page writes for an empty value.
const emptyValue = '–';

const filled = (text: string): null | string =>
  text === '' || text === emptyValue ? null : text;

// The text of a fragment with its line breaks kept: the site shows the
// long fields as their authors typed them.
const linesOf = (html: string): string =>
  html
    .split('\n')
    .map(textOf)
    .filter((line) => line !== '')
    .join('\n');

// The projects a page of the list links, and how many there are in all.
export const parseProjectList = (html: string): ProjectLinks => {
  const main = region(html, '<main', '</main>');
  const total = leadingNumber.exec(
    textOf(innerOf(main, 'span', 'result-count') ?? ''),
  )?.[0];
  if (total === undefined) {
    throw new UnrecognizedPageError('projects: no count of the projects');
  }
  const ids = elements(main, 'a').flatMap(({ open }) => {
    const id = projectLink.exec(attribute(open, 'href') ?? '')?.groups?.['id'];
    return id === undefined ? [] : [Number(id)];
  });
  return { ids: [...new Set(ids)], total: Number(total) };
};

// The longest name or email the tables take.
const longest = 255;

// A person of the team card: the name, then the email in small print. None
// without exactly one address there: it tells a student, who is left out.
const personOf = (html: string): null | Person => {
  const name = textOf(innerOf(html, 'p') ?? '');
  const email = textOf(innerOf(html, 'small') ?? '').toLowerCase();
  return name === '' ||
    name.length > longest ||
    email.length > longest ||
    !address.test(email)
    ? null
    : { email, name, profile: null };
};

const teamOf = (main: string, id: number): ProjectMember[] => {
  const card = region(main, teamStart, '</main>');
  const split = card.indexOf(membersStart);
  if (split === -1) {
    throw new UnrecognizedPageError(`projects: ${String(id)} has no team`);
  }
  const coordinator = personOf(card.slice(0, split));
  if (coordinator === null) {
    throw new UnrecognizedPageError(
      `projects: ${String(id)} has no coordinator`,
    );
  }
  // The coordinator is listed among the members too, so an empty list is a
  // page that changed or was cut short.
  const list = innerOf(card.slice(split), 'ul') ?? '';
  const read = elements(list, 'li').map(({ inner }) => personOf(inner));
  const listed = read.filter((person) => person !== null);
  if (
    listed.length === 0 ||
    listed.length !== list.match(memberTag)?.length ||
    list.includes('<ul')
  ) {
    throw new UnrecognizedPageError(
      `projects: ${String(id)} has unreadable members`,
    );
  }
  const members = listed.filter(({ email }) => email !== coordinator.email);
  return [
    { person: coordinator, role: 'coordinator' },
    ...members.map((person) => ({ person, role: 'member' as const })),
  ];
};

// The day after a label of the status card.
const changedOf = (main: string): null | string => {
  const start = main.indexOf(changedStart);
  const found =
    start === -1
      ? undefined
      : changedAt.exec(textOf(innerOf(main.slice(start), 'p') ?? ''))?.groups;
  return found === undefined
    ? null
    : `${found['year'] ?? ''}-${found['month'] ?? ''}-${found['day'] ?? ''}`;
};

export const parseProject = (html: string, id: number): Project => {
  const main = region(html, '<main', '</main>');
  const name = textOf(innerOf(main, 'h1') ?? '');
  const status = textOf(innerOf(main, 'span', 'status-badge') ?? '');
  if (name === '' || status === '') {
    throw new UnrecognizedPageError(
      `projects: ${String(id)} has no name or status`,
    );
  }
  // The basic information: the first list of the page.
  const information = innerOf(main, 'dl') ?? '';
  const labels = elements(information, 'dt');
  const values = elements(information, 'dd');
  if (labels.length !== values.length) {
    throw new UnrecognizedPageError(
      `projects: ${String(id)} has a label without a value`,
    );
  }
  const fields = new Map(
    labels.map(({ inner }, index) => [
      textOf(inner),
      values[index]?.inner ?? '',
    ]),
  );
  // Every page has every label, with a dash for an empty value: a missing
  // one was renamed.
  const field = (label: string): string => {
    const value = fields.get(label);
    if (value === undefined) {
      throw new UnrecognizedPageError(
        `projects: ${String(id)} has no ${label}`,
      );
    }
    return value;
  };
  return {
    call: filled(textOf(field('Повик'))),
    changed: changedOf(main),
    funder: filled(textOf(field('Носител на грант'))),
    goals: filled(linesOf(field('Цели'))),
    id,
    keywords: filled(
      elements(field('Клучни зборови'), 'span')
        .map(({ inner }) => textOf(inner))
        .filter((keyword) => keyword !== '')
        .join(', ') || textOf(field('Клучни зборови')),
    ),
    name,
    programme: filled(textOf(field('Програма'))),
    publications: filled(linesOf(field('Поврзани публикации'))),
    results: filled(linesOf(field('Очекувани резултати'))),
    status,
    team: teamOf(main, id),
  };
};
