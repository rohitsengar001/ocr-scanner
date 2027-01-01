# Troubleshooting

Server-side details are in `error.cause`. The NestJS and Next.js packages log them. With the core package, pass `onError: console.error`.

## The text is wrong or missing

See [Better results](image-quality.md). The most common causes are missing clean-up, small text and the wrong language.

## "The OCR engine could not start."

| Where          | Cause                                                        | Solution                                                                            |
| -------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Next.js        | The engine was bundled                                       | Wrap your configuration with [`withOcr`](nextjs.md#1-set-up)                        |
| Other bundlers | The same                                                     | Mark `@rohitsengar001/ocr-scanner-core` and `tesseract.js` as external              |
| Browser        | The language model was not found, or a CSP blocks the engine | Look at the network tab and the [policy](security-guide.md#content-security-policy) |

## Hindi or another language comes out as nonsense

The `languages` option probably lists only `en`, so the letters are read as if they were English. Add the language, for example `languages: ['hi', 'en']`, or remove the option to let the engine [detect the script](languages-and-offline.md). Also check that `sharp` is installed on servers.

## "Language model … is not installed" or "Could not download …"

Install the package that the message names, or see [Languages and offline use](languages-and-offline.md).

## "Text recognition failed."

Look at the logged cause.

## "Image clean-up needs the "sharp" package."

`sharp` is missing, or was installed for another system, for example if `node_modules` was copied from Windows into a Linux container. Run `npm install sharp`, or `npm ci` on the target system.

## "Transparent or turned WebP images need image clean-up."

The engine cannot read such files by itself. Run `npm install sharp`, and do not set `preprocessor: false`.

## "Image is damaged or incomplete."

The file starts like an image but cannot be decoded, usually because an upload was cut off. Send it again.

## "Language model … is damaged or has no LSTM data."

A damaged model in the cache is replaced automatically. This message is about a model in `languageDataPath` or in an installed package, so install or download that one again. Models that only contain data for the older Tesseract engine are not supported.

## "Too many images are waiting."

Raise `workers` up to the number of processor cores, or `limits.maxQueueSize` if waiting is acceptable. Move large jobs to a [background queue](nestjs.md#workflow-c-scan-in-the-background).

## "request entity too large" or status 413

The server refuses the size of the request. Base64 makes images a third larger. See the limits for [NestJS](nestjs.md#workflow-b-a-ready-made-endpoint) and [Next.js](nextjs.md#2-choose-a-workflow). A proxy such as nginx has its own limit (`client_max_body_size`).

## Warnings about ignored or unapproved install scripts

pnpm and npm 11 report that `tesseract.js` has an install script. It only shows a request for donations, so you do not need to approve it.

## "Warning: Parameter not found" in the console

Some language models, such as Hindi, contain settings that newer versions of Tesseract no longer know. The engine ignores them, and the result is not affected.

## My script or test does not end

Call `await client.close()`. In NestJS tests, call `await app.close()`.

## Angular: "NullInjectorError: No provider for InjectionToken OCR_CONFIG"

Add [`provideOcr`](angular.md#1-configure) to your providers. For `No provider for HttpClient`, add `provideHttpClient()`.

## The first scan is slow

The engine starts on the first scan. Scan a small image when your server starts, if this matters.
