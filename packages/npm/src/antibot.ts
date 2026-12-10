// Anti-bot detection: WAF, CAPTCHA and challenge pages, and statuses a WAF answers with.

import { antibotStatusBypassMinBytes, type ValidityOptions } from './support/options.js';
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
 * Providers whose loader script also runs on the real pages they protect. On a 2xx page
 * showing at least this much text the loader is passive, not a challenge.
 */
const PASSIVE_LOADER_PROVIDERS: readonly string[] = ['f5_shape', 'aws_waf', 'kasada'];
const PASSIVE_LOADER_MAX_VISIBLE_CHARS = 500;

/** On a 2xx page larger than this (bytes), a marker that is not explicit about blocking is ignored. */
const REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS = 100_000;

/** Block signatures are searched for in this many leading characters of the HTML. */
const ANTI_BOT_HTML_PREFIX_CHARS = 262_144;
/** A DataDome challenge URL on a 2xx page this large (bytes) or smaller is a block page. */
const DATADOME_CHALLENGE_MAX_BYTES = 80_000;
/** Google's "enable JavaScript" retry page is smaller than this (bytes). */
const GOOGLE_JS_CHALLENGE_MAX_BYTES = 100_000;

type ProviderSignature = readonly [provider: string, pattern: RegExp];

function signature(provider: string, patterns: readonly string[]): ProviderSignature {
  return [provider, unicodeRegexAnyOf(patterns, true)];
}

/** Checked in this order; the first provider whose signature holds names the challenge. */
const PROVIDER_SIGNATURES: readonly ProviderSignature[] = [
  signature('cloudflare', [
    String.raw`window\._cf_chl_opt`,
    String.raw`<title>\s*Just a moment\.\.\.\s*</title>`,
    String.raw`id=["']challenge-form["']`,
    String.raw`cf-browser-verification`,
    String.raw`__cf_chl_jschl_tk__`,
    String.raw`cf_chl_managed_tk`,
    // Error 1020, a firewall rule's block page.
    String.raw`used\s+Cloudflare\s+to\s+restrict\s+access`,
  ]),
  signature('akamai', [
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
  signature('datadome', [
    String.raw`dd-captcha-container`,
    String.raw`Access\s+is\s+temporarily\s+restricted`,
    String.raw`We\s+detected\s+unusual\s+activity\s+from\s+your\s+device\s+or\s+network`,
    String.raw`Automated\s*\(bot\)\s*activity`,
  ]),
  signature('perimeterx', [String.raw`px-captcha`]),
  signature('imperva', [
    String.raw`_Incapsula_Resource\?SWKMTFSR`,
    String.raw`Incapsula incident ID`,
    String.raw`visid_incap_`,
  ]),
  signature('kasada', [
    String.raw`window\.KPSDK`,
    String.raw`x-kpsdk-`,
    String.raw`/149e9513-[^"'<>\s]*/ips\.js`,
    String.raw`/149e9513-[0-9a-f]{4}/`,
  ]),
  signature('aws_waf', [
    String.raw`token\.awswaf\.com`,
    String.raw`captcha\.awswaf\.com`,
    String.raw`AwsWafIntegration`,
    String.raw`AwsWafCaptcha`,
  ]),
  signature('f5_shape', [String.raw`/TSPD/`]),
  // An interstitial whose head holds only this loader script, over a large
  // obfuscated body, served as 200.
  signature('humbucker', [
    String.raw`<head>\s*<script[^>]*/\.humbucker/clients/browser\.js\?client=hb-challenge[^>]*>\s*</script>\s*</head>`,
  ]),
  signature('radware', [String.raw`rbzid=`, String.raw`_rbzid`]),
  signature('sucuri', [String.raw`sucuri_cloudproxy`, String.raw`cloudproxy\.sucuri\.net`]),
  signature('wordfence', [
    String.raw`Your\s+access\s+to\s+this\s+site\s+has\s+been\s+limited\s+by\s+the\s+site\s+owner`,
    String.raw`generated\s+by\s+Wordfence`,
  ]),
  // A JavaScript challenge interstitial served from a `/_fs-ch-<token>/` path.
  signature('client_challenge', [
    String.raw`<title>\s*Client\s+Challenge\s*</title>`,
    String.raw`/_fs-ch-[A-Za-z0-9_-]+/`,
  ]),
  signature('amazon_bot_check', [
    String.raw`/errors/validateCaptcha`,
    String.raw`captcha/Captcha_`,
    String.raw`action=["']\/errors\/validateCaptcha`,
  ]),
];

/** Text and elements of the F5 BIG-IP image CAPTCHA page. */
const F5_IMAGE_CAPTCHA_MARKER = unicodeRegexAnyOf(
  [
    String.raw`This\s+question\s+is\s+for\s+testing\s+whether\s+you\s+are\s+a\s+human\s+visitor`,
    String.raw`id=["']captcha_audio["']`,
  ],
  true,
);

const F5_LOADER = unicodeRegex(String.raw`(?i)/TSPD/`);

/** Exported for tests: wording that marks a matched signature as an explicit block. */
export const EXPLICIT_BLOCK = unicodeRegex(
  String.raw`(?i)captcha|challenge|access\s+denied|access\s+is\s+temporarily\s+restricted|we\s+detected\s+unusual\s+activity|automated\s*\(bot\)\s*activity|request(?:ed)?\s+(?:was\s+)?(?:denied|rejected)|verify\s+human|incident\s+id|validatecaptcha|cf_chl|challenge-form|sec-(?:if-)?cpt|bm-verify|_incapsula_resource|px-captcha|dd-captcha-container|awswaf`,
);

const DATADOME_CHALLENGE_URL = unicodeRegex(
  String.raw`(?i)(?:geo\.)?captcha-delivery\.com/(?:captcha|interstitial)[/?]`,
);

const DATADOME_BLOCKING_PAGE = unicodeRegex(
  String.raw`(?i)dd-captcha-container|please[^<]{0,80}verify[^<]{0,80}human|datadome\s+device\s+check|ct\.captcha-delivery\.com/i\.js|var\s+dd\s*=`,
);

const REDIRECT_CHALLENGE_URLS: readonly ProviderSignature[] = [
  ['datadome', DATADOME_CHALLENGE_URL],
  ['akamai', unicodeRegex(String.raw`(?i)/_sec/cp_challenge|sec-(?:if-)?cpt|bm-verify`)],
  [
    'kasada',
    unicodeRegex(String.raw`(?i)x-kpsdk-|/149e9513-[^"'<>\s]*/ips\.js|/149e9513-[0-9a-f]{4}/`),
  ],
];

const WIDGET_CAPTCHA_SIGNATURES: readonly ProviderSignature[] = [
  ['recaptcha', unicodeRegex(String.raw`(?i)g-recaptcha|recaptcha/(?:api|enterprise)\.js`)],
  ['hcaptcha', unicodeRegex(String.raw`(?i)h-captcha|hcaptcha\.com/1/api\.js`)],
  ['arkose', unicodeRegex(String.raw`(?i)arkoselabs\.com|funcaptcha`)],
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
 * Whether the page is the F5 BIG-IP image CAPTCHA. The help text and audio id
 * alone also appear on ordinary forms, so the F5 `/TSPD/` loader must be there
 * too. Checked apart from the provider signatures because the bare loader is a
 * passive marker on large pages, and this page's inline base64 audio and image
 * make it large.
 */
function isF5ImageCaptcha(snippet: string): boolean {
  return F5_LOADER.test(snippet) && F5_IMAGE_CAPTCHA_MARKER.test(snippet);
}

function visibleBodyChars(html: string): number {
  const lower = asciiLowercase(html);
  const bodyStart = lower.indexOf('<body');
  return visibleTextLen(bodyStart === -1 ? lower : lower.slice(bodyStart));
}

/**
 * A small page whose content is a reCAPTCHA, hCaptcha or Arkose widget and a prompt to
 * prove you are human. The same widget on a site's own contact or login form is not a
 * wall: those pages are larger, show more text, or carry no such prompt.
 */
function widgetCaptchaWall(htmlTotalBytes: number, snippet: string): string | null {
  if (htmlTotalBytes > WIDGET_CAPTCHA_MAX_BLOCK_SIZE || !CAPTCHA_WALL_PROMPT.test(snippet)) {
    return null;
  }
  const widget = WIDGET_CAPTCHA_SIGNATURES.find(([, pattern]) => pattern.test(snippet));
  if (widget === undefined) {
    return null;
  }
  return visibleBodyChars(snippet) < WIDGET_CAPTCHA_WALL_MAX_VISIBLE_CHARS ? widget[0] : null;
}

/**
 * A loader the provider also runs on real pages, matched on a 2xx page that shows its
 * own text: the page was served, not challenged.
 */
function isPassiveLoaderOnRealPage(
  provider: string,
  httpStatus: number | null,
  snippet: string,
): boolean {
  return (
    PASSIVE_LOADER_PROVIDERS.includes(provider) &&
    is2xx(httpStatus) &&
    visibleBodyChars(snippet) >= PASSIVE_LOADER_MAX_VISIBLE_CHARS
  );
}

function isEmpty2xxSoftblock(httpStatus: number | null, html: string): boolean {
  return is2xx(httpStatus) && isBlank(html);
}

function isGoogleJsChallenge(html: string, htmlTotalBytes: number): boolean {
  return (
    htmlTotalBytes < GOOGLE_JS_CHALLENGE_MAX_BYTES &&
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

function isDatadomeChallengeUrlBlocking(
  httpStatus: number | null,
  htmlTotalBytes: number,
  snippet: string,
): boolean {
  if (!DATADOME_CHALLENGE_URL.test(snippet)) {
    return false;
  }
  if (isAntiBotStatus(httpStatus)) {
    return true;
  }
  return htmlTotalBytes <= DATADOME_CHALLENGE_MAX_BYTES && DATADOME_BLOCKING_PAGE.test(snippet);
}

/**
 * Why a response is an anti-bot block rather than the requested page, or `null`
 * when nothing marks it as one.
 *
 * Reasons are `http_status:<code>`, `empty_body` or `challenge:<provider>`.
 * `httpStatus` may be `null` when it is unknown; status-dependent rules are then
 * skipped.
 */
export function getAntibotReason(
  httpStatus: number | null,
  html: string,
  options?: ValidityOptions,
): string | null {
  const statusBypassMinBytes = antibotStatusBypassMinBytes(options);
  const snippet = truncateToChars(html, ANTI_BOT_HTML_PREFIX_CHARS);
  const htmlTotalBytes = utf8ByteLength(html);
  let statusReason: string | null = null;
  if (
    isAntiBotStatus(httpStatus) &&
    !canInspectAntibotStatusBody(html, htmlTotalBytes, statusBypassMinBytes)
  ) {
    if (isDatadomeChallengeUrlBlocking(httpStatus, htmlTotalBytes, snippet)) {
      return 'challenge:datadome';
    }
    statusReason = `http_status:${String(httpStatus)}`;
  }
  if (isEmpty2xxSoftblock(httpStatus, html)) {
    return 'empty_body';
  }
  if (isGoogleJsChallenge(html, htmlTotalBytes)) {
    return 'challenge:google';
  }
  if (html.length === 0) {
    return statusReason;
  }
  if (isDatadomeChallengeUrlBlocking(httpStatus, htmlTotalBytes, snippet)) {
    return 'challenge:datadome';
  }
  if (isF5ImageCaptcha(snippet)) {
    return 'challenge:f5_shape';
  }
  for (const [provider, pattern] of PROVIDER_SIGNATURES) {
    const match = pattern.exec(snippet);
    if (match === null) {
      continue;
    }
    if (isPassiveMarkerOnSubstantialContent(httpStatus, htmlTotalBytes, match[0])) {
      continue;
    }
    if (isPassiveLoaderOnRealPage(provider, httpStatus, snippet)) {
      continue;
    }
    return `challenge:${provider}`;
  }
  const wallProvider = widgetCaptchaWall(htmlTotalBytes, snippet);
  if (wallProvider !== null) {
    return `challenge:${wallProvider}`;
  }
  return statusReason;
}

/** Whether {@link getAntibotReason} finds any reason: the response is a block. */
export function isAntibotResponse(
  httpStatus: number | null,
  html: string,
  options?: ValidityOptions,
): boolean {
  return getAntibotReason(httpStatus, html, options) !== null;
}

/**
 * {@link getAntibotReason}, plus a redirect whose final URL is a provider's
 * challenge endpoint: a 3xx carries no body to inspect, so the URL is the evidence.
 */
export function getAntibotReasonForResponse(
  httpStatus: number | null,
  html: string,
  finalUrl?: string | null,
  options?: ValidityOptions,
): string | null {
  return (
    getAntibotReason(httpStatus, html, options) ?? redirectChallengeReason(httpStatus, finalUrl)
  );
}

/**
 * The redirect half of {@link getAntibotReasonForResponse}: a 3xx whose final URL
 * is a provider's challenge endpoint. Exported for `checkScrapeValidity`, which
 * already holds the body's reason.
 */
export function redirectChallengeReason(
  httpStatus: number | null,
  finalUrl: string | null | undefined,
): string | null {
  if (httpStatus === null || !ANTI_BOT_REDIRECT_STATUSES.includes(httpStatus)) {
    return null;
  }
  const url = finalUrl ?? '';
  for (const [provider, pattern] of REDIRECT_CHALLENGE_URLS) {
    if (pattern.test(url)) {
      return `challenge:${provider}`;
    }
  }
  return null;
}
