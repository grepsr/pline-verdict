# @pline/pline-verdict

Tells you whether a scraped response is the page you asked for, or a block page, a CAPTCHA, an
empty body, or a JavaScript app that has not rendered yet.

A scraper that only checks for `200 OK` stores a lot of garbage: challenge pages served with a
200, empty bodies, `<div id="root"></div>`. This package looks at the status and the HTML you
already fetched and returns a verdict and, when it is not a usable page, the reason.

```js
import { checkScrapeValidity } from '@pline/pline-verdict';

const result = checkScrapeValidity({ status: response.status, html: await response.text() });

if (!result.isWin) {
  console.log(result.antiBotReason); // 'challenge:cloudflare'
}
```

It is not a scraper. It makes no network requests, runs no browser, and does nothing to get
past a block. You fetch; it judges.

The same checks are published for Python as
[`pline-verdict`](https://github.com/grepsr/pline-verdict/tree/main/packages/python), and both
give the same answers.

## Install

```sh
npm install @pline/pline-verdict
```

Node 20.19 or later. Works from ES modules and CommonJS, and ships its own TypeScript types.

One check, the second opinion on sparse pages described under
[JavaScript shells](#javascript-shells), runs the
[`trafilatura`](https://www.npmjs.com/package/trafilatura) content extractor, a native
module. npm installs its prebuilt binary for Linux (glibc), macOS and Windows on x64 and
arm64. On other platforms, such as Alpine Linux, everything else still works, but a page that
reaches that check throws an error.

## What you get back

```js
checkScrapeValidity({
  status: 403,
  html: '<html><head><title>Just a moment...</title></head><body></body></html>',
});
```

```js
{
  isWin: false,
  pageStatusSuccess: false,
  antiBotReason: 'challenge:cloudflare',
  isJsShell: null,
  isPartialRender: false
}
```

| Field               | Meaning                                                                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `isWin`             | The response is the page. If `false`, do not store or parse it.                                                                                                                  |
| `pageStatusSuccess` | The status is below 400, or it is a 404 with a real body.                                                                                                                        |
| `antiBotReason`     | Why the response is a block, or `null`. See [Block reasons](#block-reasons).                                                                                                     |
| `isJsShell`         | The HTML is an app shell that shows nothing until its JavaScript runs. `null` on a block page: the block already decides the verdict, so the check is skipped.                   |
| `isPartialRender`   | The page shows a skeleton over a large hydration payload (`__NEXT_DATA__`, `__NUXT__` and similar). Informational: it does not affect `isWin`, and the data may be all you need. |

## What counts as a win

All four must hold:

1. **The status is a page status.** Anything below 400. A 404 also counts when it has a body
   and that body is not a block page: the site answered truthfully that the page does not
   exist, and fetching it again will not change that. Every other status of 400 or above fails.
2. **The attempt raised no error.** Pass timeouts, failed navigations and failed page actions
   as `attemptErrors`. HTML captured from an attempt that errored is not trusted.
3. **It is not a block.** See below.
4. **It is not an unrendered JavaScript shell.**

### Block reasons

`antiBotReason` is one of:

- `http_status:<code>`: the status is 403, 418, 429 or 503 and the body is under 20,000 bytes
  with no recognised challenge in it. A larger body is judged by its content instead, because
  some sites serve real pages with these statuses. (Such a page still fails rule 1.)
- `empty_body`: a 2xx response whose body is empty or only whitespace.
- `challenge:<provider>`: the HTML is a known challenge or denial page. Providers:
  `cloudflare`, `akamai`, `datadome`, `perimeterx`, `imperva`, `kasada`, `aws_waf`, `f5_shape`,
  `humbucker`, `radware`, `sucuri`, `wordfence`, `client_challenge`, `amazon_bot_check`,
  `google`, and the CAPTCHA walls `recaptcha`, `hcaptcha` and `arkose`.

The checks try to avoid flagging real pages that merely mention or load these products:

- A WAF's script on a real page is not a challenge. AWS WAF, Kasada and F5 load their script on
  every page they protect, so on a 2xx page that shows 500 or more characters of text it is
  ignored.
- A reCAPTCHA, hCaptcha or Arkose widget counts as a wall only on a small page that shows little text
  and asks you to prove you are human. A contact form with a CAPTCHA is a real page.
- On a 2xx page over 100,000 bytes, a marker that is not explicit about blocking is ignored.

### JavaScript shells

`isJsShell` is `true` for pages such as:

- an empty mount node (`<div id="root"></div>`, `#app`, `#__next`, `#__nuxt`, `<app-root>`)
  with little visible text;
- a body showing almost no text under several of the site's own scripts. Analytics, tag
  managers, consent banners, chat widgets and jQuery do not count as scripts that render;
- a nearly empty body whose content sits in an inline `var data = [...]` or JSON block;
- a nearly empty body whose only text repeats the page's `<title>` and description. This is
  the one check that parses the page: it asks the `trafilatura` content extractor what text
  the page holds.

A short page that shows a heading and a sentence is treated as rendered however many scripts
it loads.

## Using it with your fetcher

Anything that gives you a status and the HTML as a string will do.

**Playwright or Puppeteer**

```js
const attemptErrors = [];
let response = null;
try {
  response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.click('#load-more');
} catch (error) {
  attemptErrors.push(String(error));
}

const result = checkScrapeValidity({
  status: response?.status() ?? null, // null: status unknown (see the API table)
  html: await page.content(),
  finalUrl: page.url(),
  attemptErrors,
});
```

After a browser has rendered the page, `isJsShell: true` means the app still had not drawn its
content when you read the HTML: wait for a selector or for longer, then check again.

**HTTP client and Cheerio**

```js
const response = await fetch(url);
const html = await response.text();

if (checkScrapeValidity({ status: response.status, html }).isWin) {
  const $ = cheerio.load(html);
  // parse with confidence
}
```

**curl**

```sh
status=$(curl -sL -o page.html -w '%{http_code}' https://example.com/)
node -e '
  const { checkScrapeValidity } = require("@pline/pline-verdict");
  const html = require("node:fs").readFileSync("page.html", "utf8");
  console.log(checkScrapeValidity({ status: Number(process.argv[1]), html }));
' "$status"
```

## API

### `checkScrapeValidity(input)`

| Input           | Type                | Notes                                                                                                                                                                                                                                                |
| --------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`        | `number \| null`    | HTTP status of the final response. `null` if your fetcher has none. Page status then treats it as a 200; the block check behind `antiBotReason` and `isWin` skips its status rules, so an empty body with no status is not reported as `empty_body`. |
| `html`          | `string`            | The body decoded to text.                                                                                                                                                                                                                            |
| `finalUrl`      | `string \| null`    | Optional. URL after redirects. Only read when the status is a redirect, to recognise a redirect that ended on a challenge URL.                                                                                                                       |
| `attemptErrors` | `readonly string[]` | Optional. Errors the attempt raised. Any entry makes `isWin` false.                                                                                                                                                                                  |
| `options`       | `ValidityOptions`   | Optional. See below.                                                                                                                                                                                                                                 |

Throws a `TypeError` if `html` is not a string and a `RangeError` if `status` is not an integer
from 100 to 999 or `null`. A request that failed before any response arrived has no status and
no HTML to judge; treat it as failed without calling this.

### Options

| Option                        | Default | Meaning                                                                                                                     |
| ----------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------- |
| `antibotStatusBypassMinBytes` | `20000` | Body size, in UTF-8 bytes, from which a 403, 418, 429 or 503 response is judged by its content instead of its status alone. |

Options are always passed in; the package reads no environment variables.

### The individual checks

`checkScrapeValidity` is a composition of functions you can also call on their own. Those that
depend on an option take the `options` object as an optional last argument.

```js
import {
  getAntibotReason, // (status, html) => 'challenge:akamai' | 'http_status:429' | 'empty_body' | … | null
  getAntibotReasonForResponse, // (status, html, finalUrl) => the same, also reading a redirect's final URL
  isAntibotResponse, // (status, html) => boolean
  pageStatusIsSuccess, // (status, html) => boolean
  htmlSuggestsJsShell, // (html) => boolean
  htmlSuggestsPartialRender, // (html) => boolean
} from '@pline/pline-verdict';
```

Two differences from `checkScrapeValidity`: where a function accepts a `null` status it means
"unknown" and always skips the status-dependent rules (`checkScrapeValidity` does that only for
the block check behind `antiBotReason` and `isWin`), and `htmlSuggestsJsShell` expects you to
trim the HTML yourself.

### Types

`ScrapeValidityInput`, `ScrapeValidityResult` and `ValidityOptions` are exported as TypeScript
types, and
`DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES` as a value.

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
  `finalUrl` is a known challenge endpoint.
- Each call judges one attempt. Deciding how many times to retry, and with what, is yours.
- Very deeply nested markup (tens of thousands of levels) can take seconds or more in the
  content extractor.

## Same answers in Python

The same checks are published for Python as `pline-verdict`. Both packages are tested
against the same golden pages and expected verdicts (`fixtures/` in the repository), so a
response gets the same verdict in either language. The JavaScript-shell second opinion uses
the `rs-trafilatura` content extractor in both, through its npm and PyPI bindings.

## Responsible use

This package detects that a request was blocked. It contains nothing that solves a challenge,
forges a fingerprint or otherwise gets past one, and that is deliberate. Knowing you were
blocked is useful for keeping bad data out of a dataset and for backing off instead of
hammering a site that has said no. Respect the terms of the sites you fetch, their
`robots.txt`, and the law that applies to you.

## Development

```sh
npm install
npm test          # unit tests
npm run check     # format, lint, typecheck, tests, build, and a smoke test of the built package
```

The development tools need Node 22 or later. The built package runs on Node 20.19 and later.
[STYLE.md](https://github.com/grepsr/pline-verdict/blob/main/packages/npm/STYLE.md) covers formatting
and code conventions; `npm run fix` applies the formatter and the linter's fixes.

Layout: `src/check.ts` is `checkScrapeValidity`, `src/antibot.ts` the anti-bot detection,
`src/strategy/` the page-status, JavaScript-shell and partial-render checks (one file per concern),
and `src/support/` the text helpers, the signature-pattern compiler and the options. `test/` has
the same shape. The Python package in `../python` has the same layout, module for module.

## License

[MIT](LICENSE)
