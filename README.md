# FINKI Hub data

The Directus project that holds the FINKI Hub data: courses and their
curricula, staff, rooms, students, the student council, the dean's office,
Discord channels, the Moodle course-history snapshot and the enrollment
counts derived from it. Directus is the source of truth: every change is
made in Directus, and every consumer reads it through the Directus API.

The live instance is <https://data.finki-hub.com>.

## What is in this repository

| Path                                                      | What it holds                                                                                                                                                                                                                                                               |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/data-model/`                                         | The schema as code: every collection, field, relation, label and Studio presentation `npm run setup` installs.                                                                                                                                                              |
| `src/flows/`                                              | The managed Flows: Moodle snapshot import, history index, enrollment counts and their schedule, and the timetable, thesis and faculty structure imports.                                                                                                                    |
| `directus/extensions/directus-extension-data-operations/` | The coordinator of the derived data, the snapshot import, the write guards, the dashboard panels, the status endpoint, the `/catalog` endpoint and the `/docs` API reference.                                                                                               |
| `directus/extensions/directus-extension-course-search/`   | The **Search** layout over Moodle users (by name in Cyrillic or Latin, or the name in a mail address; has all of / none of these courses, matched by course or by exact Moodle course name; students only; active in an academic year; the matching users download as CSV), and the **Thesis Search** layout over the theses. |
| `directus/branding/`                                      | Logo, login artwork and theme, applied by `npm run brand`.                                                                                                                                                                                                                  |
| `test/`                                                   | Unit and contract tests (`npm test`), plus two opt-in integration suites.                                                                                                                                                                                                   |

The `Dockerfile` builds the image `ghcr.io/finki-hub/data`: the official
Directus image with the CSV-import patch (`directus/patch-csv-import.cjs`)
and both extensions built in from source; their bundles (`dist/`) are build
output and not committed.

## Reading the data

The data is public and read-only for anonymous callers, with CORS open.
Of the uploaded files, only the exam schedules (the `Exam sessions` folder)
are public, at `/assets/<file id>/<file name>`. Each session also has a
stable link, `/exam-sessions/<slug>`, that redirects to its current file.
**[data.finki-hub.com/docs](https://data.finki-hub.com/docs)** is the
interactive API reference: every public collection described and grouped by
subject, the query parameters, and the `/catalog` files, built from the
OpenAPI document Directus generates for anonymous callers
(`/docs/openapi.json`; the raw one is `/server/specs/oas`, the GraphQL
schema `/server/specs/graphql`).

- **REST:** `GET https://data.finki-hub.com/items/<collection>`, with the
  usual Directus `fields`, `filter`, `sort`, `limit` and `deep` parameters,
  for example `/items/courses?fields=name,abbreviation,discord_channels.discord_channel.channel`.
- **GraphQL:** `POST https://data.finki-hub.com/graphql`.
- **Schema:** `GET /collections`, `/fields` and `/relations` describe every
  public collection.

Public collections: `courses`, `course_curricula`, `curriculum_entries`,
`curriculum_entry_program_states`, `curriculum_generations`,
`study_programs`, `degree_programs`, `course_equivalencies`,
`course_equivalency_members`,
`course_enrollments`, `academic_years`, `staff`, `staff_openalex_profiles`,
`teaching_assignments`,
`course_teaching`, `course_accreditation_staff`, `timetables`,
`timetable_lessons`, `timetable_slots`, `timetable_slot_staff`, `timetable_slot_courses`, `room_aliases`, `bachelor_theses`,
`master_theses`,
`bachelor_thesis_staff`, `bachelor_thesis_stages`, `master_thesis_staff`, `doctoral_dissertations`, `rooms`, `deans_office`,
`institutes`, `institute_members`, `faculty_centers`, `faculty_body_members`,
`partners`, `research_projects`, `research_project_members`,
`teaching_allocations`, `teaching_allocation_courses`, `teaching_allocation_staff`,
`discord_channels`,
`discord_channel_courses`, `student_council`, `exam_sessions`, `exams`,
`exam_courses`, `exam_rooms`, `exam_changes`, `exam_change_courses`, `academic_calendar`,
`staff_consultations` and `anto_quotes`. Students are public only as council members, by name
(`students` does not show their index numbers); every other student, every Moodle user,
the students' Moodle links, the operations bookkeeping and
`faculty_import_issues` stay private. The theses give their students' names
and index numbers, as the faculty's own thesis lists do. These read permissions (and the `MCP` role's
identical ones) are declared in `src/data-model/access.ts` and created by
`npm run setup`.

### The course catalog

`GET https://data.finki-hub.com/catalog/courses.json` serves every course
with its accreditations, staff and enrollment counts, built from the live
data by rules the collections alone do not carry (the staff from timetables,
accreditation or manual links, the level from the code, only published
generations and years). The definition lives in
`directus/extensions/directus-extension-data-operations/src/exports/`. The
file is rebuilt at most once a minute and carries its SHA-256 as the `ETag`;
when a rebuild fails (for example an Active course without a professor), the
last good file keeps being served.

Everything else is read from `/items`. Exam schedules, the files of the
`Exam sessions` folder, are public at `/assets/<file id>/<file name>`.
`/exam-sessions` lists every session with its file's name and its stable link,
`/exam-sessions/<slug>`, the session's name in Latin letters (for example
`2025-2026-juni`). The link redirects to the session's current file, so it
keeps working when the file is replaced; renaming the session changes it.

### MCP

Directus's built-in MCP server is enabled at
`https://data.finki-hub.com/mcp`. It needs a static token of a user; the
`MCP` role reads exactly what the public API reads.

### AI assistant

Studio's AI assistant uses the OpenAI key set in **Settings → AI**. Its
system prompt is owned by this repository and installed by setup: Directus's
own prompt (`directus/ai/directus-default-prompt.md`, repeated because a
custom prompt replaces it) followed by the
FINKI Hub context (`directus/ai/finki-hub-context.md`: the private
collections, the derived data and that the schema lives in code). The
Integration workflow fails when a Directus release changes its own prompt, so
the copy is refreshed. Edit the files, not the setting.

## Data model

The model is declared in `src/data-model/` and installed by
`npm run setup`. Studio shows every collection, field and folder name in
Title Case and files the collections into folders by subject: Search,
Courses, Teaching, Accreditations, Degree Programs, People, Timetables &
Rooms, Enrollments, Theses, Discord Bot and Internals. People also holds the
institutes, their members and the centers, and each student's Moodle
account. Search holds the
Moodle users and their **Search** bookmark, which finds students by the
courses they took or did not. By course (the default), a course matches
every Moodle course the last count counted for it, in any year: its name
variants, English names and Moodle course links, so Search agrees with the
enrollment counts. By Moodle course name, a name matches only that exact
history line. Each result marks the history lines that matched. **Students**
leaves out staff and outside mail addresses (an account without a visible
address stays: most are students who hide it), and **Active in** one
or more years keeps the users with a Moodle course counted for any of those
academic years. By course, **Has these courses in those years** asks the
same of every required course. The name field also takes an index number or
its start (`2210` finds every index number starting with it), and **Group**
keeps the accounts of the students of one group (the enrollment year, or Стари and
Екстерни), both through Student Moodle links (below). Each result names the
index number and group of the students linked to it, and the CSV export
carries them. The main collections:

- **Courses** (`courses`): name, English name (the official one from FINKI's
  English subject pages, published as `name-en`), abbreviation, tags,
  teaching status and the syllabus: degree cycle, objectives and content in
  Macedonian and English, from FINKI's subject page of the course's 2023
  curriculum entry (2018 for a course with none). The syllabus is in the API,
  not in `courses.json`.
  Their curriculum lives in **Curriculum Links** (`course_curricula`, one
  per generation), who taught them in each semester in **Timetable Teaching**
  (`course_teaching`, from the timetables, below), the professors of the
  years before them in **Past Teaching** (below), their syllabus teachers
  in **Accreditation Teachers** (`course_accreditation_staff`), hand-kept
  staff in **Manual Teaching Staff** (`teaching_assignments`), their Discord
  channels in `discord_channel_courses`. `courses.json` publishes as
  professors and assistants who taught the course in the six latest main
  timetables (three years), grouped by position, else
  its accreditation teachers as professors, else its hand-kept staff; a
  status of All professors replaces the professors as before. Per published
  generation, `courses.json` also publishes when the course can be enrolled
  and passed: `<code>-available-from`, `<code>-available-until` and
  `<code>-available`, worked out on the day the file is built. FINKI
  activates a course when the accreditation's first generation reaches its
  study year and deactivates it eight years later: a winter course closes
  after the September session, a summer one after the January session
  (2018 semester 1 until 2026-09-30, semester 2 until 2027-01-31).
- **Accreditations** (`curriculum_generations`), **Accreditation Programs**
  (`study_programs`) and **Accreditation Subjects** (`curriculum_entries`,
  with their program states in `curriculum_entry_program_states`), and
  **Equivalencies** (`course_equivalencies`, `course_equivalency_members`):
  the 2011, 2013, 2018 and 2023 curricula as rows. A generation, program or academic year
  reaches `courses.json` only once its **Published** flag is set. An
  entry's code gives its level (`F18L3W055` is level 3); a 2011
  (`ETF061Z01`) or 2013 (`CSEW505`) code gives none and is admitted only on
  an entry of that generation.
- **Staff, rooms, dean's office, students, student council and Discord
  channels**: plain lists. A course may have several Discord channels (an
  undergraduate and a master's one). **FINKI Staff** (`staff.finki`) is off
  for other faculties' professors, visiting professors and external
  collaborators: only FINKI staff are marked inactive when they leave.
- **Exam sessions and Anto quotes** (`exam_sessions`, `anto_quotes`): what
  the bots publish beside the course data. A session's schedule is
  uploaded on its form, or added by the exam import from the faculty's
  site; the file lands in the R2 storage location. An Excel schedule is
  also read into **Exams** (below).
- **Moodle users** (`moodle_users`): the scraper's snapshot, replaced as a
  whole (below).
- **Derived** (`moodle_course_entries`, `moodle_history_memberships`,
  `moodle_counted_lines`, `course_enrollments`): rebuilt by the Flows,
  never edited by hand. The database refuses any other writer.

Database rules Directus cannot express (composite unique keys, curriculum
guards, write guards of the derived tables and the statement triggers that
mark the derived data stale) are bundled migrations of the data-operations
extension that setup applies.

## Enrollment counts

A course's count for an academic year is the number of distinct Moodle
accounts in at least one Moodle course (`moodle_course_entries`, **Moodle
Courses**) counted for that course and year. Staff accounts, the ones
whose mail is at `@finki.ukim.mk` itself (not `@students.finki.ukim.mk`),
teach the course and are left out; an account with no mail counts. Two
kinds of rule count a Moodle course:

- a **Moodle Pattern** (`moodle_pattern_mappings`) tests its pattern
  against each Moodle course name and, for an all-years pattern, reads the
  year from the name with its year pattern; an only-in-year pattern counts
  its Moodle courses in its own year and replaces the course's all-years
  patterns there;
- a **Moodle Course Link** (`moodle_course_mappings`) links one Moodle
  course to a course and year by hand, and then overrides every pattern for
  that Moodle course.

A new course gets the default mapping `<name>-` automatically. The counts
refresh by themselves: every edit of a source table marks the history
index or the counts pending inside its own transaction, and **Data /
Process pending** (every 15 seconds) runs the first pending one. **Data /
Mark pending** (the **Recalculate** panel) marks them pending by hand and
retries a failed run. The **Unmapped Moodle Courses** bookmark lists the
Moodle courses no rule counts.

## Degree programs

**Degree programs** (`degree_programs`) lists the programs FCSE offers as
finki.ukim.mk names them: each official code (KN23, KN23_3, BKK23_2, KNID)
with its names, cycle, duration, accreditation year, language (only where
an official page states it) and page. A first-cycle program links the
**Accreditation Programs** curriculum column its courses' states are kept under;
the four- and three-year variants of a program share one. Where the
program page has them, a row also keeps the awarded degree title (in
Macedonian and English), the total ECTS, the coordinator (linked to
**Staff**, which lists their **Coordinated Programs**), the description
and the curriculum rules (course counts, elective limits); the 2018 pages
list only courses. **Learning outcomes** keeps the program's specific
qualification descriptors from its accreditation (knowledge and
understanding, applying it, making judgements, communication and learning
skills), in the program's language, as plain text: each descriptor type
on a line ending in a colon, its items below as lines starting with `- `,
and a blank line between types. Edit it in Studio when the faculty adds or retires a
program. **Active** is off for a program of a deactivated accreditation
(all 2013 programs); it marks the row for readers of the collection and
hides nothing: the program stays in `/items/degree_programs`.

A master's program's courses are in **Program Courses**
(`degree_program_courses`): each mandatory course with its semester, each
elective with its group (the program's or the faculty's list, winter or
summer, or a group of its own name) and recommended semester, with the
code, ECTS and prerequisites the program page gives. **Elective
Slots** (`degree_program_slots`) say how many electives each semester
takes, and from which lists. The master's courses are courses with
**Degree Cycle** Second; `courses.json` carries them too, with `cycle`
`second` (and `first` on the undergraduate courses), so its readers can
tell them apart.

## Teaching staff from the timetables

**Data / Import timetables daily** (04:30) reads
[timetables-api.finki-hub.com](https://github.com/finki-hub/timetables-listing),
which keeps every EduPage timetable in R2. It stores every listed timetable
in `timetables` and, for the main timetable of each semester (the one that
starts last), its lessons in `timetable_lessons`: the weekly periods of each
subject, class type and teacher. It fetches the visible timetables and those
never imported; **Data / Import timetables** on the dashboard does the same
by hand, or fetches every one again.

**Past Teaching** (`course_past_teaching`) gives the professors of a course
in the years no timetable lists it: the years before 2020/2021 and most
master's courses. It is inferred from the course's Moodle pages: a
professor, docent or retired professor who is in them in at least 4 of the 5
years around a year, or in all 3 when the course ran in no other, taught it
that year. In the years the timetables cover, about 97% of these did.
Left out are assistants (most were students of the same pages), accounts in
over 30 courses a year, a year up to the person's own bachelor's thesis, and
courses with over 15 professors in a year (the team project, the internship,
the diploma thesis). It is rebuilt with the staff's Moodle links; to correct
it, fix those.

`course_teaching` is derived from the lessons in the same transaction: each
staff member's weekly periods of a course in each main timetable, as
professor when their position is Редовен професор, Вонреден професор,
Доцент, Насловен вонреден професор, Насловен доцент, Визитинг професор or
Професор во пензија and assistant otherwise, whatever classes they held. The
position is today's, so whoever defended their doctorate
(`doctoral_dissertations.staff`) after a timetable began, or less than 90
days before it (the election as docent takes that long), is an assistant in
it. A subject
matches a course by its name, English name or a linked curriculum entry's
name, and a combined slot "A / B" when each part does, an alias of a part
included; a teacher matches a staff member by name, with either of two surnames left
out. Anything else needs an alias: **Course Names** (`course_aliases`)
and **Staff Names** (`staff_aliases`), in the Internals folder, map a
timetable name to a course or staff member, or ignore it without one. A name
that is someone else in every timetable ("Демонстратор 1") goes in **Staff
Names In One Timetable** (`timetable_staff_names`), which wins over them. Every
edit of an alias, a course, a staff member or a curriculum entry rebuilds
`course_teaching` at once. Filtering `timetable_lessons` by **Course Match**
or **Teacher Match** Unmatched lists what still needs an alias.

The import also keeps every class of a main timetable in
`timetable_slots`: its day, times, teachers, timetable classes and
classroom as written, with the course its subject stands for and the room
its classroom does. A classroom matches a room by name and location
either way round ("315 ТМФ", "ТМФ 315"), then by its name alone, then
a laboratory by its name after "лаб." ("лаб. 138");
**Room Names** (`room_aliases`) map any other spelling ("Б 2.1")
or ignore it without a room ("online"). An edit of a room or a room alias
rebuilds them too, and **Room Match** Unmatched lists what still needs an
alias. `timetable_slot_staff` links each slot to the staff its teachers
stand for, matched like the lessons' teachers (so the same staff aliases
apply); a staff member's form lists their **Timetable Slots**. A joint
class names two courses ("Избрани теми од математика / Дискретна
математика"): the slot's own course is set only when its subject stands
for one, and `timetable_slot_courses` links every course a slot is held
for, both parts of a joint class included, listed on the course form as
**All Timetable Slots**.

All six tables are written only by the import and its rebuild. The
import also marks the six latest main timetables **Published**
(`timetables.recent`): the window `courses.json` reads.

## Theses

**Data / Import theses daily** (05:00) reads every bachelor's and master's
thesis from the theses APIs of
[theses-listing](https://github.com/finki-hub/theses-listing)
(`bachelors-api` and `masters-api.finki-hub.com`, or `BACHELORS_API_URL`
and `MASTERS_API_URL`) into `bachelor_theses` and `master_theses`: title,
abstract, student, status, the day it was submitted (bachelor) or
defended (master), document id and the mentor and committee names as
written. Each kind has its own tables, so either can grow fields of its
own. The
theses carry no stable key, so every import replaces them all; **Data /
Import theses** on the dashboard runs it by hand. An empty or unexpected
list is refused without writing anything, and so is a list shorter than
the stored theses, since the faculty never deletes one; the button's
**Accept fewer theses** lets through a run that is meant to shrink. The
faculty's list of master's theses also holds a few doctoral dissertations;
those already in `doctoral_dissertations` are left out.

The faculty publishes no day a thesis changed stage or was defended, so the
import also records it: `bachelor_thesis_stages` gets a row whenever a
bachelor's thesis (known by its index number and the day it was submitted)
is at another stage than the last one recorded, with the day of that import
as **Since**. The first stage recorded for a thesis has no day, and the rows
are never replaced.

**Doctoral Dissertations** (`doctoral_dissertations`) are kept by hand, with
new defences and the dissertations of the UKIM repository added by the
faculty structure import: no one system lists them all. Each row has the
candidate (with their **Staff Member**, when they teach or taught here),
the title (Macedonian and English, when known), the program,
the defence date (only the year, `YYYY`, when the source gives no day) and
the mentor, linked to **Staff** (whose form lists their **Mentored
Dissertations**) and kept as written, and, from the repository, the
abstract, the repository page and the full text (for a newly announced
defence, the PDF its announcement links to). The faculty's list of
defended dissertations, its defence announcements and the UKIM repository
are the sources; the older announcements name no mentor or program, and
the repository names no day or program. The faculty structure import adds
each newly announced defence once its day has passed, and the
repository's dissertations (see [Faculty structure](#faculty-structure)). A
staff member on the faculty's list of accredited mentors for doctoral
studies has **Doctoral Mentor** on.

`bachelor_thesis_staff` and `master_thesis_staff` are derived in the same
transaction: each staff member's role (mentor, a master's committee
president, or member) on each thesis, matched to staff
exactly as the timetables' teachers are, so **Staff Names**
(`staff_aliases`) also map or ignore a thesis name. Every edit of a staff
member or an alias rebuilds them. The import answers the names still
unmatched, most frequent first. The same matching links a master's thesis to
the **Staff Member** who wrote it (`master_theses.staff`), when they teach or
taught here, and a bachelor's thesis (`bachelor_theses.staff`) only when a
namesake is ruled out: the staff member is a demonstrator or a doctoral
assistant, or has a linked later master's thesis, and no other bachelor's
student has the name (or both theses have the same mentor). All four tables
are written only by the import and its rebuild.

## Exam schedules

**Data / Import exam schedules every half hour** (at :15 and :45) reads the
Excel file of every exam session into `exams`: one row per exam with its date, start and end,
the rooms as the schedule heads them, and whether it is held by
arrangement. FINKI's schedules put one day on each sheet (named or headed
with the date; when the two differ only in the year, the weekday in the
heading decides), the rooms across the row above the first time, a half-hour
per row down column A and every exam as a block over its rooms and times;
a sheet named "По договор" lists the exams held by arrangement. An exam the
faculty moved beside the rooms, and scheduled nowhere else, keeps its date
with no time or room. One file
can schedule two sessions (June and September 2023), a day of each on a
sheet ("13.6 и 21.8.2023"): each session takes its own days. The
import cannot read a PDF schedule: its session keeps the exams loaded for it
by hand (the PDFs of 2020/2021 to 2022/2023 were loaded once) until the file
is replaced. A hidden sheet (a leftover of an earlier
schedule) is skipped, and so is one that is neither a day nor that list, as
are the reserved and taken rooms, enrolment days and headings the schedules
write among the exams. The column "Електро/ Машински" stands for rooms of the
neighbouring faculties: the rooms an exam's title names ("(223, 224, АМФ МФ)")
take its place. Saving an exam session, or replacing its file, runs
the import too, so an uploaded schedule shows up at once; **Data / Import exam
schedules** on the dashboard runs it by hand. A session whose Excel file
cannot be read keeps its last exams while the others are imported, and the
run fails naming it.

Before it reads the files, the import looks for new schedules: the cards
of finki.ukim.mk's "Распоред на испити" page, then the banner of its home
page (which can link a new schedule before that page does), then the
schedule posts on the first page of the announcements board. Their links are Excel files
shared from the faculty's SharePoint, downloaded without signing in
through SharePoint's download page (only from the site and SharePoint,
redirects included, and at most 20 MB). A schedule's title names its
session ("Распоред за први парцијални испити зимски семестар 2026/2027" is
"2026/2027 Зимски - Прв Колоквиум"; a semester or year the title leaves
out comes from its first exam). A session that does not exist yet is added
with the file in the public "Exam sessions" folder; one whose stored file
schedules other exams, or cannot be read, is linked to the faculty's file
as a new file (a file fixed by hand is replaced too, unless the faculty's
has sheets the import cannot read). The old file stays, for sessions that
share it and links to it. A session is taken from the first schedule that
names it, in that order, and nothing is ever removed. A
page, post, link or title that cannot be read fails the run, naming it,
unless the sessions it names all have a file by the end of the run. What a
run could not read (those schedules, and sessions whose stored file failed)
is kept in `exam_import_issues` until a run reads it, listed in **Needs
attention** and posted by the host alerts once it stands for 40 minutes,
so a failure the next run clears is not posted.

Each exam's name is matched to courses as the timetables' subjects are (by
name, English name, curriculum entry name, and through **Course Names**),
its notes in parentheses left out; a joint exam "A / B" is linked to each
part in `exam_courses`, and `exams.course` is set when there is exactly
one. Each exam's rooms are matched to `rooms` as the timetables' classrooms
are (by name and location, by name, and through **Room Names**), and a
laboratory also by its name after "лаб." ("лаб. 138"). "сите лаб" is every
laboratory the session's other exams name as one; `exam_rooms` links
every room a name stands for, with the name. An edit of a course, a room or
an alias rebuilds the matches, and the names of the recent sessions that
match no course are listed in **Needs attention**. These tables are written
only by the import and its rebuild.

When a session's file is replaced, the import compares the new exams with the
stored ones and adds a row to `exam_changes` for each exam added, removed, or
given another date, time or rooms, with its slot before and after. Exams are
compared by their name without notes, so one renamed or joined to another is
one removed and one added. `exam_change_courses` links each change to its
courses, matched as the exams are. A session's first schedule, and the same
file read again, add nothing.

## Faculty structure

**Data / Import faculty structure daily** (05:30) reads the public pages of
finki.ukim.mk (`FACULTY_SITE_URL` overrides the site, not the partners portal, the projects site or the allocation site) under
`/za-nas/rakovodstvo-i-organizacija/`: the Dean's office page, the teaching and
research council, the four institute pages and the list of centers, plus the
staff profiles of the WordPress REST API (`nastaven_kadar`, their photos in
`media`). It fills `institutes` (name, page and head), `institute_members`
and `faculty_centers` (name, own site and head), keeps the current
members of the management board (Деканатска управа: the dean, the vice deans
and the institute heads) and of the council (Наставно-научен совет) in
`faculty_body_members` (body, position as the page writes it, staff member and
`sort`, the place on the page; the council's position is empty), and sets
each matched staff member's `photo` and `bio` (the
resume tab of the profile page, as paragraphs; FINKI's default image is no
photo). The Dean's office page is authoritative for the head of an institute:
an institute's own page can name someone else. The parsers read the pages
without a DOM; a page whose structure they do not recognise fails the whole
run and keeps the previous data. The run pauses between requests, so it takes
a few minutes; **Data / Import faculty structure** on the dashboard runs it by
hand.

The same run checks the syllabus link (`/subject/<code>`) of every
curriculum entry of a published generation: a page the site serves only for
a code it does not know (its title is the bare code), or answers with 404 or
410, is listed in **Needs attention** as a missing syllabus page, naming the
entries that link it. A page that still fails after three tries (the site
answers bursts with 503) is left unchecked and never fails the import; one
the last run listed stays listed until a run reads it.

It also reads the partners portal
(`https://partneri.finki.ukim.mk/partners`, which decides where an internship
counts and is fresher than the partners page of the site) into `partners`: each
partner company or institution with its `tier` (`supported_by`, `gold`,
`silver`, `basic`, `startup`, `public_institution`, `ngo` or `industrial`,
from the page's groups), the `website` it links (none for some) and
`sort`, its place on the page. Every run replaces them, so a partner the
page drops is dropped here; the logos (inline images on the page) are not
kept. A partners page that cannot be read or whose groups the parser does
not know does not fail the run: the partners stay as the last run left them
and **Needs attention** lists the partners page.

It also reads the research projects site
(`https://proekti.finki.ukim.mk/public/projects`) into `research_projects`,
under the numbers the site gives them: the name, `status`, `programme`,
`funder`, `call`, `keywords`, `goals`, `results`, `publications`, `page` and
`changed` (the day the site last changed it). `research_project_members`
holds each team: the `name`, the `role` (`coordinator` or `member`) and the
staff member, matched by email, then name. Someone with a faculty email who
matches no one is listed in **Needs attention**; a collaborator from
elsewhere is kept by name only, and a student is left out. Every run replaces them. A site that cannot
be read, changed shape or lists fewer projects than it counts does not fail
the run: the projects stay as the last run left them and **Needs attention**
lists the site.

It also reads the faculty's teaching allocation
(`https://raspredelba.finki.ukim.mk`), a page per semester since winter
2022/2023. `teaching_allocations` holds each subject of a semester: the
`subject` as the site names it, its `code`, `semester` ("2026-27-W"), `academic_year`, `term`, how many
take it for the first time (`first_time`, empty when the site does not say) and
the `page`. `teaching_allocation_courses` links the courses it stands for,
matched like the timetables' subjects (through `course_aliases` too), and
`teaching_allocation_staff` its teachers: groups of `lectures`, `exercises` and
`labs`, `english`, `mentoring` and the staff member, matched by email, then
name (empty for "Демонстратор 1" and "Индустрија 1"). It is kept apart from
`course_teaching`, which says what the timetables say. A semester whose years
do not follow each other (the site lists a copy as "1025-26-W") is skipped.
The site shows only its latest ten semesters without an account, so a run
replaces the ones it lists and keeps the older ones. A site or a semester that
cannot be read, is cut short or changed shape keeps what is stored of it and is
listed in **Needs attention**.

It also reads the announced public defences of doctoral dissertations (the
**Јавни одбрани на докторски дисертации** tab of
`/studii-2/vidovi-studii/doktorski-studii/`): the date, the candidate, the
title as quoted, the PDF it links to and the mentors. The day after a defence, a candidate
`doctoral_dissertations` does not have yet (by name, case and spacing
aside, or by title and year) is added with them once, the mentor linked to staff when a single
one matches by name; program and English title stay for a person to fill
in. Every run also links the dissertations without a staff member to the one
of the candidate's name. It never changes or removes a row otherwise: correct a row rather than delete it,
since a deleted one comes back while its announcement is on the page. The
announcements leave the page some time after the defence, so a defence the
import missed is added by hand. A tab or announcement the parser cannot
read does not fail the run: the others are still added and **Needs
attention** lists the defences page.

It also reads the academic calendar
(`/studii-2/akademski-resursi-i-raspored/akademski-kalendar/`) into
`academic_calendar`. The page has a tab per cycle (`first`, `second`), each
linking the faculty's published Outlook calendar as an ICS feed, the one
address off the site the import reads (only under
`https://outlook.office365.com/owa/calendar/`). Each event becomes a row
with its `name` as the calendar gives it (Настава, Колоквиумска недела,
Прва испитна сесија, Неработен ден and so on; the typo "ипитна" is corrected
and "Први/Втори парцијални испити" become "Прва/Втора колоквиумска недела")
and its `starts` and `ends`,
the first and last day (`YYYY-MM-DD`, both included: the feed's exclusive
end is moved back a day). Every run replaces a cycle's events when its feed
lists any; a feed that cannot be read, is not an iCalendar or has an event
that repeats keeps that cycle's events as the last run left them and is
listed in **Needs attention**. An empty feed (the second cycle's, today)
also keeps them, without an issue.

It also reads the weekly consultation hours on the staff profiles into
`staff_consultations`: the staff member, the `day` (1 Monday to 7 Sunday),
`starts` and `ends` (HH:MM), the `place` as the page names it (empty when
online only), the `room` it stands for (matched like a timetable's
classroom, by name or room alias; a place that names only a building, as
"АНЕКС ФЕИТ", is the staff member's office there) and whether it can be
attended `online`.
One-off changes are not on the profiles, only on the staff member's
consultations page (`staff.consultations`). Every run replaces them, unless
no profile lists any. A slot that cannot be read, or an import that finds
none, is listed in **Needs attention** and does not fail the run.

It also reads the faculty's doctoral dissertations from the UKIM repository
(`https://repository.ukim.mk`, its two dissertation collections: before
and of the Doctoral School), those whose publisher is the faculty: the
candidate, the title (an English alternative title as `title_en`), the
abstract, the repository page, the full text and the year and mentor its
description gives. The repository holds dissertations from 2013, the
faculty's own list starts in 2019. A dissertation is the same as a row
when it was defended within a year of it and its candidate shares two
names with the row's (in either script and order) or its title is the
row's: a row it matches has only its empty fields filled (the mentor only
when the row names none), and one no row matches is added with the year
as its defence date, the mentor linked to staff when a single one
matches by name. One that two rows could both be is left alone. As with
the defences it never changes or removes what a row holds: a deleted
dissertation comes back while the repository has it. A repository that
cannot be read does not fail the run: nothing is added from it and
**Needs attention** lists the UKIM repository.

It also reads the literature of every page it reads (section 22, required
and additional books) into `curriculum_entries.literature`, a list of
`{authors, title, publisher, year, required}`, each book once; every entry
linking the page takes it. Today only the 2023 pages list books; a page
without books, or left unchecked, keeps the literature its entries have, so
the 2013 and 2018 literature loaded from the syllabi of the accreditations
stays.
The grading breakdown and class hours of the pages are not imported: they are
not reliable.

People are matched to staff by their profile page (`staff.profile`), then
email, then name without titles; a name two staff members share matches no
one. Anyone left over is listed in **Needs attention** (stored in
`faculty_import_issues`, a private table in Internals): add the profile page or
email to the staff member and the next import links them. `deans_office` stays
the place for terms and history (`faculty_body_members` holds the current
state only, replaced on every run); the import only flags a current term that differs from the Dean's
office page in the same list. `institutes`, `institute_members`,
`faculty_centers`, `faculty_body_members`, `faculty_import_issues`,
`partners`, `academic_calendar`, `staff_consultations`, `research_projects`,
`research_project_members`, `teaching_allocations`, `teaching_allocation_courses`
and `teaching_allocation_staff` are written only by the import (the database refuses other writes); `photo` and
`bio` of staff are read-only in Studio and written only by the import, while every
other staff column stays editable. Deploy order: `npm run setup` (it adds the
columns, tables and Flows) before the image that contains the extension, and
again once that image runs, which installs the indexes and write guards of new
tables.

## Statistics

The **Statistics** dashboard in Studio (installed by setup like Data
operations) charts theses per year, bachelor theses mentored and the
teaching load of the six published semesters by staff member, course
enrollments per academic year and the use of each room. Nothing is stored for it: each chart groups
and aggregates a public collection as it reads it, and any API reader can
ask the same, for example
`/items/bachelor_thesis_staff?aggregate[count]=id&groupBy[]=staff&groupBy[]=year&filter[role][_eq]=mentor`.
The thesis tables and their staff tables carry the thesis's `year` for
this.

## Replacing the Moodle snapshot

The snapshot comes from
[`courses-scraper`](https://github.com/finki-hub/courses-scraper), unchanged.
It refreshes itself every Sunday: the host's `directus-moodle-sync.timer`
(in `deploy/`) runs the `moodle-sync` service of `compose.prod.yaml`, which
scrapes the new Moodle instance over the newest `profiles-*.csv` in
**Moodle snapshots (private)** (the old instance no longer changes), checks
that no profile was lost, uploads the result there and runs the import
below. It keeps the newest 8 exports and 8 import backups, and a failure
posts a Discord alert. To run it now: `systemctl start directus-moodle-sync`.

By hand:

1. Run the scraper to produce `profiles.csv` (its 38 headers, no `id`).
2. Upload it to the File Library folder **Moodle snapshots (private)**.
3. Run **Import Moodle snapshot** on the **Data operations** dashboard,
   pick the file and confirm **Replace the whole active Moodle snapshot**.

The import stages and validates the file, writes a private backup CSV of
the current Moodle users, then replaces them in one step. Every edit made
to a Moodle user in Studio since the last import is replaced too; mappings
and every other collection are kept. The history index and counts then
refresh on their own.

## Students' Moodle accounts

**Student Moodle links** (`student_moodle_links`, People) gives every
student one row: their account on courses.finki.ukim.mk (a Moodle user, and
through it their course history), or why they have none yet. The two share
no key (a Moodle mail never carries the index number), so the student link
rebuild matches them by name and lets the years settle a shared name:

- **Name**: the only student and the only account carrying the name, in
  any word order and in either script (`Davchev Jovan` is `Јован Давчев`),
  hyphens read as spaces. Staff accounts (`@finki.ukim.mk`) are never
  matched.
- **Name and year**: several students or accounts share the name, and one
  pair's years fit clearly better than every other pair of its student and
  its account. The enrollment year is the index number's first two digits
  (`22xxxx` enrolled in 2022; the old numbers tell none, and an external one,
  `ext22…`, counts only for the accounts the others of the name leave). It is
  checked against the year the account was made, which the account number
  tells (Moodle numbers its accounts in the order it creates them, and the
  numbers of each year's students form one block, learned from the
  name-only links), and against the year its counted course history starts,
  with first-year courses of a curriculum. **Year fit** scores the pair, 5
  when all three agree.
- **Name, year and courses**: two or three students of one name enrolled
  the same year, so the years fit every pair. The index number's third digit
  is the programme the student enrolled in, and each year's programmes take
  their own courses: the course history of each account picks the student
  whose programme it fits, learned from the students already linked. The
  bachelor's thesis under each index number adds to it: most submit it in
  the year or two after their last course. It links only when one
  assignment is far likelier than every other; on linked students paired up
  under a shared name, 99% came back right. It also decides one account
  between two or three students, so a new student of the same name does not
  take a linked one's account away; the others have none yet. A master's student (`YY9NNN`)
  is linked to the only account of the name with second-cycle courses in
  the four years after their enrollment.
- **Name on the thesis (changed surname)**: no account carries the name, but
  the bachelor's thesis under the index number has another surname, and the
  one free account with that name fits the year.
- **Similar name and year**: no account carries the name, but one with the
  same words but for spelling (ѓ/г, ќ/к, љ/л...), with a word more or less,
  or with one typo fits both years, and fits no other student.
- **Name, account of earlier studies (likely)**: a master's student, or one
  whose index number has 0 as its third digit, has no account of their own,
  and the name's only account from at least three years before becomes
  theirs, shared with the student record of those earlier studies. It is
  likely the same person (about 95%), not proven.
- **Staff account (their thesis)**: the student has no account of their own,
  but their master's thesis or dissertation belongs to a staff member
  (**Staff member** on it), whose Moodle account becomes theirs. No other
  rule gives a student a staff account.

A name only one student and one account carry is not linked when its years
point clearly to someone else (**Years disagree**). Two students of one name
who enrolled the same year, and whose courses and theses do not settle
it, cannot be told apart (**Shared name**), nor
can a student whose only similar accounts do not fit (**Similar names
only**); Needs attention lists them with their candidates. Settle one with a
row in **Manual Moodle links** (`student_moodle_overrides`): the student and
the number at the end of their profile link (`profile.php?id=…`), or no
number for a student without an account, with what proves it in **Reason**. A manual link always wins and
survives a new snapshot; it also settles the rest of its name by
elimination. It takes the account from whoever the matching gave it to; when
it is one person's second index number, tick **Shared account** and the
other one keeps the account as well. Students with no account carrying their name or one like it
(mostly the 2011 and 2012 groups, who rarely used the new Moodle) are
**No account** and are not listed. A student who had an account and is left
without any (a new student of the name took it, or it is gone from a new
snapshot) is listed as **Lost their account**, with the profile number they
had (**Last profile number**, kept across snapshots); a manual link, or one
without a number, settles it.

The rows are rebuilt after every write to a student, a manual link or a staff member, after
the counts of a new Moodle snapshot complete (Data / Process pending), and
when Directus starts (an imported thesis counts from the next rebuild); only the rows that changed are written (**Changed**).
The database refuses every other write. Both collections are private.
When the rebuild falls behind (a student without a row, or a manual link
its row does not follow) on two alert checks in a row, `deploy/alerts.py`
posts how many students wait, without naming them, and posts again when the
rows catch up. The Search bookmark finds a student's account by index
number and shows the index numbers of its results.

**Staff Moodle links** (`staff_moodle_links`, People, private too) does the
same for the staff: the account whose number their Moodle profile link gives,
else the one with their email (both must share a word of the name), else the
only `@finki.ukim.mk` account of their name. A staff member none of these
finds has no row; to link one or fix a wrong account, set their **Moodle
profile**. The rows are rebuilt after a write to a staff member, after a new
snapshot's counts and when Directus starts. The account's course history
lists the courses the person was in, which does not prove they taught them.

## Theses' students

**Master thesis students** (`master_thesis_students`) and **Bachelor
thesis students** (`bachelor_thesis_students`), both in People, give every
thesis its student. The thesis systems name their own theses' students by
index number (**Index number**); FINKI's sheet of the older master's
theses, which masters-api merges in, names them only by name, and a few
bachelor's index numbers name no student. Those are matched to a student by
name, in any word order and either script, with the year of the index
number against the year of the thesis: a master's index number is given 1
to 4 years before the defence, a bachelor's 2 to 10 before the submission.
A student who enrolled after the thesis is never its student.

- **Name and year**: the one student of the name whose index year fits.
- **Name, the others ruled out by their theses**: several fit, and the
  bachelor's theses under their index numbers rule out all but one: one
  submitted after the master's defence, or, for a bachelor's thesis, any
  other bachelor's thesis of their own.
- **Name, year and master's courses**: several fit, and only one of them
  took master's courses (second cycle, as the Moodle counts count them)
  in the years before the defence.
- **Name and bachelor's mentor (a hint)**: several fit, and only one had
  the master's thesis's mentor as their bachelor's mentor. Likely, not
  proven: check these first if a match looks wrong.
- **Name and degree**: the index number tells the degree (`YY9NNN` is a
  master's student's). A master's thesis takes the master's students of the
  name when there are any, and a bachelor's thesis never takes one.
- **Name only**: the one student of the name who enrolled before the
  thesis, whose year does not fit: for a master's thesis often their
  bachelor's index number, the master's one missing from the student list.
- **Similar name**: no student carries the name, but one with the same
  words but for spelling, a word more or less (a married name) or one typo
  has a fitting year, or is the only such student who enrolled before the
  thesis.
- **Several students**: more than one fits. Needs attention lists these
  theses, master's first, with the candidates on the row; **Manual master
  thesis students** (`master_thesis_student_overrides`) and **Manual
  bachelor thesis students** (`bachelor_thesis_student_overrides`) settle
  every thesis of a name: a student, or none. A thesis whose index number
  finds a student keeps that student, unless the two names share no word
  (a wrong index number).
- **No student**: no student record carries the name, or every one of the
  name enrolled after the thesis (mostly master's defences of 2012 to
  2016, before the student list's groups).

These links are private, but a master's thesis publishes the number they
find as **Matched Index Number** (`master_theses.matched_index`) when the
faculty gives none, for theses-listing to show. It leaves out the hints
(**Similar name** and **Name and bachelor's mentor**) and index numbers of
another degree, and follows every rebuild. A wrong one is fixed with a manual
master thesis student.

**Doctoral dissertation students** (`doctoral_dissertation_students`) do the
same for the dissertations, whose lists give only the candidate's name:
the doctoral student of the name (0 as the index number's third digit) who
enrolled before the defence, else the only one with a similar name, else
the master's student of the name who enrolled at least three years before
it. A bachelor's student of the name is never taken, since most candidates
of the earlier dissertations studied before the student list.

**Earlier student records** (`student_earlier_records`) join the index
numbers of one person, since their bachelor's, master's and doctoral
studies are separate students: two on the same Moodle account, or a
master's or doctoral student and the only earlier student of the name, if
that one defended a thesis before the later index number (about 95% right).
A student's page lists them under **Earlier index numbers** and **Later
index numbers**.

The thesis import rebuilds the rows with the theses, and an edit of a
student, a manual thesis student or a dissertation rebuilds them again. The
six collections are private; the theses themselves stay as their sources give
them. Search shows each result's theses under its index number, and its CSV
export has them in a Theses column, for users who may read them.

The **Thesis Search** bookmark (Bachelor Theses) searches the bachelor's and
master's theses and the doctoral dissertations together: by title, student
or index number and by mentor or committee member, in Cyrillic or Latin, by
kind and by year, with a CSV of the matches. It reads the theses whole and
searches them in the browser, so it finds only what the user may read;
without the private student collections a master's thesis or dissertation
shows no index number.

## The Data operations dashboard

**Insights → Data operations** starts with **Needs attention**, the data
that is not linked up yet, each row linking to where it is fixed:

- failed calculations, and the timetable, thesis, faculty structure or exam
  schedule import when it has not succeeded for 26 hours;
- schedules of finki.ukim.mk the exam import could not take, and exam
  sessions whose file it could not read;
- master's theses several students could be the student of (see
  [Theses' students](#theses-students));
- students whose Moodle account the names and years could not settle,
  newest first, each linking to its row with the candidate accounts (see
  [Students' Moodle accounts](#students-moodle-accounts));
- people of the faculty structure pages that match no staff member, a
  Dean's office term that differs from the Dean's office page, and
  curriculum entries whose syllabus link leads to a code the site does not
  know;
- subjects, teachers and rooms of the recent timetables that match nothing
  (add a Course, Staff or Room Name, or mark it ignored there);
- who the unnamed demonstrators of the recent timetables ("Демонстратор 1")
  most likely are: the only staff member in the Moodle courses of every
  subject they teach. Add a right one to **Staff Names In One Timetable**;
- names on this year's and last year's theses (mentors and committee
  members) that match no staff member or Staff Name, so those theses do not
  list them. Add the person under **Staff**, or a Staff Name: with a staff
  member it links them, without one it ignores the name (an outside
  mentor);
- Moodle courses of the current accreditations (2018 on) with at least 5
  students that nothing counts but whose name starts with a course's name.
  Latin letters typed for their Cyrillic look-alikes (a Latin K in
  "Kомпоненти", a Latin T in "ИКT") do not hide the match: both names are
  compared with them folded to Cyrillic. Fix the course's Moodle Patterns or
  add a Moodle Course Link; a Moodle course that is another course goes into
  **Left Uncounted** (`moodle_left_uncounted`, Enrollments), which only
  removes it from this list and from the alert;
- older Moodle courses (before 2018) named like a course that would fill a
  gap year: their course counts nobody in that academic year but at least 5
  students in the years before and after, so the count most likely misses
  them. They are fixed the same way.

Below it, the dashboard shows the calculations and their last
failure, the Moodle snapshot counts and the rows whose **Published** flags
decide the keys of `courses.json`, with **Recalculate** and **Import Moodle
snapshot** buttons. A manual Flow named `Data / …` can be added as another
button with no code change.

## Deployment

CI builds and pushes `ghcr.io/finki-hub/data` on every push, and weekly so
new Directus 12 releases arrive without a commit (a new major version only
by changing the `FROM` line of the `Dockerfile`). `compose.prod.yaml`, the
host's compose file, runs it with PostgreSQL; its secrets come from env
files beside it (`secrets.env`, `licence.env`, `storage.env`, `sso.env`
and `moodle-sync.env`, listed in the file), never from this repository. On the `finki-hub` host, Caddy proxies
`data.finki-hub.com` to it.

`POSTHOG_KEY` in the `.env` beside it turns on personless PostHog analytics
of the imports and calculations (`import_run`, `write_guard_rejected`);
without it nothing is sent.

To deploy a change:

1. Nothing for code: Watchtower on the host pulls each new image and
   recreates the `directus` container within the hour.
2. When the model, a Flow or a migration changed, run setup against the
   instance:

   ```sh
   DIRECTUS_URL=http://127.0.0.1:8055 DIRECTUS_ADMIN_TOKEN=... npm run setup
   ```

### Alerts

`deploy/alerts.py` posts to Discord. `directus-watch.timer` runs
`alerts.py watch` every 5 minutes, which reports what someone has to fix by
hand, once:

- new schedules the exam import could not take, and exam session files it
  could not read;
- new names in the published timetables that match no course, staff member
  or room;
- new names in the recent exam sessions that match no course;
- new names on this year's and last year's theses that match no staff
  member or Staff Name;
- new Moodle courses that are not counted although their name starts with a
  course's name, English name or alias (a Moodle pattern that misses a new
  spelling, an English group or a Latin letter typed for a Cyrillic one);
- a chat-bot question still without an answer after 15 minutes;
- more than 20 of this academic year's Moodle accounts without a student: the
  newly enrolled students are not in the list yet (nothing imports them).

What is broken is reported by Grafana, from the
[monitoring](https://github.com/finki-hub/monitoring) repository: containers
that are down or not healthy, and what `alerts.py watch` logs for it. That is a
failed data operation or Moodle snapshot import, `/catalog/courses.json` not
answering 200, the timetable, thesis, faculty structure or exam schedule import
not succeeding for over a day, and the thesis or timetables APIs serving data
read over a day ago.

`directus-links.timer` runs `alerts.py links` every Monday. It checks the
links in the chat-bot's FAQs, saved links and document sources, and posts the
ones that newly answer 404 or 410, twice ten minutes apart. A site that is
down, slow or only open on campus is not reported.

`directus-alert@.service` posts when a unit it is the `OnFailure` of fails
(the Moodle sync, the link check and the watch itself). The webhook URL is read from
`alerts.env` beside the script and never printed; the last seen state is
kept in `/var/lib/directus-alerts`, and a check that has no state yet
records what is already there without posting. To install or update them
on the host, from this repository's checkout:

```sh
install -m 755 deploy/alerts.py /root/directus/alerts.py
install -m 644 deploy/directus-watch.service deploy/directus-watch.timer \
  deploy/directus-links.service deploy/directus-links.timer \
  deploy/directus-alert@.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now directus-watch.timer directus-links.timer
```

### Read-only SQL views

`deploy/ask_views.py` keeps the `ask` schema of the database in step with the
Public policy: for every collection anonymous callers can read,
`ask.<collection>` shows the same columns and rows (the policy's row filters
are translated to SQL, and a filter it cannot translate fails the run instead
of showing more), plus a few views made for questions, built only from those
(`current_teaching`, `current_schedule`, `program_courses`,
`elective_courses`, `theses`,
`thesis_committee`, `course_names` and others). The MCP server's `query_data`
tool reads them as `ask_reader`, a login that can read `ask` and nothing
else, read-only with a 5-second statement timeout.

A view keeps Postgres from dropping a column it reads, so an event trigger
drops `ask` before any `ALTER TABLE` or `DROP TABLE`, and Studio's field
edits go through. `directus-ask-views.timer` runs `ask_views.py sync` every
minute, which rebuilds `ask` when it is missing or when the policy, the
tables, the `ask_reader` login or the script changed; a failed run posts through
`directus-alert@.service`. `ask_views.py sql` prints the SQL without running
it. To install or update it on the host:

```sh
install -m 755 deploy/ask_views.py /root/directus/ask_views.py
install -m 644 deploy/directus-ask-views.service deploy/directus-ask-views.timer \
  /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now directus-ask-views.timer
```

The login is created once, with a password that goes only to the MCP
server's environment (`ASK_DATABASE_URL`):

```sql
create role ask_reader login password '...' connection limit 5;
alter role ask_reader set default_transaction_read_only = on;
alter role ask_reader set statement_timeout = '5s';
alter role ask_reader set idle_in_transaction_session_timeout = '10s';
alter role ask_reader set search_path = ask;
```

### Backups

`deploy/backup.sh` runs nightly from `directus-backup.timer` (02:30 UTC). It
dumps the database (`pg_dump -Fc`, checked with `pg_restore --list`) and
archives the uploads volume, keeps both in `/root/directus/backups` for 7
days and uploads them to the private R2 bucket of `backup.env`: `daily/`,
plus `weekly/` on Sundays (the bucket's lifecycle rules expire old copies).
The files Directus stores in R2 are copied into `files/` of the same bucket,
which nothing expires. The keys are read from `backup.env` and
`storage.env` beside the script. A failed run posts through
`directus-alert@.service`. To install or update it on the host:

```sh
install -m 755 deploy/backup.sh /root/directus/backup.sh
install -m 644 deploy/directus-backup.service deploy/directus-backup.timer \
  /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now directus-backup.timer
```

### Restoring a backup

These steps replace the whole database. If the current one can still be read,
run `/root/directus/backup.sh` first. On a new host, first put the Compose file
and the env files back and start `db` with `docker compose up -d db`.

1. Pick a backup by the time in its name. The last 7 days are in
   `/root/directus/backups`:

   ```sh
   cd /root/directus
   stamp=20261229T023610Z # the one to restore
   ```

   Copy an older one from the bucket, where it is under `daily/` or `weekly/`:

   ```sh
   set -a; . ./backup.env; set +a
   export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare \
     RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
     RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
     RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT"
   rclone lsf "r2:$R2_BUCKET/daily/"
   rclone copy "r2:$R2_BUCKET/daily/directus-$stamp.dump" backups/
   rclone copy "r2:$R2_BUCKET/daily/uploads-$stamp.tar.zst" backups/
   ```

2. On a new host, create the `ask_reader` login as shown above. A dump does not
   contain logins, and the restore stops without it.

3. Restore the database and the uploads. The timers use the database, so they
   are stopped meanwhile; on a new host, leave out both `systemctl` lines. If a
   command fails, the rest do not run and Directus stays stopped, because it
   would set up a new, empty instance in an empty database. Fix the cause and
   run it all again:

   ```sh
   (
     set -euo pipefail
     ls "backups/directus-$stamp.dump" "backups/uploads-$stamp.tar.zst"
     systemctl stop directus-ask-views.timer directus-watch.timer
     docker compose stop directus
     docker compose exec -T db dropdb -U directus --if-exists --force directus
     docker compose exec -T db createdb -U directus directus
     docker compose exec -T db pg_restore -U directus -d directus --exit-on-error \
       < "backups/directus-$stamp.dump"
     zstd -dc "backups/uploads-$stamp.tar.zst" \
       | docker run --rm -i -v directus_uploads:/uploads alpine:3.22 tar -C /uploads -xf -
     docker compose up -d
     systemctl start directus-ask-views.timer directus-watch.timer
   )
   ```

4. Check that `/server/ping` answers and that Studio shows the data.

The files Directus stores in R2 are not part of a dump. Only if they are lost,
copy `files/` of the backup bucket back into `directus/` of the storage bucket.

Setup is idempotent: it creates what is missing, realigns enum choices,
applies the migrations and never overwrites a Studio edit of a preset,
Flow, panel, folder or permission. So a Flow changed in the code does not
change where it is installed: `flows.outdated` in the summary names every
installed Flow that differs from its template and what differs; carry the
change over in Studio or with a PATCH. It never writes a data record. A request
the rate limiter refuses is retried, so setup runs with the limiter on.

## Changing the model

Edit the declaration in `src/data-model/` (and the presentation in
`src/data-model/presentation/` when Studio should show it differently),
update the tests that pin it, run `npm test`, then deploy and run setup.
A new public field also needs adding to the Public policy's read
permission on the instance.

Setup keeps the **Viewer** policy (read-only Studio users, who sign in with
SSO; made by hand) reading every field of every collection of the model, so
a new collection needs nothing more. A project without a policy of that
name is left alone.

A collection's role in the coordinator (content, source of a calculation,
derived, staging or status) is declared once in
`coordination/collection-roles.ts`; after changing it, run
`npm run generate:invalidation` to refresh the reviewed SQL snapshot.

## Development

| Command                                             | What it does                                                                                                                                                                             |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                          | Every unit and contract test (Vitest).                                                                                                                                                   |
| `npm run check`                                     | `tsc --noEmit` and `vue-tsc` over the Vue components.                                                                                                                                    |
| `npm run lint` / `npm run format`                   | ESLint, and its fixes.                                                                                                                                                                   |
| `npm run build:operations` / `npm run build:search` | Build an extension bundle into its `dist/` (the image builds them itself).                                                                                                               |
| `npm run generate:api-docs`                         | Rewrite the model snapshot the `/docs` API reference reads (Studio names, field labels and relations of the public collections) after the model changed; a test fails while it is stale. |
| `npm run generate:invalidation`                     | Rewrite `source-invalidation.sql` from the collection roles.                                                                                                                             |
| `npm run setup`                                     | Install the model, migrations, presentation, Flows and dashboard into a running Directus.                                                                                                |
| `npm run brand`                                     | Apply the branding.                                                                                                                                                                      |
| `npm run check:exports`                             | Build every `/catalog` file with this checkout's export code from a running Directus's data (read only) and compare it with the file served now.                                         |

CI tests the exports on sample data only, and one row the live data
refuses fails its whole file. Before merging a change to an export, or to
data it reads, run the check on the live data from the change's branch:

```sh
DIRECTUS_URL=http://127.0.0.1:8055 DIRECTUS_ADMIN_TOKEN=... npm run check:exports
```

It prints `<file>: builds, <rows> rows; live <rows>, identical` (or how
many rows are new and gone), or `<file>: refused: <reason>`, and exits 1
when a file is refused.

Three suites run against a disposable, licensed Directus on loopback, never
a project holding data:

- `npm run test:csv` (the UTF-8 fix of the CSV import) and
  `npm run test:search` (the course search) on a bare project marked as
  disposable, named by `DIRECTUS_SEARCH_TEST_URL`,
  `DIRECTUS_SEARCH_TEST_TOKEN`, `DIRECTUS_SEARCH_TEST_MARKER_COLLECTION`
  and `DIRECTUS_SEARCH_TEST_MARKER_VALUE`;
- `npm run test:integration` (the public and private reads and every
  `/catalog` file) on a project setup has installed, named by
  `DIRECTUS_INTEGRATION_URL` and `DIRECTUS_INTEGRATION_TOKEN`;
- `npm run test:e2e` (Playwright: the course-history search, the thesis
  search and the Data operations dashboard in Studio) on the same project, named by
  `DIRECTUS_E2E_URL`, `DIRECTUS_E2E_EMAIL`, `DIRECTUS_E2E_PASSWORD` and
  `DIRECTUS_E2E_TOKEN`.

The **Integration** workflow runs all three on `main` and on this
repository's pull requests: it starts the development compose project with
the `DIRECTUS_LICENSE_KEY` secret, marks it, runs the CSV and search
suites, runs setup twice and then the deployment and Studio suites; a
failed Studio run uploads its Playwright traces.

## History

The data was migrated once from the `finki-hub.xlsx` workbook by an
importer that has since been removed, together with the publication of
JSON files to an R2 bucket that Directus replaces. Both remain in the git
history.

## License

This project is licensed under the terms of the MIT license.
