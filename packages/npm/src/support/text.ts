// String helpers that measure text the same way in every implementation of these
// checks: lengths in UTF-8 bytes, lengths and windows in code points, ASCII-only case
// folding and Unicode `White_Space`. JavaScript's defaults differ on every one of
// those (UTF-16 lengths, a whitespace set with U+FEFF but without U+0085, Unicode case
// folding), so thresholds would drift on non-ASCII pages if the built-ins were used.

/** The Unicode `White_Space` code points. */
const UNICODE_WHITESPACE =
  '\t\n\v\f\r \u0085\u00a0\u1680' +
  '\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a' +
  '\u2028\u2029\u202f\u205f\u3000';
const WHITESPACE_CODE_UNITS = new Set(Array.from(UNICODE_WHITESPACE, (char) => char.charCodeAt(0)));

/** The `White_Space` code points as the inside of a regex character class. */
export const WHITESPACE_CLASS =
  '\\t\\n\\v\\f\\r \\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000';

const WHITESPACE_RUN = new RegExp(`[${WHITESPACE_CLASS}]+`);
const NON_ASCII_WHITESPACE = /[\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/g;
const ASCII_UPPERCASE_RUN = /[A-Z]+/g;
const REGEX_SPECIAL_CHARACTER = /[.*+?^${}()|[\]\\]/g;
// A word character: Unicode Alphabetic, or Numeric (Nd, Nl, No).
const NON_ALPHANUMERIC_RUN = /[^\p{Alphabetic}\p{Nd}\p{Nl}\p{No}]+/u;
const CLOSED_TAG = /<[^>]*>/g;
/** A `<script>`, `<style>`, `<noscript>`, `<template>` or `<svg>` block; an unclosed one runs to the end. */
const HIDDEN_BLOCK = /<(script|style|noscript|template|svg)[\s\S]*?(?:<\/\1>|$)/g;

function isWhitespaceAt(text: string, index: number): boolean {
  return WHITESPACE_CODE_UNITS.has(text.charCodeAt(index));
}

/** The length of `text` in UTF-8 bytes. */
export function utf8ByteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

/** The number of code points in `text`: a surrogate pair is one character. */
function codePointLength(text: string): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    if ((text.codePointAt(index) as number) > 0xffff) {
      index += 1;
    }
    count += 1;
  }
  return count;
}

// Trimming walks the ends instead of using a regex: `[\u2026]+$` backtracks
// quadratically over a long whitespace run in the middle of a page.

/** `text` without leading Unicode `White_Space`. */
export function trimWhitespaceStart(text: string): string {
  let start = 0;
  while (start < text.length && isWhitespaceAt(text, start)) {
    start += 1;
  }
  return text.slice(start);
}

/** `text` without leading or trailing Unicode `White_Space`. */
export function trimWhitespace(text: string): string {
  const trimmed = trimWhitespaceStart(text);
  let end = trimmed.length;
  while (end > 0 && isWhitespaceAt(trimmed, end - 1)) {
    end -= 1;
  }
  return trimmed.slice(0, end);
}

/** Whether `text` is empty or only Unicode `White_Space`. */
export function isBlank(text: string): boolean {
  return trimWhitespaceStart(text).length === 0;
}

/** `text` with only `A`-`Z` lowercased, so offsets stay aligned with the original. */
export function asciiLowercase(text: string): string {
  return text.replace(ASCII_UPPERCASE_RUN, (run) => run.toLowerCase());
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
  let end = 0;
  for (let taken = 0; taken < maxChars && end < text.length; taken += 1) {
    end += (text.codePointAt(end) as number) > 0xffff ? 2 : 1;
  }
  return end >= text.length ? text : text.slice(0, end);
}

/** Offset of an ASCII `needle` in `haystack`, ignoring ASCII case only; `-1` if absent. */
export function indexOfAsciiCaseInsensitive(
  haystack: string,
  needle: string,
  fromIndex = 0,
): number {
  // Without the `u` flag, `i` never matches a non-ASCII character to an ASCII one
  // (`\u017f` is not `s`, the Kelvin sign is not `k`), so this is ASCII-only.
  const pattern = new RegExp(needle.replace(REGEX_SPECIAL_CHARACTER, '\\$&'), 'gi');
  pattern.lastIndex = fromIndex;
  return pattern.exec(haystack)?.index ?? -1;
}

/** The number of non-overlapping occurrences of a non-empty `needle`. */
export function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** UTF-8 bytes saved by replacing every non-ASCII whitespace character with one space. */
export function nonAsciiWhitespaceBytesSaved(text: string): number {
  let saved = 0;
  for (const [char] of text.matchAll(NON_ASCII_WHITESPACE)) {
    // U+0085 and U+00A0 are two bytes, the rest three.
    saved += char.charCodeAt(0) < 0x800 ? 1 : 2;
  }
  return saved;
}

/**
 * Characters a viewer would read: hidden blocks and tags removed, whitespace
 * collapsed. `lower` must already be ASCII-lowercased.
 */
export function visibleTextLen(lower: string): number {
  let text = lower.replace(HIDDEN_BLOCK, '');
  // An unclosed `<` opens a tag that runs to the end: nothing after it is text.
  const unclosed = text.indexOf('<', text.lastIndexOf('>') + 1);
  if (unclosed !== -1) {
    text = text.slice(0, unclosed);
  }
  // A closed tag separates words like whitespace does.
  const words = text
    .replace(CLOSED_TAG, ' ')
    .split(WHITESPACE_RUN)
    .filter((word) => word.length > 0);
  // The words, plus one space between each pair.
  return words.reduce(
    (total, word) => total + codePointLength(word),
    Math.max(words.length - 1, 0),
  );
}

/** The words of `text`, lowercased: runs of alphanumeric characters. */
export function lowercaseWords(text: string): string[] {
  return text
    .split(NON_ALPHANUMERIC_RUN)
    .filter((word) => word.length > 0)
    .map((word) => word.toLowerCase());
}
