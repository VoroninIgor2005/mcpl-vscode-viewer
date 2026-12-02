# Repository Guidelines

Before code changes, review `REVIEW.md`, `README.md`, and `package.json`.

## Structure

- `src/extension.ts` registers the MCPL custom editor.
- `src/mcpl/` contains the MCPL 3.0 reader, table renderer, and viewer provider.
- `src/test/mcpl/` contains MCPL behavior tests; `src/test/extension-activation.test.ts` checks registration.
- `media/mcpl-viewer.*` contains the webview script and styles.
- `example_mcpl_sources/ref/` and `example_mcpl_sources/reffmt2/` are local MCPL reference corpora and are excluded from VSIX packages.

## Commands

- `npm run compile` builds TypeScript into `out/`.
- `npm run lint` runs ESLint over TypeScript sources.
- `npm test` compiles and runs the MCPL and activation tests.
- `npm run package` builds the VSIX.

Use Node 20 for development and verification. Keep `package-lock.json` in sync with dependency changes. Do not include local binary test corpora or notebooks in the extension package.

Use strict TypeScript, two-space indentation, semicolons, and small readable functions. Keep comments sparse. For webview changes, update the relevant MCPL test and preserve escaping, virtual scrolling, sticky headings, and selection behavior.

Commit each completed logical step to `develop` with an imperative message.
