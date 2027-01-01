<script setup lang="ts">
import { ref, watch } from 'vue';

const props = defineProps<{ text: string; label: string }>();

const state = ref<'ready' | 'copied' | 'failed'>('ready');

watch(
  () => props.text,
  () => {
    state.value = 'ready';
  },
);

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.text);
    state.value = 'copied';
  } catch {
    state.value = 'failed';
  }
}
</script>

<template>
  <button type="button" class="quiet" @click="copy">
    <span aria-live="polite">{{
      state === 'copied' ? 'Copied' : state === 'failed' ? 'Select the text to copy it' : label
    }}</span>
  </button>
</template>
