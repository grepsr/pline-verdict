// JavaScript-shell and partial-render detection.
//
// The constants and helpers exported below, other than `htmlSuggestsJsShell` and
// `htmlSuggestsPartialRender`, are exported for the tests only. The package's public
// API is what `src/index.ts` exports.

import { extractionFindsNoOwnText } from './extraction.js';
import { unicodeRegex } from '../support/unicode-regex.js';
import {
  asciiLowercase,
  countOccurrences,
  indexOfAsciiCaseInsensitive,
  isUnicodeWhitespace,
  trimWhitespace,
  trimWhitespaceStart,
  truncateToChars,
  utf8ByteLength,
  visibleTextLen,
} from '../support/text.js';

/** The shell check reads this many leading characters (or as many past `<body`). */
const JS_SHELL_SCAN_CHARS = 262_144;
/**
 * An empty mount node with less visible text than this is an unrendered SPA,
 * however much inline CSS, JSON or SVG surrounds it.
 */
const EMPTY_MOUNT_SHELL_MAX_VISIBLE_CHARS = 1_500;
/**
 * A body showing less text than this is sparse however much markup carries it:
 * inline config, SVG and empty layout `<div>`s defeat the raw-length check.
 */
export const SPARSE_BODY_MAX_VISIBLE_CHARS = 200;
/** A sparse body with at least this much inline data has its content in a script. */
export const INLINE_DATA_SHELL_MIN_BYTES = 2_000;
/** A short body showing at least this much text has rendered, whatever scripts it loads. */
export const SHORT_MARKUP_SHELL_MAX_VISIBLE_CHARS = 500;
/** A body-less document with less visible text than this, outside its scripts, is a stub. */
const BODYLESS_SHELL_MAX_VISIBLE_CHARS = 200;
/**
 * A body this long that also shows a heading is a short server-rendered page,
 * however many scripts it loads.
 */
export const HEADED_PAGE_MIN_VISIBLE_CHARS = 100;
/** Raw body markup shorter than this (bytes) is short enough to be a bare app shell. */
const SPARSE_BODY_MARKUP_MAX_BYTES = 5_000;
/** This many scripts that could render the page make it script-heavy. */
const SCRIPT_HEAVY_MIN_APP_SCRIPTS = 3;

/** Element ids frameworks mount their app on: React/Vite, Vue, Next.js, Nuxt, Svelte. */
const SPA_MOUNT_IDS = 'root|app|__next|__nuxt|svelte';

const SCRIPT_OPEN = '<script';
const SCRIPT_CLOSE = '</script>';

/**
 * An empty `<div>` whose `id` attribute (not `data-id`) is exactly a known SPA
 * mount ID, or an empty Angular `<app-root>`.
 */
const EMPTY_MOUNT_NODE = unicodeRegex(
  String.raw`<div\b[^>]*\sid\s*=\s*(?:"(?:${SPA_MOUNT_IDS})"[^>]*|'(?:${SPA_MOUNT_IDS})'[^>]*|(?:${SPA_MOUNT_IDS})(?:\s[^>]*)?)>\s*</div>|<app-root\b[^>]*>\s*</app-root>`,
);

const INLINE_DATA_LITERAL = unicodeRegex(
  String.raw`=\s*[\[{]|json\.parse\(|type\s*=\s*["']?application/json`,
);

/**
 * A `src` attribute, with any whitespace HTML allows around its `=` (`src = "/app.js"`),
 * and not a `data-src` placeholder.
 */
const SCRIPT_SRC_ATTRIBUTE = unicodeRegex(String.raw`\ssrc\s*=`);

const SCRIPT_TYPE = unicodeRegex(String.raw`\stype\s*=\s*["']?([^"'\s>]+)`);

const RENDERING_SCRIPT_TYPES: readonly string[] = [
  'module',
  'text/javascript',
  'application/javascript',
];

/** External scripts that never render a page's content. */
const NON_RENDERING_SCRIPT_SRC = unicodeRegex(
  // Analytics, tag managers and ad tags.
  String.raw`googletagmanager\.|google-analytics\.|googleadservices\.|doubleclick\.|` +
    String.raw`googlesyndication\.|/gtag/js|hotjar\.|clarity\.ms|facebook\.net|` +
    String.raw`connect\.facebook|segment\.(?:com|io)|newrelic\.|nr-data\.|matomo|piwik|` +
    String.raw`plausible\.io|mixpanel|fullstory|quantserve|scorecardresearch|criteo|` +
    String.raw`taboola|outbrain|bat\.bing|snap\.licdn|ads-twitter|analytics\.tiktok|` +
    String.raw`hs-scripts|hs-analytics|hsforms|` +
    // CDN and bot-management injections.
    String.raw`/cdn-cgi/|cloudflareinsights|` +
    // Consent, chat, accessibility and CAPTCHA widgets.
    String.raw`onetrust|cookielaw|cookiebot|consentmanager|usercentrics|termly|` +
    String.raw`intercom|zdassets|zendesk|livechatinc|tawk\.to|crisp\.chat|drift\.com|` +
    String.raw`userway|accessibe|docaccess|recaptcha|hcaptcha|` +
    // Libraries and third-party polyfill services. A framework's own
    // `polyfills.js` (Angular's) is one of its bundles, so it still counts.
    String.raw`jquery|polyfill\.io|polyfill-fastly`,
);

/** Inline snippets that only configure analytics, ads or bot telemetry. */
const NON_RENDERING_INLINE_SCRIPT = unicodeRegex(
  String.raw`^(?:\(function\s*\(\)\s*\{\s*)?(?:window\.)?(?:` +
    String.raw`datalayer|gtag\s*\(|_gaq|ga\s*\(|ga\.|fbq\s*\(|!function\s*\(f,\s*b,\s*e,\s*v|` +
    String.raw`_paq|_hsq|hj\s*\(|\(function\s*\(h,\s*o,\s*t,\s*j|clarity|nreum|` +
    String.raw`googletag|adsbygoogle|_linkedin|twq\s*\(|ttq\.|__cf\$cv\$params|` +
    String.raw`var\s+_gaq|var\s+_paq|var\s+googletag` +
    String.raw`)`,
);

/** An `<h1>`-`<h6>` whose content starts with text, possibly inside inline tags. */
const HEADING_WITH_TEXT = unicodeRegex(String.raw`<h[1-6]\b[^>]*>(?:\s*<[^>]+>)*\s*[^<\s]`);

/**
 * A `<p>` that opens with text of its own, not a link or other tag: a sentence, not
 * a nav entry such as `<p><a href="/login">Login</a></p>`.
 */
const PARAGRAPH_WITH_TEXT = unicodeRegex(String.raw`<p\b[^>]*>\s*[^<\s]`);

/**
 * A `<script>` or `<link>` tag naming Vite (`/@vite/client`, `data-vite-dev-id`).
 * Matching the bare word would flag visible text such as French "éviter" or "invite".
 */
const VITE_ASSET_TAG = unicodeRegex(String.raw`<(?:script|link)\b[^>]*\bvite\b[^>]*>`);

/**
 * Whether the HTML is an application shell that still needs JavaScript to show
 * its content: an empty mount node, a body with almost no text under the site's
 * own script bundles, or content carried as inline data for a script to render.
 *
 * Pass the body as fetched; leading and trailing whitespace is the caller's to
 * trim (`checkScrapeValidity` does).
 */
export function htmlSuggestsJsShell(html: string): boolean {
  const scan = truncateToChars(html, JS_SHELL_SCAN_CHARS);
  let lowerScan = asciiLowercase(scan);
  if (!lowerScan.includes('<body')) {
    const wholeDocument = scan.length === html.length;
    if (wholeDocument) {
      return bodylessScriptShell(lowerScan);
    }
    // An oversized `<head>` (inlined CSS frameworks run to hundreds of KB) pushed
    // the body past the scan window: judge the body itself, not the head.
    const bodyIndex = indexOfAsciiCaseInsensitive(html, '<body');
    if (bodyIndex === -1) {
      return false;
    }
    lowerScan = asciiLowercase(truncateToChars(html.slice(bodyIndex), JS_SHELL_SCAN_CHARS));
  }
  // Commented-out markup is not on the page: a disabled analytics `<script>` must not
  // make a server-rendered page look script-heavy.
  const lower = stripHtmlComments(lowerScan);
  const bodyStart = lower.indexOf('<body');
  if (bodyStart === -1) {
    return false;
  }
  const body = lower.slice(bodyStart);
  const bodyVisibleChars = visibleTextLen(body);
  if (EMPTY_MOUNT_NODE.test(body) && bodyVisibleChars < EMPTY_MOUNT_SHELL_MAX_VISIBLE_CHARS) {
    return true;
  }
  const closedBody = lower.includes('</body>');
  // A page showing its own headline and some text has rendered, so its script
  // count says nothing. A heading over a paragraph of text has rendered however
  // short both are (an error page: "Error" over one sentence).
  const showsRenderedHeading =
    HEADING_WITH_TEXT.test(body) &&
    (bodyVisibleChars >= HEADED_PAGE_MIN_VISIBLE_CHARS || PARAGRAPH_WITH_TEXT.test(body));
  const scriptHeavy =
    !showsRenderedHeading &&
    (VITE_ASSET_TAG.test(lower) || appScriptCount(lower) >= SCRIPT_HEAVY_MIN_APP_SCRIPTS);
  // Short markup alone is not a shell: a plain page that shows its text has rendered,
  // however many scripts it loads.
  if (
    closedBody &&
    bodyTextLooksSparse(lower) &&
    bodyVisibleChars < SHORT_MARKUP_SHELL_MAX_VISIBLE_CHARS &&
    (scriptHeavy ||
      lower.includes('id="root"') ||
      lower.includes('id="app"') ||
      lower.includes('__next'))
  ) {
    return true;
  }
  // Heavy markup (loader `<div>`s, inline config) defeats the raw-length check, so a
  // page is also judged by the text it shows: script-heavy, or carrying its content
  // as an inline data literal for a script to render. A page already showing its
  // headline has rendered, so inline config it carries is not unrendered content.
  const sparseBody = closedBody && bodyVisibleChars < SPARSE_BODY_MAX_VISIBLE_CHARS;
  const carriesUnrenderedData =
    !showsRenderedHeading && inlineDataBytes(lower) >= INLINE_DATA_SHELL_MIN_BYTES;
  if (sparseBody && (scriptHeavy || carriesUnrenderedData)) {
    return true;
  }
  // Second opinion for sparse pages the markup rules above cannot place (a custom
  // element mount, one or two scripts, only nav and footer chrome): ask a content
  // extractor whether the body says anything beyond the page's own title.
  return sparseBody && lower.includes(SCRIPT_OPEN) && extractionFindsNoOwnText(html);
}

/**
 * Bytes of inline `<script>` blocks that hold a data literal (`= [`, `= {`,
 * `JSON.parse(`, `type="application/json"`). External scripts and JSON-LD
 * metadata are not content waiting to be rendered.
 */
export function inlineDataBytes(lower: string): number {
  let total = 0;
  let cursor = lower.indexOf(SCRIPT_OPEN);
  while (cursor !== -1) {
    const end = lower.indexOf(SCRIPT_CLOSE, cursor);
    if (end === -1) {
      break;
    }
    const block = lower.slice(cursor, end);
    const openTagEnd = block.indexOf('>');
    const openTag = openTagEnd === -1 ? block : block.slice(0, openTagEnd);
    if (
      !openTag.includes(' src=') &&
      !openTag.includes('ld+json') &&
      INLINE_DATA_LITERAL.test(block)
    ) {
      total += utf8ByteLength(block);
    }
    cursor = lower.indexOf(SCRIPT_OPEN, end + SCRIPT_CLOSE.length);
  }
  return total;
}

/**
 * A document with no `<body>` at all whose markup is only scripts: a bootstrap or
 * redirect stub (for example a login-jump page) with nothing to read until it runs.
 */
function bodylessScriptShell(lower: string): boolean {
  return (
    trimWhitespaceStart(lower).startsWith('<') &&
    lower.includes(SCRIPT_OPEN) &&
    visibleTextLen(lower) < BODYLESS_SHELL_MAX_VISIBLE_CHARS
  );
}

/**
 * Scripts that could render the page: the site's own bundles and inline code. Analytics,
 * tag managers, consent and chat widgets, CDN and bot-telemetry injections, libraries
 * such as jQuery, data blocks (`application/json`, JSON-LD) and empty tags render nothing,
 * so a short server-rendered page loading only those is not an app shell. The Google
 * Analytics snippet alone is two tags, so counting every tag made any short page that
 * used it plus one library look script-heavy.
 */
export function appScriptCount(lower: string): number {
  let count = 0;
  let cursor = lower.indexOf(SCRIPT_OPEN);
  while (cursor !== -1) {
    const openTagClose = lower.indexOf('>', cursor);
    const openTagEnd = openTagClose === -1 ? lower.length : openTagClose + 1;
    const openTag = lower.slice(cursor, openTagEnd);
    const close = lower.indexOf(SCRIPT_CLOSE, openTagEnd);
    const inline = close === -1 ? '' : lower.slice(openTagEnd, close);
    if (scriptCanRenderPage(openTag, inline)) {
      count += 1;
    }
    cursor = lower.indexOf(SCRIPT_OPEN, close === -1 ? openTagEnd : close + SCRIPT_CLOSE.length);
  }
  return count;
}

function scriptCanRenderPage(openTag: string, inline: string): boolean {
  const scriptType = SCRIPT_TYPE.exec(openTag)?.[1];
  if (scriptType !== undefined && !RENDERING_SCRIPT_TYPES.includes(scriptType)) {
    return false;
  }
  if (openTag.includes('nomodule')) {
    return false;
  }
  if (SCRIPT_SRC_ATTRIBUTE.test(openTag)) {
    return !NON_RENDERING_SCRIPT_SRC.test(openTag);
  }
  const code = trimWhitespace(inline);
  return code.length > 0 && !NON_RENDERING_INLINE_SCRIPT.test(code);
}

/**
 * The markup with every closed `<!-- … -->` comment removed. An unclosed comment is
 * left as it is.
 */
export function stripHtmlComments(markup: string): string {
  const OPEN = '<!--';
  const CLOSE = '-->';
  const kept: string[] = [];
  let cursor = 0;
  for (;;) {
    const start = markup.indexOf(OPEN, cursor);
    if (start === -1) {
      break;
    }
    const end = markup.indexOf(CLOSE, start + OPEN.length);
    if (end === -1) {
      break;
    }
    kept.push(markup.slice(cursor, start));
    cursor = end + CLOSE.length;
  }
  if (cursor === 0) {
    return markup;
  }
  kept.push(markup.slice(cursor));
  return kept.join('');
}

/**
 * Whether the raw body markup is short, measured this way: every whitespace character is replaced by a one-byte space, and a space is
 * added before each `<script` and `<div`, before the UTF-8 length is compared.
 */
export function bodyTextLooksSparse(lower: string): boolean {
  const bodyStart = Math.max(lower.indexOf('<body'), 0);
  const body = bodyStart === 0 ? lower : lower.slice(bodyStart);
  let bytesSavedByWhitespace = 0;
  for (let index = 0; index < body.length; index += 1) {
    const codeUnit = body.charCodeAt(index);
    if (codeUnit > 0x7f && isUnicodeWhitespace(codeUnit)) {
      // Replaced by a one-byte space: U+0085 and U+00A0 are two bytes, the rest three.
      bytesSavedByWhitespace += codeUnit < 0x800 ? 1 : 2;
    }
  }
  const normalizedBytes =
    utf8ByteLength(body) -
    bytesSavedByWhitespace +
    countOccurrences(body, SCRIPT_OPEN) +
    countOccurrences(body, '<div');
  return normalizedBytes < SPARSE_BODY_MARKUP_MAX_BYTES;
}

/** The partial-render check reads this many leading characters. */
const PARTIAL_RENDER_SCAN_CHARS = 1_048_576;
/** Below this much embedded state there is nothing meaningful left to paint. */
const PARTIAL_RENDER_MIN_STATE_BYTES = 20_000;
/** Pages showing more text than this are treated as rendered whatever their state size. */
const PARTIAL_RENDER_MAX_VISIBLE_CHARS = 8_000;
/** Visible text must be under a third of the embedded state to count as a shortfall. */
const PARTIAL_RENDER_STATE_RATIO = 3;
const EMBEDDED_STATE_MARKERS: readonly string[] = [
  '__next_data__',
  '__nuxt__',
  '__pinia_initial_state__',
  '__apollo_state__',
  '__initial_state__',
  '__preloaded_state__',
  '__redux_state__',
  '__remixcontext',
  '__sveltekit',
  '__staticrouterhydrationdata',
  'window.__data',
];

/**
 * Server-rendered skeleton with a large hydration payload and little visible
 * text: the framework has not run its client render yet.
 */
export function htmlSuggestsPartialRender(html: string): boolean {
  const lower = asciiLowercase(truncateToChars(html, PARTIAL_RENDER_SCAN_CHARS));
  const bodyStart = lower.indexOf('<body');
  if (bodyStart === -1) {
    return false;
  }
  const stateBytes = embeddedStateBytes(lower);
  if (stateBytes < PARTIAL_RENDER_MIN_STATE_BYTES) {
    return false;
  }
  const visible = visibleTextLen(lower.slice(bodyStart));
  return (
    visible < PARTIAL_RENDER_MAX_VISIBLE_CHARS && visible * PARTIAL_RENDER_STATE_RATIO < stateBytes
  );
}

function embeddedStateBytes(lower: string): number {
  let total = 0;
  let cursor = lower.indexOf(SCRIPT_OPEN);
  while (cursor !== -1) {
    const end = lower.indexOf(SCRIPT_CLOSE, cursor);
    if (end === -1) {
      break;
    }
    const block = lower.slice(cursor, end);
    if (EMBEDDED_STATE_MARKERS.some((marker) => block.includes(marker))) {
      total += utf8ByteLength(block);
    }
    cursor = lower.indexOf(SCRIPT_OPEN, end + SCRIPT_CLOSE.length);
  }
  return total;
}
