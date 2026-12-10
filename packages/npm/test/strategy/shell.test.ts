// JavaScript-shell and partial-render detection.

import { describe, expect, it } from 'vitest';

import {
  appScriptCount,
  bodyTextLooksSparse,
  HEADED_PAGE_MIN_VISIBLE_CHARS,
  htmlSuggestsJsShell,
  htmlSuggestsPartialRender,
  INLINE_DATA_SHELL_MIN_BYTES,
  inlineDataBytes,
  SHORT_MARKUP_SHELL_MAX_VISIBLE_CHARS,
  SPARSE_BODY_MAX_VISIBLE_CHARS,
  stripHtmlComments,
} from '../../src/strategy/shell.js';
import {
  asciiLowercase,
  countOccurrences,
  trimWhitespace,
  truncateToChars,
  utf8ByteLength,
  visibleTextLen,
} from '../../src/support/text.js';
import {
  ANALYTICS_AND_JQUERY,
  appShellWithHeavyInlineMarkup,
  CLASSIC_EMPTY_SHELL,
  COMMENTED_OUT_SCRIPTS_PAGE,
  heavyMarkupShell,
  hydrationPage,
  loginCardPage,
  pageWithInlineData,
  quotesLiteral,
  SHORT_ERROR_PAGE,
  shortPage,
  shortServerRenderedPage,
} from '../pages.js';

/** The same value as `JS_SHELL_SCAN_CHARS` in src/strategy/shell.ts, which is private. */
const JS_SHELL_SCAN_CHARS = 262_144;
const REAL_PAGE = '<html><body>real rendered content here</body></html>';

/** A fetched page with a successful status that is still an unrendered shell. */
function isSuccessfulJsShell(status: number, html: string): boolean {
  const trimmed = trimWhitespace(html);
  return status < 400 && trimmed.length > 0 && htmlSuggestsJsShell(trimmed);
}

function suggestsRenderShortfall(html: string): boolean {
  return htmlSuggestsJsShell(html) || htmlSuggestsPartialRender(html);
}

function visibleBodyChars(html: string): number {
  const lower = asciiLowercase(html);
  return visibleTextLen(lower.slice(lower.indexOf('<body')));
}

describe('htmlSuggestsPartialRender', () => {
  it('flags thin text over a large embedded state', () => {
    const partial = hydrationPage(3_000, 30_000, '__PINIA_INITIAL_STATE__');
    expect(htmlSuggestsPartialRender(partial)).toBe(true);
    expect(suggestsRenderShortfall(partial)).toBe(true);
    // Markup alone is far beyond the empty-shell threshold, so the classic
    // check must not be what fires here.
    expect(htmlSuggestsJsShell(partial)).toBe(false);
  });

  it('accepts a rendered page with the same state', () => {
    const rendered = hydrationPage(20_000, 30_000, '__NEXT_DATA__');
    expect(htmlSuggestsPartialRender(rendered)).toBe(false);
    expect(suggestsRenderShortfall(rendered)).toBe(false);
  });

  it('ignores thin pages without hydration state', () => {
    expect(htmlSuggestsPartialRender(hydrationPage(3_000, 30_000, 'someUnrelatedConfig'))).toBe(
      false,
    );
    expect(htmlSuggestsPartialRender(hydrationPage(3_000, 10_000, '__NUXT__'))).toBe(false);
  });

  it('needs a body', () => {
    const state = `<script>window.__NUXT__ = {"blob":"${'x'.repeat(30_000)}"};</script>`;
    expect(htmlSuggestsPartialRender(state)).toBe(false);
  });
});

describe('htmlSuggestsJsShell', () => {
  it('covers the classic empty shell', () => {
    expect(suggestsRenderShortfall(CLASSIC_EMPTY_SHELL)).toBe(true);
    expect(suggestsRenderShortfall(REAL_PAGE)).toBe(false);
  });

  it('sees an empty mount behind heavy inline markup', () => {
    const shell = appShellWithHeavyInlineMarkup();
    // Markup alone defeats the raw-length sparseness check.
    expect(bodyTextLooksSparse(asciiLowercase(shell))).toBe(false);
    expect(htmlSuggestsJsShell(shell)).toBe(true);
    expect(suggestsRenderShortfall(shell)).toBe(true);
    expect(htmlSuggestsJsShell(trimWhitespace(shell))).toBe(true);
  });

  it('is a successful shell only on a successful status with a body', () => {
    const shell = appShellWithHeavyInlineMarkup();
    expect(isSuccessfulJsShell(200, shell)).toBe(true);
    expect(isSuccessfulJsShell(403, shell)).toBe(false);
    expect(isSuccessfulJsShell(200, REAL_PAGE)).toBe(false);
    expect(isSuccessfulJsShell(200, '   ')).toBe(false);
  });

  it('treats a body-less, script-only document as a shell', () => {
    const stub = `<a id="a-link"></a>
<script charset="utf-8" src="https://cdn.example.com/lib/bridge.js" crossorigin></script>
<script>
  var link = document.getElementById("a-link");
  link.href = "https://login.example.com/login?redirectURL=" + encodeURIComponent(location.href);
  link.click();
</script>
<!--flag:sm-->`;
    expect(htmlSuggestsJsShell(stub)).toBe(true);
    expect(htmlSuggestsJsShell(trimWhitespace(stub))).toBe(true);
    expect(isSuccessfulJsShell(200, stub)).toBe(true);
  });

  it('sees a sparse body hidden behind heavy markup', () => {
    const shell = heavyMarkupShell();
    expect(bodyTextLooksSparse(asciiLowercase(shell))).toBe(false);
    expect(htmlSuggestsJsShell(shell)).toBe(true);
    expect(htmlSuggestsJsShell(trimWhitespace(shell))).toBe(true);
  });

  it('flags a sparse page carrying its content as inline data', () => {
    const shell = pageWithInlineData(quotesLiteral(), '');
    expect(htmlSuggestsJsShell(shell)).toBe(true);
    expect(htmlSuggestsJsShell(trimWhitespace(shell))).toBe(true);

    const quotes = `{"text": "There are only two ways to live your life."}`.repeat(40);
    for (const script of [
      `<script>window.__app = JSON.parse('[${quotes}]');</script>`,
      `<script type="application/json" id="data">[${quotes}]</script>`,
    ]) {
      expect(htmlSuggestsJsShell(pageWithInlineData(script, '')), script.slice(0, 50)).toBe(true);
    }
  });

  it('does not count metadata, external scripts or rendered text as inline data', () => {
    const quotes = `{"text": "There are only two ways to live your life."}`.repeat(40);
    for (const script of [
      `<script type="application/ld+json">[${quotes}]</script>`,
      `<script src="/bundle.js">var data = [${quotes}];</script>`,
      '<script>var config = {"locale": "en"};</script>',
    ]) {
      expect(htmlSuggestsJsShell(pageWithInlineData(script, '')), script.slice(0, 50)).toBe(false);
    }
    const rendered = '<div class="quote">There are only two ways to live your life.</div>'.repeat(
      10,
    );
    expect(htmlSuggestsJsShell(pageWithInlineData(quotesLiteral(), rendered))).toBe(false);
  });

  it('accepts a short page with few scripts', () => {
    const page = `<html><body><nav><a href="/menu">Menu</a></nav><main><h1>Title</h1><p>Hello world</p><a href="/next">Next</a><script>bad()</script></main></body></html>`;
    expect(htmlSuggestsJsShell(page)).toBe(false);
    expect(htmlSuggestsJsShell(trimWhitespace(page))).toBe(false);
  });

  it('does not mistake a head longer than the scan for a body-less shell', () => {
    const inlineCss = '.card{display:flex;margin:0 auto}'.repeat(9_000);
    const article = 'Server rendered article text that a reader can see. '.repeat(40);
    const page = `<html><head><script src=/a.js></script><style>${inlineCss}</style></head><body><article><p>${article}</p></article></body></html>`;
    expect(page.length).toBeGreaterThan(JS_SHELL_SCAN_CHARS);
    expect(truncateToChars(page, JS_SHELL_SCAN_CHARS)).not.toContain('<body');
    expect(htmlSuggestsJsShell(page)).toBe(false);
    expect(isSuccessfulJsShell(200, page)).toBe(false);
  });

  it('finds an empty mount behind a head longer than the scan', () => {
    // ~570 KB of inlined component CSS in <head>, then an empty #root with the
    // content carried in a page-context JSON script.
    const inlineCss = '.ant-btn{display:inline-block;margin:0 auto}'.repeat(13_000);
    const pageContext = `{"data":{"jobData":{"title":"Project Manager","job_description":"<p>We are hiring.</p>"}}}`;
    const page = `<!DOCTYPE html><html lang="en"><head><style data-global-app-css>${inlineCss}</style><title>Project Manager | Acme Jobs</title></head>
<BODY><div id="root"></div><script id="vike_pageContext" type="application/json">${pageContext}</script>
<script src="/assets/entries/entry-server-routing.js" type="module" async></script></BODY></html>`;
    expect(page.length).toBeGreaterThan(JS_SHELL_SCAN_CHARS);
    expect(asciiLowercase(truncateToChars(page, JS_SHELL_SCAN_CHARS))).not.toContain('<body');
    expect(htmlSuggestsJsShell(page)).toBe(true);
    expect(htmlSuggestsJsShell(trimWhitespace(page))).toBe(true);
  });

  it('accepts a body-less document with content or without scripts', () => {
    const article = 'Readable fragment text served without a body tag. '.repeat(10);
    const fragment = `<title>Fragment</title><script src=/a.js></script><p>${article}</p>`;
    expect(htmlSuggestsJsShell(fragment)).toBe(false);
    expect(htmlSuggestsJsShell('<ul><li>a</li></ul>')).toBe(false);
    expect(htmlSuggestsJsShell(`{"html":"<script>x</script>"}`)).toBe(false);
    expect(htmlSuggestsJsShell('')).toBe(false);
  });

  it('does not read "vite" inside visible text as a Vite asset', () => {
    // A short rendered page whose French paragraph says "éviter".
    const page = `<!DOCTYPE html><html lang="en"><head><title>Example Domain</title></head><body><p lang="en">This domain is for use in documentation examples without needing permission.</p><p lang="fr">Son utilisation à des fins de test ou de surveillance est à éviter.</p><p>You are invited to read more.</p><a href="https://iana.org/help/example-domains">Learn more</a><script src="/s.js"></script>
</body></html>`;
    expect(htmlSuggestsJsShell(page)).toBe(false);
    expect(isSuccessfulJsShell(200, page)).toBe(false);
  });

  it('accepts a short rendered page with a heading', () => {
    const page = shortServerRenderedPage();
    expect(countOccurrences(page, '<script')).toBeGreaterThanOrEqual(3);
    expect(htmlSuggestsJsShell(page)).toBe(false);
    expect(isSuccessfulJsShell(200, page)).toBe(false);
    expect(htmlSuggestsJsShell(trimWhitespace(page))).toBe(false);
  });

  it('accepts a rendered login card despite its inline config', () => {
    const card = `<img alt="Portal logo" src="/logo.svg"><h1>Log in</h1><p>Choose an account to continue to Example City</p><a href="/central_keycloak/authenticate/">Continue with Portal ID</a><p>Don't have any account? <a href="/signup">Sign up with Portal ID</a></p>`;
    const rendered = loginCardPage(card);
    expect(inlineDataBytes(asciiLowercase(rendered))).toBeGreaterThanOrEqual(
      INLINE_DATA_SHELL_MIN_BYTES,
    );
    expect(htmlSuggestsJsShell(rendered)).toBe(false);
    expect(isSuccessfulJsShell(200, rendered)).toBe(false);

    // The same document before its scripts run still needs a browser.
    const unrendered = loginCardPage('');
    expect(htmlSuggestsJsShell(unrendered)).toBe(true);
    expect(htmlSuggestsJsShell(trimWhitespace(unrendered))).toBe(true);
  });

  it('accepts a rendered zero-results page', () => {
    // "0 results" and a pager under the three scripts a CDN injects.
    const page = `<!DOCTYPE html><html lang="en"><head><script src="https://example.com/cdn-cgi/challenge-platform/scripts/precursor/main.js?ray=a648df4fec340193"></script></head><body><h2 class="find-record-record-count-container">0 results</h2><div id="PageOfFindRecordSearchResultsContainer"><div class="find-record-search-results-pager"><ul class="pagination"><li class="page-item disabled"><a class="page-link" href="javascript:advancedRecordSearchFindRecordStep.changePage(1)">First</a></li><li class="page-item disabled"><a class="page-link" href="javascript:advancedRecordSearchFindRecordStep.changePage(0)">Previous</a></li><li class="page-item active"><a class="page-link" href="javascript:advancedRecordSearchFindRecordStep.changePage(1)">1</a></li><li class="page-item disabled"><a class="page-link" href="javascript:advancedRecordSearchFindRecordStep.changePage(2)">Next</a></li><li class="page-item disabled"><a class="page-link" href="javascript:advancedRecordSearchFindRecordStep.changePage(1)">Last</a></li></ul></div></div>
<script>window.__CF$cv$params={r:'a648df4fec340193',t:'MTc5NjM2Njk3OA=='};(function(){var s=document.createElement('script');s.src='/cdn-cgi/challenge-platform/scripts/precursor/main.js';document.head.appendChild(s);})();</script><script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/vce701823e78c4301a35b7e07294d87301792088814092"></script>
</body></html>`;
    expect(htmlSuggestsJsShell(page)).toBe(false);
    expect(isSuccessfulJsShell(200, page)).toBe(false);

    // The same fragment with the site's own bundles in place of the CDN's scripts
    // and nothing rendered yet is still judged a shell.
    const bundles = `<script src="/js/vendor.js"></script><script src="/js/app.js"></script><script src="/js/search.js"></script>`;
    const unrendered = `<!DOCTYPE html><html><head>${bundles}</head><body><div id="PageOfFindRecordSearchResultsContainer"></div></body></html>`;
    expect(htmlSuggestsJsShell(unrendered)).toBe(true);
  });

  it('accepts a short heading over a sentence', () => {
    expect(visibleBodyChars(SHORT_ERROR_PAGE)).toBeLessThan(HEADED_PAGE_MIN_VISIBLE_CHARS);
    expect(htmlSuggestsJsShell(SHORT_ERROR_PAGE)).toBe(false);
    expect(isSuccessfulJsShell(200, SHORT_ERROR_PAGE)).toBe(false);

    // Under the site's own app bundles, a heading over a link alone is still chrome,
    // not content.
    const navOnly = SHORT_ERROR_PAGE.replace(
      '<p>There was no parcel found for Parcel Key: 0</p>',
      `<p><a href="/login">Login</a></p>`,
    ).replace(
      '</head>',
      `<script src="/js/vendor.js"></script><script src="/js/app.js"></script></head>`,
    );
    expect(navOnly).not.toBe(SHORT_ERROR_PAGE);
    expect(htmlSuggestsJsShell(navOnly)).toBe(true);
  });

  it('does not count commented-out scripts', () => {
    const page = COMMENTED_OUT_SCRIPTS_PAGE;
    expect(countOccurrences(page, '<script')).toBeGreaterThanOrEqual(3);
    expect(countOccurrences(stripHtmlComments(page), '<script')).toBeLessThan(3);
    expect(htmlSuggestsJsShell(page)).toBe(false);
    expect(isSuccessfulJsShell(200, page)).toBe(false);
  });

  it('accepts a short page showing its text whatever it loads', () => {
    const text = 'Parcel 133401 is assessed at 210,500 for the 2026 tax year. '.repeat(10);
    const scripts = `<script src="/js/a.js"></script>`.repeat(4);
    const page = `<html><head>${scripts}</head><body><table><tr><td>${text}</td></tr></table></body></html>`;
    expect(bodyTextLooksSparse(asciiLowercase(page))).toBe(true);
    expect(htmlSuggestsJsShell(page)).toBe(false);

    // The same scripts over a few words of chrome are still a shell.
    const chrome = `<html><head>${scripts}</head><body><nav><a href="/">Home</a> <a href="/help">Help</a></nav><div id="main"></div></body></html>`;
    expect(htmlSuggestsJsShell(chrome)).toBe(true);
  });

  it('accepts short server-rendered pages under third-party scripts', () => {
    // Counting every tag made analytics plus jQuery look like an app's bundles.
    const bodies = [
      `<h1>Oops! Page not found</h1><a href="/">Back to homepage</a>`,
      `<div class="results"><h2>No results found for "PB260643"</h2></div>`,
      `<div class="results"><div class="empty">No records match your search.</div></div>`,
      `<table><thead><tr><th>Parcel</th><th>Owner</th></tr></thead><tbody></tbody></table><div>0 records</div>`,
      `<form method="post"><h1>Sign in</h1><label>Email</label><input name="email"><label>Password</label><input type="password"><button>Sign in</button></form>`,
      `<form id="aspnetForm"><input type="hidden" name="__VIEWSTATE" value="/wEPDwUKLTgy"><span>SMITH JOHN</span><span>12-345-678</span><span>$210,500</span></form>`,
      `<div class="hero"><h1>Coming soon</h1></div>`,
    ];
    for (const body of bodies) {
      const page = shortPage(ANALYTICS_AND_JQUERY, body);
      expect(countOccurrences(page, '<script'), body).toBeGreaterThanOrEqual(3);
      expect(htmlSuggestsJsShell(page), body).toBe(false);
      expect(isSuccessfulJsShell(200, page), body).toBe(false);
      expect(htmlSuggestsJsShell(trimWhitespace(page)), body).toBe(false);
    }
  });

  it('flags framework shells whatever third-party scripts they load', () => {
    const shells = [
      shortPage(
        `<base href="/">`,
        `<app-root><div class="app-loading"><p>Loading...</p></div></app-root><script src="runtime.js" type="module"></script><script src="polyfills.js" type="module"></script><script src="main.js" type="module"></script>`,
      ),
      shortPage(
        `<script src="/assets/vendor.js"></script><script src="/assets/app.js"></script>`,
        '',
      ),
      shortPage(
        `<script src="/_next/static/chunks/webpack.js" defer></script><script src="/_next/static/chunks/framework.js" defer></script><script src="/_next/static/chunks/main.js" defer></script>`,
        `<div id="__next"></div><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{}},"page":"/search"}</script>`,
      ),
      shortPage(
        ANALYTICS_AND_JQUERY,
        `<header><nav><a href="/">Home</a> <a href="/shop">Shop</a></nav></header><main id="content"></main><script src="/static/js/vendor.js"></script><script src="/static/js/main.js"></script><script src="/static/js/runtime.js"></script>`,
      ),
    ];
    for (const page of shells) {
      expect(htmlSuggestsJsShell(page), page).toBe(true);
    }
  });

  it('counts only scripts that can render the page', () => {
    const lower =
      `<script src="/app.js"></script><script type="module" src="/main.js"></script>` +
      `<script>window.__app = boot();</script>` +
      `<script src="/legacy.js" nomodule></script><script type="application/ld+json">{}</script>` +
      `<script type="application/json">{}</script><script></script>` +
      `<script src="https://www.googletagmanager.com/gtm.js"></script><script>window.datalayer=[];</script>` +
      `<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script><script src="/js/jquery-3.7.1.min.js"></script>`;
    expect(appScriptCount(lower)).toBe(3);

    // Whitespace around `=` is valid HTML: these are still the site's bundles.
    const spaced =
      `<script src = "/js/vendor.js"></script><script src ="/js/app.js"></script>` +
      `<script type="module" src=  '/js/main.js'></script>`;
    expect(appScriptCount(spaced)).toBe(3);
    const spacedShell = `<html><head>${spaced}</head><body><my-portal></my-portal><nav>${`<a href="/x">Section link</a> `.repeat(25)}</nav></body></html>`;
    const visible = visibleBodyChars(spacedShell);
    expect(visible).toBeGreaterThanOrEqual(SPARSE_BODY_MAX_VISIBLE_CHARS);
    expect(visible).toBeLessThan(SHORT_MARKUP_SHELL_MAX_VISIBLE_CHARS);
    expect(htmlSuggestsJsShell(spacedShell)).toBe(true);
  });

  it('counts an unclosed script and stops at the end of the markup', () => {
    expect(appScriptCount('<script src="/a.js">')).toBe(1);
    expect(appScriptCount('<script src="/a.js"')).toBe(1);
    expect(appScriptCount('<script>boot()')).toBe(0);
  });

  it('flags a brand heading over an empty app', () => {
    const scripts = `<script src="/bundle.js"></script>`.repeat(3);
    const page = `<html><head>${scripts}</head><body><header><h1>Acme</h1></header><div id="main"></div></body></html>`;
    expect(htmlSuggestsJsShell(page)).toBe(true);
  });

  it('flags a Vite asset tag on a sparse page', () => {
    for (const tag of [
      `<script type="module" src="/@vite/client"></script>`,
      `<link rel="modulepreload" href="/assets/vite-preload.js">`,
    ]) {
      const page = `<html><head>${tag}</head><body><div id="main"></div></body></html>`;
      expect(htmlSuggestsJsShell(page), tag).toBe(true);
    }
    const inviteHost = `<html><head><link rel="stylesheet" href="https://invite.example.com/a.css"></head><body><div id="main"></div></body></html>`;
    expect(htmlSuggestsJsShell(inviteHost)).toBe(false);
  });

  it('accepts an empty mount node on a server-rendered page', () => {
    const article = 'Server rendered article text that a reader can see. '.repeat(120);
    const page = `<html><body><main><article><p>${article}</p></article></main><div id="root"></div></body></html>`;
    expect(htmlSuggestsJsShell(page)).toBe(false);
  });

  it('recognises empty mount node variants', () => {
    const inlineCss = 'a{b:c}'.repeat(2_000);
    for (const mount of [
      `<div id="root"></div>`,
      `<div class="app" id='app'>  </div>`,
      `<div id="__next"></div>`,
      '<div id=root></div>',
      '<div id=app class=x></div>',
      '<app-root></app-root>',
    ]) {
      const page = `<html><body><style>${inlineCss}</style>${mount}</body></html>`;
      expect(htmlSuggestsJsShell(page), mount).toBe(true);
    }
    for (const notAMount of [
      `<div id="app-footer"></div>`,
      `<div id="rooted"></div>`,
      `<div data-id="root"></div>`,
      `<div data-id="root" id="sidebar"></div>`,
      '<div id=app-footer></div>',
    ]) {
      const page = `<html><body><style>${inlineCss}</style><p>Short server-rendered page.</p>${notAMount}</body></html>`;
      expect(htmlSuggestsJsShell(page), notAMount).toBe(false);
    }
    const filled = `<html><body><style>${inlineCss}</style><div id="root"><p>hello</p></div></body></html>`;
    expect(htmlSuggestsJsShell(filled)).toBe(false);
  });
});

describe('stripHtmlComments', () => {
  it('removes closed comments and keeps an unclosed one', () => {
    expect(stripHtmlComments('a<!-- b -->c<!--d-->e')).toBe('ace');
    expect(stripHtmlComments('a<!-- b')).toBe('a<!-- b');
    expect(stripHtmlComments('a<!-- b -->c<!-- d')).toBe('ac<!-- d');
    expect(stripHtmlComments('plain')).toBe('plain');
  });
});

describe('bodyTextLooksSparse', () => {
  it('measures the body markup in bytes, with whitespace as one byte each', () => {
    // 1,700 three-byte characters are 5,100 bytes: over the limit though under it in UTF-16 units.
    expect(bodyTextLooksSparse(`<body>${'情'.repeat(1_700)}</body>`)).toBe(false);
    expect(bodyTextLooksSparse(`<body>${'a'.repeat(1_700)}</body>`)).toBe(true);
    // 1,700 ideographic spaces (three bytes each) count as 1,700 one-byte spaces.
    expect(bodyTextLooksSparse(`<body>${'\u3000'.repeat(1_700)}</body>`)).toBe(true);
    const html = `<body>${'\u3000'.repeat(1_700)}</body>`;
    expect(utf8ByteLength(html)).toBeGreaterThan(5_000);
  });

  it('counts each <script and <div as one byte more', () => {
    const justUnder = `<body>${'a'.repeat(4_975)}<div></div></body>`;
    expect(utf8ByteLength(justUnder)).toBe(4_999);
    expect(bodyTextLooksSparse(justUnder)).toBe(false);
    expect(bodyTextLooksSparse(`<body>${'a'.repeat(4_974)}<div></div></body>`)).toBe(true);
  });
});
