# @rohitsengar001/ocr-scanner-nextjs

Read text from images in Next.js 15 and 16 with the App Router. The API is modelled on Google Vision, but needs no cloud account and no API key: images stay on your server, or even in the browser.

- A route handler with access control, and a React hook
- Works in server actions, too
- Returns the fields of Aadhaar, PAN and voter ID cards as keys and values
- Size limits, timeouts and a queue are on from the start

## Try it before you install

**[Open the playground](https://rohitsengar001.github.io/ocr-scanner/playground)**, choose a sample or your own image, and see the text, the fields and the JSON that your code would get. The tab _Your code_ shows the matching code for your framework. Everything runs in your browser, so your image stays on your device.

[![The playground with a photographed bill: each line of text is outlined and listed with its confidence](https://rohitsengar001.github.io/ocr-scanner/playground.png)](https://rohitsengar001.github.io/ocr-scanner/playground)

## Install

Needs Node.js 22.12 or newer, and React 18 or 19.

```bash
npm install @rohitsengar001/ocr-scanner-nextjs sharp @tesseract.js-data/eng
```

`sharp` cleans up images. `@tesseract.js-data/eng` is the English model, so that nothing is downloaded at run time.

## Quick start

**1. Extend the configuration.** Recognition fails without this step.

```ts
// next.config.ts
import { withOcr } from '@rohitsengar001/ocr-scanner-nextjs/config';

export default withOcr({
  // your own settings
});
```

**2. Create the client** in one file:

```ts
// lib/ocr.ts
import { getOcrClient } from '@rohitsengar001/ocr-scanner-nextjs/server';

export const ocr = getOcrClient({ languages: ['en'] });
```

**3. Add the route:**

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

`authorize` is required, because an open endpoint invites abuse. To try it out without sign-in, use `() => true`.

**4. Scan from a component:**

```tsx
// app/scanner.tsx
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

To keep images on the device, or to scan in a server action, see the [Next.js guide](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/nextjs.md#2-choose-a-workflow).

## The result

For a photo of a bill, `fullTextAnnotation.text` is the whole text, row by row:

```text
Corner Cafe
14 Station Road, Pune
Bill no. 2094 12/03/2026
Item Qty Amount
Masala tea 4 80.00
Veg sandwich 2 240.00
…
Total 682.50
```

| Field                | Contains                                                                            |
| -------------------- | ----------------------------------------------------------------------------------- |
| `fullTextAnnotation` | `text`, and `pages` with blocks, paragraphs, words and symbols. `null` without text |
| `lineAnnotations`    | Every line with its `text`, `confidence` (0 to 1) and position                      |
| `textAnnotations`    | The whole text first, then every word with its position                             |
| `document`           | The fields of an ID card, if you asked for them                                     |

Apart from `lineAnnotations` and `document`, this is the format of Google Vision.

## Aadhaar, PAN and voter ID as keys and values

Name the cards you expect, and get their fields without searching the text:

```ts
// lib/ocr.ts
export const ocr = getOcrClient({ languages: ['en', 'hi'], documents: ['aadhaar', 'pan'] });
```

The fields are in `data.document` of the hook:

```json
{
  "type": "pan",
  "fields": {
    "number": "ABCPE1234F",
    "name": "RAHUL SHARMA",
    "fatherName": "SURESH KUMAR SHARMA",
    "dateOfBirth": "1990-08-15"
  },
  "confidence": { "number": 0.91, "name": 0.96, "fatherName": 0.96, "dateOfBirth": 0.96 },
  "isNumberValid": true
}
```

`isNumberValid` checks the form of the number. It does not prove that a card is real. See [all fields and the rules for personal data](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/documents.md).

## API

| Import                                      | Contents                                                               |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| `@rohitsengar001/ocr-scanner-nextjs/config` | `withOcr(nextConfig)`                                                  |
| `@rohitsengar001/ocr-scanner-nextjs/server` | `getOcrClient(options)`, `createOcrHandler(options)`                   |
| `@rohitsengar001/ocr-scanner-nextjs/client` | `useOcr(options)`: `status`, `data`, `error`, `scan(image)`, `reset()` |

`getOcrClient` takes all [client options](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/core.md#options).

## Good to know

- **Images:** PNG, JPEG and WebP, up to 10 MiB by default. PDF files are not supported.
- **Languages:** over 100. Name the ones you expect, such as `['en', 'hi']`, for faster and better results. See [languages](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/languages-and-offline.md).
- **Accuracy:** good on printed text, including tilted, shadowed or small text. Handwriting and decorative fonts are not reliable. Try your own images in the [playground](https://rohitsengar001.github.io/ocr-scanner/playground) first.
- **Deployment:** works on Node.js servers, in Docker and on Vercel, where requests are limited to about 4.5 MB. The Edge runtime is not supported.

## Documentation

- [Playground](https://rohitsengar001.github.io/ocr-scanner/playground): test your own images in the browser
- [Next.js guide](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/nextjs.md): server actions, browser and deployment
- [HTTP API](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/http-api.md)
- [Aadhaar, PAN and voter ID](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/documents.md)
- [Languages and offline use](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/languages-and-offline.md)
- [Security guide](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/security-guide.md)
- [Troubleshooting](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/troubleshooting.md)

Found a problem? [Open an issue](https://github.com/rohitsengar001/ocr-scanner/issues). Please do not attach real ID cards.

## License

MIT. Not affiliated with or endorsed by Google.
