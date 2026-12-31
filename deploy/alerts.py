#!/usr/bin/env python3
"""Discord alerts for the FINKI Hub Directus deployment.

  alerts.py send <message>   post one message
  alerts.py watch            check once and alert on what changed:
    - a failed data operation (enrollment counts, history index; a run that
      was only overtaken by a newer edit and reran is not a failure)
    - a failed Moodle snapshot import
    - /catalog/courses.json not answering 200
    - names in the published timetables that match no course, staff member
      or room
      (each posted once, when it first appears)
    - Moodle courses that are not counted although their name starts with a
      course's name, English name or alias (a pattern that misses a new
      spelling, an English group or a Latin letter typed for a Cyrillic one);
      posted once each, when it first appears
    - the timetable import not succeeding for over a day
    - the thesis import not succeeding for over a day
    - the faculty structure import not succeeding for over a day
    - the exam schedule import not succeeding for over a day
    - names in the recent exam sessions that match no course (each posted
      once, when it first appears)
    - what the exam schedule import could not read: a schedule finki.ukim.mk
      announces, or a session's stored file (each posted once, when it first
      appears)
    - names on this year's and last year's theses that match no staff
      member or Staff Name (each posted once, when it first appears)
    - the bachelors or masters API serving a list read over a day ago (the
      FINKI site behind it has been down that long)
    - the timetables API serving a current timetable EduPage last gave over a
      day ago (the import still succeeds then, with the archived copy)
    - student Moodle links the student link rebuild has fallen behind on
      for two checks in a row (a count only: the links are private), and
      their catching up
    - many of this academic year's Moodle accounts without a student: the
      students who enrolled in autumn are not added yet (a count only)
    - a chat-bot conversation whose last message is still the user's after
      15 minutes (an answer that never arrived), each posted once
  alerts.py links            check the links the chat-bot gives students (its
                             FAQs, saved links and document sources) and post
                             the ones that newly answer 404 or 410, twice ten
                             minutes apart

The webhook URL is read from /root/directus/alerts.env (DISCORD_WEBHOOK_URL)
and never printed. The last seen state lives in /var/lib/directus-alerts, so
each problem is posted once when it starts and once when it is resolved.
"""
import concurrent.futures
import datetime
import json
import pathlib
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ENV = pathlib.Path("/root/directus/alerts.env")
STATE = pathlib.Path("/var/lib/directus-alerts/state.json")
OVERTAKEN = {"SOURCE_CHANGED", "FINGERPRINT_CHANGED"}
# The Latin letters that look like a Cyrillic one, folded to that letter on
# both sides of a name comparison (as in attention-reads.ts), so a Moodle
# name typed with a Latin K or T still looks like its course.
FOLD = "'abcehjkmopstxy', 'авсенјкморѕтху'"
# Uncounted Moodle courses named like a course: label, then the course whose
# name, English name or alias is the longest prefix of it.
MOODLE_UNCOUNTED = r"""
with names as materialized (
  select id, translate(lower(name), FOLD) n from courses
  union select id, translate(lower(name_en), FOLD) from courses where name_en is not null
  union select course, translate(lower(name), FOLD) from course_aliases
),
entries as materialized (
  select e.label,
    translate(lower(regexp_replace(e.label, '\s+', ' ', 'g')), FOLD) folded
  from moodle_course_entries e
  where e.label ~ '\d{4}'
    and not exists (select 1 from moodle_counted_lines l where l.entry = e.id)
    and not exists (select 1 from moodle_left_uncounted u where u.entry = e.id)
    and (select count(*) from moodle_history_memberships m where m.entry = e.id) >= 5
)
select e.label, c.name
from entries e
join lateral (
  select names.id from names
  where length(names.n) >= 6 and starts_with(e.folded, names.n)
  order by length(names.n) desc limit 1
) best on true
join courses c on c.id = best.id
order by e.label
""".replace("FOLD", FOLD)
# Names on this year's and last year's theses that no committee row holds
# (no staff member or Staff Name matched them, as in theses/sql.ts), unless
# a Staff Name without a staff member ignores them. Names compare as the
# import compares them: trimmed, lower case, inner whitespace collapsed.
THESIS_UNMATCHED = r"""
with names as (
  select t.id, r.name, 'bachelor_thesis_staff' committee from bachelor_theses t
  cross join lateral (values (t.mentor), (t.member_1), (t.member_2)) r(name)
  where t.year >= extract(year from now())::integer - 1
  union all
  select t.id, r.name, 'master_thesis_staff' from master_theses t
  cross join lateral (values (t.mentor), (t.president), (t.member)) r(name)
  where t.year >= extract(year from now())::integer - 1
)
select distinct n.name from names n
where btrim(coalesce(n.name, '')) <> ''
  and not exists (select 1 from bachelor_thesis_staff s
    where n.committee = 'bachelor_thesis_staff' and s.thesis = n.id and s.name = n.name)
  and not exists (select 1 from master_thesis_staff s
    where n.committee = 'master_thesis_staff' and s.thesis = n.id and s.name = n.name)
  and not exists (select 1 from staff_aliases a where a.staff is null
    and lower(regexp_replace(btrim(a.name), '\s+', ' ', 'g'))
      = lower(regexp_replace(btrim(n.name), '\s+', ' ', 'g')))
order by 1
"""
# Exam names that match no course, in the sessions with an exam in the last 180
# days or still to come (as in attention-reads.ts).
EXAMS_UNMATCHED = r"""
select distinct regexp_replace(btrim(x.subject), '\s+', ' ', 'g') from exams x
where x.course_match = 'unmatched' and btrim(coalesce(x.subject, '')) <> ''
  and x.session in (
    select session from exams group by session
    having max(date)::date >= current_date - 180
  )
order by 1
"""
CATALOG = "https://data.finki-hub.com/catalog/courses.json"
# The daily import runs at 04:30; a day plus two hours of slack.
TIMETABLE_STALE_SECONDS = 26 * 3600
# The daily thesis import runs at 05:00; every success sets imported_at.
THESES_STALE_SECONDS = 26 * 3600
# The daily faculty structure import runs at 05:30; every success sets imported_at.
FACULTY_STALE_SECONDS = 26 * 3600
# The exam schedule import runs every half hour; every run that gets to
# write stamps the exams it read again (a session it could not read is an
# exam import issue instead).
EXAMS_STALE_SECONDS = 26 * 3600
# How long an exam import issue stands before it is posted: over one run, so
# a page of the faculty that failed once is not.
EXAM_ISSUE_SECONDS = 40 * 60


def webhook() -> str:
    for line in ENV.read_text().splitlines():
        if line.startswith("DISCORD_WEBHOOK_URL="):
            return line.split("=", 1)[1].strip()
    raise SystemExit("DISCORD_WEBHOOK_URL missing in alerts.env")


def send(message: str) -> None:
    body = json.dumps(
        {"content": message[:1900], "allowed_mentions": {"parse": []}}
    ).encode()
    request = urllib.request.Request(
        webhook(),
        data=body,
        headers={"Content-Type": "application/json", "User-Agent": "finki-hub-alerts"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        response.read()


def sql(query: str) -> str:
    return subprocess.run(
        ["docker", "exec", "directus-db-1", "psql", "-U", "directus", "-d",
         "directus", "-AtF", "\t", "-c", query],
        capture_output=True, text=True, check=True, timeout=60,
    ).stdout.strip()


def catalog_status() -> int:
    try:
        request = urllib.request.Request(CATALOG, headers={"User-Agent": "finki-hub-alerts"})
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code
    except Exception:
        return 0


def check_operations(state: dict) -> list[str]:
    """The last data operation failure and the last snapshot import error."""
    row = sql(
        "select coalesce(last_error_at::text,''), coalesce(last_error_code,''), "
        "coalesce(last_failed_domain,''), "
        "left(regexp_replace(coalesce(last_error_message,''), '\\s+', ' ', 'g'), 300), "
        "coalesce(import_error,''), coalesce(import_finished_at::text,'') "
        "from data_operations order by id limit 1"
    )
    if not row:
        return []
    messages = []
    error_at, code, domain, message, import_error, import_at = (row.split("\t") + [""] * 6)[:6]
    if error_at and error_at != state.get("error_at") and code not in OVERTAKEN:
        messages.append(
            f"⚠️ **Directus data operation failed** ({domain or 'unknown'}): "
            f"`{code}` {message}".strip()
        )
    state["error_at"] = error_at
    import_key = f"{import_at}|{import_error[:100]}"
    if import_error and import_key != state.get("import"):
        messages.append(f"⚠️ **Moodle snapshot import failed**: {import_error[:300]}")
    state["import"] = import_key
    return messages


def check_health(state: dict) -> list[str]:
    """The health of the public files."""
    messages = []
    status = catalog_status()
    was_ok = state.get("catalog", 200) == 200
    if (status == 200) != was_ok:
        messages.append(
            "✅ /catalog answers again" if status == 200
            else f"🔴 **{CATALOG} answers {status or 'nothing'}**"
        )
    state["catalog"] = status
    return messages


def check_timetable_names(state: dict) -> list[str]:
    """Names in the published timetables (the ones courses.json reads) that
    still match nothing, each posted once."""
    rows = sql(
        "select 'subject', l.subject from timetable_lessons l "
        "join timetables t on t.id = l.timetable "
        "where t.recent and l.course_match = 'unmatched' "
        "union select 'teacher', l.teacher from timetable_lessons l "
        "join timetables t on t.id = l.timetable "
        "where t.recent and l.teacher_match = 'unmatched' "
        "union select 'room', s.classroom from timetable_slots s "
        "join timetables t on t.id = s.timetable "
        "where t.recent and s.room_match = 'unmatched' order by 1, 2"
    )
    unmatched = rows.splitlines() if rows else []
    known = set(state.get("unmatched", []))
    new = [line for line in unmatched if line not in known]
    state["unmatched"] = unmatched
    if not new:
        return []
    names = ", ".join(
        f'{kind} "{name}"' for kind, name in (line.split("\t", 1) for line in new)
    )
    return [
        f"⚠️ **New unmatched timetable names**: {names}. Add an alias under "
        "Internals (Course Names, Staff Names or Room Names) in Studio."
    ]


def check_thesis_names(state: dict) -> list[str]:
    """Names on recent theses that match no staff member, each posted once.
    The first check records the ones already there silently."""
    rows = sql(THESIS_UNMATCHED)
    unmatched = rows.splitlines() if rows else []
    baseline = "thesis_unmatched" not in state
    known = set(state.get("thesis_unmatched", []))
    state["thesis_unmatched"] = unmatched
    new = [name for name in unmatched if name not in known]
    if baseline or not new:
        return []
    return [
        "⚠️ **New thesis names that match no staff member**: "
        + ", ".join(f'"{name}"' for name in new[:10])
        + (f" and {len(new) - 10} more" if len(new) > 10 else "")
        + ". Add the person under Staff, or the name under Internals → "
        "Staff Names in Studio (without a staff member to ignore it)."
    ]


def check_exam_names(state: dict) -> list[str]:
    """Exam names of the recent sessions that match no course, each posted
    once. The first check records the ones already there silently."""
    rows = sql(EXAMS_UNMATCHED)
    unmatched = rows.splitlines() if rows else []
    baseline = "exam_unmatched" not in state
    known = set(state.get("exam_unmatched", []))
    state["exam_unmatched"] = unmatched
    new = [name for name in unmatched if name not in known]
    if baseline or not new:
        return []
    return [
        "⚠️ **New exam names that match no course**: "
        + ", ".join(f'"{name}"' for name in new[:10])
        + (f" and {len(new) - 10} more" if len(new) > 10 else "")
        + ". Add the name under Internals → Course Names in Studio "
        "(without a course to ignore it)."
    ]


def check_exam_issues(state: dict) -> list[str]:
    """What the exam imports could not read for EXAM_ISSUE_SECONDS, each
    posted once. The first check records the ones already there silently."""
    # One line each: a detail's line breaks (an error message's) folded.
    rows = sql("select kind || ': ' || regexp_replace(coalesce(detail, ''), "
               "'\\s+', ' ', 'g') from exam_import_issues order by 1")
    issues = rows.splitlines() if rows else []
    if "exam_issues" not in state:
        state["exam_issues"] = issues
        return []
    now = time.time()
    posted = [issue for issue in issues if issue in state["exam_issues"]]
    seen = state.get("exam_issue_since", {})
    since = {issue: seen.get(issue, now) for issue in issues if issue not in posted}
    new = [issue for issue, at in since.items() if now - at >= EXAM_ISSUE_SECONDS]
    state["exam_issues"] = posted + new
    state["exam_issue_since"] = {i: at for i, at in since.items() if i not in new}
    if not new:
        return []
    labels = {"schedule": "announced schedule", "session_file": "session file"}
    lines = []
    for issue in new[:10]:
        kind, _, detail = issue.partition(": ")
        lines.append(f"- {labels.get(kind, kind)}: {detail}")
    more = f"\n- and {len(new) - 10} more" if len(new) > 10 else ""
    return [
        "⚠️ **The exam schedule import could not read**:\n"
        + "\n".join(lines) + more
        + "\nSee Needs attention on the Data operations dashboard in Studio."
    ]


THESIS_APIS = {
    "bachelors": "https://bachelors-api.finki-hub.com/diplomas",
    "masters": "https://masters-api.finki-hub.com/masters",
}
THESIS_STALE_SECONDS = 24 * 3600
TIMETABLES_API = "https://timetables-api.finki-hub.com/timetables"
TIMETABLES_API_STALE_SECONDS = 24 * 3600


# Conversations whose last message is the user's, asked between 15 minutes
# and two days ago: an answer that never arrived. Only ids are posted.
UNANSWERED = r"""
select left(conversation_id::text, 8), coalesce(metadata->>'interface', '?'),
  to_char(created_at, 'YYYY-MM-DD HH24:MI')
from (
  select distinct on (conversation_id) conversation_id, role, metadata, created_at
  from chat_message order by conversation_id, created_at desc, id desc
) last
where role = 'user'
  and created_at between now() - interval '2 days' and now() - interval '15 minutes'
order by created_at
"""


def bot_sql(query: str) -> str:
    return subprocess.run(
        ["docker", "exec", "finki-hub-chat-bot-db-1", "sh", "-c",
         'psql -U "$POSTGRES_USER" -d bot -AtF "\t" -c "$0"', query],
        capture_output=True, text=True, check=True, timeout=60,
    ).stdout.strip()


def check_unanswered(state: dict) -> list[str]:
    """Chat-bot questions left without an answer, each posted once. The
    first check records the ones already there silently. When the chat-bot
    database does not answer, the stack check reports it and this one waits."""
    try:
        rows = bot_sql(UNANSWERED)
    except (subprocess.SubprocessError, OSError):
        return []
    current = rows.splitlines() if rows else []
    baseline = "unanswered" not in state
    known = set(state.get("unanswered", []))
    state["unanswered"] = current
    new = [line for line in current if line not in known]
    if baseline or not new:
        return []
    shown = ", ".join(
        f"`{cid}` ({iface}, {at} UTC)"
        for cid, iface, at in (line.split("\t", 2) for line in new[:10])
    )
    return [
        f"⚠️ **Chat-bot questions without an answer**: {shown}. Check the API "
        "logs around that time while they still exist."
    ]


def thesis_age(url: str) -> int | None:
    """Seconds since the list behind `url` was read from FINKI, or None when
    the API does not answer."""
    try:
        request = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "finki-hub-alerts"})
        with urllib.request.urlopen(request, timeout=30) as response:
            updated = response.headers.get("X-Data-Updated-At")
    except Exception:
        return None
    try:
        read = datetime.datetime.fromisoformat((updated or "").replace("Z", "+00:00"))
    except ValueError:
        return None
    if read.tzinfo is None:
        read = read.replace(tzinfo=datetime.UTC)
    return int((datetime.datetime.now(datetime.UTC) - read).total_seconds())


def check_thesis_apis(state: dict) -> list[str]:
    """A thesis API whose list is over a day old, posted when it starts and
    when it ends. An API that does not answer is left to Uptime Kuma."""
    messages = []
    known = state.setdefault("thesis_api_stale", {})
    for name, url in THESIS_APIS.items():
        age = thesis_age(url)
        if age is None:
            continue
        stale = age > THESIS_STALE_SECONDS
        if stale != known.get(name, False):
            messages.append(
                f"⚠️ **The {name} API still serves the list read {age // 3600} hours ago**: "
                "the FINKI site behind it is down or changed."
                if stale else f"✅ The {name} API serves a fresh list again"
            )
        known[name] = stale
    return messages


def timetable_age() -> int | None:
    """Seconds since EduPage last gave the oldest of the current timetables, or
    None when the API does not answer."""
    agent = {"User-Agent": "finki-hub-alerts"}
    ages = []
    try:
        with urllib.request.urlopen(
            urllib.request.Request(TIMETABLES_API, headers=agent), timeout=30
        ) as response:
            current = [int(t["id"]) for t in json.load(response) if not t["hidden"]]
        for number in current:
            request = urllib.request.Request(
                f"{TIMETABLES_API}/{number}", method="HEAD", headers=agent)
            with urllib.request.urlopen(request, timeout=30) as response:
                fetched = int(response.headers["X-Timetables-Fetched-At"]) / 1000
            ages.append(int(time.time() - fetched))
    except Exception:
        return None
    return max(ages, default=None)


def check_timetables_api(state: dict) -> list[str]:
    """A current timetable EduPage has not given for over a day, posted when it
    starts and when it ends. An API that does not answer is left to Uptime Kuma."""
    age = timetable_age()
    if age is None:
        return []
    stale = age > TIMETABLES_API_STALE_SECONDS
    known = state.get("timetables_api_stale", False)
    state["timetables_api_stale"] = stale
    if stale == known:
        return []
    return [
        f"⚠️ **The timetables API still serves a timetable read {age // 3600} hours ago**: "
        "EduPage does not answer it."
        if stale else "✅ The timetables API serves fresh timetables again"
    ]


def log_import(what: str, age: str, stale: bool, counted: str) -> None:
    """One line per import for the Jobs dashboard in Grafana."""
    if age != "":
        print("data.import " + json.dumps({
            "name": what, "at": int(time.time()) - int(age), "stale": int(stale),
            "records": int(sql(f"select count(*) from {counted}")),
        }))


def check_stale(state: dict, *, key: str, table: str, column: str,
                limit: int, what: str, flow: str, counted: str = "") -> list[str]:
    """An import whose last success (the newest `column` of `table`) is older
    than `limit` seconds, posted when it starts and when it ends. The log has
    the number of rows in `counted`, or in `table`."""
    age = sql(
        f"select coalesce(extract(epoch from now() - max({column}))::bigint::text, '') "
        f"from {table}"
    )
    last = sql(f"select coalesce(to_char(max({column}) at time zone 'UTC', "
               f"'YYYY-MM-DD HH24:MI'), 'never') from {table}")
    stale = age != "" and int(age) > limit
    log_import(what, age, stale, counted or table)
    messages = []
    if stale != state.get(key, False):
        messages.append(
            f"⚠️ **The {what} import has not succeeded since {last} UTC**. "
            f"Run Data / {flow} in Studio to see why."
            if stale else f"✅ The {what} import succeeded again"
        )
    state[key] = stale
    return messages


def check_moodle(state: dict) -> list[str]:
    """Uncounted Moodle courses (with a year and at least 5 students) whose
    name starts with a course's name, each posted once. The first check
    records the ones already there (old curricula, courses left out on
    purpose) silently."""
    rows = sql(MOODLE_UNCOUNTED)
    uncounted = rows.splitlines() if rows else []
    baseline = "moodle_uncounted" not in state
    known = set(state.get("moodle_uncounted", []))
    state["moodle_uncounted"] = uncounted
    new = [line for line in uncounted if line not in known]
    if baseline or not new:
        return []
    shown = ", ".join(
        f'"{label}" ({course})'
        for label, course in (line.split("\t", 1) for line in new[:10])
    )
    more = f" and {len(new) - 10} more" if len(new) > 10 else ""
    return [
        f"⚠️ **New Moodle courses that look like a course but are not "
        f"counted**: {shown}{more}. Fix that course's Moodle Patterns (Enrollments) in "
        "Studio, or leave it if it is a different course."
    ]


# Students the student link rebuild has not caught up with: one without a
# row, or one whose manual link its row does not follow. Counts only: the
# links are private, so the alert names no one.
STUDENT_LINKS_BEHIND = """
select (select count(*) from students s
        where not exists (select 1 from student_moodle_links l
                          where l.student = s.id))
     + (select count(*) from student_moodle_overrides o
        join student_moodle_links l on l.student = o.student
        where l.match not like 'manual%')
"""


def check_student_links(state: dict) -> list[str]:
    """Student Moodle links the rebuild has left behind, once they stay
    behind on two checks in a row (a rebuild runs seconds after an edit),
    and again when they catch up."""
    try:
        behind = int(sql(STUDENT_LINKS_BEHIND) or 0)
    except subprocess.CalledProcessError:
        return []  # not installed yet
    previous = state.get("student_links_behind", 0)
    state["student_links_behind"] = behind
    alerted = state.get("student_links_alerted", False)
    if behind and previous and not alerted:
        state["student_links_alerted"] = True
        return [
            f"⚠️ **Student Moodle links are out of date**: {behind} students "
            "wait for the student link rebuild. Look for \"Student link "
            "rebuild failed\" in the Directus log."
        ]
    if not behind and alerted:
        state["student_links_alerted"] = False
        return ["✅ Student Moodle links are up to date again"]
    return []


# This academic year's new Moodle accounts (at least 3 courses with a year in
# their name, none from an earlier year, no staff mail) that no student is
# linked to. The academic year starts in September.
MISSING_STUDENTS = r"""
select count(*) from (
  select u.id
  from moodle_users u
  join moodle_history_memberships m on m.moodle_user = u.id
  join moodle_course_entries e on e.id = m.entry and e.label ~ '20\d\d'
  where coalesce(u."Mail", '') not like '%@finki%'
    and not exists (select 1 from student_moodle_links l where l.moodle_user = u.id)
  group by u.id
  having count(*) >= 3
    and min(substring(e.label from '20\d\d'))::integer
      = extract(year from now() - interval '8 months')
) accounts
"""
# A few accounts a year belong to no student of the list (18 in 2025/2026).
MISSING_STUDENTS_LIMIT = 20


def check_missing_students(state: dict) -> list[str]:
    """New students missing from the list, which nothing imports: posted when
    more accounts than the limit have no student, and again when they do."""
    count = int(sql(MISSING_STUDENTS) or 0)
    missing = count > MISSING_STUDENTS_LIMIT
    messages = []
    if missing != state.get("students_missing", False):
        messages.append(
            f"⚠️ **New students are missing**: {count} of this year's Moodle "
            "accounts have no student. Add the newly enrolled students to "
            "Students in Studio."
            if missing else "✅ This year's Moodle accounts have their students again"
        )
    state["students_missing"] = missing
    return messages


# Its own file: `watch` rewrites state.json while a link check runs.
LINKS_STATE = STATE.with_name("links.json")
LINKS_RECHECK_SECONDS = 600
# Discord answers 200 for any channel, so its links say nothing here.
LINKS_SKIPPED_HOSTS = {"discord.com", "discord.gg"}
# A link in Markdown: brackets inside it only in pairs, as in "file(2).pdf".
URL = re.compile(r"https?://(?:\([^\s()]*\)|[^\s<>()\[\]\"`„“”])+")
BOT_LINKS = """
select coalesce(json_agg(json_build_array(place, body)), '[]') from (
  select 'FAQ „' || name || '“' as place,
    content || ' ' || coalesce(links::text, '') as body from question
  union all select 'link „' || name || '“', url from link
  union all select 'document ' || name, metadata->>'authority_url'
    from document where metadata ? 'authority_url'
) sources
"""


def bot_links() -> dict[str, list[str]]:
    """Every link the chat-bot can give, with the places it comes from."""
    found: dict[str, list[str]] = {}
    for place, body in json.loads(bot_sql(BOT_LINKS)):
        for match in URL.findall(body or ""):
            url = match.rstrip(".,;:!?*_'")
            places = found.setdefault(url, [])
            if place not in places:
                places.append(place)
    return {
        url: places for url, places in found.items()
        if urllib.parse.urlsplit(url).hostname not in LINKS_SKIPPED_HOSTS
    }


def is_gone(url: str) -> bool | None:
    """Whether the page or file no longer exists, or None when that is not
    known: a site that is down, slow or only open on campus."""
    try:
        request = urllib.request.Request(
            urllib.parse.quote(url, safe=":/?&=%#@+,;~!*'$()"),
            headers={"User-Agent": "Mozilla/5.0 (finki-hub-alerts)"},
        )
        with urllib.request.urlopen(request, timeout=30):
            return False
    except urllib.error.HTTPError as error:
        return True if error.code in {404, 410} else None
    except Exception:
        return None


def check_links(urls: list[str]) -> dict[str, bool | None]:
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        return dict(zip(urls, pool.map(is_gone, urls)))


def links() -> None:
    """Post the chat-bot's newly dead links, each once until it works again.
    The first check records the ones already there silently."""
    found = bot_links()
    results = check_links(sorted(found))
    dead = [url for url, state in results.items() if state]
    if dead:
        time.sleep(LINKS_RECHECK_SECONDS)
        results |= check_links(dead)
        dead = [url for url in dead if results[url]]
    print(f"{len(found)} links, {len(dead)} dead", *dead, sep="\n")
    baseline = not LINKS_STATE.exists()
    known = [] if baseline else json.loads(LINKS_STATE.read_text())
    new = [url for url in dead if url not in known]
    if not baseline:
        for start in range(0, len(new), 5):
            shown = "\n".join(
                f"- <{url[:250]}> ({', '.join(found[url][:2])[:100]})"
                for url in new[start:start + 5]
            )
            send(f"⚠️ **Dead links in the chat-bot's sources**:\n{shown}")
    # A known one whose site does not answer now is still known.
    kept = [url for url in known if results.get(url, False) is not False]
    LINKS_STATE.parent.mkdir(parents=True, exist_ok=True)
    LINKS_STATE.write_text(json.dumps(sorted({*dead, *kept})))


def watch() -> None:
    first_run = not STATE.exists()
    state = {} if first_run else json.loads(STATE.read_text())
    messages = [
        *check_operations(state),
        *check_health(state),
        *check_timetable_names(state),
        *check_exam_names(state),
        *check_thesis_names(state),
        *check_stale(state, key="timetables_stale", table="timetables",
                     column="checked_at", limit=TIMETABLE_STALE_SECONDS,
                     what="timetable", flow="Import timetables",
                     counted="timetable_lessons"),
        # Every successful thesis import replaces them all, stamping imported_at.
        *check_stale(state, key="theses_stale", table="bachelor_theses",
                     column="imported_at", limit=THESES_STALE_SECONDS,
                     what="thesis", flow="Import theses"),
        *check_stale(state, key="faculty_stale", table="institutes",
                     column="imported_at", limit=FACULTY_STALE_SECONDS,
                     what="faculty structure", flow="Import faculty structure",
                     counted="staff"),
        *check_stale(state, key="exams_stale", table="exams",
                     column="imported_at", limit=EXAMS_STALE_SECONDS,
                     what="exam schedule", flow="Import exam schedules"),
        *check_exam_issues(state),
        *check_moodle(state),
        *check_thesis_apis(state),
        *check_timetables_api(state),
        *check_unanswered(state),
        *check_student_links(state),
        *check_missing_students(state),
    ]
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(state))
    if first_run:
        return  # the first run records what is already there
    for message in messages:
        send(message)


if __name__ == "__main__":
    if sys.argv[1:2] == ["send"] and len(sys.argv) == 3:
        send(sys.argv[2])
    elif sys.argv[1:] == ["watch"]:
        watch()
    elif sys.argv[1:] == ["links"]:
        links()
    else:
        raise SystemExit(__doc__)
