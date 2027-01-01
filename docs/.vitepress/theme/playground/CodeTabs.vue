<script setup lang="ts">
import { computed, ref } from 'vue';

import CopyButton from './CopyButton.vue';
import type { Snippet } from './snippets';

const props = defineProps<{ snippets: readonly Snippet[] }>();

const chosen = ref(0);
const snippet = computed(() => props.snippets[chosen.value]);
</script>

<template>
  <div class="code-tabs">
    <label>
      Framework
      <select v-model="chosen">
        <option v-for="({ name }, index) in snippets" :key="name" :value="index">{{ name }}</option>
      </select>
    </label>
    <template v-if="snippet">
      <div class="snippet">
        <pre tabindex="0">{{ snippet.install }}</pre>
        <CopyButton :text="snippet.install" label="Copy command" />
      </div>
      <div class="snippet">
        <pre tabindex="0">{{ snippet.code }}</pre>
        <CopyButton :text="snippet.code" label="Copy code" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.code-tabs {
  display: grid;
  gap: 12px;
}

label {
  display: flex;
  gap: 8px;
  align-items: center;
}

.snippet {
  display: grid;
  justify-items: start;
  gap: 6px;
  min-width: 0;
}
</style>
