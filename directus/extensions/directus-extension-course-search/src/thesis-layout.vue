<script setup lang="ts">
import type { Thesis, ThesisCriteria } from './theses.js';
import type { ThesisController } from './thesis-search.js';

import { countText, rangeText } from './count-text.js';
import CsvDownload from './csv-download.vue';
import { kindNames } from './csv.js';
import { nameLength } from './limits.js';
import { sources } from './theses.js';

defineOptions({ inheritAttrs: false });
const { controller } = defineProps<{ controller: ThesisController }>();

// A list sets the criterion it is named after.
function change(event: Event) {
  const { name, value } = event.target as HTMLSelectElement;
  controller.set({ [name]: value } as Partial<ThesisCriteria>);
}

function changePerson(person: string) {
  controller.set({ person });
}

function changeText(text: string) {
  controller.set({ text });
}

function readCsv() {
  return Promise.resolve(
    new Blob([controller.csv()], { type: 'text/csv;charset=utf-8' }),
  );
}

function reverse() {
  controller.set({ oldestFirst: !controller.criteria.oldestFirst });
}

function thesisPath({ id, kind }: Thesis): string {
  return `/content/${sources[kind].collection}/${String(id)}`;
}
</script>

<template>
  <div class="thesis-search">
    <template v-if="controller.supported">
      <header class="bar heading">
        <h2>Thesis search</h2>
        <v-button
          secondary
          small
          :disabled="controller.loading"
          @click="controller.load"
          ><v-icon
            name="refresh"
            left
            small
          />Refresh data</v-button
        >
      </header>

      <div class="texts">
        <section aria-labelledby="text-label">
          <h3 id="text-label">Title, student or index number</h3>
          <v-input
            :model-value="controller.criteria.text"
            :nullable="false"
            :maxlength="nameLength"
            placeholder="In Cyrillic or Latin"
            aria-labelledby="text-label"
            @update:model-value="changeText"
            ><template #append><v-icon name="search" /></template
          ></v-input>
        </section>
        <section aria-labelledby="person-label">
          <h3 id="person-label">Mentor or committee member</h3>
          <v-input
            :model-value="controller.criteria.person"
            :nullable="false"
            :maxlength="nameLength"
            placeholder="In Cyrillic or Latin"
            aria-labelledby="person-label"
            @update:model-value="changePerson"
            ><template #append><v-icon name="person_search" /></template
          ></v-input>
        </section>
      </div>

      <fieldset class="narrow">
        <legend>Only</legend>
        <label
          >Kind
          <select
            name="kind"
            :value="controller.criteria.kind"
            @change="change"
          >
            <option value="">any kind</option>
            <option
              v-for="(name, kind) in kindNames"
              :key="kind"
              :value="kind"
            >
              {{ name }}
            </option>
          </select></label
        >
        <label
          >Person as
          <select
            name="role"
            :value="controller.criteria.role"
            :disabled="!controller.criteria.person"
            @change="change"
          >
            <option value="">mentor or member</option>
            <option value="mentor">mentor</option>
            <option value="committee">member or president</option>
          </select></label
        >
        <label
          >From
          <select
            name="yearFrom"
            :value="controller.criteria.yearFrom"
            @change="change"
          >
            <option value="">any year</option>
            <option
              v-for="year in controller.years"
              :key="year"
              :value="year"
            >
              {{ year }}
            </option>
          </select></label
        >
        <label
          >To
          <select
            name="yearTo"
            :value="controller.criteria.yearTo"
            @change="change"
          >
            <option value="">any year</option>
            <option
              v-for="year in controller.years"
              :key="year"
              :value="year"
            >
              {{ year }}
            </option>
          </select></label
        >
      </fieldset>
      <p>
        The date is the submission of a bachelor's thesis and the defence of the
        others. Only doctoral mentors are known, not the rest of the committee.
      </p>

      <section
        class="results"
        :aria-busy="controller.loading"
      >
        <div class="bar">
          <h3 aria-live="polite">
            {{
              controller.loading
                ? 'Loading theses…'
                : countText(
                    controller.total,
                    'matching thesis',
                    'matching theses',
                  )
            }}
          </h3>
          <div class="actions">
            <v-button
              v-if="controller.hasCriteria"
              secondary
              small
              @click="controller.reset"
              >Clear criteria</v-button
            >
            <CsvDownload
              v-if="controller.total"
              file="theses.csv"
              :read="readCsv"
            />
          </div>
        </div>
        <v-notice
          v-if="controller.filtered"
          type="info"
          >The page header's filter does not apply here</v-notice
        >
        <v-notice
          v-if="controller.error"
          key="v-notice-error"
          type="danger"
          >{{ controller.error }}
          <button
            class="retry"
            type="button"
            @click="controller.load"
          >
            Retry
          </button></v-notice
        >
        <!-- Focusable so keyboard users can scroll a table wider than the panel. -->
        <section
          v-if="controller.theses.length"
          class="scroll"
          aria-label="Matching theses"
          tabindex="0"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Thesis</th>
                <th scope="col">Student</th>
                <th scope="col">Mentor and committee</th>
                <th
                  scope="col"
                  :aria-sort="
                    controller.criteria.oldestFirst ? 'ascending' : 'descending'
                  "
                >
                  <button
                    class="sort"
                    type="button"
                    :aria-label="
                      controller.criteria.oldestFirst
                        ? 'Sort by date: newest first'
                        : 'Sort by date: oldest first'
                    "
                    @click="reverse"
                  >
                    Date
                    <v-icon
                      :name="
                        controller.criteria.oldestFirst
                          ? 'arrow_upward'
                          : 'arrow_downward'
                      "
                      small
                    />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="thesis in controller.theses"
                :key="`${thesis.kind}-${thesis.id}`"
              >
                <td>
                  <router-link :to="thesisPath(thesis)">{{
                    thesis.title || 'No title'
                  }}</router-link>
                  <span class="note">{{ kindNames[thesis.kind] }}</span>
                </td>
                <td>
                  <template v-if="thesis.studentId === null">{{
                    thesis.student
                  }}</template>
                  <router-link
                    v-else
                    :to="`/content/students/${thesis.studentId}`"
                    >{{ thesis.student }}</router-link
                  >
                  <span
                    v-if="thesis.index"
                    class="note"
                    >Index {{ thesis.index }}</span
                  >
                </td>
                <td>
                  <ul>
                    <li
                      v-for="person in thesis.people"
                      :key="`${person.role}-${person.name}`"
                    >
                      <template v-if="person.id === null">{{
                        person.name
                      }}</template>
                      <router-link
                        v-else
                        :to="`/content/staff/${person.id}`"
                        >{{ person.name }}</router-link
                      >
                      <span class="role"> {{ person.role }}</span>
                    </li>
                  </ul>
                </td>
                <td>
                  {{ thesis.date }}
                  <span
                    v-if="thesis.status"
                    class="note"
                    >{{ thesis.status }}</span
                  >
                </td>
              </tr>
            </tbody>
          </table>
        </section>
        <footer
          v-if="controller.total"
          class="bar pagination"
        >
          <span>{{ rangeText(controller.page, controller.total) }}</span>
          <v-pagination
            v-if="controller.pages > 1"
            :model-value="controller.page"
            :length="controller.pages"
            :total-visible="5"
            @update:model-value="controller.setPage"
          />
        </footer>
      </section>
    </template>
    <v-notice
      v-else
      type="info"
      >Layout supports theses only</v-notice
    >
  </div>
</template>

<style scoped>
.thesis-search {
  padding: 24px 32px 48px;
  color: var(--theme--foreground);
  font-family: var(--theme--fonts--sans--font-family);
}
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
}
.heading {
  margin-block-end: 28px;
}
h2 {
  font-family: var(--theme--fonts--display--font-family);
  font-size: 20px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--theme--foreground-accent);
}
h3 {
  font-size: 16px;
  font-weight: 600;
  color: var(--theme--foreground-accent);
}
p {
  margin-block-start: 8px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--theme--foreground-subdued);
}
.texts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
  gap: 24px;
  margin-block-end: 20px;
}
.texts h3 {
  margin-block-end: 8px;
}
.narrow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 20px;
  border: none;
  padding: 0;
}
.narrow legend {
  float: left;
  font-weight: 600;
  color: var(--theme--foreground-accent);
}
.narrow label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.narrow select {
  padding: 4px 8px;
  border: var(--theme--border-width) solid
    var(--theme--form--field--input--border-color, var(--theme--border-color));
  border-radius: var(--theme--border-radius);
  background: var(
    --theme--form--field--input--background,
    var(--theme--background)
  );
  color: var(--theme--foreground);
  font: inherit;
}
.results {
  margin-block-start: 32px;
  padding-block-start: 24px;
  border-block-start: 1px solid var(--theme--border-color);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.scroll {
  margin-block-start: 18px;
  overflow-x: auto;
}
table {
  inline-size: 100%;
  min-inline-size: 800px;
  border-collapse: collapse;
  table-layout: fixed;
}
th,
td {
  padding: 12px 16px;
  text-align: start;
  vertical-align: top;
  overflow-wrap: anywhere;
  border-block-end: 1px solid var(--theme--border-color-subdued);
}
th {
  color: var(--theme--foreground-subdued);
  font-weight: 500;
}
th:first-child {
  inline-size: 38%;
}
th:last-child {
  inline-size: 18%;
}
tbody tr:hover {
  background: var(--theme--background-subdued);
}
ul {
  padding: 0;
  list-style: none;
}
.note {
  display: block;
  margin-block-start: 4px;
  font-size: 13px;
}
.note,
.role {
  color: var(--theme--foreground-subdued);
}
.sort {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
a {
  color: var(--theme--primary);
  text-underline-offset: 3px;
}
a:hover {
  text-decoration: underline;
}
.pagination {
  padding-block-start: 20px;
  color: var(--theme--foreground-subdued);
  font-variant-numeric: tabular-nums;
}
.retry {
  margin-inline-start: 12px;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
a:focus-visible,
button:focus-visible,
select:focus-visible,
.scroll:focus-visible {
  outline: 2px solid var(--theme--primary);
  outline-offset: 2px;
}
@media (max-width: 600px) {
  .thesis-search {
    padding: 20px 16px 32px;
  }
}
</style>
