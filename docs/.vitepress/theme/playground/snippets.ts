import type { ScanSettings } from './options';

export interface Snippet {
  name: string;
  install: string;
  code: string;
}

/** Writes a list the way Prettier does. */
const list = (values: readonly string[]): string =>
  `[${values.map((value) => `'${value}'`).join(', ')}]`;

function clientOptions({ languages, documents }: ScanSettings): string {
  const options = [
    ...(languages === 'auto' ? [] : [`languages: ${list(languages)}`]),
    ...(documents.length > 0 ? [`documents: ${list(documents)}`] : []),
  ];
  return options.length > 0 ? `{ ${options.join(', ')} }` : '{}';
}

/** Code for an app that reads images with the same settings. */
export function createSnippets(settings: ScanSettings, models: readonly string[]): Snippet[] {
  const options = clientOptions(settings);
  const isSparse = settings.feature === 'TEXT_DETECTION';
  const method = isSparse ? 'textDetection' : 'documentTextDetection';
  const hasDocuments = settings.documents.length > 0;
  const result = hasDocuments ? '{ document, fullTextAnnotation }' : '{ fullTextAnnotation }';
  const log = [
    ...(hasDocuments ? ['console.log(document?.fields);'] : []),
    'console.log(fullTextAnnotation?.text);',
  ];
  const packages = ['sharp', ...models.map((model) => `@tesseract.js-data/${model}`)].join(' ');

  return [
    {
      name: 'Node.js',
      install: `npm install @rohitsengar001/ocr-scanner-core ${packages}`,
      code: [
        `import { readFile } from 'node:fs/promises';`,
        `import { createOcrClient } from '@rohitsengar001/ocr-scanner-core';`,
        '',
        `const client = createOcrClient(${options});`,
        '',
        `const ${result} = await client.${method}(`,
        `  await readFile('image.jpg'),`,
        ');',
        ...log,
        '',
        'await client.close();',
      ].join('\n'),
    },
    {
      name: 'NestJS',
      install: `npm install @rohitsengar001/ocr-scanner-nestjs ${packages}`,
      code: [
        '// app.module.ts',
        `import { OcrModule } from '@rohitsengar001/ocr-scanner-nestjs';`,
        '',
        '@Module({',
        `  imports: [OcrModule.forRoot(${options})],`,
        '})',
        'export class AppModule {}',
        '',
        '// in a controller, with `private readonly ocr: OcrService`',
        `const ${result} = await this.ocr.${method}(file.buffer);`,
      ].join('\n'),
    },
    {
      name: 'Next.js',
      install: `npm install @rohitsengar001/ocr-scanner-nextjs ${packages}`,
      code: [
        '// lib/ocr.ts',
        `import { getOcrClient } from '@rohitsengar001/ocr-scanner-nextjs/server';`,
        '',
        `export const ocr = getOcrClient(${options});`,
        '',
        '// in a client component',
        `import { useOcr } from '@rohitsengar001/ocr-scanner-nextjs/client';`,
        '',
        `const { status, data, error, scan } = useOcr(${isSparse ? `{ feature: 'TEXT_DETECTION' }` : ''});`,
      ].join('\n'),
    },
    {
      name: 'Angular',
      install: 'npm install @rohitsengar001/ocr-scanner-angular',
      code: [
        '// app.config.ts',
        `import { provideOcr } from '@rohitsengar001/ocr-scanner-angular';`,
        '',
        'export const appConfig: ApplicationConfig = {',
        `  providers: [provideOcr({ local: ${options} })],`,
        '};',
        '',
        '<!-- in a template, with OcrFileInputDirective -->',
        `<input type="file" ocrFileInput ${isSparse ? 'feature="TEXT_DETECTION" ' : ''}(scanned)="show($event)" />`,
      ].join('\n'),
    },
  ];
}
