# Languages and offline use

## Choose languages

Without any setting, the engine finds out the script by itself:

```ts
createOcrClient(); // the same as { languages: 'auto' }
```

That is good for trying it out. **Name the languages if you know them.** It is faster, more accurate, and loads fewer files:

```ts
createOcrClient({ languages: ['hi', 'en'] });
```

- Use standard codes such as `en`, `de`, `hi` or `zh-Hant`, or the [Tesseract names](https://tesseract-ocr.github.io/tessdoc/Data-Files-in-different-versions.html) such as `eng`. Over 100 languages are available.
- This list is also a permission: callers cannot use any other language. With `'auto'`, they can use the 25 languages below.
- All enabled languages are considered unless a request names some of them:

```ts
await client.documentTextDetection(image, { languageHints: ['hi'] });
```

### What automatic detection can do

It tells 25 scripts apart and reads each with one common language: English, Hindi, Arabic, Chinese (simplified), Russian, Bengali, Japanese, Korean, Tamil, Telugu, Gujarati, Kannada, Malayalam, Punjabi, Odia, Greek, Hebrew, Georgian, Amharic, Armenian, Sinhala, Burmese, Khmer, Lao and Thai.

- **Other languages lose their special letters.** Vietnamese and Czech accents, Ukrainian, Urdu and traditional Chinese need their own language in the list.
- **It takes longer.** English and Hindi pages usually take one or two seconds, cards that mix scripts 4 to 10, rare scripts 5 to 15, and images without readable text up to 30.
- **Models are loaded when needed**, about 1 to 4 MB per script and 44 MB for all. With `allowDownload: false`, scripts without an installed model are skipped.
- `locale` in the response names the script's common language, so Marathi text is reported as `hi`.

### Several languages

- **Put the most common language first.** It is tried first.
- Pages may mix scripts. Lines that make no sense in one script are read in the others.
- **English words and numbers are read in every language**, if the English model is available. It does not have to be enabled.
- Languages that share a script, such as English and German, are read together, and the engine does not tell them apart. `locale` is empty then.

### How well does it work?

Average share of wrong characters with the language named, measured on generated images of one printed text per language, in six letter sizes from 14 to 40 pixels:

- **Below 3%:** Amharic, Arabic, Armenian, Assamese, Bengali, Bulgarian, Burmese, Chinese (simplified), Czech, French, Georgian, German, Greek, Gujarati, Hebrew, Hindi, Hungarian, Indonesian, Japanese, Kannada, Kazakh, Korean, Marathi, Mongolian, Nepali, Pashto, Persian, Polish, Portuguese, Punjabi, Russian, Sanskrit, Serbian, Spanish, Swahili, Tamil, Telugu, Thai, Turkish, Ukrainian, Urdu and Vietnamese. Single sizes were worse, up to 9% for Hebrew and Thai.
- **4 to 9%:** Chinese (traditional), Khmer, Lao, Malayalam, Odia and Sinhala. Single sizes reached 13%.

Photos are harder than generated images, and results depend on the font. Test with your own images. Handwriting and decorative fonts, such as Nastaliq for Urdu, are not covered by these numbers.

Languages with difficult letters need [image clean-up](image-quality.md), because the engine reads them again in other sizes. Install `sharp` on servers.

## Node.js

The engine looks for each language model in this order:

1. `languageDataPath`, if you set it. Nothing else is tried then.
2. The cache in `~/.cache/ocr-scanner`, or in `cachePath`.
3. An installed package such as `@tesseract.js-data/hin`.
4. A download from the jsDelivr CDN.

**Install the packages for production.** Your lockfile then guarantees the content, and nothing is downloaded while the app runs:

```bash
npm install @tesseract.js-data/eng @tesseract.js-data/hin
```

Install `eng` as well if you only use other languages, because it reads the numbers.

```ts
new TesseractEngine({ allowDownload: false });
```

If a model is missing, the error names the package to install. If the home directory is read-only, as on many serverless platforms, a private temporary directory is used.

### Your own models

Put `<name>.traineddata.gz` files into a directory:

```ts
createOcrClient({
  languages: ['myfont'],
  engine: new TesseractEngine({
    languageDataPath: '/srv/ocr-models',
    languageDataSha256: { myfont: '<checksum of the file>' },
  }),
});
```

## Browsers

By default, the browser loads the engine and the models from the jsDelivr CDN and stores the models in IndexedDB. Host the files yourself if your app must work offline, or if you do not want to depend on a CDN. **We recommend this for production.**

Name the `languages` as well. Otherwise the browser asks your server for all 25 models. You need three things on your web server:

| Files                                                                 | Option             |
| --------------------------------------------------------------------- | ------------------ |
| `node_modules/tesseract.js/dist/worker.min.js`                        | `workerPath`       |
| `node_modules/tesseract.js-core/tesseract-core*lstm*`                 | `corePath`         |
| `node_modules/@tesseract.js-data/eng/4.0.0_best_int/*.traineddata.gz` | `languageDataPath` |

```ts
new TesseractEngine({
  workerPath: '/ocr/worker.min.js',
  corePath: '/ocr/core',
  languageDataPath: '/ocr/models',
});
```

Copy the files again whenever you update `tesseract.js`, because the versions must match.

### Angular

Let the build copy them, in `angular.json`:

```json
"assets": [
  { "glob": "worker.min.js", "input": "node_modules/tesseract.js/dist", "output": "ocr" },
  { "glob": "tesseract-core*lstm*", "input": "node_modules/tesseract.js-core", "output": "ocr/core" },
  { "glob": "*.gz", "input": "node_modules/@tesseract.js-data/eng/4.0.0_best_int", "output": "ocr/models" }
]
```

```ts
provideOcr({ local: { languages: ['en'], engine: new TesseractEngine({/* as above */}) } });
```

### Next.js

Copy the files to `public/ocr`, for example in a `prebuild` script.

### Servers that decompress `.gz` files

Some servers send `.gz` files with `content-encoding: gzip`. That is fine: the engine accepts both forms.
