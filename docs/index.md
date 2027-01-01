---
layout: page
sidebar: false
title: Read text from images
---

<div class="vp-doc wide-page">

# Read text from images on your own machines

An open-source library for Angular, NestJS, Next.js and plain JavaScript. It returns the same kind of response as Google Vision, without a cloud account or a price per image. Try it here, with a sample or your own image:

<ClientOnly><OcrPlayground /></ClientOnly>

## Add it to your app

| Your app                         | Install                                                                 | Guide                 |
| -------------------------------- | ----------------------------------------------------------------------- | --------------------- |
| Next.js 15 and 16                | `npm install @rohitsengar001/ocr-scanner-nextjs sharp`                  | [Next.js](nextjs.md)  |
| NestJS 10 to 12                  | `npm install @rohitsengar001/ocr-scanner-nestjs sharp`                  | [NestJS](nestjs.md)   |
| Angular 20 to 22                 | `npm install @rohitsengar001/ocr-scanner-angular`                       | [Angular](angular.md) |
| Express, scripts, other browsers | `npm install @rohitsengar001/ocr-scanner-core` (and `sharp` on servers) | [Core](core.md)       |

Not sure where recognition should run? [Getting started](getting-started.md) helps you decide.

## What it can read

- **Printed text in over 100 languages**, also several on one page. [See how well each one works](languages-and-offline.md#how-well-does-it-work).
- **Photos of paper and cards.** It cuts out the page and corrects perspective, shadows and tilt. [Get better results](image-quality.md).
- **Bills and forms, row by row**, with and without lines around the cells.
- **Aadhaar, PAN and voter ID cards**, returned as [keys and values](documents.md).

It does not read handwriting well, and decorative fonts and busy photos are harder for it than for Google Vision. You can [plug in another engine](custom-engine.md) for those.

</div>
