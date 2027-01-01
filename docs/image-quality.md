# Better results

Image quality matters more than any setting. Work through this list from the top.

## 1. Use image clean-up

In Node.js, run `npm install sharp`. Clean-up then turns on by itself. In browsers it is always on.

Clean-up

1. turns the photo upright, using the orientation stored by the camera,
2. places transparent images on a background that makes the letters readable,
3. enlarges small images,
4. cuts out a photographed card or sheet of paper, and shows it as seen from straight above,
5. removes shadows and uneven light,
6. turns light text on a dark page into dark text on a light page, but not photos that are only too dark,
7. straightens text that is tilted by up to 15 degrees,
8. stretches the contrast,
9. removes the lines between the cells of a table,
10. leaves out QR codes, because the engine would read letters into them.

It adds about 0.3 seconds for a small image and up to about a second for a full page. Coordinates in the result still refer to your original image.

To change its options, or to turn it off:

```ts
import { createSharpPreprocessor } from '@rohitsengar001/ocr-scanner-core/preprocess/sharp';

createOcrClient({ preprocessor: createSharpPreprocessor({ targetSize: 3000 }) });
createOcrClient({ preprocessor: false });
```

In browsers, use `createCanvasPreprocessor` from `@rohitsengar001/ocr-scanner-core/preprocess/canvas`.

| Option       | Default | Purpose                                      |
| ------------ | ------- | -------------------------------------------- |
| `targetSize` | 2000    | Images with a shorter long side are enlarged |
| `crop`       | `true`  | Cuts out a card or sheet, and flattens it    |
| `deskew`     | `true`  | Straightens tilted text                      |

### Photos of cards and paper

A card or sheet is found if at least three of its sides are visible and it differs in brightness from the table. It may be turned by up to about 35 degrees and photographed at an angle.

**No text gets lost.** If there is anything like letters around the page, even a page number, the whole photo is read. That can also happen on a busy background, such as a keyboard. Put the card on a plain surface then. Wood, stripes and similar patterns are fine.

To always read the whole photo, use `createSharpPreprocessor({ crop: false })`.

### Tables, bills and forms

Clean-up also shows where rows and columns are. Each row then becomes one line of the text, with or without lines around the cells:

```text
1 Rice 5 250.00
2 Sugar 2 90.00
Total 340.00
```

An empty cell leaves no mark in the text. To find out which column a word belongs to, compare the `boundingPoly` of the words.

Text in columns, as in a newspaper, is still read column by column. If the lines of the columns are very short, as in a poem, they may be taken for a table.

### Sideways and upside-down pages

If a page is hardly readable, the engine also tries the other three directions and keeps the best result. This works with and without clean-up. Such pages, and images without any readable text, take up to four times as long. If all your images are upright, turn it off with `new TesseractEngine({ autoRotate: false })`.

## 2. Take better pictures

- Capital letters should be at least 20 pixels high. For A4 paper, that is a scan at 200 dpi or more.
- Fill most of the frame with the document, leave a small margin around it, and avoid flash reflections.
- Send the original file. Messengers and screenshots reduce the quality.

## 3. Choose the right feature

`documentTextDetection` expects pages with lines and paragraphs. `textDetection` expects scattered text. Both read tables, bills and forms row by row. Try the other one if words are missing.

## 4. Enable few languages

Each additional script makes recognition slower. Enable the [languages](languages-and-offline.md) you need, the most common one first, and pass `languageHints` if you know the language of an image.

## 5. Use the confidence

Ask the user to check uncertain words instead of trusting them:

```ts
const uncertain = result.textAnnotations.slice(1).filter((word) => word.score < 0.7);
```

Lines with a very low confidence are left out if the rest of the page is clear, because they are usually edges, stains or shadows.

## What does not work well

Handwriting, decorative fonts, text on busy backgrounds, curved pages, lines that mix text directions, and transparent images that mix light and dark letters. A [different engine](custom-engine.md) can help.

## Measure changes

`npm run benchmark` in this repository compares the error rate with and without clean-up. For your own images, note the expected text and count the differences before and after a change.
