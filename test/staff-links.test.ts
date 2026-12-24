import { describe, expect, test } from 'vitest';

import { matchStaff } from '../directus/extensions/directus-extension-data-operations/src/students/staff-match.js';

const profile = (id: number): string =>
  `https://courses.finki.ukim.mk/user/profile.php?id=${String(id)}`;

const member = (
  id: number,
  name: string,
  { email, link }: { readonly email?: string; readonly link?: number } = {},
) => ({
  email: email ?? null,
  id,
  name,
  profile: link === undefined ? null : profile(link),
});

const account = (id: number, name: string, mail: string) => ({
  id,
  mail,
  moodleId: id,
  name,
});

describe("the staff's Moodle accounts", () => {
  test('links by the profile link before the email', () => {
    expect(
      matchStaff(
        [member(1, 'Ана Анова', { email: 'ana@finki.ukim.mk', link: 10 })],
        [
          account(10, 'Ана Анова', 'ana@finki.ukim.mk'),
          account(11, 'Guest AA', 'ana@finki.ukim.mk'),
        ],
      ),
    ).toEqual([{ match: 'profile', moodle_user: 10, staff: 1 }]);
  });

  test('links by the email, whatever its case or script of the name', () => {
    expect(
      matchStaff(
        [member(1, 'Ана Анова', { email: 'Ana@finki.ukim.mk' })],
        [account(11, 'Anova Ana', 'ana@finki.ukim.mk ')],
      ),
    ).toEqual([{ match: 'email', moodle_user: 11, staff: 1 }]);
  });

  test('links no account of another name, by neither link nor email', () => {
    expect(
      matchStaff(
        [member(1, 'Ана Анова', { email: 'info@finki.ukim.mk', link: 10 })],
        [
          account(10, 'Петар Петров', 'p@finki.ukim.mk'),
          account(11, 'Webadmin', 'info@finki.ukim.mk'),
        ],
      ),
    ).toEqual([]);
  });

  test('links by name only a staff account, and only when it is the only one', () => {
    expect(
      matchStaff(
        [
          member(1, 'Ана Анова'),
          member(2, 'Ива Ивова'),
          member(3, 'Сара Сарова'),
        ],
        [
          account(10, 'Anova Ana', 'ana.anova@finki.ukim.mk'),
          account(11, 'Ивова Ива', 'iva@students.finki.ukim.mk'),
          account(12, 'Сарова Сара', 'sara@finki.ukim.mk'),
          account(13, 'Сарова Сара', 'sara.s@finki.ukim.mk'),
        ],
      ),
    ).toEqual([{ match: 'name', moodle_user: 10, staff: 1 }]);
  });
});
