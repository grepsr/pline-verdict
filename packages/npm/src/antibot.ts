// Anti-bot detection: WAF, CAPTCHA and challenge pages, and statuses a WAF answers with.

import { resolveOptions, type ValidityOptions } from './support/options.js';
import { unicodeRegex, unicodeRegexAnyOf } from './support/unicode-regex.js';
import {
  asciiLowercase,
  isBlank,
  truncateToChars,
  utf8ByteLength,
  visibleTextLen,
} from './support/text.js';

/** Statuses a WAF answers with when it refuses a request. */
const ANTI_BOT_STATUSES: readonly number[] = [403, 418, 429, 503];
/** Redirect statuses whose final URL is checked against known challenge endpoints. */
const ANTI_BOT_REDIRECT_STATUSES: readonly number[] = [301, 302, 303, 307, 308];

/** A CAPTCHA wall is a small page: a widget on a page larger than this is a form on a real page. */
const WIDGET_CAPTCHA_MAX_BLOCK_SIZE = 65_536;
/** A CAPTCHA widget on a page showing more text than this is a site's own form, not a wall. */
const WIDGET_CAPTCHA_WALL_MAX_VISIBLE_CHARS = 600;
/**
 * A loader script that also runs on the real pages it protects is passive, not a
 * challenge, on a 2xx page showing at least this much text.
 */
const PASSIVE_LOADER_MAX_VISIBLE_CHARS = 500;

/** On a 2xx page larger than this (bytes), a marker that is not explicit about blocking is ignored. */
const REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS = 100_000;

/** Block signatures are searched for in this many leading characters of the HTML. */
const ANTI_BOT_HTML_PREFIX_CHARS = 262_144;
/** A challenge URL on a 2xx page this large (bytes) or smaller marks a block page. */
const CHALLENGE_URL_PAGE_MAX_BYTES = 80_000;
/** An "enable JavaScript and retry" page is smaller than this (bytes). */
const ENABLE_JS_RETRY_PAGE_MAX_BYTES = 100_000;

/** A challenge or denial page, recognised by any one of its patterns. */
interface ChallengeSignature {
  readonly pattern: RegExp;
  /**
   * Its loader script also runs on the real pages it protects, so a match on a 2xx
   * page that shows its own text is passive, not a challenge.
   */
  readonly loaderRunsOnRealPages: boolean;
}

function signature(patterns: readonly string[], loaderRunsOnRealPages = false): ChallengeSignature {
  return { pattern: unicodeRegexAnyOf(patterns, true), loaderRunsOnRealPages };
}

/** Challenge and denial pages, each recognised by its own set of markers. */
const CHALLENGE_SIGNATURES: readonly ChallengeSignature[] = [
  signature([
    String.raw`window\._cf_chl_opt`,
    String.raw`<title>\s*Just a moment\.\.\.\s*</title>`,
    String.raw`id=["']challenge-form["']`,
    String.raw`cf-browser-verification`,
    String.raw`__cf_chl_jschl_tk__`,
    String.raw`cf_chl_managed_tk`,
    // A firewall rule's block page.
    String.raw`used\s+Cloudflare\s+to\s+restrict\s+access`,
  ]),
  signature([
    String.raw`sec-cpt-if`,
    String.raw`sec-if-cpt-container`,
    String.raw`\bbm-verify=`,
    String.raw`scf-akamai-protected-by`,
    String.raw`/_sec/cp_challenge/`,
    // The edge reference id (`18.9c2f1402.1733300000.1a2b3c`), not any
    // "Reference #" a support or order page shows.
    String.raw`Reference\s+#\s*\d+\.[0-9a-f]+\.\d+\.[0-9a-f]+`,
    // The whole title, not an article titled "Access Denied: …".
    String.raw`<title>\s*Access\s+Denied\s*</title>`,
    String.raw`The requested URL was rejected`,
    String.raw`your request was denied`,
  ]),
  signature([
    String.raw`dd-captcha-container`,
    String.raw`Access\s+is\s+temporarily\s+restricted`,
    String.raw`We\s+detected\s+unusual\s+activity\s+from\s+your\s+device\s+or\s+network`,
    String.raw`Automated\s*\(bot\)\s*activity`,
  ]),
  signature([String.raw`px-captcha`]),
  signature([
    String.raw`_Incapsula_Resource\?SWKMTFSR`,
    String.raw`Incapsula incident ID`,
    String.raw`visid_incap_`,
  ]),
  signature(
    [
      String.raw`window\.KPSDK`,
      String.raw`x-kpsdk-`,
      String.raw`/149e9513-[^"'<>\s]*/ips\.js`,
      String.raw`/149e9513-[0-9a-f]{4}/`,
    ],
    true,
  ),
  signature(
    [
      String.raw`token\.awswaf\.com`,
      String.raw`captcha\.awswaf\.com`,
      String.raw`AwsWafIntegration`,
      String.raw`AwsWafCaptcha`,
    ],
    true,
  ),
  signature([String.raw`/TSPD/`], true),
  // An interstitial whose head holds only this loader script, over a large
  // obfuscated body, served as 200.
  signature([
    String.raw`<head>\s*<script[^>]*/\.humbucker/clients/browser\.js\?client=hb-challenge[^>]*>\s*</script>\s*</head>`,
  ]),
  signature([String.raw`rbzid=`, String.raw`_rbzid`]),
  signature([String.raw`sucuri_cloudproxy`, String.raw`cloudproxy\.sucuri\.net`]),
  signature([
    String.raw`Your\s+access\s+to\s+this\s+site\s+has\s+been\s+limited\s+by\s+the\s+site\s+owner`,
    String.raw`generated\s+by\s+Wordfence`,
  ]),
  // A JavaScript challenge interstitial served from a `/_fs-ch-<token>/` path.
  signature([
    String.raw`<title>\s*Client\s+Challenge\s*</title>`,
    String.raw`/_fs-ch-[A-Za-z0-9_-]+/`,
  ]),
  signature([
    String.raw`/errors/validateCaptcha`,
    String.raw`captcha/Captcha_`,
    String.raw`action=["']\/errors\/validateCaptcha`,
  ]),
];

/** Text and elements of an image CAPTCHA page. */
const IMAGE_CAPTCHA_MARKER = unicodeRegexAnyOf(
  [
    String.raw`This\s+question\s+is\s+for\s+testing\s+whether\s+you\s+are\s+a\s+human\s+visitor`,
    String.raw`id=["']captcha_audio["']`,
  ],
  true,
);

/** The loader script an image CAPTCHA page carries. */
const IMAGE_CAPTCHA_LOADER = unicodeRegex(String.raw`(?i)/TSPD/`);

/** Exported for tests: wording that marks a matched signature as an explicit block. */
export const EXPLICIT_BLOCK = unicodeRegex(
  String.raw`(?i)captcha|challenge|access\s+denied|access\s+is\s+temporarily\s+restricted|we\s+detected\s+unusual\s+activity|automated\s*\(bot\)\s*activity|request(?:ed)?\s+(?:was\s+)?(?:denied|rejected)|verify\s+human|incident\s+id|validatecaptcha|cf_chl|challenge-form|sec-(?:if-)?cpt|bm-verify|_incapsula_resource|px-captcha|dd-captcha-container|awswaf`,
);

/** A challenge endpoint linked from a block page or reached by a redirect. */
const CHALLENGE_URL = unicodeRegex(
  String.raw`(?i)(?:geo\.)?captcha-delivery\.com/(?:captcha|interstitial)[/?]`,
);

/** What the page around a challenge URL holds when the page is the block itself. */
const CHALLENGE_URL_PAGE_MARKER = unicodeRegex(
  String.raw`(?i)dd-captcha-container|please[^<]{0,80}verify[^<]{0,80}human|datadome\s+device\s+check|ct\.captcha-delivery\.com/i\.js|var\s+dd\s*=`,
);

/** Challenge endpoints a redirect can end on. */
const CHALLENGE_REDIRECT_URLS: readonly RegExp[] = [
  CHALLENGE_URL,
  unicodeRegex(String.raw`(?i)/_sec/cp_challenge|sec-(?:if-)?cpt|bm-verify`),
  unicodeRegex(String.raw`(?i)x-kpsdk-|/149e9513-[^"'<>\s]*/ips\.js|/149e9513-[0-9a-f]{4}/`),
];

/** CAPTCHA widgets a wall can be built around. */
const CAPTCHA_WIDGETS: readonly RegExp[] = [
  unicodeRegex(String.raw`(?i)g-recaptcha|recaptcha/(?:api|enterprise)\.js`),
  unicodeRegex(String.raw`(?i)h-captcha|hcaptcha\.com/1/api\.js`),
  unicodeRegex(String.raw`(?i)arkoselabs\.com|funcaptcha`),
];

/** Text a CAPTCHA wall puts beside its widget. */
const CAPTCHA_WALL_PROMPT = unicodeRegex(
  String.raw`(?i)verify\s+(?:that\s+)?you\s+are\s+(?:a\s+)?human|` +
    String.raw`verify\s+(?:that\s+)?you(?:'|’)re\s+(?:a\s+)?human|` +
    String.raw`confirm\s+(?:that\s+)?you\s+are\s+(?:a\s+)?human|` +
    String.raw`prove\s+you(?:'|’)re\s+(?:a\s+)?human|are\s+you\s+a\s+robot|` +
    String.raw`security\s+check|unusual\s+(?:traffic|activity)|one\s+more\s+step|` +
    String.raw`complete\s+the\s+(?:captcha|challenge)`,
);

function is2xx(httpStatus: number | null): boolean {
  return httpStatus !== null && httpStatus >= 200 && httpStatus < 300;
}

function isAntiBotStatus(httpStatus: number | null): boolean {
  return httpStatus !== null && ANTI_BOT_STATUSES.includes(httpStatus);
}

/**
 * Whether the page is an image CAPTCHA. Its help text and audio id alone also appear
 * on ordinary forms, so the page's loader script must be there too. Checked apart from
 * the signatures because that loader is a passive marker on large pages, and this
 * page's inline base64 audio and image make it large.
 */
function isImageCaptchaPage(snippet: string): boolean {
  return IMAGE_CAPTCHA_LOADER.test(snippet) && IMAGE_CAPTCHA_MARKER.test(snippet);
}

function visibleBodyChars(html: string): number {
  const lower = asciiLowercase(html);
  const bodyStart = lower.indexOf('<body');
  return visibleTextLen(bodyStart === -1 ? lower : lower.slice(bodyStart));
}

/**
 * A small page whose content is a CAPTCHA widget and a prompt to prove you are human.
 * The same widget on a site's own contact or login form is not a wall: those pages are
 * larger, show more text, or carry no such prompt.
 */
function isCaptchaWall(htmlTotalBytes: number, snippet: string): boolean {
  return (
    htmlTotalBytes <= WIDGET_CAPTCHA_MAX_BLOCK_SIZE &&
    CAPTCHA_WALL_PROMPT.test(snippet) &&
    CAPTCHA_WIDGETS.some((widget) => widget.test(snippet)) &&
    visibleBodyChars(snippet) < WIDGET_CAPTCHA_WALL_MAX_VISIBLE_CHARS
  );
}

/**
 * A signature whose loader also runs on real pages, matched on a 2xx page that shows
 * its own text: the page was served, not challenged.
 */
function isPassiveLoaderOnRealPage(
  matched: ChallengeSignature,
  httpStatus: number | null,
  snippet: string,
): boolean {
  return (
    matched.loaderRunsOnRealPages &&
    is2xx(httpStatus) &&
    visibleBodyChars(snippet) >= PASSIVE_LOADER_MAX_VISIBLE_CHARS
  );
}

function isEmpty2xxSoftblock(httpStatus: number | null, html: string): boolean {
  return is2xx(httpStatus) && isBlank(html);
}

function isEnableJavaScriptRetryPage(html: string, htmlTotalBytes: number): boolean {
  return (
    htmlTotalBytes < ENABLE_JS_RETRY_PAGE_MAX_BYTES &&
    html.includes('SG_REL') &&
    html.includes('/httpservice/retry/enablejs')
  );
}

function canInspectAntibotStatusBody(
  html: string,
  htmlTotalBytes: number,
  statusBypassMinBytes: number,
): boolean {
  return !isBlank(html) && htmlTotalBytes >= statusBypassMinBytes;
}

function isPassiveMarkerOnSubstantialContent(
  httpStatus: number | null,
  htmlTotalBytes: number,
  matched: string,
): boolean {
  const isSubstantial2xxContent =
    is2xx(httpStatus) && htmlTotalBytes > REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS;
  return isSubstantial2xxContent && !EXPLICIT_BLOCK.test(matched);
}

function isChallengeUrlBlockPage(
  httpStatus: number | null,
  htmlTotalBytes: number,
  snippet: string,
): boolean {
  if (!CHALLENGE_URL.test(snippet)) {
    return false;
  }
  if (isAntiBotStatus(httpStatus)) {
    return true;
  }
  return htmlTotalBytes <= CHALLENGE_URL_PAGE_MAX_BYTES && CHALLENGE_URL_PAGE_MARKER.test(snippet);
}

/**
 * Whether the response is an anti-bot block rather than the requested page: a status a
 * WAF answers with, an empty 2xx body, or a known challenge or denial page.
 * `httpStatus` may be `null` when it is unknown; status-dependent rules are then
 * skipped.
 */
export function isAntibotResponse(
  httpStatus: number | null,
  html: string,
  options?: ValidityOptions,
): boolean {
  const statusBypassMinBytes = resolveOptions(options).antibotStatusBypassMinBytes;
  const htmlTotalBytes = utf8ByteLength(html);
  // A blocking status on a body too small to judge is a block whatever the body says.
  if (
    isAntiBotStatus(httpStatus) &&
    !canInspectAntibotStatusBody(html, htmlTotalBytes, statusBypassMinBytes)
  ) {
    return true;
  }
  if (isEmpty2xxSoftblock(httpStatus, html) || isEnableJavaScriptRetryPage(html, htmlTotalBytes)) {
    return true;
  }
  if (html.length === 0) {
    return false;
  }
  const snippet = truncateToChars(html, ANTI_BOT_HTML_PREFIX_CHARS);
  if (isChallengeUrlBlockPage(httpStatus, htmlTotalBytes, snippet) || isImageCaptchaPage(snippet)) {
    return true;
  }
  const matchesChallengePage = CHALLENGE_SIGNATURES.some((candidate) => {
    const match = candidate.pattern.exec(snippet);
    return (
      match !== null &&
      !isPassiveMarkerOnSubstantialContent(httpStatus, htmlTotalBytes, match[0]) &&
      !isPassiveLoaderOnRealPage(candidate, httpStatus, snippet)
    );
  });
  return matchesChallengePage || isCaptchaWall(htmlTotalBytes, snippet);
}

/**
 * Whether a 3xx ended on a known challenge endpoint: a redirect carries no body to
 * inspect, so the final URL is the evidence. Used by `checkScrapeValidity` alongside
 * {@link isAntibotResponse}.
 */
export function isChallengeRedirect(
  httpStatus: number | null,
  finalUrl: string | null | undefined,
): boolean {
  if (httpStatus === null || !ANTI_BOT_REDIRECT_STATUSES.includes(httpStatus)) {
    return false;
  }
  const url = finalUrl ?? '';
  return CHALLENGE_REDIRECT_URLS.some((pattern) => pattern.test(url));
}
