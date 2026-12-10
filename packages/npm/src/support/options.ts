// The options object the checks take, in place of environment variables.

/** A status-only block is trusted unless the body is at least this large (bytes). */
export const DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES = 20_000;

export interface ValidityOptions {
  /**
   * Minimum body size, in UTF-8 bytes, at which a 403/418/429/503 response is
   * judged by its body instead of its status. A smaller body with one of those
   * statuses counts as blocked. Defaults to 20000.
   */
  antibotStatusBypassMinBytes?: number;
}

/**
 * `options` with every default filled in. Throws when `options` is not an object or a
 * field is invalid, so a bad value fails on every call, not only on calls that read it.
 */
export function resolveOptions(options: ValidityOptions | undefined): Required<ValidityOptions> {
  if (options === undefined) {
    return { antibotStatusBypassMinBytes: DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES };
  }
  if (typeof options !== 'object' || options === null || Array.isArray(options)) {
    throw new TypeError(
      `options must be an object, received ${options === null ? 'null' : typeof options}`,
    );
  }
  const configured = options.antibotStatusBypassMinBytes;
  if (configured === undefined) {
    return { antibotStatusBypassMinBytes: DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES };
  }
  if (!Number.isSafeInteger(configured) || configured < 0) {
    throw new RangeError(
      `antibotStatusBypassMinBytes must be a non-negative integer, received ${String(configured)}`,
    );
  }
  return { antibotStatusBypassMinBytes: configured };
}
