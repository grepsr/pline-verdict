// Whether a status is one a real page is served with.

import { isAntibotResponse } from '../antibot.js';
import { resolveOptions, type ValidityOptions } from '../support/options.js';
import { isBlank } from '../support/text.js';

/**
 * Whether the status is one a real page is served with: anything below 400, or
 * a 404 that carries a body and is not a block page. A site's own "not found"
 * page is a truthful answer, not a failed fetch.
 */
export function pageStatusIsSuccess(
  status: number,
  html: string,
  options?: ValidityOptions,
): boolean {
  const resolved = resolveOptions(options);
  return (
    status < 400 || (status === 404 && !isBlank(html) && !isAntibotResponse(status, html, resolved))
  );
}
