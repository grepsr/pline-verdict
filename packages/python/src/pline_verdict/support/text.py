"""String helpers that measure text the same way in every implementation of these checks.

Lengths are in UTF-8 bytes, windows in code points, case folding is ASCII-only and
whitespace is Unicode ``White_Space``. Python's ``strip()`` and ``isspace()`` also
treat U+001C to U+001F as whitespace, and its ``isalnum()`` is not Unicode
``Alphabetic``, so thresholds and word splits would drift if the built-ins were
used directly.
"""

from __future__ import annotations

import regex

#: The Unicode ``White_Space`` code points.
UNICODE_WHITESPACE = (
    "\t\n\x0b\x0c\r \x85\xa0\u1680"
    "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
    "\u2028\u2029\u202f\u205f\u3000"
)
_WHITESPACE_SET = frozenset(UNICODE_WHITESPACE)

#: The ``White_Space`` code points as the inside of a regex character class.
WHITESPACE_CLASS = r"\t\n\x0b\x0c\r \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000"

_ASCII_LOWER = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")
_WHITESPACE_RUN = regex.compile(f"[{WHITESPACE_CLASS}]+")
_NON_ASCII_WHITESPACE = regex.compile(
    r"[\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]"
)
# A word character: Unicode Alphabetic, or Numeric (Nd, Nl, No).
_NON_ALPHANUMERIC_RUN = regex.compile(r"[^\p{Alphabetic}\p{Nd}\p{Nl}\p{No}]+")
_CLOSED_TAG = regex.compile(r"<[^>]*>")


def utf8_byte_length(text: str) -> int:
    """The length of ``text`` in UTF-8 bytes."""
    if text.isascii():
        return len(text)
    return len(text.encode("utf-8", "surrogatepass"))


def is_unicode_whitespace(char: str) -> bool:
    """Whether ``char`` has the Unicode ``White_Space`` property."""
    return char in _WHITESPACE_SET


def trim_whitespace(text: str) -> str:
    """``text`` without leading or trailing Unicode ``White_Space``."""
    return text.strip(UNICODE_WHITESPACE)


def trim_whitespace_start(text: str) -> str:
    """``text`` without leading Unicode ``White_Space``."""
    return text.lstrip(UNICODE_WHITESPACE)


def is_blank(text: str) -> bool:
    """Whether ``text`` is empty or only Unicode ``White_Space``."""
    return not text.strip(UNICODE_WHITESPACE)


def ascii_lowercase(text: str) -> str:
    """``text`` with only ``A``-``Z`` lowercased, so offsets stay aligned with the original."""
    return text.translate(_ASCII_LOWER)


def truncate_to_chars(text: str, max_chars: int) -> str:
    """The first ``max_chars`` code points of ``text``."""
    return text if len(text) <= max_chars else text[:max_chars]


def find_ascii_case_insensitive(haystack: str, needle: str, start: int = 0) -> int:
    """Offset of an ASCII ``needle`` in ``haystack``, ignoring ASCII case only; ``-1`` if absent."""
    return ascii_lowercase(haystack).find(ascii_lowercase(needle), start)


def count_occurrences(haystack: str, needle: str) -> int:
    """The number of non-overlapping occurrences of ``needle``."""
    return haystack.count(needle)


def non_ascii_whitespace_bytes_saved(text: str) -> int:
    """UTF-8 bytes saved by replacing every non-ASCII whitespace character with one space."""
    saved = 0
    for match in _NON_ASCII_WHITESPACE.finditer(text):
        # U+0085 and U+00A0 are two bytes, the rest three.
        saved += 1 if ord(match.group()) < 0x800 else 2
    return saved


_HIDDEN_BLOCKS = (
    ("<script", "</script>"),
    ("<style", "</style>"),
    ("<noscript", "</noscript>"),
    ("<template", "</template>"),
    ("<svg", "</svg>"),
)


def _strip_hidden_blocks(lower: str) -> str:
    """The markup with ``<script>``, ``<style>``, ``<noscript>``, ``<template>`` and
    ``<svg>`` blocks cut out."""
    next_open = [lower.find(opening) for opening, _ in _HIDDEN_BLOCKS]
    kept: list[str] = []
    cursor = 0
    while True:
        earliest = -1
        for kind, (opening, _) in enumerate(_HIDDEN_BLOCKS):
            position = next_open[kind]
            if position != -1 and position < cursor:
                position = lower.find(opening, cursor)
                next_open[kind] = position
            if position != -1 and (earliest == -1 or position < next_open[earliest]):
                earliest = kind
        if earliest == -1:
            kept.append(lower[cursor:])
            break
        block_start = next_open[earliest]
        closing = _HIDDEN_BLOCKS[earliest][1]
        kept.append(lower[cursor:block_start])
        block_end = lower.find(closing, block_start)
        if block_end == -1:
            # An unclosed hidden block hides everything after it.
            break
        cursor = block_end + len(closing)
    return "".join(kept)


def visible_text_len(lower: str) -> int:
    """Characters a viewer would read: hidden blocks and tags removed, whitespace collapsed.

    ``lower`` must already be ASCII-lowercased.
    """
    stripped = _strip_hidden_blocks(lower)
    # An unclosed `<` opens a tag that runs to the end: nothing after it is text.
    unclosed = stripped.find("<", stripped.rfind(">") + 1)
    if unclosed != -1:
        stripped = stripped[:unclosed]
    # A closed tag separates words like whitespace does.
    text = _CLOSED_TAG.sub(" ", stripped)
    words = [word for word in _WHITESPACE_RUN.split(text) if word]
    if not words:
        return 0
    return sum(len(word) for word in words) + len(words) - 1


def lowercase_words(text: str) -> list[str]:
    """The words of ``text`` (runs of letters and digits), lowercased."""
    return [word.lower() for word in _NON_ALPHANUMERIC_RUN.split(text) if word]
