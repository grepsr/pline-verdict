# The signature-pattern compiler in support/unicode_regex.py.
from __future__ import annotations

import re

import pytest
import regex

from pline_verdict.support.unicode_regex import unicode_regex, unicode_regex_any_of


class TestUnicodeRegex:
    def test_turns_a_leading_case_insensitive_group_into_the_ignorecase_flag(self) -> None:
        assert unicode_regex(r"(?i)access\s+denied").search("ACCESS   Denied") is not None
        assert unicode_regex("access").search("ACCESS") is None
        assert unicode_regex(r"(?i)access").flags & regex.IGNORECASE

    def test_matches_backslash_s_as_unicode_white_space(self) -> None:
        assert unicode_regex(r"a\sb").search("a\u0085b") is not None
        assert unicode_regex(r"a\sb").search("a\ufeffb") is None
        assert unicode_regex(r"a[^\s]b").search("a\u0085b") is None
        assert unicode_regex(r"a[^\s]b").search("a\ufeffb") is not None
        # Python's own `\s` also matches U+001C to U+001F; White_Space does not.
        assert re.search(r"a\sb", "a\x1cb") is not None
        assert unicode_regex(r"a\sb").search("a\x1cb") is None
        assert unicode_regex(r"a[^\s]b").search("a\x1cb") is not None

    def test_matches_backslash_d_as_any_decimal_digit(self) -> None:
        assert unicode_regex(r"^\d+$").search("١٢٣") is not None

    def test_matches_backslash_b_as_a_unicode_word_boundary(self) -> None:
        # "é" is a word character, so there is no boundary between "é" and "vite".
        assert unicode_regex(r"\bvite\b").search("évite") is None
        assert unicode_regex(r"\bvite\b").search("/@vite/client") is not None
        # A combining mark or U+200D ZERO WIDTH JOINER is a Unicode word character but
        # not one to Python's own `\b`.
        for prefix in ("\u0301", "\u200d"):
            assert re.search(r"\bvite\b", f"{prefix}vite") is not None, repr(prefix)
            assert unicode_regex(r"\bvite\b").search(f"{prefix}vite") is None, repr(prefix)

    def test_lets_dot_cross_a_carriage_return_but_not_a_newline(self) -> None:
        assert unicode_regex("a.b").search("a\rb") is not None
        assert unicode_regex("a.b").search("a\nb") is None
        assert unicode_regex("a[.]b").search("axb") is None

    @pytest.mark.parametrize(
        "pattern", [r"\w+", "a(?=b)", "(?P<name>a)", "a(?i)b", "[a[b]]", "[abc", r"\x41"]
    )
    def test_refuses_syntax_it_does_not_translate(self, pattern: str) -> None:
        with pytest.raises(SyntaxError):
            unicode_regex(pattern)

    def test_joins_alternatives_as_non_capturing_groups(self) -> None:
        any_of = unicode_regex_any_of(["a|b", "c"], case_insensitive=True)
        match = any_of.search("xxC")
        assert match is not None
        assert match.group(0) == "C"
        assert any_of.groups == 0
