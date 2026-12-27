<script setup lang="ts">
import { ref } from 'vue';

import { failureText } from './failure-text.js';

// The matches, as `read` answers them, saved as a CSV file.
const { file, read } = defineProps<{
  file: string;
  read: () => Promise<Blob>;
}>();
const busy = ref(false);
const error = ref<null | string>(null);

async function download() {
  if (busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    save(await read());
  } catch (error_) {
    error.value = failureText('Download', error_);
  } finally {
    busy.value = false;
  }
}

function save(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file;
  link.click();
  // The browser reads the file after the click returns.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
</script>

<template>
  <v-button
    secondary
    small
    :loading="busy"
    @click="download"
    ><v-icon
      name="download"
      left
      small
    />Download CSV</v-button
  >
  <v-notice
    v-if="error"
    class="download-error"
    type="danger"
    >{{ error }}</v-notice
  >
</template>

<style scoped>
.download-error {
  flex-basis: 100%;
}
</style>
