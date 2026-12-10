// String helpers that measure text the same way in every implementation of these
// checks: lengths in UTF-8 bytes, lengths and windows in code points, ASCII-only case
// folding and Unicode `White_Space`. JavaScript's defaults differ on every one of
// those (UTF-16 lengths, a different whitespace set, Unicode case folding that can
// change string length), so thresholds would drift on non-ASCII pages if the native
// methods were used directly.

/** The length of `text` in UTF-8 bytes. */
export function utf8ByteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

/** Whether the UTF-16 code unit has the Unicode `White_Space` property. */
export function isUnicodeWhitespace(codeUnit: number): boolean {
  if (codeUnit <= 0x20) {
    return codeUnit === 0x20 || (codeUnit >= 0x09 && codeUnit <= 0x0d);
  }
  if (codeUnit < 0x85) {
    return false;
  }
  return (
    codeUnit === 0x85 ||
    codeUnit === 0xa0 ||
    codeUnit === 0x1680 ||
    (codeUnit >= 0x2000 && codeUnit <= 0x200a) ||
    codeUnit === 0x2028 ||
    codeUnit === 0x2029 ||
    codeUnit === 0x202f ||
    codeUnit === 0x205f ||
    codeUnit === 0x3000
  );
}

/** The `White_Space` code points as the inside of a regex character class. */
export const WHITESPACE_CLASS =
  '\\t\\n\\v\\f\\r \\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000';

/** `text` without leading Unicode `White_Space`. */
export function trimWhitespaceStart(text: string): string {
  let start = 0;
  while (start < text.length && isUnicodeWhitespace(text.charCodeAt(start))) {
    start += 1;
  }
  return start === 0 ? text : text.slice(start);
}

/** `text` without leading or trailing Unicode `White_Space`. */
export function trimWhitespace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isUnicodeWhitespace(text.charCodeAt(start))) {
    start += 1;
  }
  while (end > start && isUnicodeWhitespace(text.charCodeAt(end - 1))) {
    end -= 1;
  }
  return start === 0 && end === text.length ? text : text.slice(start, end);
}

/** Whether `text` is empty or only Unicode `White_Space`, without building a trimmed copy. */
export function isBlank(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    if (!isUnicodeWhitespace(text.charCodeAt(index))) {
      return false;
    }
  }
  return true;
}

/** `text` with only `A`-`Z` lowercased, so offsets stay aligned with the original. */
export function asciiLowercase(text: string): string {
  return text.replace(/[A-Z]+/g, (run) => run.toLowerCase());
}

function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xd800 && codeUnit <= 0xdbff;
}

function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
}

/**
 * The first `maxChars` code points of `text`. Returns `text` itself when nothing
 * is cut, so callers can tell a whole document from a truncated one by comparing
 * lengths.
 */
export function truncateToChars(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  let index = 0;
  for (let taken = 0; taken < maxChars && index < text.length; taken += 1) {
    const startsPair =
      isHighSurrogate(text.charCodeAt(index)) &&
      index + 1 < text.length &&
      isLowSurrogate(text.charCodeAt(index + 1));
    index += startsPair ? 2 : 1;
  }
  return index >= text.length ? text : text.slice(0, index);
}

function asciiLowercaseCodeUnit(codeUnit: number): number {
  return codeUnit >= 0x41 && codeUnit <= 0x5a ? codeUnit + 0x20 : codeUnit;
}

/** Offset of an ASCII `needle` in `haystack`, ignoring ASCII case only; `-1` if absent. */
export function indexOfAsciiCaseInsensitive(
  haystack: string,
  needle: string,
  fromIndex = 0,
): number {
  const lowerNeedle = asciiLowercase(needle);
  const lastStart = haystack.length - lowerNeedle.length;
  for (let start = fromIndex; start <= lastStart; start += 1) {
    let matched = 0;
    while (
      matched < lowerNeedle.length &&
      asciiLowercaseCodeUnit(haystack.charCodeAt(start + matched)) ===
        lowerNeedle.charCodeAt(matched)
    ) {
      matched += 1;
    }
    if (matched === lowerNeedle.length) {
      return start;
    }
  }
  return -1;
}

/** The number of non-overlapping occurrences of `needle`. */
export function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let from = haystack.indexOf(needle);
  while (from !== -1) {
    count += 1;
    from = haystack.indexOf(needle, from + needle.length);
  }
  return count;
}

const HIDDEN_BLOCKS: ReadonlyArray<readonly [open: string, close: string]> = [
  ['<script', '</script>'],
  ['<style', '</style>'],
  ['<noscript', '</noscript>'],
  ['<template', '</template>'],
  ['<svg', '</svg>'],
];

/** The markup with `<script>`, `<style>`, `<noscript>`, `<template>` and `<svg>` blocks cut out. */
function stripHiddenBlocks(lower: string): string {
  // Next known start of each block kind at or after `cursor`; -1 once there is none left.
  const nextOpen = HIDDEN_BLOCKS.map(([open]) => lower.indexOf(open));
  const kept: string[] = [];
  let cursor = 0;
  for (;;) {
    let earliestKind = -1;
    for (let kind = 0; kind < HIDDEN_BLOCKS.length; kind += 1) {
      let position = nextOpen[kind] as number;
      if (position !== -1 && position < cursor) {
        position = lower.indexOf((HIDDEN_BLOCKS[kind] as readonly [string, string])[0], cursor);
        nextOpen[kind] = position;
      }
      if (
        position !== -1 &&
        (earliestKind === -1 || position < (nextOpen[earliestKind] as number))
      ) {
        earliestKind = kind;
      }
    }
    if (earliestKind === -1) {
      kept.push(lower.slice(cursor));
      break;
    }
    const blockStart = nextOpen[earliestKind] as number;
    const close = (HIDDEN_BLOCKS[earliestKind] as readonly [string, string])[1];
    kept.push(lower.slice(cursor, blockStart));
    const blockEnd = lower.indexOf(close, blockStart);
    if (blockEnd === -1) {
      // An unclosed hidden block hides everything after it.
      break;
    }
    cursor = blockEnd + close.length;
  }
  return kept.join('');
}

/**
 * Characters a viewer would read: hidden blocks and tags removed, whitespace
 * collapsed. `lower` must already be ASCII-lowercased.
 */
export function visibleTextLen(lower: string): number {
  const stripped = stripHiddenBlocks(lower);
  const LESS_THAN = 0x3c;
  const GREATER_THAN = 0x3e;
  let count = 0;
  let inTag = false;
  let pendingSpace = false;
  for (let index = 0; index < stripped.length; index += 1) {
    const codeUnit = stripped.charCodeAt(index);
    if (codeUnit === LESS_THAN) {
      inTag = true;
    } else if (codeUnit === GREATER_THAN && inTag) {
      inTag = false;
      pendingSpace = true;
    } else if (inTag) {
      continue;
    } else if (isUnicodeWhitespace(codeUnit)) {
      pendingSpace = true;
    } else {
      if (pendingSpace && count > 0) {
        count += 1;
      }
      pendingSpace = false;
      count += 1;
      // A surrogate pair is one character.
      if (
        isHighSurrogate(codeUnit) &&
        index + 1 < stripped.length &&
        isLowSurrogate(stripped.charCodeAt(index + 1))
      ) {
        index += 1;
      }
    }
  }
  return count;
}

const NON_ALPHANUMERIC_RUN = /[^\p{Alphabetic}\p{Nd}\p{Nl}\p{No}]+/u;

/** The words of `text`, lowercased: runs of alphanumeric characters. */
export function lowercaseWords(text: string): string[] {
  return text
    .split(NON_ALPHANUMERIC_RUN)
    .filter((word) => word.length > 0)
    .map((word) => word.toLowerCase());
}
