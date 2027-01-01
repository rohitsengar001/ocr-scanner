import { OcrError } from './errors';

/**
 * BCP-47 codes, and other common three-letter codes, mapped to the names of the
 * Tesseract language models.
 */
const TESSERACT_CODES: Readonly<Record<string, string>> = {
  af: 'afr',
  alb: 'sqi',
  am: 'amh',
  ar: 'ara',
  arm: 'hye',
  as: 'asm',
  az: 'aze',
  'az-cyrl': 'aze_cyrl',
  baq: 'eus',
  be: 'bel',
  bg: 'bul',
  bn: 'ben',
  bo: 'bod',
  br: 'bre',
  bs: 'bos',
  bur: 'mya',
  ca: 'cat',
  ceb: 'ceb',
  chi: 'chi_sim',
  cmn: 'chi_sim',
  co: 'cos',
  cs: 'ces',
  cy: 'cym',
  cze: 'ces',
  da: 'dan',
  de: 'deu',
  dut: 'nld',
  dv: 'div',
  dz: 'dzo',
  el: 'ell',
  en: 'eng',
  eo: 'epo',
  es: 'spa',
  et: 'est',
  eu: 'eus',
  fa: 'fas',
  fi: 'fin',
  fil: 'fil',
  fo: 'fao',
  fr: 'fra',
  fre: 'fra',
  fy: 'fry',
  ga: 'gle',
  gd: 'gla',
  geo: 'kat',
  ger: 'deu',
  gl: 'glg',
  gre: 'ell',
  gu: 'guj',
  he: 'heb',
  hi: 'hin',
  hr: 'hrv',
  ht: 'hat',
  hu: 'hun',
  hy: 'hye',
  ice: 'isl',
  id: 'ind',
  in: 'ind',
  is: 'isl',
  it: 'ita',
  iu: 'iku',
  iw: 'heb',
  ja: 'jpn',
  ji: 'yid',
  jv: 'jav',
  jw: 'jav',
  ka: 'kat',
  kk: 'kaz',
  km: 'khm',
  kn: 'kan',
  ko: 'kor',
  ku: 'kmr',
  ky: 'kir',
  la: 'lat',
  lb: 'ltz',
  lo: 'lao',
  lt: 'lit',
  lv: 'lav',
  mac: 'mkd',
  mao: 'mri',
  may: 'msa',
  mi: 'mri',
  mk: 'mkd',
  ml: 'mal',
  mn: 'mon',
  mo: 'ron',
  mr: 'mar',
  ms: 'msa',
  mt: 'mlt',
  my: 'mya',
  nb: 'nor',
  ne: 'nep',
  nl: 'nld',
  nn: 'nor',
  nno: 'nor',
  no: 'nor',
  nob: 'nor',
  oc: 'oci',
  or: 'ori',
  pa: 'pan',
  per: 'fas',
  pl: 'pol',
  ps: 'pus',
  pt: 'por',
  qu: 'que',
  ro: 'ron',
  ru: 'rus',
  rum: 'ron',
  sa: 'san',
  sd: 'snd',
  si: 'sin',
  sk: 'slk',
  sl: 'slv',
  slo: 'slk',
  sq: 'sqi',
  sr: 'srp',
  'sr-latn': 'srp_latn',
  su: 'sun',
  sv: 'swe',
  sw: 'swa',
  ta: 'tam',
  te: 'tel',
  tg: 'tgk',
  th: 'tha',
  ti: 'tir',
  tib: 'bod',
  tl: 'fil',
  to: 'ton',
  tr: 'tur',
  tt: 'tat',
  ug: 'uig',
  uk: 'ukr',
  ur: 'urd',
  uz: 'uzb',
  'uz-cyrl': 'uzb_cyrl',
  vi: 'vie',
  wel: 'cym',
  yi: 'yid',
  yo: 'yor',
  yue: 'chi_tra',
  zh: 'chi_sim',
  'zh-hant': 'chi_tra',
  'zh-hk': 'chi_tra',
  'zh-mo': 'chi_tra',
  'zh-tw': 'chi_tra',
  zho: 'chi_sim',
};

// Codes end up in file names and URLs, so the character set is strict.
const MODEL_NAME = /^[a-z0-9]+(?:_[a-z0-9]+)*$/i;

/** Looks up `zh-Hant-TW`, then `zh-Hant`, then `zh`. */
function findModel(code: string): string | undefined {
  const parts = code.split('-');
  for (let length = parts.length; length > 0; length -= 1) {
    const model = TESSERACT_CODES[parts.slice(0, length).join('-')];
    if (model !== undefined) return model;
  }
  return undefined;
}

/** Converts a BCP-47 code (`en-US`) or a Tesseract name (`eng`) to a model name. */
export function toModelName(language: string): string {
  // Names such as `chi_tra` belong to Tesseract, but `zh_TW` is a language code.
  const isModelName = /^[a-z]{3}_/.test(language);
  const code = language.toLowerCase().replaceAll('_', '-');
  const model = (isModelName ? undefined : findModel(code)) ?? language;
  if (model.length < 3 || model.length > 40 || !MODEL_NAME.test(model)) {
    throw new OcrError('INVALID_ARGUMENT', 'Unsupported language code.');
  }
  return model;
}

/** The scripts of Indian documents, for finding out which one an image uses. */
export const INDIAN_LANGUAGES: readonly string[] = [
  ...['en', 'hi', 'bn', 'ta', 'te', 'gu', 'kn', 'ml', 'pa', 'or'],
];

/**
 * One language per script, for finding out which script an image uses. Common
 * ones come first, because the search ends at the first good match.
 */
export const DETECTABLE_LANGUAGES: readonly string[] = [
  ...['en', 'hi', 'ar', 'zh-Hans', 'ru', 'bn', 'ja', 'ko', 'ta', 'te', 'gu', 'kn', 'ml', 'pa'],
  ...['or', 'el', 'he', 'ka', 'am', 'hy', 'si', 'my', 'km', 'lo', 'th'],
];
