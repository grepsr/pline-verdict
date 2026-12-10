// The content-extractor second opinion on sparse pages, using rs-trafilatura through
// its npm binding.

import { createRequire } from 'node:module';

import {
  indexOfAsciiCaseInsensitive,
  lowercaseWords,
  trimWhitespace,
  utf8ByteLength,
} from '../support/text.js';

/**
 * The part of the `trafilatura` package (a napi-rs binding of the `rs-trafilatura`
 * content extractor) that the second opinion reads.
 */
interface TrafilaturaResult {
  contentText?: string;
  metadata: {
    title?: string;
    description?: string;
    siteName?: string;
  };
}

interface TrafilaturaBinding {
  extract(html: string): TrafilaturaResult;
}

let binding: TrafilaturaBinding | undefined;

/**
 * Loads the native extractor on first use rather than at import, so the checks
 * that never reach the second opinion keep working on a platform the binding
 * ships no binary for.
 */
function trafilatura(): TrafilaturaBinding {
  if (binding === undefined) {
    try {
      binding = createRequire(import.meta.url)('trafilatura') as TrafilaturaBinding;
    } catch (error) {
      throw new Error(
        `@pline/pline-verdict: the content extractor (npm package "trafilatura") could not be ` +
          `loaded on ${process.platform}-${process.arch}. It ships native binaries for ` +
          'linux-gnu, darwin and win32 on x64 and arm64.',
        { cause: error },
      );
    }
  }
  return binding;
}

/** The raw text between `<title…>` and `</title`, which metadata may report with its site name cut off. */
function rawTitle(html: string): string | null {
  const start = indexOfAsciiCaseInsensitive(html, '<title');
  if (start === -1) {
    return null;
  }
  const openEnd = html.indexOf('>', start);
  if (openEnd === -1) {
    return null;
  }
  const close = indexOfAsciiCaseInsensitive(html, '</title', openEnd + 1);
  return close === -1 ? null : html.slice(openEnd + 1, close);
}

/**
 * Whether `rs-trafilatura`'s extraction holds no word of the page's own: on an
 * empty shell it falls back to the `<title>` and meta description, often
 * repeating them with no space between copies, so every word it returns already
 * appears there.
 *
 * An extraction error counts as "has text of its own".
 */
export function extractionFindsNoOwnText(html: string): boolean {
  const extract = trafilatura().extract;
  let extracted: TrafilaturaResult;
  try {
    extracted = extract(html);
  } catch {
    return false;
  }
  const { metadata } = extracted;

  const knownTexts = [metadata.title, metadata.description, metadata.siteName, rawTitle(html)]
    .filter((text): text is string => text !== undefined && text !== null)
    .map(trimWhitespace)
    .filter((text) => text.length > 0);
  // Longest first, so a full title goes before the site name it contains.
  knownTexts.sort((left, right) => utf8ByteLength(right) - utf8ByteLength(left));

  let remaining = extracted.contentText ?? '';
  for (const text of knownTexts) {
    remaining = remaining.split(text).join(' ');
  }
  const knownWords = new Set(knownTexts.flatMap(lowercaseWords));
  return !lowercaseWords(remaining).some((word) => !knownWords.has(word));
}
