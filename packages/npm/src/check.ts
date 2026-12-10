// checkScrapeValidity: the verdict on one fetch attempt, composed from the individual checks.

import { getAntibotReason, redirectChallengeReason } from './antibot.js';
import { resolveOptions, type ValidityOptions } from './support/options.js';
import { htmlSuggestsJsShell, htmlSuggestsPartialRender } from './strategy/shell.js';
import { isBlank, trimWhitespace } from './support/text.js';

/** The status assumed when the pipeline did not report one. */
const STATUS_WHEN_UNKNOWN = 200;
const MIN_HTTP_STATUS = 100;
const MAX_HTTP_STATUS = 999;

export interface ScrapeValidityInput {
  /**
   * HTTP status of the final response. `null` when the pipeline has none to give
   * (for example HTML read out of a browser page). A `null` status is judged as a
   * 200 for the page status, while the block check behind `isBlocked` and
   * `isWin` skips its status-dependent rules.
   */
  status: number | null;
  /** The response body, decoded to text. */
  html: string;
  /** URL the fetch ended on after redirects. Only read on a 3xx status. */
  finalUrl?: string | null;
  /**
   * Errors this attempt raised itself: a timeout, a failed navigation, a
   * crashed action. Any entry means the attempt is not a win, whatever the HTML.
   */
  attemptErrors?: readonly string[];
  /** Thresholds. Every field has a default. */
  options?: ValidityOptions;
}

export interface ScrapeValidityResult {
  /** The response is the page that was asked for. False means: do not store or parse it. */
  isWin: boolean;
  /** The status is one a real page is served with: below 400, or a 404 with a real body. */
  pageStatusSuccess: boolean;
  /**
   * The response is an anti-bot block: a challenge or denial page, a status a WAF
   * answers with, an empty 2xx body, or a redirect to a challenge endpoint. Judged
   * with the status as given: when it is `null`, the status-dependent rules
   * (status-only blocks, empty body) are skipped.
   */
  isBlocked: boolean;
  /**
   * The HTML is an application shell that needs JavaScript to show its content.
   * `null` on a block page: the block already decides the verdict, so the
   * shell check is not run there.
   */
  isJsShell: boolean | null;
  /**
   * The page rendered a skeleton over a large hydration payload. Informational:
   * it does not make `isWin` false.
   */
  isPartialRender: boolean;
}

function effectiveStatus(status: number | null | undefined): number {
  if (status === null || status === undefined) {
    return STATUS_WHEN_UNKNOWN;
  }
  if (!Number.isInteger(status) || status < MIN_HTTP_STATUS || status > MAX_HTTP_STATUS) {
    throw new RangeError(
      `status must be an integer from ${MIN_HTTP_STATUS} to ${MAX_HTTP_STATUS}, or null when unknown; received ${String(status)}. ` +
        'Report a transport failure through attemptErrors, not as a status.',
    );
  }
  return status;
}

/**
 * Judge one fetch attempt: is this response the page that was asked for, and if
 * not, what kind of failure is it?
 *
 * `isWin` requires, in this order: a page status, no error raised by the attempt,
 * no anti-bot block, and HTML that is not an unrendered JavaScript shell. The block
 * check runs once per call (twice when `status` is `null`, as described below). The
 * shell check, the costly one because it may run the content extractor, runs at most
 * once and is skipped only on a block page, where `isJsShell` is `null`. On any other
 * failure (a 5xx, an attempt error) it still runs, to fill `isJsShell`.
 *
 * Throws a `TypeError` when `html` is not a string, `attemptErrors` is not an array or
 * `options` is not an object, and a `RangeError` when `status` or an option is out of
 * range.
 */
export function checkScrapeValidity(input: ScrapeValidityInput): ScrapeValidityResult {
  const { html, options } = input;
  if (typeof html !== 'string') {
    throw new TypeError(`html must be a string, received ${html === null ? 'null' : typeof html}`);
  }
  const status = effectiveStatus(input.status);
  const attemptErrors = input.attemptErrors ?? [];
  if (!Array.isArray(attemptErrors)) {
    throw new TypeError(
      `attemptErrors must be an array of strings, received ${typeof attemptErrors}`,
    );
  }
  const resolved = resolveOptions(options);
  const trimmed = trimWhitespace(html);

  // The block check, read two ways. Page status judges an unknown status as 200.
  // The verdict and `isBlocked` judge the status as reported: when it is unknown,
  // the status-dependent rules are skipped. With a known status the two are the same
  // check, so it runs once.
  const blockReason = getAntibotReason(status, html, resolved);
  const isBlockPage = blockReason !== null;
  const reportedBlockReason =
    input.status === null || input.status === undefined
      ? getAntibotReason(null, html, resolved)
      : blockReason;
  const isBlocked =
    reportedBlockReason !== null ||
    redirectChallengeReason(input.status ?? null, input.finalUrl) !== null;
  // `pageStatusIsSuccess`, reusing the block check above.
  const pageStatusSuccess = status < 400 || (status === 404 && !isBlank(html) && !isBlockPage);

  let jsShell: boolean | undefined;
  const isJsShellPage = (): boolean => (jsShell ??= htmlSuggestsJsShell(trimmed));

  // The verdict: each step only if the previous ones passed.
  const verdictNeedsShell = pageStatusSuccess && attemptErrors.length === 0 && !isBlocked;
  const isWin = verdictNeedsShell && !isJsShellPage();

  return {
    isWin,
    pageStatusSuccess,
    isBlocked,
    // A block page already decides the verdict, so its shell check is skipped.
    isJsShell: isBlockPage && !verdictNeedsShell ? null : isJsShellPage(),
    isPartialRender: htmlSuggestsPartialRender(html),
  };
}
