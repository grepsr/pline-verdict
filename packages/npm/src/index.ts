// Public API of @pline/pline-verdict.

export {
  checkScrapeValidity,
  type ScrapeValidityInput,
  type ScrapeValidityResult,
} from './check.js';
export {
  DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES,
  type ValidityOptions,
} from './support/options.js';
export { getAntibotReason, getAntibotReasonForResponse, isAntibotResponse } from './antibot.js';
export {
  htmlSuggestsJsShell,
  htmlSuggestsPartialRender,
  pageStatusIsSuccess,
} from './strategy/index.js';
