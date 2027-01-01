# @rohitsengar001/ocr-scanner-core

## 0.1.1

### Patch Changes

- Faster: image clean-up takes less than half the time with the same result, the engine starts while the image is cleaned up, and Tesseract reads smaller files.
- Language detection no longer reads the whole page again for scripts that hardly match.
- Sideways pages are recognised when no language is set.
- New entry `@rohitsengar001/ocr-scanner-core/local` with `createOcrClient` only, for apps that load the engine on demand.
- New optional method `prepare` for custom engines.
- The package is less than a third of the size, because it no longer contains source maps and repeated code.
- Complete READMEs with a quick start, the result, options, errors and a link to the playground.
