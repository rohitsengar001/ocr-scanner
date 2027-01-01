import { defineConfig } from 'vitepress';

import { GITHUB_ONLY, linkToGitHub } from './links';

const REPOSITORY = 'https://github.com/rohitsengar001/ocr-scanner';

// The browser itself makes sure that the playground cannot send images away:
// it may only fetch from this site, and language models from jsDelivr.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "connect-src 'self' https://cdn.jsdelivr.net/npm/@tesseract.js-data/ blob: data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// A project site on GitHub Pages lives in a folder, such as `/ocr-scanner/`.
const base = `${(process.env['DOCS_BASE'] ?? '').replace(/\/$/, '')}/`;

export default defineConfig({
  title: 'ocr-scanner',
  description: 'Read text from images on your own servers or in the browser.',
  lang: 'en',
  base,
  cleanUrls: true,
  srcExclude: GITHUB_ONLY,
  head: [
    ['link', { rel: 'icon', href: `${base}logo.svg`, type: 'image/svg+xml' }],
    ['meta', { name: 'theme-color', content: '#a3182d' }],
  ],
  transformHead: () => [
    ['meta', { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY }],
    ['meta', { name: 'referrer', content: 'strict-origin-when-cross-origin' }],
  ],
  markdown: {
    config: (markdown) => {
      linkToGitHub(markdown, REPOSITORY);
    },
  },
  themeConfig: {
    logo: '/logo.svg',
    search: { provider: 'local' },
    outline: [2, 3],
    nav: [
      { text: 'Playground', link: '/playground' },
      { text: 'Guides', link: '/getting-started' },
      { text: 'HTTP API', link: '/http-api' },
    ],
    sidebar: [
      {
        text: 'Start here',
        items: [
          { text: 'Getting started', link: '/getting-started' },
          { text: 'Playground', link: '/playground' },
        ],
      },
      {
        text: 'Your framework',
        items: [
          { text: 'Angular', link: '/angular' },
          { text: 'NestJS', link: '/nestjs' },
          { text: 'Next.js', link: '/nextjs' },
          { text: 'Node.js and browsers', link: '/core' },
        ],
      },
      {
        text: 'Tasks',
        items: [
          { text: 'Read Aadhaar, PAN and voter ID', link: '/documents' },
          { text: 'Get better results', link: '/image-quality' },
          { text: 'Languages and offline use', link: '/languages-and-offline' },
          { text: 'Use another OCR engine', link: '/custom-engine' },
          { text: 'Move from Google Vision', link: '/migrating-from-google-vision' },
        ],
      },
      {
        text: 'Look up',
        items: [
          { text: 'HTTP API', link: '/http-api' },
          { text: 'Security', link: '/security-guide' },
          { text: 'Troubleshooting', link: '/troubleshooting' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: REPOSITORY }],
    editLink: { pattern: `${REPOSITORY}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    footer: {
      message: 'MIT licence. Not affiliated with or endorsed by Google.',
    },
  },
});
