import { elements, textOf } from './html.js';

// The weekly consultation hours of a staff profile: a card of the page's
// sidebar with an item per slot (the day, the hours and the room). Pure:
// the page in, plain values out.

// A weekly slot as the profile page gives it.
export type ConsultationSlot = {
  // 1 Monday to 7 Sunday.
  readonly day: number;
  // HH:MM.
  readonly ends: string;
  // Whether it can be attended online.
  readonly online: boolean;
  // The room as the page names it, or null when it is online only.
  readonly place: null | string;
  // HH:MM.
  readonly starts: string;
};

// The slots of a page, and the text of each item that could not be read.
export type ConsultationsRead = {
  readonly slots: readonly ConsultationSlot[];
  readonly unreadable: readonly string[];
};

const days: ReadonlyMap<string, number> = new Map([
  ['вторник', 2],
  ['недела', 7],
  ['петок', 5],
  ['понеделник', 1],
  ['сабота', 6],
  ['среда', 3],
  ['четврток', 4],
]);

const dayLabel = 'Ден:';
const placeLabel = 'Училница:';
const hours =
  /^(?<starts>(?:[01]\d|2[0-3]):[0-5]\d)\s*[-–]\s*(?<ends>(?:[01]\d|2[0-3]):[0-5]\d)$/u;
// "Online", "Online (линк)" and "Online (Courses - Консултации)".
const onlinePlace = /^online(?:\s*\([^()]*\))?$/iu;
// The offices М1 to М13, which the pages write with a Latin M.
const latinOffice = /^M(?=\d)/u;

const after = (lines: readonly string[], label: string): null | string => {
  const line = lines.find((text) => text.startsWith(label));
  return line === undefined ? null : line.slice(label.length).trim();
};

const slotOf = (item: string): ConsultationSlot | null => {
  const lines = elements(item, 'p').map(({ inner }) => textOf(inner));
  const day = days.get((after(lines, dayLabel) ?? '').toLowerCase());
  const time = lines
    .map((line) => hours.exec(line)?.groups)
    .find((groups) => groups !== undefined);
  const starts = time?.['starts'];
  const ends = time?.['ends'];
  if (
    day === undefined ||
    starts === undefined ||
    ends === undefined ||
    ends <= starts
  ) {
    return null;
  }
  const places = (after(lines, placeLabel) ?? '')
    .split(',')
    .map((place) => place.trim())
    .filter((place) => place !== '');
  const rooms = places.filter((place) => !onlinePlace.test(place));
  return {
    day,
    ends,
    online: rooms.length < places.length,
    place:
      rooms.length === 0
        ? null
        : rooms.map((room) => room.replace(latinOffice, 'М')).join(', '),
    starts,
  };
};

// The consultation hours of a profile page: none when it has no card.
export const parseConsultations = (html: string): ConsultationsRead => {
  const slots: ConsultationSlot[] = [];
  const unreadable: string[] = [];
  for (const { inner } of elements(html, 'div', 'staff-consultations__item')) {
    const slot = slotOf(inner);
    if (slot === null) {
      unreadable.push(textOf(inner));
    } else {
      slots.push(slot);
    }
  }
  return { slots, unreadable };
};
