# The string helpers in support/text.py.
from __future__ import annotations

import sys

import regex

from pline_verdict.support.text import (
    UNICODE_WHITESPACE,
    ascii_lowercase,
    count_occurrences,
    find_ascii_case_insensitive,
    is_blank,
    lowercase_words,
    non_ascii_whitespace_bytes_saved,
    trim_whitespace,
    trim_whitespace_start,
    truncate_to_chars,
    utf8_byte_length,
    visible_text_len,
)


class TestStringSemantics:
    def test_measures_length_in_utf8_bytes(self) -> None:
        assert utf8_byte_length("abc") == 3
        assert utf8_byte_length("é") == 2
        assert utf8_byte_length("情") == 3
        assert utf8_byte_length("\U0001f600") == 4

    def test_truncates_by_code_point(self) -> None:
        # An astral character is one code point.
        assert truncate_to_chars("a\U0001f600b", 2) == "a\U0001f600"
        assert truncate_to_chars("\U0001f600\U0001f600\U0001f600", 1) == "\U0001f600"
        assert truncate_to_chars("abc", 3) == "abc"
        assert truncate_to_chars("abc", 10) == "abc"
        assert truncate_to_chars("abc", 0) == ""

    def test_lowercases_ascii_only(self) -> None:
        assert ascii_lowercase('<BODY Class="İÉ">') == '<body class="İÉ">'
        # `str.lower` would change the length of this string; offsets must stay aligned.
        assert ascii_lowercase("İ<BODY").find("<body") == 1
        assert len("İ<BODY".lower()) != len("İ<BODY")

    def test_trims_unicode_white_space_which_is_not_what_python_strips(self) -> None:
        # U+0085 (NEL) is Unicode White_Space.
        assert trim_whitespace("\u0085 x \u0085") == "x"
        assert is_blank("\u0085\u00a0\u3000 \t\r\n") is True
        # U+FEFF (BOM) is not Unicode White_Space.
        assert trim_whitespace("\ufeffx") == "\ufeffx"
        assert is_blank("\ufeff") is False
        # U+001C to U+001F are whitespace to `str.strip` but not Unicode White_Space.
        assert "\x1cx\x1f".strip() == "x"
        assert trim_whitespace("\x1cx\x1f") == "\x1cx\x1f"
        assert is_blank("\x1c\x1d\x1e\x1f") is False
        assert trim_whitespace_start("  <a> ") == "<a> "
        assert is_blank("") is True

    def test_counts_substring_occurrences(self) -> None:
        assert count_occurrences("aaaa", "aa") == 2
        assert count_occurrences("<script><script>", "<script") == 2

    def test_finds_an_ascii_needle_ignoring_ascii_case_only(self) -> None:
        assert find_ascii_case_insensitive("<HTML><BoDy>", "<body") == 6
        assert find_ascii_case_insensitive("<html>", "<body") == -1
        assert find_ascii_case_insensitive("<body><body>", "<body", 1) == 6
        # U+212A KELVIN SIGN folds to "k" under Unicode rules, but is not ASCII "k".
        assert find_ascii_case_insensitive("<Key", "<key") == -1

    def test_splits_words_on_anything_that_is_not_alphanumeric(self) -> None:
        assert lowercase_words("Project Manager | Acme-Co 2026") == [
            "project",
            "manager",
            "acme",
            "co",
            "2026",
        ]
        assert lowercase_words("Čeština 日本語") == [
            "čeština",
            "日本語",
        ]
        assert lowercase_words(" · — ") == []


class TestVisibleTextLen:
    def test_counts_text_outside_tags_with_whitespace_collapsed(self) -> None:
        assert visible_text_len("<p>hello   world</p>") == 11
        assert visible_text_len("<p>a</p><p>b</p>") == 3
        assert visible_text_len("  <p>  a  </p>  ") == 1
        assert visible_text_len("") == 0

    def test_drops_script_style_noscript_template_and_svg_blocks(self) -> None:
        assert visible_text_len("a<script>var x = 1;</script>b") == 2
        assert visible_text_len("a<style>p{}</style><noscript>enable js</noscript>b") == 2
        assert visible_text_len("a<template><p>t</p></template><svg><text>s</text></svg>b") == 2
        assert visible_text_len("<svg></svg>a<script></script>b<style></style>c") == 3

    def test_hides_everything_after_an_unclosed_hidden_block(self) -> None:
        assert visible_text_len("shown<script>never closed <p>hidden</p>") == 5

    def test_counts_a_gt_sign_outside_a_tag_as_text(self) -> None:
        assert visible_text_len("a > b") == 5

    def test_counts_an_astral_character_once(self) -> None:
        assert visible_text_len("<p>\U0001f600\U0001f600</p>") == 2


class TestWhitespaceSet:
    def test_the_spelled_out_set_is_exactly_unicode_white_space(self) -> None:
        # `str.strip` needs the characters written out; everything else uses the
        # property. This keeps the two from drifting apart.
        white_space = regex.compile(r"\p{White_Space}")
        from_property = {chr(cp) for cp in range(sys.maxunicode + 1) if white_space.match(chr(cp))}
        assert set(UNICODE_WHITESPACE) == from_property
        assert len(UNICODE_WHITESPACE) == len(from_property)

    def test_counts_the_bytes_saved_by_non_ascii_whitespace_only(self) -> None:
        # U+00A0 is two UTF-8 bytes and U+3000 three; ASCII whitespace saves nothing.
        assert non_ascii_whitespace_bytes_saved("a\u00a0b\u3000c d\te") == 1 + 2
