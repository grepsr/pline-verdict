# pline-verdict

Tells you whether a scraped response is the page you asked for, or a block page, a CAPTCHA, an
empty body, or a JavaScript app that has not rendered yet. It judges the status and HTML you
already fetched; it makes no requests and does nothing to get past a block.

The same checks are published for two languages, and both give the same answers:

| Package                                 | Install                           | Docs                                         |
| --------------------------------------- | --------------------------------- | -------------------------------------------- |
| [`@pline/pline-verdict`](packages/npm)  | `npm install @pline/pline-verdict` | [packages/npm/README.md](packages/npm)       |
| [`pline-verdict`](packages/python)      | `pip install pline-verdict`       | [packages/python/README.md](packages/python) |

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
# pline-verdict
