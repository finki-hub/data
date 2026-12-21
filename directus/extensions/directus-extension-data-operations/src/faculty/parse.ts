import { z } from 'zod';

import { daysIn } from '../theses/parse.js';
import {
  attribute,
  decodeEntities,
  elements,
  innerOf,
  region,
  textOf,
  UnrecognizedPageError,
} from './html.js';
import { normalizeEmail, type Person } from './match.js';
import {
  defaultPhotoName,
  partnerGroups,
  type PartnerTier,
} from './vocabulary.js';

// What the import reads from the pages of finki.ukim.mk, and the rows it
// derives. Pure: the HTML of a page in, plain values out. A page that does
// not have the shape the parser knows throws UnrecognizedPageError, so a
// changed site fails the run instead of emptying the data.

export type Center = {
  readonly head: null | Person;
  readonly name: string;
  // The center's own site, when the list links one.
  readonly page: null | string;
};

export type DeanOffice = {
  // The institute heads: the heads' position text names the institute.
  readonly heads: ReadonlyArray<{
    readonly institute: string;
    readonly person: Person;
  }>;
  // Every card in page order, with the position as the page writes it.
  readonly members: ReadonlyArray<{
    readonly person: Person;
    readonly position: string;
  }>;
  // The dean and the vice deans, by the position the page names.
  readonly officers: ReadonlyArray<{
    readonly person: Person;
    readonly position: string;
  }>;
};

// A public defence of a doctoral dissertation the defences page announces.
export type Defence = {
  // The candidate's name, without the м-р the page writes before it.
  readonly candidate: string;
  // The day of the defence, YYYY-MM-DD.
  readonly date: string;
  // The mentors as the page names them, without their titles; none when
  // the announcement names none.
  readonly mentors: readonly string[];
  // The title as the announcement quotes it, which can be shorter than the
  // dissertation's own.
  readonly title: string;
};

// The defences page: the announcements read, and the start of each one
// that could not be read.
export type DefencesPage = {
  readonly defences: readonly Defence[];
  readonly unreadable: readonly string[];
};

export type InstituteLink = { readonly name: string; readonly page: string };

export type InstitutePage = {
  readonly head: null | Person;
  readonly members: readonly Person[];
};

export type KadarEntry = {
  readonly id: number;
  readonly link: string;
  readonly media: null | number;
  readonly name: string;
};

// A partner of the partners page, in page order.
export type Partner = {
  readonly name: string;
  readonly tier: PartnerTier;
  // The site its card opens, when it opens one.
  readonly website: null | string;
};

const instituteHead = /^Раководител на институт/iu;
const mailto = /href\s*=\s*"mailto:(?<address>[^"]*)"/iu;
const resumeTab = /\bid="tab-resume"/u;
const blockEnd = /<\/(?:div|h[1-6]|li|ol|p|table|tr|ul)>|<br\s*\/?>/giu;

const person = (
  name: string,
  profile: null | string,
  email: null | string,
): Person => ({ email: normalizeEmail(email), name, profile });

// The first anchor of a fragment: its address.
const hrefOf = (html: string): null | string => {
  const [anchor] = elements(html, 'a');
  return anchor === undefined ? null : attribute(anchor.open, 'href');
};

// The email a page writes as character references, in its link or its
// text.
const emailOf = (html: string): null | string => {
  const address = mailto.exec(html)?.groups?.['address'];
  return normalizeEmail(
    address === undefined ? textOf(html) : decodeEntities(address),
  );
};

// The dean's office page: the dean and vice deans, and the heads of the
// institutes with the position text that names the institute. This page is
// authoritative for the heads: an institute's own page can disagree.
export const parseDeanOffice = (html: string): DeanOffice => {
  const officers: Array<DeanOffice['officers'][number]> = [];
  const heads: Array<DeanOffice['heads'][number]> = [];
  const members: Array<DeanOffice['members'][number]> = [];
  for (const { inner } of elements(html, 'article', 'dekanat-card')) {
    const position = textOf(
      innerOf(inner, 'p', 'dekanat-card__position') ?? '',
    );
    const nameBlock = innerOf(inner, 'h3', 'dekanat-card__name') ?? '';
    const name = textOf(nameBlock);
    if (position === '' || name === '') {
      throw new UnrecognizedPageError(
        'dean office: a card without position or name',
      );
    }
    const found = person(
      name,
      hrefOf(nameBlock),
      emailOf(innerOf(inner, 'p', 'dekanat-card__email') ?? ''),
    );
    members.push({ person: found, position });
    if (instituteHead.test(position)) {
      heads.push({
        institute: position.replace(instituteHead, '').trim(),
        person: found,
      });
    } else {
      officers.push({ person: found, position });
    }
  }
  if (
    officers.every(({ position }) => position !== 'Декан') ||
    heads.length === 0
  ) {
    throw new UnrecognizedPageError(
      'dean office: no dean or no institute head',
    );
  }
  return { heads, members, officers };
};

// The council: every member card with the profile page it links.
export const parseCouncil = (html: string): Person[] => {
  const members = elements(html, 'article', 'kadar-item').map(({ inner }) => {
    const href = hrefOf(inner);
    const name = textOf(innerOf(inner, 'p', 'kadar-item__name') ?? '');
    if (href === null || name === '') {
      throw new UnrecognizedPageError('council: a card without name or link');
    }
    return person(name, href, null);
  });
  if (members.length === 0) {
    throw new UnrecognizedPageError('council: no members');
  }
  return members;
};

// The institutes listed on the institutes page, from the link cards that
// lead to a page under the institutes path.
export const parseInstituteIndex = (
  html: string,
  institutesPath: string,
): InstituteLink[] => {
  const links = elements(html, 'a', 'link-card').flatMap(({ inner, open }) => {
    const page = attribute(open, 'href');
    const name = textOf(innerOf(inner, 'span', 'link-card__heading') ?? '');
    return page?.includes(institutesPath) === true && name !== ''
      ? [{ name, page }]
      : [];
  });
  if (links.length === 0) {
    throw new UnrecognizedPageError('institutes: no institute cards');
  }
  return links;
};

const instituteCards = (section: string): Person[] =>
  elements(section, 'a', 'institut-card').map(({ inner, open }) => {
    const name = textOf(innerOf(inner, 'span', 'institut-card__name') ?? '');
    if (name === '') {
      throw new UnrecognizedPageError('institute: a card without a name');
    }
    return person(
      name,
      attribute(open, 'href'),
      emailOf(innerOf(inner, 'span', 'institut-card__email') ?? ''),
    );
  });

// An institute's own page: its members, and the head it names (which the
// dean's office page overrules).
export const parseInstitute = (html: string): InstitutePage => {
  const members = instituteCards(
    innerOf(html, 'section', 'institut-section--members') ?? '',
  );
  const [head = null] = instituteCards(
    innerOf(html, 'section', 'institut-section--head') ?? '',
  );
  if (members.length === 0 && head === null) {
    throw new UnrecognizedPageError('institute: no head and no members');
  }
  return { head, members };
};

// The centers: one list item each, "name; Раководител" where the word is a
// link to the head's profile page.
export const parseCenters = (html: string): Center[] => {
  const body = region(html, 'page-content__body', '</article>');
  const centers = elements(body, 'li').flatMap(({ inner }) => {
    const anchors = elements(inner, 'a');
    const headAnchor = anchors.find(
      (anchor) =>
        (attribute(anchor.open, 'href') ?? '').includes('/kadar/') &&
        textOf(anchor.inner) === 'Раководител',
    );
    if (headAnchor === undefined) {
      return [];
    }
    const own = anchors.find((anchor) => anchor !== headAnchor);
    const text = textOf(
      inner.replace(`${headAnchor.open}${headAnchor.inner}</a>`, ''),
    );
    // "name; Раководител": the list's separator goes with the word.
    const name = text.endsWith(';') ? text.slice(0, -1).trim() : text;
    return name === ''
      ? []
      : [
          {
            head: person('', attribute(headAnchor.open, 'href'), null),
            name,
            page: own === undefined ? null : attribute(own.open, 'href'),
          },
        ];
  });
  if (centers.length === 0) {
    throw new UnrecognizedPageError('centers: no centers');
  }
  return centers;
};

const classSeparator = /\s+/u;
const groupClass = /^partners-group-(?<group>[\w-]+)$/u;
const opensSite =
  /window\.open\(\s*(?<quote>['"])(?<url>https?:\/\/[^'"]+)\k<quote>/u;
// A card's opening tag: partner-card__inner as one of its classes.
const cardStart =
  /(?=<div\s[^>]*class="(?:[^"]*\s)?partner-card__inner(?:\s[^"]*)?")/u;

// The partners page: a section per tier (`partners-group-gold`), each card
// a name and, in its onclick, the site it opens. The page repeats the cards
// in a grid per tier further down; the sections come first and are read.
export const parsePartners = (html: string): Partner[] => {
  const partners: Partner[] = [];
  for (const section of elements(html, 'section', 'partners-group')) {
    const group = (attribute(section.open, 'class') ?? '')
      .split(classSeparator)
      .map((name) => groupClass.exec(name)?.groups?.['group'])
      .find((name) => name !== undefined);
    const groupName = group ?? '(none)';
    const tier = group === undefined ? undefined : partnerGroups[group];
    if (tier === undefined) {
      throw new UnrecognizedPageError(`partners: unknown group ${groupName}`);
    }
    // Each card from its opening tag to the next card: its name and the
    // site its onclick opens come from the same card.
    const cards = section.inner.split(cardStart).slice(1);
    if (cards.length === 0) {
      throw new UnrecognizedPageError(`partners: ${groupName} has no cards`);
    }
    for (const card of cards) {
      const open = card.slice(0, card.indexOf('>') + 1);
      const name = textOf(innerOf(card, 'h3', 'partner-card__title') ?? '');
      if (name === '') {
        throw new UnrecognizedPageError(
          `partners: ${groupName} card without name`,
        );
      }
      const onclick = attribute(open, 'onclick') ?? '';
      partners.push({
        name,
        tier,
        website: opensSite.exec(onclick)?.groups?.['url'] ?? null,
      });
    }
  }
  if (partners.length === 0) {
    throw new UnrecognizedPageError('partners: no partners');
  }
  // Most cards open their partner's site: none at all means the links
  // moved, and keeping the last partners beats dropping every website.
  if (partners.every(({ website }) => website === null)) {
    throw new UnrecognizedPageError('partners: no card opens a site');
  }
  return partners;
};

const announcementHeading = /С\s*О\s*О\s*П\s*Ш\s*Т\s*Е\s*Н\s*И\s*Е/u;
// The announcement's text is collapsed by textOf: one space between words.
const defenceDate =
  /(?<!\p{Letter})На (?<day>\d{1,2})\. ?(?<month>\d{1,2})\. ?(?<year>\d{4})/u;
const candidateStart = /кандидат(?:от|ката|ка)? (?:м-р\.? )?/iu;
const candidateEnd = / ќе (?:го|ја) брани/u;
const titleOpen = '„';
const titleClosers: ReadonlySet<string> = new Set(['"', '“', '”']);
const mentorStart = /под (?:ко)?менторство на /u;
// The dateline that closes an announcement: "Скопје, 02.12.2026 година",
// with or without its comma.
const mentorEnd = / ?Скопје(?!\p{Letter})/u;
// A title ends at its stop or a space: "Доце" is a name, not доц.
const leadingTitles = /^(?:(?:ред|вонр|проф|доц|д-р|м-р)(?:\. ?| ))+/iu;
// The longest name doctoral_dissertations keeps (varchar(255)).
const longestName = 255;
const sectionTag = /<(?<close>\/)?section\b[^>]*>/giu;
const mentorSeparator = / и |, ?/u;
const trailingStop = /\.$/u;

const padded = (value: string): string => value.padStart(2, '0');

// The text after the first match of a pattern up to the first match of an
// end after it, or null when either is missing.
const between = (
  text: string,
  start: RegExp,
  end: RegExp | string,
): null | string => {
  const found = start.exec(text);
  if (found === null) {
    return null;
  }
  const rest = text.slice(found.index + found[0].length);
  const stop = typeof end === 'string' ? rest.indexOf(end) : rest.search(end);
  return stop === -1 ? null : rest.slice(0, stop).trim();
};

// The mentors of an announcement without their titles: "проф. д-р Миле
// Јованов" is Миле Јованов, two mentors "А и Б".
export const mentorsOf = (text: string): string[] =>
  text
    .replace(trailingStop, '')
    .split(mentorSeparator)
    .map((name) => name.replace(leadingTitles, '').trim())
    .filter((name) => name !== '');

// The first quoted text, to the quote that closes it: a title that quotes
// a term inside it („Анализа на „Х“ системи“) stays whole.
const titleOf = (text: string): null | string => {
  const open = text.indexOf(titleOpen);
  if (open === -1) {
    return null;
  }
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    const character = text.charAt(index);
    if (character === titleOpen) {
      depth += 1;
    } else if (titleClosers.has(character)) {
      depth -= 1;
      if (depth === 0) {
        const title = text.slice(open + 1, index).trim();
        return title === '' ? null : title;
      }
    }
  }
  return null;
};

// An announcement, or null when it names no date (or one no calendar has),
// candidate or title, or a name too long to keep.
const defenceOf = (text: string): Defence | null => {
  const date = defenceDate.exec(text)?.groups;
  const candidate = between(text, candidateStart, candidateEnd);
  // The title the candidate defends: quotes before them name something else.
  const title = titleOf(text.slice(Math.max(0, text.search(candidateEnd))));
  if (
    date === undefined ||
    candidate === null ||
    candidate === '' ||
    title === null
  ) {
    return null;
  }
  const { day = '', month = '', year = '' } = date;
  const mentorText = between(`${text} Скопје`, mentorStart, mentorEnd);
  const mentors = mentorText === null ? [] : mentorsOf(mentorText);
  if (
    Number(day) < 1 ||
    Number(day) > daysIn(Number(year), Number(month)) ||
    candidate.length > longestName ||
    mentors.join(', ').length > longestName
  ) {
    return null;
  }
  return {
    candidate,
    date: `${year}-${padded(month)}-${padded(day)}`,
    mentors,
    title,
  };
};

// The tab's HTML from its opening tag to its own closing tag: the tabs
// hold sections of their own, so the first closing tag need not be its end.
const tabOf = (html: string, start: number): string => {
  let depth = 1;
  for (const tag of html.slice(start).matchAll(sectionTag)) {
    depth += tag.groups?.['close'] === undefined ? 1 : -1;
    if (depth === 0) {
      return html.slice(start, start + tag.index);
    }
  }
  throw new UnrecognizedPageError('defences: the defences tab does not end');
};

// The doctoral studies page's tab of public defences: one announcement
// (СООПШТЕНИЕ) per defence, written as prose: on the date, the candidate
// defends the quoted title under the mentor. No announcement is a page
// without upcoming defences; one that cannot be read (a postponement, a
// new wording) is set aside without losing the others.
export const parseDefences = (html: string): DefencesPage => {
  const panel = elements(html, 'section', 'page-tabs__panel').find(({ open }) =>
    (attribute(open, 'id') ?? '').endsWith(
      '-panel-javni-odbrani-na-doktorski-disertacii',
    ),
  );
  if (panel === undefined) {
    throw new UnrecognizedPageError('defences: no defences tab');
  }
  const tab = textOf(tabOf(html, html.indexOf(panel.open) + panel.open.length));
  const [before = '', ...announcements] = tab.split(announcementHeading);
  const defences: Defence[] = [];
  // Text before the first announcement is one written in a way not known
  // here.
  const unreadable: string[] =
    before.trim() === '' ? [] : [before.trim().slice(0, 120)];
  for (const announcement of announcements) {
    const text = announcement.trim();
    const defence = defenceOf(text);
    if (defence === null) {
      unreadable.push(text.slice(0, 120));
    } else {
      defences.push(defence);
    }
  }
  return { defences, unreadable };
};

const kadarSchema = z.array(
  z.object({
    featured_media: z.number().int().nullish(),
    id: z.number().int(),
    link: z.string(),
    title: z.object({ rendered: z.string() }),
  }),
);

// One page of the staff profile list of the WordPress REST API.
export const parseKadarList = (body: unknown): KadarEntry[] => {
  const parsed = kadarSchema.safeParse(body);
  if (!parsed.success) {
    throw new UnrecognizedPageError('profile list: unexpected response');
  }
  return parsed.data.map((entry) => ({
    id: entry.id,
    link: entry.link,
    media:
      entry.featured_media === null ||
      entry.featured_media === undefined ||
      entry.featured_media === 0
        ? null
        : entry.featured_media,
    name: textOf(entry.title.rendered),
  }));
};

const mediaSchema = z.array(
  z.object({ id: z.number().int(), source_url: z.string() }),
);

// The photo addresses of a page of the media list by id; the faculty's
// default image is no photo.
export const parseMedia = (body: unknown): Map<number, string> => {
  const parsed = mediaSchema.safeParse(body);
  if (!parsed.success) {
    throw new UnrecognizedPageError('media list: unexpected response');
  }
  return new Map(
    parsed.data
      .filter(({ source_url: url }) => !url.includes(defaultPhotoName))
      .map(({ id, source_url: url }) => [id, url]),
  );
};

const divTag = /<(?<close>\/)?div\b[^>]*>/giu;
const emptyBio =
  /<p\s[^>]*class="[^"]*\bstaff-empty\b[^"]*"[^>]*>[\s\S]*?<\/p>/giu;

// The biography of a profile page: the paragraphs of its resume tab as
// text, separated by blank lines; null when the tab is empty or holds only
// the site's "no data" note. A page without the tab is not a profile page
// the parser knows.
export const parseBio = (html: string): null | string => {
  const start = html.search(resumeTab);
  if (start === -1) {
    throw new UnrecognizedPageError('profile: no resume tab');
  }
  const after = html.indexOf('>', start) + 1;
  // The panel ends at the div that closes it, so a last tab stops before
  // the page's footer, and at the latest where the next panel's opening
  // tag starts, so a panel whose divs do not balance stops there.
  const marker = html.indexOf('id="tab-', after);
  let end = marker === -1 ? html.length : html.lastIndexOf('<', marker);
  let depth = 1;
  divTag.lastIndex = after;
  for (let tag = divTag.exec(html); tag !== null && tag.index < end;) {
    depth += tag.groups?.['close'] === undefined ? 1 : -1;
    if (depth === 0) {
      end = tag.index;
      break;
    }
    tag = divTag.exec(html);
  }
  const panel = html.slice(after, end).replaceAll(emptyBio, '');
  const paragraphs = panel
    .replaceAll(blockEnd, '\n')
    .split('\n')
    .map((paragraph) => textOf(paragraph))
    .filter((paragraph) => paragraph !== '');
  return paragraphs.length === 0 ? null : paragraphs.join('\n\n');
};

const titlePattern = /<title[^>]*>(?<title>[^<]*)<\/title>/iu;

// Whether a syllabus page is the site's empty answer for a code it does not
// know: its title names the code alone ("F18L3S07 – ФИНКИ"), where a real
// page names the course first ("Маркетинг (F23L1S026) – ФИНКИ"). A page
// without a title is not judged.
export const isMissingSyllabus = (html: string, code: string): boolean => {
  const title = titlePattern.exec(html)?.groups?.['title'];
  if (title === undefined) {
    return false;
  }
  const [named = ''] = decodeEntities(title).split(' – ', 1);
  return named.trim() === code;
};

// A book of a syllabus page's literature (section 22): "1. Authors |
// Title | Publisher | Year", required (22.1) or additional (22.2).
export type Book = {
  readonly authors: string;
  readonly publisher: null | string;
  readonly required: boolean;
  readonly title: string;
  readonly year: null | number;
};

const literatureHeadings = [
  ['Задолжителна литература', true],
  ['Дополнителна литература', false],
] as const;
const booksListStart = '<div class="finki-books-list">';
const lineBreak = /<br\s*\/?>/iu;
// Invisible direction marks the site leaves inside author names.
const directionMarks = [
  '\u{200E}',
  '\u{200F}',
  '\u{202A}',
  '\u{202B}',
  '\u{202C}',
  '\u{202D}',
  '\u{202E}',
];
const withoutDirectionMarks = (text: string): string => {
  let rest = text;
  for (const mark of directionMarks) rest = rest.replaceAll(mark, '');
  return rest;
};
const bookNumber = /^\d+\.\s*/u;
const bookYear = /\b(?<year>\d{4})\b/u;
// The column header an empty list shows in place of books.
const listHeader = 'Ред.бр.';

// The list under one heading, or undefined when the page has none: a list
// past the next heading belongs to that one.
const booksList = (html: string, heading: string): string | undefined => {
  const at = html.indexOf(`${heading}</strong>`);
  const next = at === -1 ? -1 : html.indexOf('<strong>', at);
  const found = at === -1 ? -1 : html.indexOf(booksListStart, at);
  const start = next !== -1 && next < found ? -1 : found;
  const end = start === -1 ? -1 : html.indexOf('</div>', start);
  return end === -1
    ? undefined
    : html.slice(start + booksListStart.length, end);
};

const onlyYear = /^\d{4}$/u;

const bookOf = (line: string, required: boolean): Book => {
  const parts = line.split('|').map((part) => part.trim());
  if (parts.length < 2) {
    return { authors: '', publisher: null, required, title: line, year: null };
  }
  // Three columns ending in a year leave out the publisher.
  const [first = '', second = '', third = ''] = parts;
  const columns =
    parts.length === 3 && onlyYear.test(third)
      ? [first, second, '', third]
      : parts;
  const [authors = '', title = '', publisher = '', year = ''] = columns;
  const found = bookYear.exec(year)?.groups?.['year'];
  return {
    authors,
    publisher: publisher === '' ? null : publisher,
    required,
    title,
    year: found === undefined ? null : Number(found),
  };
};

// The literature of a syllabus page, required books first, each book once;
// empty when the page lists none.
export const parseLiterature = (html: string): Book[] => {
  const seen = new Set<string>();
  return literatureHeadings.flatMap(([heading, required]) =>
    (booksList(html, heading) ?? '')
      .split(lineBreak)
      .map((line) =>
        textOf(withoutDirectionMarks(line)).replace(bookNumber, ''),
      )
      .filter((line) => line !== '' && !line.startsWith(listHeader))
      .map((line) => bookOf(line, required))
      .filter(({ authors, publisher, title, year }) => {
        const key = JSON.stringify([authors, title, publisher, year]);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }),
  );
};
