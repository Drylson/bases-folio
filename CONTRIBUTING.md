# Contributing to Bases Folio

Thank you for your interest in improving **Bases Folio**. Bug reports, documentation improvements, translations, and focused pull requests are welcome.

## Reporting bugs & requesting features

- Open an issue on [GitHub Issues](https://github.com/Drylson/bases-folio/issues).
- For bugs, include your Obsidian version, platform (desktop/iOS/Android), steps to reproduce, and any relevant console errors.
- Please do not include private vault data, API keys, or license keys in issues or pull requests.

## Local development

Prerequisites: Node.js 22+ and npm.

```bash
npm install
npm run typecheck
npm test
npm run lint
npm run build
```

## Coding standards

- **Desktop & mobile compatibility:** keep `isDesktopOnly: false`. Do not import Node.js or Electron APIs in `src/`, and avoid regex lookbehinds (for older iOS WebViews).
- **Privacy & security:** zero network requests, zero telemetry, zero obfuscation, and never use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, or inline `.style.` mutations.
- **Obsidian APIs:** prefer `app.fileManager.trashFile()` for deleting notes, `app.fileManager.processFrontMatter()` for frontmatter edits, and Obsidian DOM helpers (`createEl`, `createDiv`, `createSpan`).
- **Localization:** keep `src/i18n/en.ts` and `src/i18n/es.ts` key parity in sync. English UI strings must follow sentence case.
- **Tests:** add or update Vitest unit tests under `tests/` when changing parsing, validation, sync, licensing, or export logic.

## Pull requests

1. Keep pull requests focused on a single bug fix or feature.
2. Ensure `npm run typecheck`, `npm test`, `npm run lint`, and `npm run build` all pass with zero errors and zero warnings.
3. Never commit `main.js`, `node_modules/`, or secret keys. Releases are built and attested automatically via GitHub Actions on semver tags.
