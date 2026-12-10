// Whole-result tests for checkScrapeValidity.

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { checkScrapeValidity, type ScrapeValidityResult } from '../src/index.js';
import { hydrationPage } from './pages.js';

function fixture(name: string): string {
  return readFileSync(new URL(`../../../fixtures/html/${name}.html`, import.meta.url), 'utf8');
}

const WIN: ScrapeValidityResult = {
  isWin: true,
  pageStatusSuccess: true,
  isBlocked: false,
  isJsShell: false,
  isPartialRender: false,
};

describe('checkScrapeValidity on real pages', () => {
  it('accepts a plain server-rendered page', () => {
    expect(checkScrapeValidity({ status: 200, html: fixture('article') })).toEqual(WIN);
  });

  it('accepts a real 404 page: the site answered, the page just does not exist', () => {
    expect(checkScrapeValidity({ status: 404, html: fixture('not-found') })).toEqual(WIN);
  });

  it('accepts a real page that carries a WAF loader script', () => {
    expect(checkScrapeValidity({ status: 200, html: fixture('passive-waf-loader') })).toEqual(WIN);
  });

  it('accepts a contact form that uses a CAPTCHA widget', () => {
    const html = fixture('contact-form-with-captcha');
    expect(checkScrapeValidity({ status: 200, html })).toEqual(WIN);
  });

  it('judges an unknown status as a 200 for page status and as unknown for the block check', () => {
    expect(checkScrapeValidity({ status: null, html: fixture('article') })).toEqual(WIN);
    // The block check judges the status as reported. With none, the
    // status-dependent `empty_body` rule is skipped, so the verdict is a win.
    expect(checkScrapeValidity({ status: null, html: fixture('empty-body') })).toEqual({
      isWin: true,
      pageStatusSuccess: true,
      isBlocked: false,
      isJsShell: false,
      isPartialRender: false,
    });
    expect(checkScrapeValidity({ status: 200, html: fixture('empty-body') }).isWin).toBe(false);
  });
});

describe('checkScrapeValidity on blocked responses', () => {
  it('rejects a Cloudflare challenge', () => {
    const result = checkScrapeValidity({ status: 403, html: fixture('cloudflare-challenge') });
    // The block decides the verdict, so the shell check is not run.
    expect(result).toEqual({
      isWin: false,
      pageStatusSuccess: false,
      isBlocked: true,
      isJsShell: null,
      isPartialRender: false,
    });
  });

  it('rejects a challenge served with a 200', () => {
    const result = checkScrapeValidity({ status: 200, html: fixture('cloudflare-challenge') });
    expect(result.isWin).toBe(false);
    expect(result.pageStatusSuccess).toBe(true);
    expect(result.isBlocked).toBe(true);
  });

  it('rejects an Akamai denial page', () => {
    const result = checkScrapeValidity({ status: 403, html: fixture('akamai-access-denied') });
    expect(result.isWin).toBe(false);
    expect(result.isBlocked).toBe(true);
  });

  it('rejects the same WAF loader when the page around it is the challenge', () => {
    const result = checkScrapeValidity({ status: 200, html: fixture('aws-waf-challenge') });
    expect(result.isWin).toBe(false);
    expect(result.isBlocked).toBe(true);
  });

  it('rejects a page that is only a CAPTCHA widget and a prompt', () => {
    const result = checkScrapeValidity({ status: 200, html: fixture('captcha-wall') });
    expect(result.isWin).toBe(false);
    expect(result.isBlocked).toBe(true);
  });

  it('rejects a blocking status that names no provider', () => {
    const result = checkScrapeValidity({ status: 429, html: '<html>Too many requests</html>' });
    expect(result.isWin).toBe(false);
    expect(result.isBlocked).toBe(true);
  });

  it('rejects an empty body served as a success', () => {
    expect(checkScrapeValidity({ status: 200, html: fixture('empty-body') })).toEqual({
      isWin: false,
      pageStatusSuccess: true,
      isBlocked: true,
      isJsShell: null,
      isPartialRender: false,
    });
  });

  it('rejects a 404 with nothing in it or with a challenge in it', () => {
    const empty = checkScrapeValidity({ status: 404, html: '' });
    expect(empty.isWin).toBe(false);
    expect(empty.pageStatusSuccess).toBe(false);
    expect(empty.isBlocked).toBe(false);

    const challenged = checkScrapeValidity({ status: 404, html: fixture('cloudflare-challenge') });
    expect(challenged.isWin).toBe(false);
    expect(challenged.pageStatusSuccess).toBe(false);
    expect(challenged.isBlocked).toBe(true);
  });

  it('rejects a server error even when it carries a readable page', () => {
    const result = checkScrapeValidity({ status: 500, html: fixture('article') });
    expect(result).toEqual({
      isWin: false,
      pageStatusSuccess: false,
      isBlocked: false,
      isJsShell: false,
      isPartialRender: false,
    });
  });

  it('reads the final URL of a redirect that ended on a challenge endpoint', () => {
    const redirected = {
      status: 302,
      html: '',
      finalUrl: 'https://geo.captcha-delivery.com/captcha/?initialCid=placeholder',
    };
    const result = checkScrapeValidity(redirected);
    expect(result.isWin).toBe(false);
    expect(result.isBlocked).toBe(true);

    // The same URL on a 200 is not evidence: the body is.
    const served = checkScrapeValidity({ ...redirected, status: 200, html: fixture('article') });
    expect(served.isWin).toBe(true);
  });
});

describe('checkScrapeValidity on unrendered pages', () => {
  it('rejects a single-page-app shell', () => {
    expect(checkScrapeValidity({ status: 200, html: fixture('spa-shell') })).toEqual({
      isWin: false,
      pageStatusSuccess: true,
      isBlocked: false,
      isJsShell: true,
      isPartialRender: false,
    });
  });

  it('ignores whitespace around the document when looking for a shell', () => {
    const padded = `\n\n  ${fixture('spa-shell')}\n\n`;
    expect(checkScrapeValidity({ status: 200, html: padded }).isJsShell).toBe(true);

    // Padding long enough to fill the scan window must not hide a redirect stub.
    const stub = '<html><script>location.replace("/login")</script></html>';
    const result = checkScrapeValidity({ status: 200, html: ' '.repeat(300_000) + stub });
    expect(result.isJsShell).toBe(true);
  });

  it('reports a partial render without failing the page for it', () => {
    const skeleton = hydrationPage(600, 60_000, '__NUXT__');
    const result = checkScrapeValidity({ status: 200, html: skeleton });
    expect(result.isPartialRender).toBe(true);
    expect(result.isWin).toBe(true);
  });
});

describe('checkScrapeValidity with attempt errors', () => {
  it('rejects a good-looking page from an attempt that raised an error', () => {
    const result = checkScrapeValidity({
      status: 200,
      html: fixture('article'),
      attemptErrors: ['action "click #load-more" timed out'],
    });
    expect(result).toEqual({ ...WIN, isWin: false });
  });

  it('treats an empty error list as no errors', () => {
    const result = checkScrapeValidity({
      status: 200,
      html: fixture('article'),
      attemptErrors: [],
    });
    expect(result.isWin).toBe(true);
  });
});

describe('checkScrapeValidity options', () => {
  const blockedStatusWithLongBody = {
    status: 403,
    html: `<html><body><p>${'word '.repeat(600)}</p></body></html>`,
  };

  it('trusts a long body over a blocking status only from the configured size', () => {
    const byDefault = checkScrapeValidity(blockedStatusWithLongBody);
    expect(byDefault.isBlocked).toBe(true);

    const lowered = checkScrapeValidity({
      ...blockedStatusWithLongBody,
      options: { antibotStatusBypassMinBytes: 2_000 },
    });
    expect(lowered.isBlocked).toBe(false);
    // Not blocked, but a 403 is still not a successful page status.
    expect(lowered.pageStatusSuccess).toBe(false);
    expect(lowered.isWin).toBe(false);
  });

  it('rejects an invalid size', () => {
    for (const antibotStatusBypassMinBytes of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        checkScrapeValidity({
          status: 200,
          html: fixture('article'),
          options: { antibotStatusBypassMinBytes },
        }),
      ).toThrow(RangeError);
    }
  });
});

describe('checkScrapeValidity input checks', () => {
  it('rejects a status that is not an HTTP status', () => {
    for (const status of [0, -1, 99, 1000, 200.5, Number.NaN]) {
      expect(() => checkScrapeValidity({ status, html: '<html></html>' })).toThrow(RangeError);
    }
    const stringStatus = { status: '200', html: '<html></html>' } as unknown as Parameters<
      typeof checkScrapeValidity
    >[0];
    expect(() => checkScrapeValidity(stringStatus)).toThrow(RangeError);
  });

  it('rejects html that is not a string', () => {
    for (const html of [null, undefined, 42, Buffer.from('<html></html>')]) {
      const input = { status: 200, html } as unknown as Parameters<typeof checkScrapeValidity>[0];
      expect(() => checkScrapeValidity(input)).toThrow(TypeError);
    }
  });

  it('rejects attemptErrors that is not an array', () => {
    for (const attemptErrors of ['', 'timeout', { length: 0 }]) {
      const input = {
        status: 200,
        html: fixture('article'),
        attemptErrors,
      } as unknown as Parameters<typeof checkScrapeValidity>[0];
      expect(() => checkScrapeValidity(input)).toThrow(TypeError);
    }
  });

  it('rejects options that are not an object', () => {
    for (const options of [5, 'strict', null, []]) {
      const input = { status: 200, html: fixture('article'), options } as unknown as Parameters<
        typeof checkScrapeValidity
      >[0];
      expect(() => checkScrapeValidity(input)).toThrow(TypeError);
    }
  });

  it('judges a missing status as unknown', () => {
    const input = { html: fixture('article') } as Parameters<typeof checkScrapeValidity>[0];
    expect(checkScrapeValidity(input).isWin).toBe(true);
  });
});
