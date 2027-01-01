# Move from Google Vision

## In Node.js

```diff
-import vision from '@google-cloud/vision';
+import { createOcrClient } from '@rohitsengar001/ocr-scanner-core';

-const client = new vision.ImageAnnotatorClient();
-const [result] = await client.documentTextDetection('invoice.png');
+const client = createOcrClient({ languages: ['en'] });
+const result = await client.documentTextDetection(await readFile('invoice.png'));

 console.log(result.fullTextAnnotation?.text);
```

## Over HTTP

Point your code at your own [endpoint](http-api.md). The JSON is the same. Replace the Google key with your own access check.

## What is the same

- `TEXT_DETECTION` and `DOCUMENT_TEXT_DETECTION`
- `requests`, `image.content`, `features` and `imageContext.languageHints`
- `textAnnotations`, and `fullTextAnnotation` with pages, blocks, paragraphs, words, symbols and `detectedBreak`
- Batches of up to 16 images, with errors per image

## What is different

| Topic                                   | Google Vision            | ocr-scanner                                                |
| --------------------------------------- | ------------------------ | ---------------------------------------------------------- |
| Return value in Node.js                 | An array: `[result]`     | The result itself                                          |
| Image as a path or web address          | Yes                      | No, read the file yourself                                 |
| Formats                                 | Also GIF, BMP, TIFF, PDF | PNG, JPEG, WebP                                            |
| Language                                | Detected                 | Script detected, or [configured](languages-and-offline.md) |
| `detectedLanguages`                     | Yes                      | Not included                                               |
| `score` of words                        | Usually missing          | Always included                                            |
| `lineAnnotations`                       | No                       | Yes                                                        |
| Handwriting                             | Good                     | Poor                                                       |
| Labels, faces, logos and other features | Yes                      | No, answers `UNIMPLEMENTED`                                |

Compare both on a sample of your own images before you switch.
