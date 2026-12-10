// The error raised when the content extractor's native binary cannot be loaded.

import { describe, expect, it, vi } from 'vitest';

const loadFailure = new Error('Cannot find native binding');

vi.mock('node:module', () => ({
  createRequire: () => () => {
    throw loadFailure;
  },
}));

const { extractionFindsNoOwnText } = await import('../../src/strategy/extraction.js');

describe('loading the content extractor', () => {
  it('names the package and the platform, and keeps the original error as the cause', () => {
    let thrown: unknown;
    try {
      extractionFindsNoOwnText('<html><body><script></script></body></html>');
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    const error = thrown as Error;
    expect(error.message).toContain('"trafilatura"');
    expect(error.message).toContain(`${process.platform}-${process.arch}`);
    expect(error.cause).toBe(loadFailure);
  });
});
