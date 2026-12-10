// The string helpers and the signature-pattern compiler in src/support/.

import { describe, expect, it } from 'vitest';

import { unicodeRegex, unicodeRegexAnyOf } from '../../src/support/unicode-regex.js';
import {
  asciiLowercase,
  countOccurrences,
  indexOfAsciiCaseInsensitive,
  isBlank,
  lowercaseWords,
  trimWhitespace,
  trimWhitespaceStart,
  truncateToChars,
  utf8ByteLength,
  visibleTextLen,
} from '../../src/support/text.js';

describe('string semantics', () => {
  it('measures length in UTF-8 bytes', () => {
    expect(utf8ByteLength('abc')).toBe(3);
    expect(utf8ByteLength('é')).toBe(2);
    expect(utf8ByteLength('情')).toBe(3);
    expect(utf8ByteLength('😀')).toBe(4);
  });

  it('truncates by code point, not UTF-16 unit', () => {
    expect(truncateToChars('a😀b', 2)).toBe('a😀');
    expect(truncateToChars('😀😀😀', 1)).toBe('😀');
    expect(truncateToChars('abc', 3)).toBe('abc');
    expect(truncateToChars('abc', 10)).toBe('abc');
    expect(truncateToChars('abc', 0)).toBe('');
  });

  it('lowercases ASCII only', () => {
    expect(asciiLowercase('<BODY Class="İÉ">')).toBe('<body class="İÉ">');
    // `toLowerCase` would change the length of this string; offsets must stay aligned.
    expect(asciiLowercase('İ<BODY').indexOf('<body')).toBe(1);
  });

  it('trims Unicode White_Space, which is not what JavaScript trims', () => {
    // U+0085 (NEL) is Unicode White_Space but not whitespace to `String.prototype.trim`.
    expect(trimWhitespace('\u0085 x \u0085')).toBe('x');
    expect(isBlank('\u0085\u00a0\u3000 \t\r\n')).toBe(true);
    // U+FEFF (BOM) is whitespace to `String.prototype.trim` but not Unicode White_Space.
    expect(trimWhitespace('\ufeffx')).toBe('\ufeffx');
    expect(isBlank('\ufeff')).toBe(false);
    expect(trimWhitespaceStart('  <a> ')).toBe('<a> ');
    expect(isBlank('')).toBe(true);
  });

  it('counts substring occurrences', () => {
    expect(countOccurrences('aaaa', 'aa')).toBe(2);
    expect(countOccurrences('<script><script>', '<script')).toBe(2);
  });

  it('finds an ASCII needle ignoring ASCII case only', () => {
    expect(indexOfAsciiCaseInsensitive('<HTML><BoDy>', '<body')).toBe(6);
    expect(indexOfAsciiCaseInsensitive('<html>', '<body')).toBe(-1);
    expect(indexOfAsciiCaseInsensitive('<body><body>', '<body', 1)).toBe(6);
    // U+212A KELVIN SIGN folds to "k" under Unicode rules, but is not ASCII "k".
    expect(indexOfAsciiCaseInsensitive('<\u212Aey', '<key')).toBe(-1);
  });

  it('splits words on anything that is not alphanumeric', () => {
    expect(lowercaseWords('Project Manager | Acme-Co 2026')).toEqual([
      'project',
      'manager',
      'acme',
      'co',
      '2026',
    ]);
    expect(lowercaseWords('Čeština 日本語')).toEqual(['čeština', '日本語']);
    expect(lowercaseWords(' · — ')).toEqual([]);
  });
});

describe('visibleTextLen', () => {
  it('counts text outside tags with whitespace collapsed', () => {
    expect(visibleTextLen('<p>hello   world</p>')).toBe(11);
    expect(visibleTextLen('<p>a</p><p>b</p>')).toBe(3);
    expect(visibleTextLen('  <p>  a  </p>  ')).toBe(1);
    expect(visibleTextLen('')).toBe(0);
  });

  it('drops script, style, noscript, template and svg blocks', () => {
    expect(visibleTextLen('a<script>var x = 1;</script>b')).toBe(2);
    expect(visibleTextLen('a<style>p{}</style><noscript>enable js</noscript>b')).toBe(2);
    expect(visibleTextLen('a<template><p>t</p></template><svg><text>s</text></svg>b')).toBe(2);
    expect(visibleTextLen('<svg></svg>a<script></script>b<style></style>c')).toBe(3);
  });

  it('hides everything after an unclosed hidden block', () => {
    expect(visibleTextLen('shown<script>never closed <p>hidden</p>')).toBe(5);
  });

  it('counts a ">" outside a tag as text', () => {
    expect(visibleTextLen('a > b')).toBe(5);
  });

  it('counts an astral character once', () => {
    expect(visibleTextLen('<p>😀😀</p>')).toBe(2);
  });
});

describe('unicodeRegex', () => {
  it('turns a leading (?i) into the case-insensitive flag', () => {
    expect(unicodeRegex('(?i)access\\s+denied').test('ACCESS   Denied')).toBe(true);
    expect(unicodeRegex('access').test('ACCESS')).toBe(false);
  });

  it('matches \\s as Unicode White_Space', () => {
    expect(unicodeRegex('a\\sb').test('a\u0085b')).toBe(true);
    expect(unicodeRegex('a\\sb').test('a\ufeffb')).toBe(false);
    expect(unicodeRegex('a[^\\s]b').test('a\u0085b')).toBe(false);
    expect(unicodeRegex('a[^\\s]b').test('a\ufeffb')).toBe(true);
  });

  it('matches \\d as any decimal digit', () => {
    expect(unicodeRegex('^\\d+$').test('١٢٣')).toBe(true);
  });

  it('matches \\b as a Unicode word boundary', () => {
    // "é" is a word character, so there is no boundary between "é" and "vite".
    expect(unicodeRegex('\\bvite\\b').test('évite')).toBe(false);
    expect(unicodeRegex('\\bvite\\b').test('/@vite/client')).toBe(true);
    expect(/\bvite\b/.test('évite')).toBe(true);
  });

  it('lets "." cross a carriage return but not a newline', () => {
    expect(unicodeRegex('a.b').test('a\rb')).toBe(true);
    expect(unicodeRegex('a.b').test('a\nb')).toBe(false);
    expect(unicodeRegex('a[.]b').test('axb')).toBe(false);
  });

  it('refuses syntax it does not translate', () => {
    for (const pattern of ['\\w+', 'a(?=b)', '(?P<name>a)', 'a(?i)b', '[a[b]]', '[abc', '\\x41']) {
      expect(() => unicodeRegex(pattern), pattern).toThrow(SyntaxError);
    }
  });

  it('joins alternatives as non-capturing groups', () => {
    const anyOf = unicodeRegexAnyOf(['a|b', 'c'], true);
    expect(anyOf.exec('xxC')?.[0]).toBe('C');
    expect(anyOf.global).toBe(false);
  });
});
