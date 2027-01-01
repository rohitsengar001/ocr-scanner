import type { DocumentType, FeatureType } from '@rohitsengar001/ocr-scanner-core';

/** What a visitor can set in the playground. */
export interface ScanSettings {
  /** `auto`, or language codes. */
  languages: 'auto' | readonly string[];
  documents: readonly DocumentType[];
  feature: FeatureType;
}

export interface LanguageChoice {
  label: string;
  languages: ScanSettings['languages'];
  /** Names of the npm packages with the language models, without the scope. */
  models: readonly string[];
}

/** Languages whose models are part of this site. Others come from jsDelivr. */
const HOSTED: readonly string[] = ['en', 'hi', 'ar', 'zh', 'ko', 'th'];

const withEnglish = (label: string, code: string, model: string): LanguageChoice => ({
  label: `${label} and English`,
  languages: ['en', code],
  models: ['eng', model],
});

export const LANGUAGE_CHOICES: readonly LanguageChoice[] = [
  { label: 'English', languages: ['en'], models: ['eng'] },
  withEnglish('Hindi', 'hi', 'hin'),
  withEnglish('Bengali', 'bn', 'ben'),
  withEnglish('Gujarati', 'gu', 'guj'),
  withEnglish('Kannada', 'kn', 'kan'),
  withEnglish('Malayalam', 'ml', 'mal'),
  withEnglish('Marathi', 'mr', 'mar'),
  withEnglish('Odia', 'or', 'ori'),
  withEnglish('Punjabi', 'pa', 'pan'),
  withEnglish('Tamil', 'ta', 'tam'),
  withEnglish('Telugu', 'te', 'tel'),
  withEnglish('Urdu', 'ur', 'urd'),
  withEnglish('Arabic', 'ar', 'ara'),
  withEnglish('Chinese', 'zh', 'chi_sim'),
  withEnglish('French', 'fr', 'fra'),
  withEnglish('German', 'de', 'deu'),
  withEnglish('Japanese', 'ja', 'jpn'),
  withEnglish('Korean', 'ko', 'kor'),
  withEnglish('Portuguese', 'pt', 'por'),
  withEnglish('Russian', 'ru', 'rus'),
  withEnglish('Spanish', 'es', 'spa'),
  withEnglish('Thai', 'th', 'tha'),
  { label: 'Find out by itself (slower)', languages: 'auto', models: ['eng'] },
];

export const DOCUMENT_CHOICES: readonly { type: DocumentType; label: string }[] = [
  { type: 'aadhaar', label: 'Aadhaar' },
  { type: 'pan', label: 'PAN' },
  { type: 'voterId', label: 'Voter ID' },
];

export interface Sample {
  label: string;
  file: string;
  settings: ScanSettings;
}

const FEATURE = 'DOCUMENT_TEXT_DETECTION';

export const SAMPLES: readonly Sample[] = [
  {
    label: 'Receipt',
    file: 'receipt.jpg',
    settings: { languages: ['en'], documents: [], feature: FEATURE },
  },
  {
    label: 'Hindi bill',
    file: 'hindi-bill.png',
    settings: { languages: ['en', 'hi'], documents: [], feature: FEATURE },
  },
  {
    label: 'Aadhaar',
    file: 'aadhaar.jpg',
    settings: { languages: ['en', 'hi'], documents: ['aadhaar'], feature: FEATURE },
  },
  {
    label: 'PAN card',
    file: 'pan.jpg',
    settings: { languages: ['en', 'hi'], documents: ['pan'], feature: FEATURE },
  },
];

/** Whether this site has all models, so that nothing else is contacted. */
export function isHosted(languages: ScanSettings['languages']): boolean {
  return languages !== 'auto' && languages.every((code) => HOSTED.includes(code));
}

/** Finds the entry of the language list for some settings. */
export function findLanguageChoice(languages: ScanSettings['languages']): number {
  return LANGUAGE_CHOICES.findIndex((choice) => String(choice.languages) === String(languages));
}
