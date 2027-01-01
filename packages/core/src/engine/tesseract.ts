import { OcrError } from '../errors';
import { isTransparentWebp } from '../image/inspect';
import { toModelName } from '../languages';
import { raceAbort } from './abort';
import { withOrientation, type Turns } from './orientation';
import { createClock, PageReader, type Clock } from './page-reader';
import type { TesseractAssetOptions } from './platform';
import { Reader } from './reader';
import {
  addLatin,
  CONVINCING,
  dropNonsense,
  findDoubtfulParts,
  findMissedParts,
  insertLine,
  readMissedPart,
  improvePart,
  replaceParts,
  mayContainLatin,
  findDoubtfulLines,
  isConvincing,
  isReadable,
  isUnderrated,
  mergeLines,
  fitOf,
  rateLetters,
  type MissedPart,
  type Reading,
  type Sample,
  type Box,
} from './reading';
import { ENGLISH, groupByScript, isLatin, type ScriptGroup } from './scripts';
import type { EngineContext, EngineImage, EngineLine, EngineResult, OcrEngine } from './types';

export interface TesseractEngineOptions extends TesseractAssetOptions {
  /**
   * Number of recognition workers, and so of images processed in parallel.
   * Each one uses a CPU core and roughly 100-300 MB of memory. Default: 1.
   */
  workers?: number;
  /** Straightens slightly rotated scans before reading them. Default: true. */
  deskew?: boolean;
  /**
   * Tries the other directions when a page is hardly readable, because it may
   * be sideways or upside down. Default: true.
   */
  autoRotate?: boolean;
}

/** A reading, and the script that was assumed for it. */
interface Attempt {
  reading: Reading;
  group: ScriptGroup;
}

/** The outcome of a quick look at a page. */
interface Survey extends Attempt {
  readings: readonly Attempt[];
  turns: Turns;
  /** The first reading in the chosen script. */
  quick?: Reading;
}

/** Improves the best reading with lines and words from readings in other scripts. */
function combine(attempts: readonly Attempt[]): Attempt | undefined {
  const [best, ...others] = attempts
    .map((attempt) => ({ ...attempt, letters: rateLetters(attempt.reading) }))
    .sort((a, b) => b.letters - a.letters || b.reading.score - a.reading.score);
  if (!best) return undefined;
  const latin = isLatin(best.group) ? undefined : others.find(({ group }) => isLatin(group));
  const lines = others.filter((attempt) => attempt !== latin).map(({ reading }) => reading);
  const start = latin ? addLatin(best.reading, latin.reading) : best.reading;
  return { group: best.group, reading: mergeLines(start, lines) };
}

interface Slot {
  key: string;
  /** Pending while the worker starts. */
  reader: Promise<Reader>;
}

/** Tesseract recognises some sideways pages itself, so upside down comes first. */
const DIRECTIONS = [2, 1, 3] as const;
/** Scripts that fit almost as well as the best one are compared on the page. */
const CLOSE = 0.6;
const MAX_CLOSE = 3;
/** Real scripts reach 0.8 and more on a few words, and wrong ones hardly 0.5. */
const MIN_LATE_FIT = 0.6;
/** Fewer letters do not show that a page is turned. */
const MIN_TURNED_LETTERS = 3;
/** Below this confidence, a part says nothing about the direction. */
const MIN_TURNED_CONFIDENCE = 0.5;
/** An area of this many lines shows enough words to compare the directions. */
const TURNED_LINES = 18;
/** Scores that differ by less are equal in practice. */
const SAME_SCORE = 0.95;
/** After this many scripts, turned pages are considered as well. */
const COMMON_SCRIPTS = 2;
/** Optional work, such as reading again in other sizes, ends after this time. */
const MAX_EXTRA_MS = 15_000;
/** On a busy computer, there is time for this many steps instead. */
const MAX_EXTRA_STEPS = 12;
/** Looking for the script ends after this time, if nobody has chosen languages. */
const MAX_DETECTION_MS = 15_000;
/** Enough to try every script once, and to read the page in the best ones. */
const MAX_DETECTION_STEPS = 30;

/**
 * Makes an area as high as it is wide, around the same centre. A line across a
 * sideways page touches only a few letters of each of the real lines.
 */
function toSquare({ x0, y0, x1, y1 }: Box, lineHeight: number): Box {
  const half = Math.max(x1 - x0, y1 - y0, lineHeight * TURNED_LINES) / 2;
  const x = (x0 + x1) / 2;
  const y = (y0 + y1) / 2;
  return { x0: x - half, y0: y - half, x1: x + half, y1: y + half };
}

/** tesseract.js rejects with plain strings, so only the text can be checked. */
function translateError(error: unknown): unknown {
  return String(error).includes('Error attempting to read image')
    ? new OcrError('INVALID_ARGUMENT', 'Image is damaged or incomplete.', { cause: error })
    : error;
}

/** Tesseract ignores transparency and orientation in WebP images. */
function needsDecoding({ bytes, orientation }: EngineImage): boolean {
  const canBeTurned = orientation === 1 || withOrientation(bytes, orientation) !== undefined;
  return !canBeTurned || isTransparentWebp(bytes);
}

async function terminate(slot: Slot): Promise<void> {
  const reader = await slot.reader.catch(() => undefined);
  await reader?.terminate();
}

/** Runs Tesseract locally: in worker threads (Node.js) or web workers. */
export class TesseractEngine implements OcrEngine {
  readonly concurrency: number;
  readonly #options: TesseractEngineOptions;
  readonly #idle: Slot[] = [];
  #busy = 0;
  /** Settles when replaced workers have ended. */
  #retired: Promise<unknown> = Promise.resolve();
  #disposed = false;

  constructor(options: TesseractEngineOptions = {}) {
    const { workers = 1 } = options;
    if (!Number.isInteger(workers) || workers < 1) {
      throw new OcrError('INVALID_ARGUMENT', '`workers` must be a positive integer.');
    }
    this.concurrency = workers;
    this.#options = options;
  }

  async recognize(image: EngineImage, context: EngineContext): Promise<EngineResult> {
    if (needsDecoding(image)) {
      throw new OcrError(
        'UNAVAILABLE',
        'Transparent or turned WebP images need image clean-up. On a server, run: npm install sharp',
      );
    }
    const models = context.languages.map(toModelName);
    this.#busy += 1;
    try {
      const slot = await this.#acquire(models, context);
      const reader = await this.#started(slot, context.signal);
      let result: EngineResult;
      try {
        result = await this.#readPage(reader, image, context, groupByScript(models));
      } catch (error) {
        // Ending the worker is the only way to stop a running recognition. It
        // also discards an engine that a damaged image left in a bad state.
        await reader.terminate();
        throw translateError(error);
      }
      await this.#release(slot);
      return result;
    } finally {
      this.#busy -= 1;
    }
  }

  /** Starts a worker, unless one is ready. */
  async prepare(context: EngineContext): Promise<void> {
    this.#busy += 1;
    try {
      await this.#release(await this.#acquire(context.languages.map(toModelName), context));
    } finally {
      this.#busy -= 1;
    }
  }

  async dispose(): Promise<void> {
    this.#disposed = true;
    await Promise.all([this.#retired, ...this.#idle.splice(0).map(terminate)]);
  }

  async #acquire(
    models: readonly string[],
    { signal, detectLanguage = false }: EngineContext,
  ): Promise<Slot> {
    const key = `${models.join('+')}${detectLanguage ? '?' : ''}`;
    const index = this.#idle.findIndex((slot) => slot.key === key);
    if (index >= 0) return this.#idle.splice(index, 1)[0]!;

    // Replace a worker with other languages instead of exceeding the limit.
    const replaced = this.#idle.length + this.#busy > this.concurrency && this.#idle.shift();
    if (replaced) this.#retired = Promise.all([this.#retired, terminate(replaced)]);
    await raceAbort(this.#retired, signal);
    return { key, reader: Reader.start(groupByScript(models), this.#options, detectLanguage) };
  }

  /**
   * Waits for the worker to start. When the caller gives up first, the worker
   * is kept for the next image. Otherwise, callers that connect and leave
   * quickly could start any number of workers.
   */
  async #started(slot: Slot, signal: AbortSignal): Promise<Reader> {
    try {
      return await raceAbort(slot.reader, signal);
    } catch (error) {
      if (signal.aborted) await this.#release(slot);
      throw error;
    }
  }

  async #release(slot: Slot): Promise<void> {
    if (this.#disposed) {
      await terminate(slot);
      return;
    }
    this.#idle.push(slot);
    slot.reader.catch(() => {
      const index = this.#idle.indexOf(slot);
      if (index >= 0) this.#idle.splice(index, 1);
    });
  }

  /** Finds the script and the direction of the page, and reads it. */
  async #readPage(
    reader: Reader,
    image: EngineImage,
    context: EngineContext,
    groups: readonly ScriptGroup[],
  ): Promise<EngineResult> {
    const clock = createClock(context.deadline);
    const page = new PageReader(reader, image, context, this.#options.deskew ?? true);
    if (context.detectLanguage) clock.limit(MAX_DETECTION_MS, MAX_DETECTION_STEPS);
    const first = await this.#findScript(page, groups, 0, clock, context);
    const survey = first && (await this.#straighten(page, first, clock));
    clock.limit(context.detectLanguage ? MAX_EXTRA_MS / 2 : MAX_EXTRA_MS, MAX_EXTRA_STEPS);
    let best = survey;
    if (survey?.turns === 0) {
      const { group, quick, readings } = survey;
      const reading = await page.readCarefully(group, clock, quick);
      // The careful reading already contains the best of the quick one.
      const useful = readings.filter((item) => item.group !== group);
      const attempts = reading ? [...useful, { group, reading }] : [...readings];
      const isLatinRead = attempts.some((item) => isLatin(item.group));
      const needsLatin = !isLatin(group) && !isLatinRead;
      if (reading && needsLatin && mayContainLatin(reading) && clock.hasTime()) {
        const latin = await page.look(ENGLISH, 0);
        if (latin) attempts.push({ group: ENGLISH, reading: latin });
      }
      best = { ...survey, ...combine(attempts) };
      const others = context.detectLanguage
        ? attempts.map((attempt) => attempt.group)
        : groups.slice(0, MAX_CLOSE);
      best = { ...best, reading: await this.#lookCloser(page, best, others, clock) };
    }
    if (this.#options.autoRotate !== false && !(best && isReadable(best.reading))) {
      for (const turns of DIRECTIONS) {
        if (!clock.hasTime() || !page.canTurn(turns)) break;
        const turned = await this.#findScript(page, groups, turns, clock, context);
        if (!turned) continue;
        // Tesseract can read some sideways pages by itself, but not as well.
        if (!best || turned.reading.score > best.reading.score * 1.1) best = turned;
        if (isReadable(turned.reading)) break;
      }
    }

    if (!best) return { blocks: [] };
    const { members } = best.group;
    const language = members.length === 1 ? context.languages[members[0]!] : undefined;
    return {
      ...dropNonsense(best.reading),
      ...(language !== undefined && { language }),
    };
  }

  /**
   * Reads words again that make no sense, one line at a time. On the whole page,
   * a line in another script may be lost next to a picture or another column.
   */
  async #lookCloser(
    page: PageReader,
    { reading, group: main }: Attempt,
    groups: readonly ScriptGroup[],
    clock: Clock,
  ): Promise<Reading> {
    const scripts = new Set([main, ...groups]);
    // With a single script, the same model would read the same again.
    const parts = scripts.size < 2 ? [] : findDoubtfulParts(reading);
    let missed = findMissedParts(reading, page.findMissedAreas(reading));
    const found: EngineLine[] = [];
    const better = new Map<EngineLine, EngineLine>();
    const limits = new Map(parts.map((part) => [part.line, part]));
    for (const group of scripts) {
      // Missing text is worse than unclear text, so it comes first.
      const remaining: MissedPart[] = [];
      for (const part of missed) {
        const closer = clock.hasTime() ? await page.lookAt(part, group, 0) : undefined;
        const line = closer && readMissedPart(part, closer);
        if (!line) remaining.push(part);
        else if (!part.cut) found.push(line);
        else if (!better.has(part.cut)) better.set(part.cut, line);
      }
      missed = remaining;
      for (const { line, ...part } of parts) {
        if (!clock.hasTime()) break;
        const latest = limits.get(line)!;
        if (latest.confidence >= CONVINCING) continue;
        const closer = await page.lookAt(part, group, 0);
        const improved = closer && improvePart(latest, closer);
        if (!improved) continue;
        better.set(line, improved.line);
        limits.set(line, improved);
      }
    }
    return found.reduce(insertLine, replaceParts(reading, better));
  }

  /** Tesseract reads sideways pages by itself, but better if they are turned first. */
  async #straighten(page: PageReader, survey: Survey, clock: Clock): Promise<Survey> {
    const isSideways = survey.reading.isSideways === true;
    if (!isSideways || this.#options.autoRotate === false || !clock.hasTime()) return survey;
    // The lines run down, and three clockwise turns make them run to the right.
    const turns = 3;
    const reading = await clock.measure(page.look(survey.group, turns));
    if (!reading || reading.score < survey.reading.score * SAME_SCORE) return survey;
    return { ...survey, reading, turns };
  }

  /** Checks whether the page makes sense in the same script when it is turned. */
  async #findTurnedPage(
    page: PageReader,
    { group }: Attempt,
    clock: Clock,
    sample: Sample,
  ): Promise<Survey | undefined> {
    if (this.#options.autoRotate === false) return undefined;
    const { box, lineHeight } = sample;
    const area = { ...sample, ...(box && { box: toSquare(box, lineHeight) }) };
    const parts: { turns: Turns; confidence: number }[] = [];
    for (const turns of DIRECTIONS) {
      const part = await clock.measure(page.lookAt(area, group, turns));
      // A single sign looks clear in any direction.
      if (!part || part.letters < MIN_TURNED_LETTERS) continue;
      parts.push({ turns, confidence: part.confidence });
      if (isConvincing(part)) break;
    }
    // Words that are cut at the edges make even the right direction unclear, so
    // the whole page decides.
    const [best] = parts.sort((a, b) => b.confidence - a.confidence);
    if (!best || best.confidence < MIN_TURNED_CONFIDENCE) return undefined;
    const reading = await page.look(group, best.turns);
    // Lines that run down now were level before.
    if (reading && !reading.isSideways && isReadable(reading)) {
      return { group, reading, readings: [], turns: best.turns };
    }
    return undefined;
  }

  /**
   * Reads the page in the first script. As long as some lines make no sense,
   * the other scripts are tried on these lines, and the best one on the page.
   */
  async #findScript(
    page: PageReader,
    groups: readonly ScriptGroup[],
    turns: Turns,
    clock: Clock,
    { detectLanguage = false }: EngineContext,
  ): Promise<Survey | undefined> {
    const readings: Attempt[] = [];
    let remaining = [...groups];
    let next: ScriptGroup | undefined;
    // While detecting, the first script may not be available.
    while (readings.length === 0 && (next = remaining.shift())) {
      const reading = await clock.measure(page.look(next, turns));
      if (reading) readings.push({ reading, group: next });
    }

    let best = combine(readings);
    let previous: Sample | undefined;
    while (best && remaining.length > 0 && clock.hasTime() && !isConvincing(best.reading)) {
      const sample = findDoubtfulLines(best.reading, detectLanguage);
      if (!sample || (!sample.box && page.isBlank(detectLanguage))) break;
      // The last script did not help, so another round would not either.
      if (previous && JSON.stringify(previous.box) === JSON.stringify(sample.box)) break;
      previous = sample;
      const matches: (Attempt & { fit: number })[] = [];
      for (const [index, group] of remaining.entries()) {
        if (!clock.hasTime()) break;
        // Upside-down Latin text is more likely than the rarer scripts.
        if (detectLanguage && turns === 0 && index === COMMON_SCRIPTS && readings.length === 1) {
          const turned = await this.#findTurnedPage(page, best, clock, sample);
          if (turned) return turned;
        }
        const reading = await clock.measure(page.lookAt(sample, group, turns));
        const fit = reading ? fitOf(reading) : 0;
        // Stains match some script a little. Once two scripts explain most of the
        // page, only a clear match is worth reading the whole page again.
        const isLate = detectLanguage && readings.length > 1;
        const required = isLate ? Math.min(MIN_LATE_FIT, group.profile.readable ?? 1) : 0;
        if (reading && fit > sample.fit * 1.2 && fit >= required)
          matches.push({ group, reading, fit });
        if (reading && (fit >= CONVINCING || isConvincing(reading))) break;
      }
      matches.sort((a, b) => b.fit - a.fit);
      const [winner] = matches;
      if (!winner) break;
      // Related scripts look similar in a few words, but not on the whole page.
      const close = matches.filter(({ fit }) => fit > winner.fit * CLOSE).slice(0, MAX_CLOSE);
      for (const { group, reading: part } of close) {
        if (group !== winner.group && !clock.hasTime()) break;
        const reading = sample.box ? await page.look(group, turns, sample.lineHeight) : part;
        if (reading) readings.push({ reading, group });
      }
      const tried = close.map(({ group }) => group);
      remaining = remaining.filter((group) => !tried.includes(group));
      best = combine(readings);
      const { group } = winner;
      // Low confidence is normal for some models, and no sign of another script.
      if (detectLanguage && isUnderrated(group.profile)) break;
    }
    if (!best) return undefined;
    const { group } = best;
    const quick = readings.find((item) => item.group === group)?.reading;
    return { ...best, readings, turns, ...(quick && { quick }) };
  }
}
