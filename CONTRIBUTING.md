# Contributing

Thank you for helping! Bug reports, docs and code are all welcome.

## Set up

You need Node.js 22.12 or newer and npm 11.

```bash
git clone https://github.com/rohitsengar001/ocr-scanner.git
cd ocr-scanner
npm ci
npm run verify
```

`npm 10.9.0`, which ships with Node.js 22.12, fails to resolve new dependencies
with `Cannot read properties of null (reading 'edgesOut')`. Run
`npm install --global npm@11` if you see this message.

## Commands

| Command                  | Purpose                                                   |
| ------------------------ | --------------------------------------------------------- |
| `npm run build`          | Builds all packages, `core` first                         |
| `npm test`               | Runs all tests, including the real OCR engine             |
| `npm run test:coverage`  | Runs all tests and checks the coverage limits             |
| `npm run lint`           | Runs ESLint, which needs types from a build (build first) |
| `npm run format`         | Formats all files with Prettier                           |
| `npm run typecheck`      | Runs the TypeScript compiler without output (build first) |
| `npm run check:packages` | Packs each package and checks what would be published     |
| `npm run benchmark`      | Measures the accuracy (build first)                       |
| `npm run docs:dev`       | Opens the docs site with the playground while you edit    |
| `npm run docs:build`     | Builds the site and reports broken links (build first)    |
| `npm run verify`         | Everything that CI checks                                 |

Run one package only with `npx vitest --project core`.

## Conventions

- TypeScript in strict mode. No `any`.
- Prettier decides about formatting and ESLint about style.
- Comments explain why, not what. Everything that is exported has a doc comment.
- Errors that users can meet are an `OcrError` with a fitting code. Details go
  into `cause`, never into `message`, because messages reach remote callers.
- Changes to image clean-up need a benchmark run before and after.
- New runtime dependencies need a good reason. Each one adds risk for users.

The guides in `docs` are read on GitHub and on the docs site, so use relative
links between them. The site itself is in `docs/.vitepress`.

[Architecture](docs/architecture.md) explains how the code is organised.

## Pull requests

1. Create a branch from `main`.
2. Add tests and update the docs.
3. Run `npm run changeset` if users will notice the change. Choose `patch` for
   fixes, `minor` for features and `major` for breaking changes. The text you
   enter becomes the changelog.
4. Run `npm run verify` and open the pull request.

Contributions are published under the [MIT license](LICENSE). Please follow the
[code of conduct](CODE_OF_CONDUCT.md).
