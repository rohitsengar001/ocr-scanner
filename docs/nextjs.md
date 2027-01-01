# Next.js guide

Works with Next.js 15 and 16, the App Router, and React 18 and 19.

## Install

```bash
npm install @rohitsengar001/ocr-scanner-nextjs sharp @tesseract.js-data/eng
```

## 1. Set up

```ts
// next.config.ts
import { withOcr } from '@rohitsengar001/ocr-scanner-nextjs/config';

export default withOcr({
  // your own settings
});
```

`withOcr` keeps the engine out of the bundle and adds its files to deployments. Recognition fails without it.

```ts
// lib/ocr.ts
import { getOcrClient } from '@rohitsengar001/ocr-scanner-nextjs/server';

export const ocr = getOcrClient({ languages: ['en'] });
```

`getOcrClient` returns one client for the whole process, also after hot reloads. Only the options of the first call count, so call it in this one file. All [client options](core.md#options) are available. [Image clean-up](image-quality.md) turns on by itself when `sharp` is installed.

## 2. Choose a workflow

### Workflow A: a route and a React hook

The route:

```ts
// app/api/ocr/route.ts
import { createOcrHandler } from '@rohitsengar001/ocr-scanner-nextjs/server';
import { auth } from '@/lib/auth'; // your own sign-in code
import { ocr } from '@/lib/ocr';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = createOcrHandler({
  client: ocr,
  authorize: async () => (await auth()) !== null,
});
```

`authorize` is required, because recognition is costly and an open endpoint invites abuse. Use `() => true` if the endpoint should really be public, and add a rate limit.

The component:

```tsx
'use client';

import { useOcr } from '@rohitsengar001/ocr-scanner-nextjs/client';

export function Scanner() {
  const { status, data, error, scan } = useOcr();

  return (
    <>
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void scan(file);
        }}
      />
      {status === 'loading' && <p>Reading…</p>}
      {error && <p role="alert">{error.message}</p>}
      {data && <pre>{data.fullTextAnnotation?.text ?? 'No text found'}</pre>}
    </>
  );
}
```

A new scan cancels the one before it. Leaving the page cancels as well.

### Workflow B: a server action

```ts
// app/actions.ts
'use server';

import { auth } from '@/lib/auth';
import { ocr } from '@/lib/ocr';

export async function readDocument(form: FormData): Promise<string> {
  if ((await auth()) === null) throw new Error('Please sign in.');
  const file = form.get('file');
  if (!(file instanceof File)) return '';
  const { fullTextAnnotation } = await ocr.documentTextDetection(file);
  return fullTextAnnotation?.text ?? '';
}
```

Server actions accept 1 MB by default. Raise the limit for photos:

```ts
export default withOcr({ experimental: { serverActions: { bodySizeLimit: '10mb' } } });
```

### Workflow C: in the browser

Images stay on the device, and you need neither a route nor `withOcr`. Install the core package as well: `npm install @rohitsengar001/ocr-scanner-core`.

```tsx
'use client';

import { createOcrClient } from '@rohitsengar001/ocr-scanner-core';
import { useOcr } from '@rohitsengar001/ocr-scanner-nextjs/client';

const client = createOcrClient({ languages: ['en'] });

export function PrivateScanner() {
  const { data, scan } = useOcr({ client });
  // The rest is the same as in workflow A.
}
```

The browser loads the engine from the jsDelivr CDN unless you [host the files yourself](languages-and-offline.md#browsers).

## Deploy

- **Node.js server or Docker:** works, including `output: 'standalone'`.
- **Vercel and other serverless platforms:** requests are limited to about 4.5 MB on Vercel, which is an image of about 3.3 MB. The first scan after a pause is slower, because the engine has to start.
- **Edge runtime:** not supported, because it has no worker threads. Keep `runtime = 'nodejs'`.
- **pnpm and monorepos:** `withOcr` finds the packages in these folder layouts. Run `next build` in the folder of the app, and set `outputFileTracingRoot` to the root of the monorepo.
- **Next.js 15, pnpm and `output: 'standalone'` on Windows:** Next.js may stop with `EPERM: operation not permitted, symlink`, because Windows restricts links. Add the line `node-linker=hoisted` to `.npmrc` and run `pnpm install` again. Next.js 16 does not have this problem.

## API

### `@rohitsengar001/ocr-scanner-nextjs/server`

`getOcrClient(options)`, and `createOcrHandler(options)` with:

| Option         | Default  | Purpose                                             |
| -------------- | -------- | --------------------------------------------------- |
| `client`       | required | The client that does the work                       |
| `authorize`    | required | Receives the `Request` and returns `true` to accept |
| `maxBodyBytes` | 20 MiB   | Largest request body                                |

Everything from `@rohitsengar001/ocr-scanner-core` and `createSharpPreprocessor` is exported as well.

### `@rohitsengar001/ocr-scanner-nextjs/client`

`useOcr(options)` returns `status` (`idle`, `loading`, `success` or `error`), `data`, `error`, `scan(image)` and `reset()`.

| Option                            | Default                   | Purpose                                             |
| --------------------------------- | ------------------------- | --------------------------------------------------- |
| `endpoint`                        | `/api/ocr`                | URL of the route                                    |
| `headers`, `credentials`, `fetch` | as in `fetch`             | Adjust the request                                  |
| `client`                          | none                      | Use this client instead of an endpoint              |
| `feature`                         | `DOCUMENT_TEXT_DETECTION` | Or `TEXT_DETECTION` for signs and labels            |
| `languageHints`                   | none                      | Languages of the image                              |
| `documents`                       | none                      | [Documents](documents.md) whose fields are returned |

### `@rohitsengar001/ocr-scanner-nextjs/config`

`withOcr(nextConfig)` extends your configuration and keeps your own settings.
