# Getting started

## 1. Decide where recognition runs

|                   | On your server                                 | In the browser                                |
| ----------------- | ---------------------------------------------- | --------------------------------------------- |
| Images            | Are sent to your server                        | Never leave the device                        |
| First scan        | Fast                                           | Downloads about 7 MB for English, then cached |
| Speed             | Depends on your server                         | Depends on the device of the user             |
| Your running cost | Processor time on your server                  | None                                          |
| Choose it for     | Most apps, slow phones, results you must trust | Private documents, offline apps, no backend   |

A browser result can be manipulated by the user. Recognise text on the server when the result matters, for example for payments.

## 2. Pick your packages

| Your app                         | Install                                                                      | Guide                 |
| -------------------------------- | ---------------------------------------------------------------------------- | --------------------- |
| Next.js                          | `@rohitsengar001/ocr-scanner-nextjs`                                         | [Next.js](nextjs.md)  |
| NestJS API                       | `@rohitsengar001/ocr-scanner-nestjs`                                         | [NestJS](nestjs.md)   |
| Angular with a NestJS API        | `@rohitsengar001/ocr-scanner-angular` + `@rohitsengar001/ocr-scanner-nestjs` | [Angular](angular.md) |
| Angular without a backend        | `@rohitsengar001/ocr-scanner-angular`                                        | [Angular](angular.md) |
| Express, Fastify, scripts, other | `@rohitsengar001/ocr-scanner-core`                                           | [Core](core.md)       |

On servers, also install:

- `sharp`, for [image clean-up](image-quality.md),
- `@tesseract.js-data/eng`, so that the English model is not downloaded at run time. [Other languages](languages-and-offline.md) work the same way.

## 3. Understand the result

Every package returns the same object:

```jsonc
{
  // The whole text first, then every word.
  "textAnnotations": [
    {
      "description": "Total 42",
      "score": 0.95,
      "locale": "en",
      "boundingPoly": { "vertices": [/* 4 corners */] },
    },
    { "description": "Total", "score": 0.96, "boundingPoly": { "vertices": [/* 4 corners */] } },
    { "description": "42", "score": 0.94, "boundingPoly": { "vertices": [/* 4 corners */] } },
  ],
  // Page > block > paragraph > word > symbol. null if there is no text.
  "fullTextAnnotation": { "text": "Total 42", "pages": [/* … */] },
  // Line by line. An addition to Google's format.
  "lineAnnotations": [
    { "text": "Total 42", "confidence": 0.95, "boundingPoly": { "vertices": [/* … */] } },
  ],
}
```

- Most apps need only `fullTextAnnotation?.text`.
- Confidence and scores go from 0 to 1.
- To get the fields of an ID card as keys and values, see [documents](documents.md).
- Coordinates are pixels of the upright image, as an image viewer shows it. The corners run clockwise from the top left of the text, and follow the text if it is tilted. Only the box of the whole text, the first of the `textAnnotations`, is always upright.

## 4. Choose the feature

- `documentTextDetection` is for pages, receipts and screenshots. Start with this one.
- `textDetection` is for scattered text, such as signs and labels in photos.
