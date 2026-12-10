// The order checkScrapeValidity evaluates its steps in, and which checks it skips.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { checkScrapeValidity } from '../src/index.js';

// Count calls into the content extractor, the costly step behind the shell check.
const extractor = vi.hoisted(() => ({ calls: 0, answer: true }));
vi.mock('../src/strategy/extraction.js', () => ({
  extractionFindsNoOwnText: () => {
    extractor.calls += 1;
    return extractor.answer;
  },
}));

// A sparse page the markup rules cannot place, so only the extractor decides it.
const SPARSE_CUSTOM_ELEMENT = `<html><head><title>Dashboard</title><script src="/main.js"></script></head><body><acme-app></acme-app></body></html>`;

describe('checkScrapeValidity evaluates its steps in order', () => {
  beforeEach(() => {
    extractor.calls = 0;
    extractor.answer = true;
  });

  it('skips the shell check on a block page', () => {
    const result = checkScrapeValidity({ status: 403, html: SPARSE_CUSTOM_ELEMENT });
    expect(result.antiBotReason).toBe('http_status:403');
    expect(result.isJsShell).toBeNull();
    expect(extractor.calls).toBe(0);
  });

  it('runs the extractor at most once per call', () => {
    const result = checkScrapeValidity({ status: 200, html: SPARSE_CUSTOM_ELEMENT });
    expect(result.isJsShell).toBe(true);
    expect(result.isWin).toBe(false);
    expect(extractor.calls).toBe(1);
  });

  it('still reports the shell on a failing status', () => {
    // The verdict stops at the status, but `isJsShell` is still reported.
    extractor.answer = false;
    const result = checkScrapeValidity({ status: 500, html: SPARSE_CUSTOM_ELEMENT });
    expect(result.isWin).toBe(false);
    expect(result.isJsShell).toBe(false);
    expect(extractor.calls).toBe(1);
  });
});
