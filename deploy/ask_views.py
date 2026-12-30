#!/usr/bin/env python3
"""Mirror what the Directus Public policy can read as SQL views.

  ask_views.py sql     print the SQL that builds the `ask` schema
  ask_views.py sync    rebuild `ask` when the policy, the tables, the login
                       or this script changed, or when `ask` is missing

For every collection the Public policy can read, `ask.<collection>` shows the
same columns and rows anonymous API callers see. The convenience views at the
end are built only from those views, so they can show nothing that is not
public. The read-only `ask_reader` login (see the README) can read `ask` and
nothing else; the MCP server's query_data tool uses it.

A view keeps Postgres from dropping a column it reads, so an event trigger
drops `ask` before any ALTER TABLE or DROP TABLE, and the next sync, every
minute, builds it again.
"""
import hashlib
import json
import pathlib
import subprocess
import sys

PUBLIC_POLICY = r"""
select pm.collection, coalesce(pm.fields, ''), coalesce(pm.permissions::text, '{}')
from directus_permissions pm
join directus_access a on a.policy = pm.policy
where a.role is null and a."user" is null and pm.action = 'read'
order by pm.collection
"""
COLUMNS = r"""
select table_name, column_name from information_schema.columns
where table_schema = 'public' order by table_name, ordinal_position
"""
RELATIONS = r"""
select many_collection, many_field, one_collection, coalesce(one_field, '')
from directus_relations
"""
# System relations Directus does not list in directus_relations.
SYSTEM_RELATIONS = [("directus_files", "folder", "directus_folders", "")]

# Built only from the mirrored views; one that needs a column the policy
# does not expose fails the sync instead of exposing it.
CONVENIENCE = r"""
create view ask.current_timetable as
select id, title, term, date_from from ask.timetables
where main order by date_from desc limit 1;

create view ask.staff_directory as
select s.id, s.name, s.title, s.position, s.active, s.email, s.cabinet,
  i.name as institute, s.doctoral_mentor
from ask.staff s
left join ask.institute_members im on im.staff = s.id
left join ask.institutes i on i.id = im.institute;

create view ask.current_teaching as
select c.id as course_id, c.name as course, s.id as staff_id, s.name as staff,
  t.role, t.periods
from ask.course_teaching t
join ask.courses c on c.id = t.course
join ask.staff s on s.id = t.staff
where t.timetable = (select id from ask.current_timetable);

create view ask.current_schedule as
select sl.id as slot_id, sl.day,
  (array['понеделник','вторник','среда','четврток','петок','сабота','недела'])[sl.day] as day_name,
  sl.starts, sl.ends, sl.periods, sl.subject, sl.course as course_id,
  case sl.kind when 'п' then 'предавања' when 'ав' then 'вежби'
    when 'п+ав' then 'предавања и вежби' end as kind,
  sl.groups, sl.classroom as room, sl.room as room_id,
  -- The linked staff, then the teachers no link stands for ("Демонстратор 4").
  nullif(concat_ws(', ',
    (select string_agg(st.name, ', ' order by st.name)
       from ask.timetable_slot_staff ss join ask.staff st on st.id = ss.staff
       where ss.slot = sl.id),
    (select string_agg(btrim(n.name), ', ' order by n.at)
       from unnest(string_to_array(sl.teachers, ',')) with ordinality n(name, at)
       where btrim(n.name) <> '' and not exists (
         select 1 from ask.timetable_slot_staff ss
         where ss.slot = sl.id and ss.staff is not null
           and ss.teacher = btrim(n.name)))), '') as staff
from ask.timetable_slots sl
where sl.timetable = (select id from ask.current_timetable);

create view ask.current_schedule_staff as
select ss.slot as slot_id, st.id as staff_id, st.name as staff
from ask.timetable_slot_staff ss
join ask.staff st on st.id = ss.staff
join ask.timetable_slots sl on sl.id = ss.slot
where sl.timetable = (select id from ask.current_timetable);

create view ask.room_directory as
select r.id, r.name, r.type, r.location, r.floor, r.capacity,
  (select string_agg(a.name, ', ') from ask.room_aliases a where a.room = r.id) as aliases
from ask.rooms r;

create view ask.program_courses as
select p.code as program_code, p.name as program, p.cycle, p.accreditation,
  p.active as program_active, c.id as course_id, c.name as course,
  (d.semester + 1) / 2 as study_year, d.semester,
  d.kind, d.credits, d.group_name, d.requires as prerequisites,
  null::int as only_years
from ask.degree_program_courses d
join ask.degree_programs p on p.id = d.program
join ask.courses c on c.id = d.course
union all
select dp.code, dp.name, 'first', g.code, dp.active, c.id, c.name,
  (coalesce(substring(st.state from 'сем\. (\d)')::int, e.semester) + 1) / 2,
  coalesce(substring(st.state from 'сем\. (\d)')::int, e.semester),
  case when st.state like 'задолжителен%' then 'mandatory' else 'elective' end,
  cc.credits, null, nullif(e.prerequisites, '---'),
  -- "(4 г.)": mandatory only in the four-year variant of the programme.
  substring(st.state from '\((\d)\.? г')::int
from ask.curriculum_entry_program_states st
join ask.curriculum_entries e on e.id = st.entry
join ask.curriculum_generations g on g.id = e.generation
join ask.study_programs sp on sp.id = st.program
join ask.degree_programs dp
  on dp.code = upper(sp.code) || right(g.code, 2) and dp.cycle = 'first'
join ask.course_curricula cc on cc.entry = e.id
join ask.courses c on c.id = cc.course
where st.state <> 'нема';

create view ask.course_names as
select c.id as course_id, c.name as course, m.label as former_name,
  g.code as accreditation
from ask.course_equivalencies e
join ask.course_equivalency_members m on m.equivalency = e.id
join ask.courses c on c.id = e.course
left join ask.curriculum_generations g on g.id = m.generation;

-- The year as people write it: academic_year in course_enrollments is an id, and
-- the ids run backwards.
create view ask.course_students as
select c.id as course_id, c.name as course, y.label as academic_year,
  e.count as students
from ask.course_enrollments e
join ask.courses c on c.id = e.course
join ask.academic_years y on y.id = e.academic_year;

-- Electives with whether each was held the last time its term came round: in the
-- timetable, or with enrolled students (some are held without classes).
-- A course can be mandatory in one variant only, so the three-year one has rows of
-- its own, with '_3' after the program's code, where every course of semesters 7
-- and 8 but the thesis is an elective too. A timetable newer than the
-- enrolments decides alone.
create view ask.elective_courses as
with offered as (
  select * from ask.program_courses
  where cycle = 'first' and program_active and (kind = 'elective' or only_years = 3)
  union all
  select program_code || '_3', program || ' (тригодишни)', cycle, accreditation,
    program_active, course_id, course, study_year, semester, kind, credits, group_name,
    prerequisites, only_years
  from ask.program_courses
  where cycle = 'first' and program_active
    and (kind = 'elective' or only_years = 4
      or (semester >= 7 and course <> 'Дипломска работа'))
    and program_code in (
      select program_code from ask.program_courses where only_years is not null)
), term as (
  -- For each term: its newest timetable, and the newest one with classes under
  -- way for a month, whose enrolments are in.
  select distinct on (t.term) t.term, t.id as timetable, y.label as timetable_year,
    e.id as students_year_id, e.label as students_year
  from ask.timetables t
  join ask.academic_years y on y.id = t.academic_year
  left join lateral (
    select ay.id, ay.label from ask.timetables p
    join ask.academic_years ay on ay.id = p.academic_year
    where p.main and p.term = t.term and p.date_from::date <= current_date - 30
    order by p.date_from desc limit 1) e on true
  where t.main order by t.term, t.date_from desc
), held as (
  select distinct sc.course, sl.timetable
  from ask.timetable_slot_courses sc join ask.timetable_slots sl on sl.id = sc.slot
), last_held as (
  select distinct on (h.course) h.course,
    y.label || case t.term when 'winter' then ' зимски' else ' летен' end as label
  from held h join ask.timetables t on t.id = h.timetable
  join ask.academic_years y on y.id = t.academic_year
  where t.main order by h.course, t.date_from desc
), mandatory as (
  -- Most students of such a course had to take it, so they say little of its choice.
  select course_id, accreditation, string_agg(distinct
    program || coalesce(' (' || only_years || ' г.)', ''), ', ') as programs
  from ask.program_courses
  where cycle = 'first' and program_active and kind = 'mandatory'
  group by course_id, accreditation
)
select p.program_code, p.program, p.accreditation, p.course_id, p.course,
  p.study_year, p.semester, term.term, p.credits,
  p.prerequisites,
  replace(c.tags, ' ', '') as tags, h.course is not null as in_timetable, term.timetable_year,
  coalesce(e.count, 0) as students, term.students_year,
  h.course is not null or (term.timetable_year = term.students_year
    and coalesce(e.count, 0) > 0) as recently_held,
  l.label as last_classes, m.programs as mandatory_in
from offered p
join ask.courses c on c.id = p.course_id
join term on term.term = case p.semester % 2 when 1 then 'winter' else 'summer' end
left join held h on h.course = p.course_id and h.timetable = term.timetable
left join ask.course_enrollments e
  on e.course = p.course_id and e.academic_year = term.students_year_id
left join last_held l on l.course = p.course_id
left join mandatory m
  on m.course_id = p.course_id and m.accreditation = p.accreditation;

-- The stages each bachelor's thesis changed to, with the day of the import that
-- saw it and the days until the next change. The first stage recorded for a
-- thesis has no day, so it is left out.
create view ask.thesis_stage_changes as
select b.id as thesis, b.title, b.year, s.status, s.since,
  lead(s.since::date) over (partition by b.id order by s.id) - s.since::date as days
from ask.bachelor_thesis_stages s
join (
  select distinct on (student_index, submitted) id, title, year, student_index, submitted
  from ask.bachelor_theses order by student_index, submitted, id
) b on b.student_index = s.student_index and b.submitted = s.submitted
where s.since is not null;

-- A bachelor's thesis is published with the day it was registered only, a
-- master's with the day of its defence only, which may be a coming one.
create view ask.theses as
select 'bachelor' as kind, b.id, b.year, b.title, b.status,
  b.status is not distinct from 'Одбрана' as is_defended,
  b.submitted as registered, st.since as defended, null as coming_defence
from ask.bachelor_theses b
left join (
  select thesis, max(since) as since from ask.thesis_stage_changes
  where status = 'Одбрана' group by thesis
) st on st.thesis = b.id and b.status = 'Одбрана'
union all
select 'master', id, case when presented <= (now() at time zone 'Europe/Skopje')::date::text then year end,
  title, status,
  coalesce(presented <= (now() at time zone 'Europe/Skopje')::date::text, status like '24.%', false), null,
  case when presented <= (now() at time zone 'Europe/Skopje')::date::text then presented end,
  case when presented > (now() at time zone 'Europe/Skopje')::date::text then presented end
from ask.master_theses;

create view ask.thesis_committee as
select 'bachelor' as kind, b.thesis, b.role, b.staff as staff_id,
  coalesce(s.name, b.name) as staff
from ask.bachelor_thesis_staff b left join ask.staff s on s.id = b.staff
union all
select 'master', m.thesis, m.role, m.staff, coalesce(s.name, m.name)
from ask.master_thesis_staff m left join ask.staff s on s.id = m.staff;

-- One row per exam, with every course that shares it.
create view ask.exam_schedule as
select es.name as session, l.course_ids, coalesce(l.courses, e.subject) as courses,
  e.title, e.date, e.starts, e.ends, e.rooms, e.by_arrangement
from ask.exams e
join ask.exam_sessions es on es.id = e.session
left join lateral (
  select array_agg(c.id order by c.name) as course_ids,
    string_agg(c.name, ' / ' order by c.name) as courses
  from ask.exam_courses x join ask.courses c on c.id = x.course
  where x.exam = e.id) l on true
-- An ignored name is a booking of a room, such as a training.
where e.course_match is distinct from 'ignored';
"""
# Drops `ask` before a change to a table it may read, so the change goes
# through; the next sync builds `ask` again.
EVENT_TRIGGER = r"""
create or replace function public.ask_views_drop() returns event_trigger
language plpgsql as $$
begin
  set local client_min_messages = warning;
  drop schema if exists ask cascade;
end $$;
drop event trigger if exists ask_views_drop;
create event trigger ask_views_drop on ddl_command_start
  when tag in ('ALTER TABLE', 'DROP TABLE') execute function public.ask_views_drop();
"""
OPERATORS = {"_eq": "=", "_neq": "<>"}


def psql(sql: str) -> str:
    return subprocess.run(
        ["docker", "exec", "-i", "directus-db-1", "psql", "-U", "directus", "-d",
         "directus", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-AtF", "\t"],
        input=sql, capture_output=True, text=True, check=True, timeout=120,
    # Only the newlines: a last row ending in an empty field keeps its tab.
    ).stdout.rstrip("\n")


def rows(sql: str) -> list[list[str]]:
    out = psql(sql)
    return [line.split("\t") for line in out.splitlines()] if out else []


def ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def literal(value: object) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int | float):
        return str(value)
    if isinstance(value, str) and not value.startswith("$"):
        return "'" + value.replace("'", "''") + "'"
    raise ValueError(f"unsupported filter value {value!r}")


class Model:
    def __init__(self, columns: list[list[str]], relations: list[list[str]]) -> None:
        self.columns: dict[str, list[str]] = {}
        for table, column in columns:
            self.columns.setdefault(table, []).append(column)
        self.m2o = {(many, field): one for many, field, one, _ in relations}
        self.o2m = {(one, alias): (many, field)
                    for many, field, one, alias in relations if alias}

    def condition(self, collection: str, alias: str, rule: dict, depth: int = 0) -> str:
        """A Directus permission filter as SQL; anything unknown is refused."""
        parts = []
        for key, value in rule.items():
            if key in ("_and", "_or"):
                joined = f" {key[1:]} ".join(
                    self.condition(collection, alias, sub, depth) for sub in value
                )
                parts.append(f"({joined})")
            elif isinstance(value, dict) and value and all(k.startswith("_") for k in value):
                if (collection, key) in self.o2m and "_some" in value:
                    many, field = self.o2m[(collection, key)]
                    inner = f"m{depth}"
                    parts.append(
                        f"exists (select 1 from public.{ident(many)} {inner} "
                        f"where {inner}.{ident(field)} = {alias}.id and "
                        f"{self.condition(many, inner, value['_some'], depth + 1)})"
                    )
                else:
                    parts.append(self.operators(f"{alias}.{ident(key)}", value))
            elif isinstance(value, dict) and (collection, key) in self.m2o:
                one = self.m2o[(collection, key)]
                inner = f"r{depth}"
                parts.append(
                    f"{alias}.{ident(key)} in (select {inner}.id from public.{ident(one)} "
                    f"{inner} where {self.condition(one, inner, value, depth + 1)})"
                )
            else:
                raise ValueError(f"unsupported filter {key!r} on {collection}")
        return " and ".join(parts) if parts else "true"

    @staticmethod
    def operators(column: str, ops: dict) -> str:
        parts = []
        for op, value in ops.items():
            if op in OPERATORS:
                parts.append(f"{column} {OPERATORS[op]} {literal(value)}")
            elif op in ("_in", "_nin") and isinstance(value, list) and value:
                negate = "not " if op == "_nin" else ""
                parts.append(f"{column} {negate}in ({', '.join(map(literal, value))})")
            elif op == "_null" and value is True:
                parts.append(f"{column} is null")
            elif op == "_nnull" and value is True:
                parts.append(f"{column} is not null")
            else:
                raise ValueError(f"unsupported operator {op!r}")
        return " and ".join(parts)


def build() -> tuple[str, str]:
    """The SQL that builds `ask`, and the fingerprint of what it was built from."""
    policy = rows(PUBLIC_POLICY)
    columns = rows(COLUMNS)
    relations = rows(RELATIONS) + [list(r) for r in SYSTEM_RELATIONS]
    model = Model(columns, relations)
    views = []
    seen = set()
    for collection, fields, permissions in policy:
        # Two read permissions on one collection would need their fields and
        # filters combined as Directus does; refuse rather than guess.
        if collection in seen:
            raise ValueError(f"more than one public read permission on {collection}")
        seen.add(collection)
        available = model.columns.get(collection)
        if not available:
            raise ValueError(f"no table for public collection {collection}")
        wanted = set(fields.split(","))
        shown = [c for c in available if "*" in wanted or c in wanted]
        if not shown:
            continue  # no readable field (null fields read nothing)
        rule = json.loads(permissions) or {}
        where = model.condition(collection, "t", rule) if rule else "true"
        options = " with (security_barrier)" if rule else ""
        views.append(
            f"create view ask.{ident(collection)}{options} as select "
            + ", ".join(f"t.{ident(c)}" for c in shown)
            + f" from public.{ident(collection)} t where {where};"
        )
    script = hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest()
    # The grants need the login, so creating it later must rebuild too.
    reader = psql("select count(*) from pg_roles where rolname = 'ask_reader'")
    fingerprint = hashlib.sha256(
        json.dumps([policy, columns, relations, script, reader]).encode()
    ).hexdigest()[:16]
    sql = "\n".join([
        "begin;",
        "set local lock_timeout = '10s';",
        "drop schema if exists ask cascade;",
        "create schema ask;",
        *views,
        CONVENIENCE,
        "do $$ begin if exists (select 1 from pg_roles where rolname = 'ask_reader') then",
        "  grant usage on schema ask to ask_reader;",
        "  grant select on all tables in schema ask to ask_reader;",
        "end if; end $$;",
        f"comment on schema ask is '{fingerprint}';",
        EVENT_TRIGGER,
        "commit;",
    ])
    return sql, fingerprint


def sync() -> None:
    sql, fingerprint = build()
    current = psql(
        "select coalesce(obj_description(oid, 'pg_namespace'), '') "
        "from pg_namespace where nspname = 'ask'"
    )
    if current == fingerprint:
        return
    psql(sql)
    print(f"ask views built ({fingerprint})")


if __name__ == "__main__":
    if sys.argv[1:] == ["sql"]:
        print(build()[0])
    elif sys.argv[1:] == ["sync"]:
        sync()
    else:
        raise SystemExit(__doc__)
