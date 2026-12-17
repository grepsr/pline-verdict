# pline-verdict

Tells you whether a scraped response is the page you asked for, or a block page, a CAPTCHA, an
empty body, or a JavaScript app that has not rendered yet.

A scraper that only checks for `200 OK` stores a lot of garbage: challenge pages served with a
200, empty bodies, `<div id="root"></div>`. This package looks at the status and the HTML you
already fetched and returns a verdict and, when it is not a usable page, what kind of failure
it is.

```python
from pline_verdict import check_scrape_validity

result = check_scrape_validity(status=response.status_code, html=response.text)

if not result.is_win:
    print(result.is_blocked)  # True
```

It is not a scraper. It makes no network requests, runs no browser, and does nothing to get
past a block. You fetch; it judges.

The same checks are published for JavaScript as
[`@pline/pline-verdict`](https://github.com/grepsr/pline-verdict/tree/main/packages/npm), and
both give the same answers.

## Install

```sh
pip install pline-verdict
```

Python 3.11 to 3.13. Fully typed.

One check, the second opinion on sparse pages described under
[JavaScript shells](#javascript-shells), runs the
[`rs-trafilatura`](https://pypi.org/project/rs-trafilatura/) content extractor, a compiled
extension that pip installs with the package. It is only loaded when a page reaches that check,
but it has to install either way.

### When you need Rust

`rs-trafilatura` publishes a prebuilt wheel for one combination only. Everywhere else pip
compiles it from source, which needs Rust 1.86 or later ([rustup.rs](https://rustup.rs)) and
takes a few minutes the first time. Without Rust, `pip install pline-verdict` fails.

| Python     | Linux x86_64 (glibc 2.34 or later) | macOS, Windows, other Linux |
| ---------- | ---------------------------------- | --------------------------- |
| 3.12       | installs directly                  | needs Rust 1.86+            |
| 3.11, 3.13 | needs Rust 1.86+                   | needs Rust 1.86+            |

Python 3.14 is not supported yet: the build fails there, because `rs-trafilatura` 0.1.1 uses a
PyO3 version that stops at Python 3.13.

## What you get back

```python
check_scrape_validity(
    status=403,
    html="<html><head><title>Just a moment...</title></head><body></body></html>",
)
```

```python
ScrapeValidityResult(
    is_win=False,
    page_status_success=False,
    is_blocked=True,
    is_js_shell=None,
    is_partial_render=False,
)
```

The result is a frozen dataclass; `dataclasses.asdict(result)` turns it into a dict.

| Field                 | Meaning                                                                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `is_win`              | The response is the page. If `False`, do not store or parse it.                                                                                                                                                          |
| `page_status_success` | The status is below 400, or it is a 404 with a real body.                                                                                                                                                                |
| `is_blocked`          | The response is an anti-bot block. See [What counts as a block](#what-counts-as-a-block). Consider retrying from a different IP.                                                                                         |
| `is_js_shell`         | The HTML is an app shell that shows nothing until its JavaScript runs. `None` on a block page: the block already decides the verdict, so the check is skipped. Consider rendering it in a browser.                       |
| `is_partial_render`   | The page shows a skeleton over a large hydration payload (`__NEXT_DATA__`, `__NUXT__` and similar). Informational: it does not affect `is_win`, and the data may be all you need. Consider a longer wait in the browser. |

## What counts as a win

All four must hold:

1. **The status is a page status.** Anything below 400. A 404 also counts when it has a body
   and that body is not a block page: the site answered truthfully that the page does not
   exist, and fetching it again will not change that. Every other status of 400 or above fails.
2. **The attempt raised no error.** Pass timeouts, failed navigations and failed page actions
   as `attempt_errors`. HTML captured from an attempt that errored is not trusted.
3. **It is not a block.** See [below](#what-counts-as-a-block).
4. **It is not an unrendered JavaScript shell.**

### What counts as a block

`is_blocked` is true when any of these holds:

- The status is 403, 418, 429 or 503 and the body is under 20,000 bytes with no recognised
  challenge in it. A larger body is judged by its content instead, because some sites serve
  real pages with these statuses. (Such a page still fails rule 1.)
- A 2xx response whose body is empty or only whitespace.
- The HTML is a known challenge or denial page from a WAF or bot-management service, or a
  CAPTCHA wall.
- A redirect whose final URL is a known challenge endpoint.

The checks try to avoid flagging real pages that merely mention or load these services:

- A WAF's script on a real page is not a challenge. Some services load their script on every
  page they protect, so on a 2xx page that shows 500 or more characters of text it is ignored.
- A CAPTCHA widget counts as a wall only on a small page that shows little text and asks you to
  prove you are human. A contact form with a CAPTCHA is a real page.
- On a 2xx page over 100,000 bytes, a marker that is not explicit about blocking is ignored.

### JavaScript shells

`is_js_shell` is `True` for pages such as:

- an empty mount node (`<div id="root"></div>`, `#app`, `#__next`, `#__nuxt`, `<app-root>`)
  with little visible text;
- a body showing almost no text under several of the site's own scripts. Analytics, tag
  managers, consent banners, chat widgets and jQuery do not count as scripts that render;
- a nearly empty body whose content sits in an inline `var data = [...]` or JSON block;
- a nearly empty body whose only text repeats the page's `<title>` and description. This is
  the one check that parses the page: it asks the `rs-trafilatura` content extractor what text
  the page holds.

A short page that shows a heading and a sentence is treated as rendered however many scripts
it loads.

## Using it with your pipeline

Anything that gives you a status and the HTML as a string will do.

**Playwright**

```python
from playwright.sync_api import Error

attempt_errors: list[str] = []
response = None
try:
    response = page.goto(url, wait_until="domcontentloaded")
    page.click("#load-more")
except Error as error:
    attempt_errors.append(str(error))

result = check_scrape_validity(
    status=response.status if response else None,  # None: status unknown (see the API table)
    html=page.content(),
    final_url=page.url,
    attempt_errors=attempt_errors,
)
```

After a browser has rendered the page, `is_js_shell=True` means the app still had not drawn its
content when you read the HTML: wait for a selector or for longer, then check again.

**Scrapy**

```python
def parse(self, response):
    verdict = check_scrape_validity(
        status=response.status, html=response.text, final_url=response.url
    )
    if not verdict.is_win:
        self.logger.info("not a page: %s", verdict)
        return
    ...  # parse with confidence
```

**requests and BeautifulSoup**

```python
response = requests.get(url, timeout=30)
if check_scrape_validity(status=response.status_code, html=response.text).is_win:
    soup = BeautifulSoup(response.text, "html.parser")
```

## API

### `check_scrape_validity(*, status, html, final_url=None, attempt_errors=(), options=None)`

All arguments are keyword-only.

| Argument         | Type                      | Notes                                                                                                                                                                                                                                         |
| ---------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`         | `int \| None`             | HTTP status of the final response. `None` if your pipeline has none. Page status then treats it as a 200; the block check behind `is_blocked` and `is_win` skips its status rules, so an empty body with no status is not counted as a block. |
| `html`           | `str`                     | The body decoded to text.                                                                                                                                                                                                                     |
| `final_url`      | `str \| None`             | URL after redirects. Only read when the status is a redirect, to recognise a redirect that ended on a challenge URL.                                                                                                                          |
| `attempt_errors` | `Sequence[str]`           | Errors the attempt raised. Any entry makes `is_win` false.                                                                                                                                                                                    |
| `options`        | `ValidityOptions \| None` | See below.                                                                                                                                                                                                                                    |

Raises `TypeError` if `html` is not a `str`, `status` is not an `int` (or `None`),
`attempt_errors` is not a list, tuple or other sequence of strings, or `options` is not a
`ValidityOptions`, and `ValueError` if `status` is outside 100 to 999. A request that failed before any response
arrived has no status and no HTML to judge; treat it as failed without calling this.

### `ValidityOptions`

| Field                             | Default | Meaning                                                                                                                     |
| --------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------- |
| `antibot_status_bypass_min_bytes` | `20000` | Body size, in UTF-8 bytes, from which a 403, 418, 429 or 503 response is judged by its content instead of its status alone. |

Options are always passed in; the package reads no environment variables.

### The individual checks

`check_scrape_validity` is a composition of functions you can also call on their own. Their status
and HTML arguments are positional; those that depend on an option take `options` as an optional
last argument, by position or keyword (`is_antibot_response(403, html, options=...)`).

```python
from pline_verdict import (
    is_antibot_response,  # (status, html) -> bool: the block check, without the redirect rule
    page_status_is_success,  # (status, html) -> bool
    html_suggests_js_shell,  # (html) -> bool
    html_suggests_partial_render,  # (html) -> bool
)
```

Two differences from `check_scrape_validity`: where a function accepts a `None` status it means
"unknown" and always skips the status-dependent rules (`check_scrape_validity` does that only for
the block check behind `is_blocked` and `is_win`), and `html_suggests_js_shell` expects you
to trim the HTML yourself.

### Types

`ScrapeValidityResult` (the result dataclass), `ValidityOptions` and
`DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES` are exported for type hints and defaults.

The public API is exactly the names in `pline_verdict.__all__`; the submodules are not part
of it.

## Limits

- These are heuristics, and they will be wrong sometimes in both directions. Block pages
  change; a provider can ship a new challenge that nothing here recognises yet.
- A win means "this is the site's page", not "this page has the data you wanted". A login
  wall, a soft paywall or a "no results" page is the site's real answer and counts as a win.
  Check for your own fields as well.
- Wording-based signatures are in English.
- Block signatures are searched for in the first 262,144 characters of the HTML only.
- Pass HTML. A JSON API response, a PDF or an image is not what these checks are written for.
- Follow redirects before judging. A 3xx with an empty body passes the win rules unless its
  `final_url` is a known challenge endpoint.
- Each call judges one attempt. Deciding how many times to retry, and with what, is yours.
- Very deeply nested markup (tens of thousands of levels) can take seconds or more in the
  content extractor.

## Same answers in JavaScript

The same checks are published for JavaScript as `@pline/pline-verdict`. Both packages are
tested against the same golden pages and expected verdicts (`fixtures/` in the repository), so
a response gets the same verdict in either language. The JavaScript-shell second opinion uses
the `rs-trafilatura` content extractor in both, through its PyPI and npm bindings.

## Responsible use

This package detects that a request was blocked. It contains nothing that solves a challenge,
forges a fingerprint or otherwise gets past one, and that is deliberate. Knowing you were
blocked is useful for keeping bad data out of a dataset and for backing off instead of
hammering a site that has said no. Respect the terms of the sites you fetch, their
`robots.txt`, and the law that applies to you.

## Development

Development uses [uv](https://docs.astral.sh/uv/getting-started/installation/):

```sh
uv sync           # .venv with the package and its tools, pinned by uv.lock
uv run pytest     # unit tests
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

[STYLE.md](https://github.com/grepsr/pline-verdict/blob/main/packages/python/STYLE.md) covers formatting
and code conventions; `uv run ruff format . && uv run ruff check --fix .` applies them.

Layout: `check.py` is `check_scrape_validity`, `antibot.py` the anti-bot detection,
`strategy/` the page-status, JavaScript-shell and partial-render checks (one module per concern), and
`support/` the text helpers, the signature-pattern compiler and the options. `tests/` has the
same shape. The npm package in `../npm` has the same layout, file for file.

## License

[MIT](https://github.com/grepsr/pline-verdict/blob/main/packages/python/LICENSE)
