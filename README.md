# pline-verdict

[![npm](https://img.shields.io/npm/v/@pline/pline-verdict.svg)](https://www.npmjs.com/package/@pline/pline-verdict)
[![PyPI](https://img.shields.io/pypi/v/pline-verdict.svg)](https://pypi.org/project/pline-verdict/)
[![CI](https://github.com/grepsr/pline-verdict/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/grepsr/pline-verdict/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Tells you whether a scraped response is the page you asked for, or a block page, a CAPTCHA, an
empty body, or a JavaScript app that has not rendered yet. It judges the status and HTML you
already fetched; it makes no requests and does nothing to get past a block.

The same checks are published for two languages, and both give the same answers:

| Package                                | Install                            | Docs                                         |
| -------------------------------------- | ---------------------------------- | -------------------------------------------- |
| [`@pline/pline-verdict`](packages/npm) | `npm install @pline/pline-verdict` | [packages/npm/README.md](packages/npm)       |
| [`pline-verdict`](packages/python)     | `pip install pline-verdict`        | [packages/python/README.md](packages/python) |

The Python package installs directly on CPython 3.12 on Linux x86_64. On Python 3.11 and 3.13,
and on macOS, Windows or other Linux, it needs Rust 1.86 or later to build its content extractor;
see [When you need Rust](packages/python#when-you-need-rust).

## Features

- **Anti-bot detection:** challenge and denial pages from Cloudflare, Akamai, DataDome,
  PerimeterX, Imperva, Kasada, AWS WAF and others, plus reCAPTCHA, hCaptcha and Arkose walls.
- **Status checks:** blocking statuses (403, 418, 429, 503), empty 2xx bodies, and real 404
  pages accepted as answers.
- **JavaScript-shell detection:** empty app mounts, script-only bodies and inline-data shells,
  with a content-extractor second opinion on sparse pages.
- **Partial-render flag:** skeleton pages over a large hydration payload (`__NEXT_DATA__`,
  `__NUXT__` and similar).
- **Few false alarms:** a WAF script on a real page or a CAPTCHA on a contact form is not a
  block.
- **Works offline:** it judges the status and HTML you already have, from any HTTP client or
  browser, and gives the same verdict in Python and JavaScript.

The rules in full: [npm README](packages/npm#what-counts-as-a-win) ·
[Python README](packages/python#what-counts-as-a-win).

## Example

Python:

```python
from pline_verdict import check_scrape_validity

result = check_scrape_validity(status=response.status_code, html=response.text)
if not result.is_win:
    print(result.is_blocked, result.is_js_shell)  # not the page you intend to use
```

JavaScript:

```js
import { checkScrapeValidity } from '@pline/pline-verdict';

const result = checkScrapeValidity({
  status: response.status,
  html: await response.text(),
});
if (!result.isWin) {
  console.log(result.isBlocked, result.isJsShell); // not the page you intend to use
}
```

## Same answers in both languages

Both packages are tested against the same golden pages and expected verdicts, so a response
gets the same verdict in Python and in JavaScript. The JavaScript-shell second opinion uses the
`rs-trafilatura` content extractor in both, through its PyPI and npm bindings.

## Repository layout

```
packages/npm/            the JavaScript/TypeScript package
packages/python/         the Python package
fixtures/html/           golden pages both packages are tested against
fixtures/expected.json   the verdict each golden page must get, checked by both packages
```

The two packages share a layout, file for file: `check` holds the verdict, `antibot` the
anti-bot detection, `strategy/` the page-status, JavaScript-shell and partial-render checks, and
`support/` the text helpers, the signature-pattern compiler and the options.

Each package follows its own language's conventions, set out in its `STYLE.md`
([npm](packages/npm/STYLE.md), [Python](packages/python/STYLE.md)) and enforced in CI: Prettier
and ESLint for npm, Ruff and mypy for Python. The repository's `.editorconfig` and
`.pre-commit-config.yaml` apply them in your editor and on commit.

A change to the rules belongs in both packages, with the same tests, so they keep giving the
same answers.

## License

[MIT](LICENSE)
