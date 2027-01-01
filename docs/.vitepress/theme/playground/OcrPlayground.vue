<script setup lang="ts">
import type {
  AnnotateImageResponse,
  BoundingPoly,
  DocumentType,
  FeatureType,
} from '@rohitsengar001/ocr-scanner-core';
import { withBase } from 'vitepress';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';

import CodeTabs from './CodeTabs.vue';
import CopyButton from './CopyButton.vue';
import {
  DOCUMENT_CHOICES,
  findLanguageChoice,
  isHosted,
  LANGUAGE_CHOICES,
  type Sample,
  SAMPLES,
  type ScanSettings,
} from './options';
import { closeScanner, describeError, scanImage } from './scan';
import { createSnippets } from './snippets';

const TABS = { text: 'Text', fields: 'Fields', json: 'JSON', code: 'Your code' } as const;
type Tab = keyof typeof TABS;

const first = SAMPLES[0]!;

const imageUrl = ref(withBase(`/samples/${first.file}`));
const imageName = ref(first.label);
const ownImage = shallowRef<File>();
const languageIndex = ref(findLanguageChoice(first.settings.languages));
const documents = ref<DocumentType[]>([...first.settings.documents]);
const feature = ref<FeatureType>(first.settings.feature);

const result = shallowRef<AnnotateImageResponse>();
const seconds = ref(0);
const message = ref('');
const running = shallowRef<AbortController>();
const hasScanned = ref(false);
const isDropTarget = ref(false);
const markedLine = ref<number>();
const tab = ref<Tab>('text');

const language = computed(() => LANGUAGE_CHOICES[languageIndex.value] ?? LANGUAGE_CHOICES[0]!);
const settings = computed<ScanSettings>(() => ({
  languages: language.value.languages,
  documents: documents.value,
  feature: feature.value,
}));
const snippets = computed(() => createSnippets(settings.value, language.value.models));
const page = computed(() => result.value?.fullTextAnnotation?.pages[0]);
const lines = computed(() => result.value?.lineAnnotations ?? []);
const cards = computed(() => result.value?.documentAnnotations ?? []);
const json = computed(() => JSON.stringify(result.value, null, 2));
const summary = computed(() => {
  const count = lines.value.length;
  const time = `${seconds.value.toFixed(1)} s`;
  return count === 0
    ? `No text found in ${time}.`
    : `${count} ${count === 1 ? 'line' : 'lines'} read in ${time}.`;
});

const toPoints = ({ vertices }: BoundingPoly): string =>
  vertices.map(({ x, y }) => `${x},${y}`).join(' ');

/** Writes `dateOfBirth` as "Date of birth". */
const toLabel = (name: string): string =>
  name.charAt(0).toUpperCase() +
  name.slice(1).replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);

const toCardName = (type: DocumentType): string =>
  DOCUMENT_CHOICES.find((choice) => choice.type === type)?.label ?? type;

function forgetResult(): void {
  running.value?.abort();
  running.value = undefined;
  result.value = undefined;
  markedLine.value = undefined;
  message.value = '';
}

function releaseImage(): void {
  if (ownImage.value) URL.revokeObjectURL(imageUrl.value);
}

function useSample(sample: Sample): void {
  forgetResult();
  releaseImage();
  ownImage.value = undefined;
  imageUrl.value = withBase(`/samples/${sample.file}`);
  imageName.value = sample.label;
  languageIndex.value = findLanguageChoice(sample.settings.languages);
  documents.value = [...sample.settings.documents];
  feature.value = sample.settings.feature;
}

function useFile(file: File | undefined): void {
  if (!file) return;
  forgetResult();
  releaseImage();
  ownImage.value = file;
  imageUrl.value = URL.createObjectURL(file);
  imageName.value = file.name;
}

function pickFile(event: Event): void {
  const input = event.target as HTMLInputElement;
  useFile(input.files?.[0]);
  // Lets the visitor pick the same file again.
  input.value = '';
}

function dropFile(event: DragEvent): void {
  isDropTarget.value = false;
  useFile(event.dataTransfer?.files[0]);
}

async function read(): Promise<void> {
  forgetResult();
  const controller = new AbortController();
  running.value = controller;
  const start = performance.now();
  try {
    const image = ownImage.value ?? (await (await fetch(imageUrl.value)).blob());
    const response = await scanImage(image, settings.value, withBase('/ocr/'), controller.signal);
    if (running.value !== controller) return;
    result.value = response;
    seconds.value = (performance.now() - start) / 1000;
    hasScanned.value = true;
    if (documents.value.length > 0) tab.value = 'fields';
    else if (tab.value === 'fields') tab.value = 'text';
  } catch (error) {
    if (running.value === controller) message.value = describeError(error);
  } finally {
    if (running.value === controller) running.value = undefined;
  }
}

// A result belongs to the settings that it was made with.
watch([languageIndex, documents, feature], forgetResult);

onBeforeUnmount(() => {
  forgetResult();
  releaseImage();
  void closeScanner();
});
</script>

<template>
  <section class="playground" aria-label="Playground">
    <div class="image-side">
      <div
        class="stage"
        :class="{ 'is-target': isDropTarget }"
        @dragover.prevent="isDropTarget = true"
        @dragleave="isDropTarget = false"
        @drop.prevent="dropFile"
      >
        <div class="sheet">
          <img
            :src="imageUrl"
            :alt="`Image to read: ${imageName}`"
            @error="
              message = 'The browser cannot show this file. Choose a PNG, JPEG or WebP image.'
            "
          />
          <svg v-if="page" :viewBox="`0 0 ${page.width} ${page.height}`" aria-hidden="true">
            <polygon
              v-for="(line, index) in lines"
              :key="index"
              :points="toPoints(line.boundingPoly)"
              :class="{ 'is-marked': index === markedLine }"
              @pointerenter="markedLine = index"
              @pointerleave="markedLine = undefined"
            />
          </svg>
        </div>
        <label class="pick">
          <input type="file" accept="image/png,image/jpeg,image/webp" @change="pickFile" />
          Choose your own image, or drop it here
        </label>
      </div>
      <div class="samples" role="group" aria-label="Sample images">
        <span>Or try:</span>
        <button
          v-for="sample in SAMPLES"
          :key="sample.file"
          type="button"
          class="quiet"
          @click="useSample(sample)"
        >
          {{ sample.label }}
        </button>
      </div>
    </div>

    <div class="result-side">
      <form @submit.prevent="read">
        <label class="field">
          Languages in the image
          <select v-model="languageIndex">
            <option v-for="({ label }, index) in LANGUAGE_CHOICES" :key="label" :value="index">
              {{ label }}
            </option>
          </select>
        </label>
        <label class="field">
          Kind of image
          <select v-model="feature">
            <option value="DOCUMENT_TEXT_DETECTION">Page, bill or card</option>
            <option value="TEXT_DETECTION">Photo with signs or labels</option>
          </select>
        </label>
        <fieldset>
          <legend>Return the fields of</legend>
          <label v-for="{ type, label } in DOCUMENT_CHOICES" :key="type">
            <input v-model="documents" type="checkbox" :value="type" />
            {{ label }}
          </label>
        </fieldset>
        <div class="actions">
          <button v-if="running" type="button" class="main" @click="forgetResult">Cancel</button>
          <button v-else type="submit" class="main">Read this image</button>
          <p role="status">
            <template v-if="running">
              {{
                hasScanned
                  ? 'Reading…'
                  : 'Loading the engine and reading. The first time takes longer.'
              }}
            </template>
            <template v-else-if="result">{{ summary }}</template>
          </p>
        </div>
      </form>

      <p v-if="message" class="problem" role="alert">{{ message }}</p>

      <div class="tabs" role="group" aria-label="Show the result as">
        <button
          v-for="(label, name) in TABS"
          :key="name"
          type="button"
          :aria-pressed="tab === name"
          @click="tab = name"
        >
          {{ label }}
        </button>
      </div>

      <div class="output">
        <CodeTabs v-if="tab === 'code'" :snippets="snippets" />

        <p v-else-if="!result" class="hint">
          {{
            running
              ? 'The result appears here.'
              : 'Press “Read this image” to see the text, the card fields and the full response.'
          }}
        </p>

        <template v-else-if="tab === 'text'">
          <p v-if="lines.length === 0" class="hint">
            No text found. Use a sharper or larger image, and check the language.
          </p>
          <template v-else>
            <ol class="lines">
              <li
                v-for="(line, index) in lines"
                :key="index"
                :class="{ 'is-marked': index === markedLine }"
                @pointerenter="markedLine = index"
                @pointerleave="markedLine = undefined"
              >
                <span dir="auto">{{ line.text }}</span>
                <small>{{ Math.round(line.confidence * 100) }}%</small>
              </li>
            </ol>
            <CopyButton :text="result.fullTextAnnotation?.text ?? ''" label="Copy text" />
          </template>
        </template>

        <template v-else-if="tab === 'fields'">
          <p v-if="result.documentAnnotations === undefined" class="hint">
            Tick Aadhaar, PAN or Voter ID above, and read the image again.
          </p>
          <p v-else-if="cards.length === 0" class="hint">
            None of the cards you ticked was found in this image.
          </p>
          <div v-for="(card, index) in cards" :key="index" class="card-fields">
            <h3>{{ toCardName(card.type) }}</h3>
            <dl>
              <template v-for="(value, name) in card.fields" :key="name">
                <dt>{{ toLabel(name) }}</dt>
                <dd>{{ value }}</dd>
              </template>
            </dl>
            <p v-if="card.isNumberValid === false" class="problem">
              The number does not have the right form. Check it against the card.
            </p>
          </div>
        </template>

        <template v-else>
          <pre tabindex="0">{{ json }}</pre>
          <CopyButton :text="json" label="Copy JSON" />
        </template>
      </div>

      <p class="privacy">
        Your image stays in this browser. It is not uploaded anywhere.
        <template v-if="!isHosted(language.languages)">
          For this choice, the language data is downloaded from jsDelivr.
        </template>
      </p>
    </div>
  </section>
</template>

<style scoped>
.playground {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 32px;
  margin: 32px 0;
  font-size: 16px;
  line-height: 1.5;
}

/* The cloth cover of an Indian account book, with its white stitching. */
.stage {
  display: grid;
  grid-template-rows: 1fr auto;
  gap: 20px;
  justify-items: center;
  min-height: 420px;
  padding: 36px;
  color: #fff;
  background: var(--khata);
  border-radius: 6px;
  outline: 2px dashed rgb(255 255 255 / 55%);
  outline-offset: -14px;
}

.stage.is-target {
  outline: 3px solid #fff;
}

.sheet {
  position: relative;
  align-self: center;
  line-height: 0;
}

.sheet img {
  display: block;
  max-width: 100%;
  max-height: 520px;
  background: #fff;
}

.sheet svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

polygon {
  fill: rgb(74 61 176 / 10%);
  stroke: var(--stamp);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}

polygon.is-marked {
  fill: rgb(74 61 176 / 32%);
  stroke-width: 3;
}

.pick {
  padding: 4px 8px;
  text-align: center;
  text-decoration: underline;
  text-underline-offset: 4px;
  cursor: pointer;
}

.pick input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}

.pick:focus-within {
  outline: 3px solid #fff;
}

.samples {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  align-items: baseline;
  margin-top: 12px;
}

form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.field {
  display: grid;
  gap: 4px;
  align-content: start;
}

fieldset,
.actions {
  grid-column: 1 / -1;
}

fieldset {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 20px;
}

legend {
  margin-bottom: 4px;
}

fieldset label {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 28px;
}

fieldset input {
  width: 18px;
  height: 18px;
  accent-color: var(--vp-c-brand-3);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
}

.main {
  padding: 8px 20px;
  font-size: 17px;
  font-weight: 600;
  color: #fff;
  background: var(--vp-c-brand-3);
  border-radius: 4px;
}

.main:hover {
  background: var(--vp-c-brand-2);
}

.tabs {
  display: flex;
  gap: 20px;
  margin-top: 24px;
  border-bottom: 1px solid var(--vp-c-divider);
}

.tabs button {
  padding: 6px 0;
  margin-bottom: -1px;
  border-bottom: 3px solid transparent;
}

.tabs button[aria-pressed='true'] {
  font-weight: 600;
  border-color: var(--vp-c-brand-1);
}

.output {
  min-height: 180px;
  padding: 16px 0;
}

.hint,
.privacy,
small {
  color: var(--vp-c-text-2);
}

.problem {
  margin-top: 12px;
  color: var(--vp-c-danger-1);
}

.privacy {
  font-size: 15px;
}

.lines {
  max-height: 420px;
  padding: 0;
  margin: 0 0 12px;
  overflow: auto;
  list-style: none;
}

.lines li {
  display: flex;
  gap: 16px;
  justify-content: space-between;
  padding: 5px 8px;
  margin: 0 -8px;
}

.lines li.is-marked {
  background: var(--stamp-soft);
}

.card-fields h3 {
  margin: 0 0 8px;
  font-size: 18px;
  font-weight: 600;
}

.card-fields + .card-fields {
  margin-top: 24px;
}

dl {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 6px 24px;
  margin: 0;
}

dt {
  color: var(--vp-c-text-2);
}

dd {
  margin: 0;
  overflow-wrap: anywhere;
}

@media (width < 900px) {
  .playground {
    grid-template-columns: minmax(0, 1fr);
  }

  .stage {
    min-height: 300px;
    padding: 28px;
  }
}

@media (width < 480px) {
  form {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
