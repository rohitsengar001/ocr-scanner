# Architecture

## Packages

```mermaid
flowchart LR
  angular["@rohitsengar001/ocr-scanner-angular"] --> core["@rohitsengar001/ocr-scanner-core"]
  nestjs["@rohitsengar001/ocr-scanner-nestjs"] --> core
  nextjs["@rohitsengar001/ocr-scanner-nextjs"] --> core
  core --> tesseract["tesseract.js"]
  core -. optional .-> sharp
```

All logic is in `core`. The other packages only translate it into the concepts of a framework.

## The way of an image

```mermaid
flowchart LR
  read["Read bytes<br/>check size"] --> inspect["Inspect header<br/>check type and pixels"]
  inspect --> queue["Wait for<br/>a worker"]
  queue --> clean["Clean up<br/>(optional)"]
  clean --> engine["Recognise"]
  engine --> map["Map boxes back<br/>build response"]
```

| Step             | File in `packages/core/src`       |
| ---------------- | --------------------------------- |
| Read             | `image/source.ts`                 |
| Inspect          | `image/inspect.ts`                |
| Queue and limits | `client.ts`, `semaphore.ts`       |
| Clean up         | `preprocess/`                     |
| Recognise        | `engine/tesseract.ts`             |
| Build response   | `annotate.ts`                     |
| Read documents   | `documents/`                      |
| HTTP format      | `wire.ts`, `http.ts`, `remote.ts` |

## Decisions

**One interface for local and remote.** `OcrClient` is implemented by the local client and by the client that calls an endpoint. Apps can switch without changing their code.

**Google Vision's format.** It is documented, widely known and covers words, positions and structure. We implement the public schema only and use no Google code.

**The engine is replaceable.** `OcrEngine` asks for words and boxes only, so that other engines are easy to connect.

**Node.js and browser builds.** `#platform` stands for `platform.node.ts` or `platform.browser.ts`. The build creates both variants, and the `browser` condition in `package.json` selects one. This keeps Node.js imports out of browser bundles.

**Fast clean-up with the same result.** `preprocess/pixels.ts` contains two steps of `sharp`, the blend mode "colour-dodge" and `normalise`, as plain loops over grey pixels. They are several times faster, and a test makes sure that they round in exactly the same way. This matters: a difference of one grey level in a few pixels can change what Tesseract reads.

**The tilt is measured once per script.** Tesseract needs time to find the tilt of a page, so the result is used again. Models for other scripts measure it again, because they see a tilt in letters that they do not know.

**ES modules and CommonJS.** Both are published. Errors carry a symbol from `Symbol.for`, so `isOcrError` works even if an app loads both. Angular packages contain ES modules only, as its package format demands.

**Angular 20 is used for the build.** Libraries work with the Angular version they were built with and newer ones, so we build with the oldest supported version.

## Workarounds for tesseract.js 7

Check whether these are still needed when you update it:

| Behaviour of tesseract.js                                            | What we do                                             |
| -------------------------------------------------------------------- | ------------------------------------------------------ |
| `createWorker` never settles if a language model cannot be loaded    | Reject from `errorHandler`, and find models beforehand |
| Models are cached in the current directory                           | Use our own cache directory                            |
| EXIF orientation is read only from big-endian data                   | Insert a small big-endian segment (`exif.ts`)          |
| BMP decoding uses a multiple of the image size in memory             | Refuse BMP files                                       |
| A crash of the worker thread ends the process                        | Listen for its `error` event                           |
| Node.js loads the full engine even if only the LSTM one is requested | `withOcr` adds both to deployments                     |
