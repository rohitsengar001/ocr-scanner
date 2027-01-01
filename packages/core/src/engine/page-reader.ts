import type { Vertex } from '../types';
import { raceAbort } from './abort';
import { findMissedAreas, findMissedLines, isEmpty } from './coverage';
import { turnOrientation, undoTurns, withOrientation, type Turns } from './orientation';
import type { PageMode, Reader, Rectangle } from './reader';
import {
  addSkippedLines,
  areasOf,
  betterLineHeights,
  CONVINCING,
  findTable,
  mergeLines,
  toReading,
  type Box,
  type Reading,
  type Sample,
} from './reading';
import type { ScriptGroup } from './scripts';
import { findTableLayout } from './table';
import type { EngineContext, EngineImage, UprightImage } from './types';

interface Size {
  width: number;
  height: number;
}

/** Undoes the rotation that was applied to straighten the image. */
function createPointMapper(image: Size, angle: number): (x: number, y: number) => Vertex {
  if (angle === 0) return (x, y) => ({ x, y });
  const centerX = image.width / 2;
  const centerY = image.height / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return (x, y) => ({
    x: centerX + (x - centerX) * cos + (y - centerY) * sin,
    y: centerY - (x - centerX) * sin + (y - centerY) * cos,
  });
}

function turnSize({ width, height }: Size, turns: Turns): Size {
  return turns % 2 === 0 ? { width, height } : { width: height, height: width };
}

/** Rows are easier to use than columns, so a table wins with almost the same score. */
const TABLE_ADVANTAGE = 0.75;

/** Decides whether there is time for optional work. */
export interface Clock {
  hasTime(): boolean;
  /**
   * Ends optional work after this time. On a busy computer each step takes
   * longer, and then there is time for this many average steps.
   */
  limit(milliseconds: number, steps?: number): void;
  /** Remembers how long one step takes. */
  measure<T>(step: Promise<T>): Promise<T>;
}

/** All models read lines above this height badly, for example in small pictures. */
const LARGE_LINE = 100;
const COMFORTABLE_LINE = 50;

/** A poor result in time is better than a timeout. */
export function createClock(deadline = Infinity): Clock {
  let longest = 0;
  let sum = 0;
  let count = 0;
  let limit = { start: 0, milliseconds: Infinity, steps: 0 };
  return {
    hasTime: () => {
      const now = performance.now();
      const average = count === 0 ? 0 : sum / count;
      const allowed = Math.max(limit.milliseconds, average * limit.steps);
      return now < limit.start + allowed && now + longest * 3 < deadline;
    },
    limit: (milliseconds, steps = 0) => {
      limit = { start: performance.now(), milliseconds, steps };
    },
    measure: async (step) => {
      const start = performance.now();
      const result = await step;
      const duration = performance.now() - start;
      longest = Math.max(longest, duration);
      sum += duration;
      count += 1;
      return result;
    },
  };
}

/** Reads one image in different scripts, sizes and directions. */
export class PageReader {
  readonly #reader: Reader;
  readonly #image: EngineImage;
  readonly #signal: AbortSignal;
  readonly #table: 'grid' | 'rows' | undefined;
  readonly #usualMode: PageMode;
  /** Block mode reads every row across the page, but does not understand a grid. */
  readonly #mode: PageMode;
  /**
   * The tilt by script and direction. Models for other scripts see a tilt in
   * letters that they do not know, so their result says nothing about this one.
   */
  readonly #tilts = new Map<string, number>();
  readonly #deskew: boolean;

  constructor(
    reader: Reader,
    image: EngineImage,
    { feature, signal }: EngineContext,
    deskew: boolean,
  ) {
    this.#reader = reader;
    this.#image = image;
    this.#signal = signal;
    this.#usualMode = feature === 'TEXT_DETECTION' ? 'sparse' : 'page';
    this.#table = image.preview && findTableLayout(image.preview);
    const tableMode = this.#table === 'rows' ? 'block' : 'page';
    this.#mode = this.#table ? tableMode : this.#usualMode;
    this.#deskew = deskew;
  }

  canTurn(turns: Turns): boolean {
    return this.#turn(turns) !== undefined;
  }

  /** Tells whether the image shows nothing at all. */
  isBlank(ifUnknown: boolean): boolean {
    const { preview } = this.#image;
    return preview ? isEmpty(preview) : ifUnknown;
  }

  /** Finds places that look like text, but are not a part of any line. */
  findMissedAreas(reading: Reading): Box[] {
    const { preview, width } = this.#image;
    return preview ? findMissedAreas(preview, width, areasOf(reading), reading.lineHeight) : [];
  }

  /** Reads the page once, in a suitable size if the line height is known. */
  async look(group: ScriptGroup, turns: Turns, lineHeight = 0): Promise<Reading | undefined> {
    const bytes = this.#turn(turns);
    if (!bytes || !(await this.#reader.use(group, this.#signal))) return undefined;
    const mode = group.profile.needsColumnMode && !this.#table ? 'column' : this.#mode;
    const copy = await this.#shrink(group, turns, lineHeight);
    return this.#read(group, copy?.bytes ?? bytes, copy ?? this.#image, turns, mode);
  }

  /** Reads only a part of the page. */
  async lookAt(
    { box, lineHeight }: Sample,
    group: ScriptGroup,
    turns: Turns,
  ): Promise<Reading | undefined> {
    if (!box) return this.look(group, turns, lineHeight);
    const bytes = this.#turn(turns);
    if (!bytes || !(await this.#reader.use(group, this.#signal))) return undefined;
    const copy = await this.#shrink(group, turns, lineHeight);
    if (!copy) return this.#read(group, bytes, this.#image, turns, 'block', box);
    const factor = copy.width / this.#image.width;
    const part = {
      x0: box.x0 * factor,
      y0: box.y0 * factor,
      x1: box.x1 * factor,
      y1: box.y1 * factor,
    };
    return this.#read(group, copy.bytes, copy, turns, 'block', part);
  }

  /** Returns a smaller copy if the letters are too large for the model. */
  async #shrink(
    { profile }: ScriptGroup,
    turns: Turns,
    lineHeight: number,
  ): Promise<UprightImage | undefined> {
    const { resize } = this.#image;
    const target = profile.lineHeight ?? (lineHeight > LARGE_LINE ? COMFORTABLE_LINE : undefined);
    if (target === undefined || !resize || turns !== 0) return undefined;
    const factor = target / Math.max(1, lineHeight);
    return factor < 0.8 ? raceAbort(resize(factor), this.#signal) : undefined;
  }

  /** Reads the upright page in all the ways that the script needs. */
  async readCarefully(
    group: ScriptGroup,
    clock: Clock,
    quick?: Reading,
  ): Promise<Reading | undefined> {
    const { profile } = group;
    const needsColumnMode = profile.needsColumnMode === true && !this.#table;
    const { preview, width, resize } = this.#image;
    const bytes = this.#turn(0);
    if (!bytes || !(await this.#reader.use(group, this.#signal))) return undefined;

    const readings: Reading[] = quick ? [quick] : [];
    const read = async (mode: PageMode, input: Uint8Array = bytes, size: Size = this.#image) => {
      const reading = await this.#read(group, input, size, 0, mode);
      readings.push(reading);
      return reading;
    };
    const findMissed = (reading: Reading): number[] =>
      preview ? findMissedLines(preview, width, areasOf(reading), reading.lineHeight) : [];

    let best = (needsColumnMode ? undefined : quick) ?? (await read(this.#mode));
    let missed = findMissed(best);
    const isComplete = (): boolean => missed.length + best.fragments === 0;
    const compare = (reading: Reading, advantage = 1): void => {
      const itsMissed = findMissed(reading);
      // The confidence does not show that a line is missing.
      const itsBonus = 1 / (1 + itsMissed.length + reading.fragments);
      const bonus = 1 / (1 + missed.length + best.fragments);
      // Correct text of difficult scripts may have a confidence near zero.
      const itsScore = (reading.score + reading.letters * 0.1) * itsBonus;
      if (itsScore > (best.score + best.letters * 0.1) * bonus * advantage) {
        best = reading;
        missed = itsMissed;
      }
    };
    // Page mode is better at finding columns, so it wins if in doubt.
    if (needsColumnMode) compare(quick ?? (await read('column')), 1.05);

    // Tables look like columns of text, and the wrong mode drops short cells.
    if (!best.isTable && clock.hasTime() && (this.#table ?? missed.length > 0)) {
      const other = await read(this.#table ? this.#usualMode : 'block');
      if (this.#table || other.isTable) compare(other, TABLE_ADVANTAGE);
    }

    if (best.isTable && this.#table && missed.length > 0 && clock.hasTime()) {
      best = addSkippedLines(best, await read(this.#usualMode));
      missed = findMissed(best);
    }

    // Letters that were too large at first are easier to read when shrunk.
    if (resize) {
      const isAlwaysShrunk = profile.lineHeight !== undefined;
      const lineHeight = best.lineHeight || (missed[Math.floor(missed.length / 2)] ?? 0);
      for (const target of betterLineHeights(best, !isComplete())) {
        if (!clock.hasTime()) break;
        if (lineHeight < target * 1.2) continue;
        const small = await raceAbort(resize(target / lineHeight), this.#signal);
        compare(await read(needsColumnMode ? 'column' : this.#mode, small.bytes, small));
        if (!isAlwaysShrunk && isComplete() && best.confidence >= CONVINCING) break;
      }
    }
    return mergeLines(
      best,
      readings.filter((reading) => reading !== best),
    );
  }

  /** Returns the image for reading in another direction, if its format allows. */
  #turn(turns: Turns): Uint8Array | undefined {
    const { bytes, orientation } = this.#image;
    const turned = turnOrientation(orientation, turns);
    return turned === 1 ? bytes : withOrientation(bytes, turned);
  }

  async #read(
    { models, profile }: ScriptGroup,
    bytes: Uint8Array,
    size: Size,
    turns: Turns,
    mode: PageMode,
    part?: Box,
  ): Promise<Reading> {
    const turned = turnSize(size, turns);
    const rectangle = part && this.#toRectangle(part, turns, turned);
    const key = `${models.join('+')} ${turns}`;
    const canBeTilted = this.#deskew && !part;
    const tilt = canBeTilted ? (this.#tilts.get(key) ?? 'find') : 0;
    const page = await this.#reader.recognize(bytes, mode, tilt, this.#signal, rectangle);
    if (tilt === 'find') this.#tilts.set(key, page.rotateRadians ?? 0);
    const straighten = createPointMapper(turned, page.rotateRadians ?? 0);
    const scale = this.#image.width / size.width;
    const reading = toReading(page, profile, (x, y) => {
      const point = undoTurns(straighten(x, y), turns, size);
      return { x: point.x * scale, y: point.y * scale };
    });
    return findTable({ ...reading, lineHeight: reading.lineHeight * scale });
  }

  /** Converts a part of the upright image, with some space around it. */
  #toRectangle({ x0, y0, x1, y1 }: Box, turns: Turns, turned: Size): Rectangle {
    const back = ((4 - turns) % 4) as Turns;
    const corners = [
      { x: x0, y: y0 },
      { x: x1, y: y1 },
    ].map((corner) => undoTurns(corner, back, turned));
    const xs = corners.map(({ x }) => x);
    const ys = corners.map(({ y }) => y);
    const space = Math.round(turned.height * 0.005) + 4;
    const left = Math.max(0, Math.floor(Math.min(...xs)) - space);
    const top = Math.max(0, Math.floor(Math.min(...ys)) - space);
    return {
      left,
      top,
      width: Math.min(turned.width, Math.ceil(Math.max(...xs)) + space) - left,
      height: Math.min(turned.height, Math.ceil(Math.max(...ys)) + space) - top,
    };
  }
}
