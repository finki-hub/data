<script setup lang="ts">
import { computed } from 'vue';

import type { StatusView } from './status-contract.js';

import { collectionPage } from './managed-flows.js';
import {
  attentionTotal,
  importStoppedText,
  moreText,
  thesesText,
} from './status-facts.js';

// What is not linked up yet: Moodle courses named like a course that
// nothing counts (and older ones that would fill a year their course counts
// nobody in), timetable, exam and recent thesis names that match nothing, faculty
// structure people that match no staff member, daily imports that stopped,
// and failed calculations. Each list links to its rows and to where the fix
// goes.
const { status } = defineProps<{ status: StatusView }>();

const attention = computed(() => status.attention);
const failed = computed(() =>
  status.domains.filter(({ state }) => state === 'failed'),
);
const total = computed(() => attentionTotal(status));

// Where the fix of an unmatched name goes.
const fixes = {
  room: { label: 'Room Names', link: collectionPage('room_aliases') },
  subject: { label: 'Course Names', link: collectionPage('course_aliases') },
  teacher: { label: 'Staff Names', link: collectionPage('staff_aliases') },
} as const;
const leftUncounted = collectionPage('moodle_left_uncounted');
const staffPage = collectionPage('staff');
const timetableStaffNamesPage = collectionPage('timetable_staff_names');
const issueKindLabels = {
  allocations_page: 'Teaching allocation',
  calendar_page: 'Academic calendar',
  consultations: 'Consultation hours',
  deans_office: "Dean's office",
  defences_page: 'Defences page',
  missing_syllabus: 'No syllabus page',
  partners_page: 'Partners page',
  projects_page: 'Research projects',
  repository: 'UKIM repository',
  unmatched_person: 'Unmatched',
};
const examIssueLabels = {
  schedule: 'Announced schedule',
  session_file: 'Session file',
};
const examSessionsPage = collectionPage('exam_sessions');
const studentReasonLabels = {
  ambiguous: 'Shared name',
  link_lost: 'Lost their account',
  manual_conflict: 'Manual link taken',
  manual_missing: 'Manual link not found',
  similar_only: 'Similar names only',
  years_disagree: 'Years disagree',
};
const manualLinksPage = collectionPage('student_moodle_overrides');
const manualThesisStudentsPage = collectionPage(
  'master_thesis_student_overrides',
);
const manualBachelorThesisStudentsPage = collectionPage(
  'bachelor_thesis_student_overrides',
);
const thesisKindLabels = { bachelor: "Bachelor's", master: "Master's" };
const kindLabels = {
  exam: 'Exam',
  exam_room: 'Exam room',
  room: 'Room',
  subject: 'Subject',
  teacher: 'Teacher',
};
</script>

<template>
  <section
    class="block"
    aria-label="Needs attention"
  >
    <p
      v-if="total === 0"
      class="clear"
    >
      <v-icon
        name="check_circle"
        small
      />
      Nothing needs attention.
    </p>

    <div
      v-if="failed.length > 0"
      class="group"
      data-check="failed"
    >
      <h4>Failed calculations</h4>
      <p class="note">
        {{ failed.map(({ label }) => label).join(', ') }}. The Calculations
        panel shows the failure; Recalculate retries it.
      </p>
    </div>

    <div
      v-if="attention.stale.length > 0"
      class="group"
      data-check="stale"
    >
      <h4>Imports that stopped</h4>
      <ul>
        <li
          v-for="item in attention.stale"
          :key="item.name"
        >
          {{ importStoppedText(item) }}
        </li>
      </ul>
    </div>

    <div
      v-if="attention.unmatched.count > 0"
      class="group"
      data-check="unmatched"
    >
      <h4>
        Unmatched timetable and exam names ({{ attention.unmatched.count }})
      </h4>
      <p class="note">
        They are left out of Timetable Teaching and courses.json, an exam so
        named has no course, and an exam room so named links no room. Add the
        name under
        <router-link :to="fixes.subject.link">{{
          fixes.subject.label
        }}</router-link>,
        <router-link :to="fixes.teacher.link">{{
          fixes.teacher.label
        }}</router-link>
        or
        <router-link :to="fixes.room.link">{{ fixes.room.label }}</router-link>,
        or mark it ignored there.
      </p>
      <ul>
        <li
          v-for="item in attention.unmatched.items"
          :key="`${item.kind}-${item.name}`"
        >
          <span class="kind">{{ kindLabels[item.kind] }}</span>
          <router-link :to="item.link">{{ item.name }}</router-link>
        </li>
      </ul>
      <p
        v-if="moreText(attention.unmatched)"
        class="note"
      >
        {{ moreText(attention.unmatched) }}
      </p>
    </div>

    <div
      v-if="attention.likelyTeachers.count > 0"
      class="group"
      data-check="likelyTeachers"
    >
      <h4>
        Likely names of unnamed demonstrators ({{
          attention.likelyTeachers.count
        }})
      </h4>
      <p class="note">
        The only staff member in the Moodle courses of every subject the
        demonstrator teaches. If it is right, add it to
        <router-link :to="timetableStaffNamesPage"
          >Staff Names In One Timetable</router-link
        >.
      </p>
      <ul>
        <li
          v-for="item in attention.likelyTeachers.items"
          :key="item.link"
        >
          <router-link :to="item.link">{{ item.teacher }}</router-link>
          <span class="note">
            · {{ item.staff }}, {{ item.subjects }} subjects,
            {{ item.timetable }}</span
          >
        </li>
      </ul>
      <p
        v-if="moreText(attention.likelyTeachers)"
        class="note"
      >
        {{ moreText(attention.likelyTeachers) }}
      </p>
    </div>

    <div
      v-if="attention.theses.count > 0"
      class="group"
      data-check="theses"
    >
      <h4>Unmatched names on recent theses ({{ attention.theses.count }})</h4>
      <p class="note">
        This year's and last year's theses name them as mentor or committee
        member, but no staff member or Staff Name matches, so those theses do
        not list them. Add the person under
        <router-link :to="staffPage">Staff</router-link>, or the name under
        <router-link :to="fixes.teacher.link">{{
          fixes.teacher.label
        }}</router-link>
        with or without a staff member (without one, the name is ignored).
      </p>
      <ul>
        <li
          v-for="item in attention.theses.items"
          :key="item.name"
        >
          <router-link :to="item.link">{{ item.name }}</router-link>
          <span class="note"> · {{ thesesText(item.theses) }}</span>
        </li>
      </ul>
      <p
        v-if="moreText(attention.theses)"
        class="note"
      >
        {{ moreText(attention.theses) }}
      </p>
    </div>

    <div
      v-if="attention.faculty.count > 0"
      class="group"
      data-check="faculty"
    >
      <h4>Faculty site issues ({{ attention.faculty.count }})</h4>
      <p class="note">
        An unmatched person is on a page of finki.ukim.mk but matches no staff
        member by profile page, email or name: add the profile page or email to
        the person under
        <router-link :to="staffPage">Staff</router-link>
        and the next import links them. A Dean's office difference is only
        flagged; Dean's Office stays as it is. A missing syllabus page is a
        curriculum entry whose syllabus link leads to a code the site does not
        know: correct the entry's link (or its code) under Curriculum. A
        partners page issue means the partners page could not be read or changed
        shape: the partners stay as the last run left them. A research projects
        or teaching allocation issue means the same for its site. A defences
        page issue means the defences tab or one of its announcements could not
        be read: the readable announcements are still added; add the defence it
        names (or, for the tab, those on the page) to Doctoral Dissertations by
        hand once it has taken place. An academic calendar issue means the
        calendar page or a cycle's feed could not be read or changed shape: that
        cycle's events stay as the last run left them. A consultation hours
        issue means a slot of a staff profile could not be read, so it is
        missing from Consultation Hours, or that no profile lists any, which
        keeps the last run's. A UKIM repository issue means the repository could
        not be read: nothing was added from it, and the next run tries again.
      </p>
      <ul>
        <li
          v-for="item in attention.faculty.items"
          :key="item.link"
        >
          <span class="kind">{{ issueKindLabels[item.kind] }}</span>
          <router-link :to="item.link">{{ item.name }}</router-link>
          <span class="note"> · {{ item.detail ?? item.body }}</span>
        </li>
      </ul>
      <p
        v-if="moreText(attention.faculty)"
        class="note"
      >
        {{ moreText(attention.faculty) }}
      </p>
    </div>

    <div
      v-if="attention.exams.count > 0"
      class="group"
      data-check="exams"
    >
      <h4>Exam schedule issues ({{ attention.exams.count }})</h4>
      <p class="note">
        An announced schedule is one finki.ukim.mk links (on the exam schedule
        page or a post of the announcements board) that the import could not
        take: its link, file or title could not be read, so its session was not
        added or updated. Upload its file to
        <router-link :to="examSessionsPage">Exam Sessions</router-link>
        by hand if it does not show up. A session file is a stored schedule that
        could not be read: that session keeps its last exams until its file is
        replaced.
      </p>
      <ul>
        <li
          v-for="item in attention.exams.items"
          :key="item.link"
        >
          <span class="kind">{{ examIssueLabels[item.kind] }}</span>
          <router-link :to="item.link">{{ item.detail }}</router-link>
        </li>
      </ul>
      <p
        v-if="moreText(attention.exams)"
        class="note"
      >
        {{ moreText(attention.exams) }}
      </p>
    </div>

    <div
      v-if="attention.thesisStudents.count > 0"
      class="group"
      data-check="thesis-students"
    >
      <h4>Theses to give a student ({{ attention.thesisStudents.count }})</h4>
      <p class="note">
        Theses known only by name, where several students of the name could be
        the one. Each row lists the candidates with their index number and
        group. Add the student (or none) in
        <router-link :to="manualThesisStudentsPage"
          >Manual master thesis students</router-link
        >
        or
        <router-link :to="manualBachelorThesisStudentsPage"
          >Manual bachelor thesis students</router-link
        >.
      </p>
      <ul>
        <li
          v-for="item in attention.thesisStudents.items"
          :key="item.link"
        >
          <span class="kind"
            >{{ thesisKindLabels[item.kind] }},
            {{ item.year ?? 'no date' }}</span
          >
          <router-link :to="item.link">{{ item.name }}</router-link>
        </li>
      </ul>
      <p
        v-if="moreText(attention.thesisStudents)"
        class="note"
      >
        {{ moreText(attention.thesisStudents) }}
      </p>
    </div>

    <div
      v-if="attention.students.count > 0"
      class="group"
      data-check="students"
    >
      <h4>Students to link to Moodle ({{ attention.students.count }})</h4>
      <p class="note">
        Students whose account on courses.finki.ukim.mk the names and years
        could not settle. Each row lists the candidate accounts with the year
        the account was made and the year its courses start, against the year of
        the index number; a student who lost their account shows the profile
        number they had. Add the right profile number (or none) in
        <router-link :to="manualLinksPage">Manual Moodle links</router-link>.
      </p>
      <ul>
        <li
          v-for="item in attention.students.items"
          :key="item.link"
        >
          <span class="kind">{{ studentReasonLabels[item.reason] }}</span>
          <router-link :to="item.link"
            >{{ item.index }} - {{ item.name }}</router-link
          >
        </li>
      </ul>
      <p
        v-if="moreText(attention.students)"
        class="note"
      >
        {{ moreText(attention.students) }}
      </p>
    </div>

    <div
      v-if="attention.lookalikes.count > 0"
      class="group"
      data-check="lookalikes"
    >
      <h4>
        Moodle courses named like a course but not counted ({{
          attention.lookalikes.count
        }})
      </h4>
      <p class="note">
        Their students are missing from Enrollment Counts and Search by course.
        If it is that course, fix its Moodle Patterns or add a Moodle Course
        Link; if it is another one, add it to
        <router-link :to="leftUncounted">Left Uncounted</router-link>.
      </p>
      <ul>
        <li
          v-for="item in attention.lookalikes.items"
          :key="item.link"
        >
          <router-link :to="item.link">{{ item.label }}</router-link>
          <span class="note"> · looks like {{ item.course }}</span>
        </li>
      </ul>
      <p
        v-if="moreText(attention.lookalikes)"
        class="note"
      >
        {{ moreText(attention.lookalikes) }}
      </p>
    </div>

    <div
      v-if="attention.gaps.count > 0"
      class="group"
      data-check="gaps"
    >
      <h4>
        Older Moodle courses that would fill a gap year ({{
          attention.gaps.count
        }})
      </h4>
      <p class="note">
        Their course counts nobody in that year but students in the years around
        it, so the count most likely misses this Moodle course. If it is that
        course, fix its Moodle Patterns or add a Moodle Course Link; if it is
        another one, add it to
        <router-link :to="leftUncounted">Left Uncounted</router-link>.
      </p>
      <ul>
        <li
          v-for="item in attention.gaps.items"
          :key="item.link"
        >
          <router-link :to="item.link">{{ item.label }}</router-link>
          <span class="note">
            · {{ item.course }} counts nobody in {{ item.academicYear }}</span
          >
        </li>
      </ul>
      <p
        v-if="moreText(attention.gaps)"
        class="note"
      >
        {{ moreText(attention.gaps) }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.block {
  display: grid;
  gap: 16px;
}
.group {
  display: grid;
  gap: 6px;
}
h4 {
  font-weight: 600;
  color: var(--theme--foreground-accent);
}
ul {
  display: grid;
  gap: 2px;
  margin: 0;
  padding-inline-start: 18px;
}
li {
  line-height: 1.45;
  overflow-wrap: anywhere;
}
a {
  color: var(--theme--primary);
  text-decoration: underline;
  text-underline-offset: 2px;
}
a:focus-visible {
  outline: 2px solid var(--theme--primary);
  outline-offset: 2px;
}
.kind {
  display: inline-block;
  min-inline-size: 64px;
  color: var(--theme--foreground-subdued);
}
.note {
  color: var(--theme--foreground-subdued);
  line-height: 1.45;
}
.clear {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--theme--success, var(--theme--primary));
}
</style>
