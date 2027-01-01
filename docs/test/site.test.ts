import { toModelName } from '../../packages/core/src/languages';
import { describe, expect, it } from 'vitest';

import { toSiteLink } from '../.vitepress/links';
import {
  findLanguageChoice,
  isHosted,
  LANGUAGE_CHOICES,
  SAMPLES,
} from '../.vitepress/theme/playground/options';
import { createSnippets } from '../.vitepress/theme/playground/snippets';

const repository = 'https://github.com/owner/project';

describe('links', () => {
  it('sends readers to GitHub for files outside the site', () => {
    expect(toSiteLink('../SECURITY.md', repository)).toBe(`${repository}/blob/main/SECURITY.md`);
    expect(toSiteLink('publishing.md#first-release', repository)).toBe(
      `${repository}/blob/main/docs/publishing.md#first-release`,
    );
  });

  it('leaves other links alone', () => {
    expect(toSiteLink('core.md#options', repository)).toBe('core.md#options');
    expect(toSiteLink('https://example.com', repository)).toBe('https://example.com');
  });
});

describe('playground options', () => {
  it('names the model package of every language', () => {
    for (const { languages, models } of LANGUAGE_CHOICES) {
      if (languages !== 'auto') expect(languages.map(toModelName)).toEqual(models);
    }
  });

  it('has a language entry and its own models for every sample', () => {
    for (const { settings } of SAMPLES) {
      expect(findLanguageChoice(settings.languages)).toBeGreaterThanOrEqual(0);
      expect(isHosted(settings.languages)).toBe(true);
    }
  });

  it('knows which languages need a download from elsewhere', () => {
    expect(isHosted(['en', 'ta'])).toBe(false);
    expect(isHosted('auto')).toBe(false);
  });
});

describe('snippets', () => {
  it('contains the chosen settings for every framework', () => {
    const snippets = createSnippets(
      { languages: ['en', 'hi'], documents: ['pan'], feature: 'DOCUMENT_TEXT_DETECTION' },
      ['eng', 'hin'],
    );
    expect(snippets.map(({ name }) => name)).toEqual(['Node.js', 'NestJS', 'Next.js', 'Angular']);
    for (const { code } of snippets) {
      expect(code).toContain(`{ languages: ['en', 'hi'], documents: ['pan'] }`);
    }
    expect(snippets[0]?.install).toBe(
      'npm install @rohitsengar001/ocr-scanner-core sharp @tesseract.js-data/eng @tesseract.js-data/hin',
    );
    expect(snippets[0]?.code).toContain('document?.fields');
  });

  it('uses the method for scattered text', () => {
    const snippets = createSnippets(
      { languages: 'auto', documents: [], feature: 'TEXT_DETECTION' },
      ['eng'],
    );
    expect(snippets[0]?.code).toContain('createOcrClient({})');
    expect(snippets[0]?.code).toContain('client.textDetection(');
    expect(snippets[3]?.code).toContain('feature="TEXT_DETECTION"');
  });
});
