/** How the engine has to treat a writing system. */
export interface ScriptProfile {
  /** Matches the letters of the script. */
  letters: RegExp;
  /**
   * The default layout analysis often takes these scripts for vertical text or
   * for noise, so they are also read as a single column.
   */
  needsColumnMode?: boolean;
  /**
   * Height in pixels at which the model reads lines best. Set for models that
   * get much worse with larger letters.
   */
  lineHeight?: number;
  /** Letters have detached marks, which may be taken for a line of their own. */
  hasMarks?: boolean;
  /** Average confidence from which a page counts as readable. Default: 0.7. */
  readable?: number;
  /** The model reads any script as its own with a confidence below this one. */
  believable?: number;
  /** Subtracted from the confidence of models that overrate themselves. */
  overrated?: number;
}

const LATIN: ScriptProfile = { letters: /\p{Script=Latin}/u };
const CYRILLIC: ScriptProfile = { letters: /\p{Script=Cyrillic}/u };
const ARABIC: ScriptProfile = { letters: /\p{Script=Arabic}/u, hasMarks: true };
const DEVANAGARI: ScriptProfile = { letters: /\p{Script=Devanagari}/u };
const BENGALI: ScriptProfile = { letters: /\p{Script=Bengali}/u };
const ETHIOPIC: ScriptProfile = { letters: /\p{Script=Ethiopic}/u };
const GREEK: ScriptProfile = { letters: /\p{Script=Greek}/u };
const GEORGIAN: ScriptProfile = { letters: /\p{Script=Georgian}/u };
const CANADIAN: ScriptProfile = { letters: /\p{Script=Canadian_Aboriginal}/u };
const HEBREW: ScriptProfile = { letters: /\p{Script=Hebrew}/u, hasMarks: true, lineHeight: 16 };
const TIBETAN: ScriptProfile = {
  letters: /\p{Script=Tibetan}/u,
  hasMarks: true,
  needsColumnMode: true,
  readable: 0.4,
};
const CHINESE: ScriptProfile = { letters: /\p{Script=Han}/u, needsColumnMode: true };

/** Profiles by model name. Everything else is treated as Latin. */
const PROFILES: Readonly<Record<string, ScriptProfile>> = {
  amh: ETHIOPIC,
  ara: ARABIC,
  asm: BENGALI,
  aze_cyrl: CYRILLIC,
  bel: CYRILLIC,
  ben: BENGALI,
  bod: TIBETAN,
  bul: CYRILLIC,
  chi_sim: CHINESE,
  chi_tra: CHINESE,
  chr: { letters: /\p{Script=Cherokee}/u },
  div: { letters: /\p{Script=Thaana}/u },
  dzo: TIBETAN,
  ell: GREEK,
  fas: ARABIC,
  grc: GREEK,
  guj: { letters: /\p{Script=Gujarati}/u },
  heb: HEBREW,
  hin: DEVANAGARI,
  hye: { letters: /\p{Script=Armenian}/u },
  iku: CANADIAN,
  jpn: {
    letters: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
    needsColumnMode: true,
  },
  kan: { letters: /\p{Script=Kannada}/u },
  kat: GEORGIAN,
  kat_old: GEORGIAN,
  kaz: CYRILLIC,
  khm: {
    letters: /\p{Script=Khmer}/u,
    hasMarks: true,
    needsColumnMode: true,
    lineHeight: 24,
    readable: 0.4,
  },
  kir: CYRILLIC,
  kor: { letters: /\p{Script=Hangul}/u, needsColumnMode: true },
  lao: {
    letters: /\p{Script=Lao}/u,
    hasMarks: true,
    needsColumnMode: true,
    lineHeight: 22,
    readable: 0.4,
  },
  mal: { letters: /\p{Script=Malayalam}/u },
  mar: DEVANAGARI,
  mkd: CYRILLIC,
  mon: CYRILLIC,
  mya: {
    letters: /\p{Script=Myanmar}/u,
    hasMarks: true,
    needsColumnMode: true,
    lineHeight: 26,
    readable: 0.4,
  },
  nep: DEVANAGARI,
  ori: { letters: /\p{Script=Oriya}/u },
  pan: { letters: /\p{Script=Gurmukhi}/u },
  pus: ARABIC,
  rus: CYRILLIC,
  san: DEVANAGARI,
  sin: { letters: /\p{Script=Sinhala}/u },
  snd: ARABIC,
  srp: CYRILLIC,
  syr: { letters: /\p{Script=Syriac}/u },
  tam: { letters: /\p{Script=Tamil}/u },
  tat: CYRILLIC,
  tel: { letters: /\p{Script=Telugu}/u },
  tgk: CYRILLIC,
  tha: {
    letters: /\p{Script=Thai}/u,
    hasMarks: true,
    needsColumnMode: true,
    readable: 0.85,
    believable: 0.85,
    overrated: 0.25,
  },
  tir: ETHIOPIC,
  uig: ARABIC,
  ukr: CYRILLIC,
  urd: ARABIC,
  uzb_cyrl: CYRILLIC,
  yid: HEBREW,
};

/** Languages that are read together, because they share a script. */
export interface ScriptGroup {
  profile: ScriptProfile;
  models: string[];
  /** Positions of the languages in the list of enabled languages. */
  members: number[];
}

/**
 * Splits the enabled languages by script. One recognition with many scripts at
 * once is slow and confuses them, while the confidence of separate ones shows
 * reliably which script is on the page.
 */
export function groupByScript(models: readonly string[]): ScriptGroup[] {
  const groups: ScriptGroup[] = [];
  models.forEach((model, index) => {
    const profile = PROFILES[model] ?? LATIN;
    // Simplified and traditional characters are different models of one script.
    const group = profile === CHINESE ? undefined : groups.find((item) => item.profile === profile);
    if (group) {
      group.models.push(model);
      group.members.push(index);
    } else {
      groups.push({ profile, models: [model], members: [index] });
    }
  });
  return groups;
}

export function isLatin({ profile }: ScriptGroup): boolean {
  return profile === LATIN;
}

/**
 * Documents in any language contain names and numbers in Latin letters. They
 * are read separately, because models that work together disturb each other.
 */
export const ENGLISH: ScriptGroup = { profile: LATIN, models: ['eng'], members: [] };
