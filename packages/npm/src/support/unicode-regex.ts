// Compiles the signature patterns with Unicode-aware `\s`, `\d`, `\b` and `.`.

import { WHITESPACE_CLASS } from './text.js';

/**
 * Word characters for `\b`, as Unicode defines them: `\p{Alphabetic}`, marks,
 * decimal digits, connector punctuation and join controls.
 */
const WORD_CHARACTER = '[\\p{Alphabetic}\\p{M}\\p{Nd}\\p{Pc}\\p{Join_Control}]';
const WORD_BOUNDARY = `(?:(?<=${WORD_CHARACTER})(?!${WORD_CHARACTER})|(?<!${WORD_CHARACTER})(?=${WORD_CHARACTER}))`;

/** Escaped punctuation that keeps its literal meaning. */
const LITERAL_ESCAPES = new Set([
  '.',
  '?',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '|',
  '*',
  '+',
  '^',
  '$',
  '\\',
  '/',
]);

const CASE_INSENSITIVE_PREFIX = '(?i)';

/**
 * Compile a signature pattern with Unicode-aware escapes, so a signature matches
 * the same text in every implementation of these checks.
 *
 * The patterns are written with these meanings, which differ from JavaScript's
 * defaults; each difference would silently change what a signature matches:
 *
 * - `\s` is Unicode `White_Space`; JavaScript's `\s` also matches U+FEFF and
 *   misses U+0085.
 * - `\d` is any decimal digit (`\p{Nd}`); JavaScript's is ASCII only.
 * - `\b` is a Unicode word boundary; JavaScript's is ASCII only.
 * - `.` excludes only `\n`; JavaScript's also excludes `\r`, U+2028 and U+2029.
 * - A leading `(?i)` makes the pattern case-insensitive.
 *
 * Only the syntax the signatures use is supported. Anything else throws rather
 * than compiling to something that merely looks right.
 */
export function unicodeRegex(pattern: string): RegExp {
  const caseInsensitive = pattern.startsWith(CASE_INSENSITIVE_PREFIX);
  const body = caseInsensitive ? pattern.slice(CASE_INSENSITIVE_PREFIX.length) : pattern;
  return new RegExp(translate(body, pattern), caseInsensitive ? 'iu' : 'u');
}

function translate(body: string, wholePattern: string): string {
  const unsupported = (what: string): never => {
    throw new SyntaxError(
      `unicodeRegex: unsupported ${what} in pattern ${JSON.stringify(wholePattern)}`,
    );
  };
  let translated = '';
  let inClass = false;
  for (let index = 0; index < body.length; index += 1) {
    const char = body.charAt(index);
    if (char === '\\') {
      index += 1;
      const escaped = body.charAt(index);
      if (escaped === 's') {
        translated += inClass ? WHITESPACE_CLASS : `[${WHITESPACE_CLASS}]`;
      } else if (escaped === 'd') {
        translated += '\\p{Nd}';
      } else if (escaped === 'b' && !inClass) {
        translated += WORD_BOUNDARY;
      } else if (escaped === '-') {
        // Unicode-mode JavaScript only accepts `\-` inside a class.
        translated += inClass ? '\\-' : '-';
      } else if (LITERAL_ESCAPES.has(escaped)) {
        translated += `\\${escaped}`;
      } else {
        unsupported(`escape \\${escaped}`);
      }
    } else if (inClass) {
      if (char === '[') {
        unsupported('nested character class');
      }
      inClass = char !== ']';
      translated += char;
    } else if (char === '[') {
      inClass = true;
      translated += char;
    } else if (char === '(' && body.charAt(index + 1) === '?' && body.charAt(index + 2) !== ':') {
      unsupported('group syntax');
    } else if (char === '.') {
      translated += '[^\\n]';
    } else {
      translated += char;
    }
  }
  if (inClass) {
    unsupported('unterminated character class');
  }
  return translated;
}

/** Join alternatives into one pattern: `(?i)(?:a)|(?:b)|…`. */
export function unicodeRegexAnyOf(patterns: readonly string[], caseInsensitive: boolean): RegExp {
  const combined = patterns.map((pattern) => `(?:${pattern})`).join('|');
  return unicodeRegex(caseInsensitive ? `${CASE_INSENSITIVE_PREFIX}${combined}` : combined);
}
