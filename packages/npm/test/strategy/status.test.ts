// Whether a status is one a real page is served with.

import { describe, expect, it } from 'vitest';

import { pageStatusIsSuccess } from '../../src/strategy/status.js';

const REAL_PAGE = '<html><body>real rendered content here</body></html>';

describe('pageStatusIsSuccess', () => {
  it('accepts anything below 400 and a real 404', () => {
    expect(pageStatusIsSuccess(200, REAL_PAGE)).toBe(true);
    expect(pageStatusIsSuccess(301, '')).toBe(true);
    expect(pageStatusIsSuccess(404, '<html>not found</html>')).toBe(true);
  });

  it('rejects an empty or blocked 404 and every other failing status', () => {
    expect(pageStatusIsSuccess(404, '   ')).toBe(false);
    expect(pageStatusIsSuccess(404, '<html><title>Just a moment...</title></html>')).toBe(false);
    expect(pageStatusIsSuccess(403, REAL_PAGE)).toBe(false);
    expect(pageStatusIsSuccess(500, REAL_PAGE)).toBe(false);
    expect(pageStatusIsSuccess(410, REAL_PAGE)).toBe(false);
  });
});
