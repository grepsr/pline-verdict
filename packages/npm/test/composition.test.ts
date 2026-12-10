// checkScrapeValidity computes each check once and reuses it, so it restates the
// individual checks' logic; these tests keep the two in step.

import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  checkScrapeValidity,
  htmlSuggestsJsShell,
  htmlSuggestsPartialRender,
  pageStatusIsSuccess,
} from '../src/index.js';
import { getAntibotReason, redirectChallengeReason } from '../src/antibot.js';
import { trimWhitespace } from '../src/support/text.js';
import {
  appShellWithHeavyInlineMarkup,
  heavyMarkupShell,
  hydrationPage,
  shortServerRenderedPage,
} from './pages.js';

const FIXTURES = new URL('../../../fixtures/html/', import.meta.url);

const PAGES: Record<string, string> = {
  ...Object.fromEntries(
    readdirSync(FIXTURES)
      .filter((file) => file.endsWith('.html'))
      .sort()
      .map((file) => [
        file.slice(0, -'.html'.length),
        readFileSync(new URL(file, FIXTURES), 'utf8'),
      ]),
  ),
  empty: '',
  'app-shell-with-heavy-inline-markup': appShellWithHeavyInlineMarkup(),
  'heavy-markup-shell': heavyMarkupShell(),
  'hydration-page': hydrationPage(600, 60_000, '__NUXT__'),
  'short-server-rendered-page': shortServerRenderedPage(),
};
const STATUSES = [null, 200, 302, 403, 404, 429, 500];
const CHALLENGE_URL = 'https://geo.captcha-delivery.com/captcha/?initialCid=placeholder';

const cases = Object.keys(PAGES)
  .sort()
  .flatMap((name) => STATUSES.map((status) => ({ name, status })));

describe('checkScrapeValidity agrees with the checks it restates', () => {
  it.each(cases)('$name at status $status', ({ name, status }) => {
    const html = PAGES[name] as string;
    const result = checkScrapeValidity({ status, html, finalUrl: CHALLENGE_URL });
    // Page status judges an unknown status as 200; the block check judges it as unknown.
    const as200 = status ?? 200;

    expect(result.pageStatusSuccess).toBe(pageStatusIsSuccess(as200, html));
    expect(result.isBlocked).toBe(
      getAntibotReason(status, html) !== null ||
        redirectChallengeReason(status, CHALLENGE_URL) !== null,
    );
    expect(result.isPartialRender).toBe(htmlSuggestsPartialRender(html));
    if (result.isJsShell !== null) {
      expect(result.isJsShell).toBe(htmlSuggestsJsShell(trimWhitespace(html)));
    }
    expect(result.isWin).toBe(
      result.pageStatusSuccess && !result.isBlocked && !htmlSuggestsJsShell(trimWhitespace(html)),
    );
  });
});
