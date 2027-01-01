---
layout: page
sidebar: false
title: Playground
---

<div class="vp-doc wide-page">

# Playground

Test the library with your own images before you install anything. It runs in this browser, with the same code that you would use in your app.

<ClientOnly><OcrPlayground /></ClientOnly>

## What you see here

- **Text:** every line with its confidence. Point at a line to see where it is in the image.
- **Fields:** the values of an Aadhaar, PAN or voter ID card, if you ticked one.
- **JSON:** the full [response](getting-started.md#_3-understand-the-result), as your code receives it.
- **Your code:** how to get the same result in your own app.

## Good to know

- The first scan downloads the engine and the language data. The browser keeps the language data for the next time.
- **Your image is not uploaded.** The rules of this page also stop it from sending data to any other address than this site and the source of the language data.
- A server is usually faster than a phone, and uses another image library. Results can differ slightly.
- The sample cards are made up. The people do not exist.

If the text is wrong, [better results](image-quality.md) explains what helps. If nothing works, see [troubleshooting](troubleshooting.md).

## Run the playground on your computer

```bash
git clone https://github.com/rohitsengar001/ocr-scanner.git
cd ocr-scanner
npm ci
npm run docs:dev
```

</div>
