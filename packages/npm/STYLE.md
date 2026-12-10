# Code style: npm package

Formatting is automated; nothing here needs to be done by hand. Run `npm run fix` before
committing, and `npm run check` to see what CI will see.

## Tools

| Tool                                                  | Config             | Run                                       |
| ----------------------------------------------------- | ------------------ | ----------------------------------------- |
| [Prettier](https://prettier.io) 3, formatting         | `.prettierrc.json` | `npm run format` / `npm run format:check` |
| [ESLint](https://eslint.org) with `typescript-eslint` | `eslint.config.js` | `npm run lint` / `npm run lint:fix`       |
| TypeScript, strict                                    | `tsconfig.json`    | `npm run typecheck`                       |
| All of the above, then tests, build and smoke tests   | `package.json`     | `npm run check` (what CI runs)            |

Prettier formats TypeScript, JavaScript, JSON, YAML and Markdown in this package. Files it
must not touch are listed in `.prettierignore`. The repository's golden pages
(`../../fixtures/html/`) are test inputs and are never reformatted.

### Editor setup

- Install the Prettier and ESLint extensions for your editor and enable format on save. The
  editor picks up `.prettierrc.json` and `eslint.config.js` from this folder.
- The repository's `.editorconfig` sets UTF-8, LF line endings, a final newline and two-space
  indentation.
- Optional: `pre-commit install` at the repository root runs Prettier and ESLint on each commit
  (see `.pre-commit-config.yaml`).

## Formatting rules (enforced by Prettier)

- Lines up to 100 characters.
- Two-space indentation, semicolons, single quotes (double quotes only to avoid escaping).
- Trailing commas wherever the syntax allows them.
- Parentheses around every arrow-function parameter list.
- LF line endings.

## Conventions (not enforced by a tool)

**Names say what a thing is.** `htmlTotalBytes`, not `n`; `isBlockPage`, not `flag`. Booleans
read as questions (`isWin`, `pageStatusSuccess`, `htmlSuggestsJsShell`). Units go in the
name when there is one: `…_BYTES` for UTF-8 bytes, `…_CHARS` for code points.

**No magic numbers.** Every threshold is a named `const` at the top of its file, in
`UPPER_SNAKE_CASE`, with a `/** … */` comment saying what it means and why it has that value.

**Comments explain why.** Don't restate what the code does. Say why a rule exists, which page
it was written for, or what goes wrong without it.

**Every file starts with a one-line comment** saying what it holds, for example
`// Anti-bot detection: WAF, CAPTCHA and challenge pages, …`.

**Exported API has a doc comment.** Everything `src/index.ts` exports has a `/** … */` comment
that editors show on hover. Helpers exported only so tests can reach them say so.

**Layout.** `src/check.ts` holds `checkScrapeValidity`; `src/antibot.ts` the anti-bot detection;
`src/strategy/` one file per check; `src/support/` the text helpers, the signature-pattern
compiler and the options. `test/` mirrors `src/` file for file. The Python package in
`../python` has the same layout, so a change can be made in the same place in both.

**Imports.** Node built-ins first (`node:` prefix), then packages, then relative imports with
the `.js` extension (the package is ESM).

**Errors.** Throw `TypeError` for a wrong type and `RangeError` for a value out of range, with a
message that says what was received and what is accepted.

**Strings.** Text is measured in UTF-8 bytes, code points and Unicode `White_Space` through the
helpers in `src/support/text.ts`, never with `.length`, `.trim()` or `.toLowerCase()` on page
text. Signature patterns are compiled with `unicodeRegex`, never with `new RegExp` directly.

**Tests.** Test names are behaviour sentences: `it('accepts a real 404 page: …')`. Pages used by
several tests go in `test/pages.ts`; full saved pages go in the repository's `fixtures/html/`
with their verdict in `fixtures/expected.json`.

**No output.** The package never logs, prints or makes network requests.
