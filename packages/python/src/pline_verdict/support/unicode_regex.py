"""Compile the signature patterns with Unicode-aware escapes, using the ``regex`` package.

The patterns are written with the meanings below, so a signature matches the same
text in every implementation of these checks. The ``regex`` package (not the
standard ``re``) is used because it has Unicode property classes. Where Python's
defaults differ, the pattern is rewritten; each difference would silently change
what a signature matches:

- ``\\s`` is Unicode ``White_Space``; Python's also matches U+001C to U+001F.
- ``\\b`` is a Unicode word boundary over ``Alphabetic``, marks, ``Nd``, ``Pc``
  and ``Join_Control`` characters; Python's ``\\w`` is a different set.
- ``\\d`` is any decimal digit (``\\p{Nd}``), made explicit.
- ``.`` excludes only ``\\n``, made explicit.
- A leading ``(?i)`` becomes the ``IGNORECASE`` flag (simple case folding).

Only the syntax the signatures use is supported. Anything else raises rather
than compiling to something that merely looks right.
"""

from __future__ import annotations

from collections.abc import Sequence

import regex

from .text import WHITESPACE_CLASS

_WORD_CHARACTER = r"[\p{Alphabetic}\p{M}\p{Nd}\p{Pc}\p{Join_Control}]"
_WORD_BOUNDARY = (
    f"(?:(?<={_WORD_CHARACTER})(?!{_WORD_CHARACTER})|(?<!{_WORD_CHARACTER})(?={_WORD_CHARACTER}))"
)

#: Escaped punctuation that means the same literal character in both dialects.
_LITERAL_ESCAPES = frozenset(".?()[]{}|*+^$\\/")

_CASE_INSENSITIVE_PREFIX = "(?i)"


def unicode_regex(pattern: str) -> regex.Pattern[str]:
    """Compile a signature pattern with the escape meanings described above."""
    case_insensitive = pattern.startswith(_CASE_INSENSITIVE_PREFIX)
    body = pattern[len(_CASE_INSENSITIVE_PREFIX) :] if case_insensitive else pattern
    flags = regex.VERSION0 | (regex.IGNORECASE if case_insensitive else 0)
    return regex.compile(_translate(body, pattern), flags)


def unicode_regex_any_of(patterns: Sequence[str], *, case_insensitive: bool) -> regex.Pattern[str]:
    """Join alternatives into one pattern: ``(?i)(?:a)|(?:b)|…``."""
    combined = "|".join(f"(?:{pattern})" for pattern in patterns)
    return unicode_regex(f"{_CASE_INSENSITIVE_PREFIX}{combined}" if case_insensitive else combined)


def _translate(body: str, whole_pattern: str) -> str:
    def unsupported(what: str) -> SyntaxError:
        return SyntaxError(f"unicode_regex: unsupported {what} in pattern {whole_pattern!r}")

    translated: list[str] = []
    in_class = False
    index = 0
    while index < len(body):
        char = body[index]
        if char == "\\":
            index += 1
            if index >= len(body):
                raise unsupported("trailing backslash")
            escaped = body[index]
            if escaped == "s":
                translated.append(WHITESPACE_CLASS if in_class else f"[{WHITESPACE_CLASS}]")
            elif escaped == "d":
                translated.append(r"\p{Nd}")
            elif escaped == "b" and not in_class:
                translated.append(_WORD_BOUNDARY)
            elif escaped == "-":
                translated.append(r"\-")
            elif escaped in _LITERAL_ESCAPES:
                translated.append(f"\\{escaped}")
            else:
                raise unsupported(f"escape \\{escaped}")
        elif in_class:
            if char == "[":
                raise unsupported("nested character class")
            in_class = char != "]"
            translated.append(char)
        elif char == "[":
            in_class = True
            translated.append(char)
        elif (
            char == "("
            and body[index + 1 : index + 2] == "?"
            and body[index + 2 : index + 3] != ":"
        ):
            raise unsupported("group syntax")
        elif char == ".":
            translated.append(r"[^\n]")
        else:
            translated.append(char)
        index += 1
    if in_class:
        raise unsupported("unterminated character class")
    return "".join(translated)
