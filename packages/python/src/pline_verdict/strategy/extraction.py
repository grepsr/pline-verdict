# The content-extractor second opinion on sparse pages, using rs-trafilatura through
# its PyPI binding.
from __future__ import annotations

import platform
from types import ModuleType

from ..support.text import (
    find_ascii_case_insensitive,
    lowercase_words,
    trim_whitespace,
    utf8_byte_length,
)

_binding: ModuleType | None = None


def _trafilatura() -> ModuleType:
    """Loads the native extractor on first use rather than at import, so the
    checks that never reach the second opinion keep working where the binding
    cannot be loaded."""
    global _binding
    if _binding is None:
        try:
            import rs_trafilatura
        except ImportError as error:
            raise RuntimeError(
                'pline-verdict: the content extractor (PyPI package "rs-trafilatura") could not be '
                f"loaded on {platform.system()}-{platform.machine()} with Python "
                f"{platform.python_version()}. It publishes a prebuilt wheel only for CPython 3.12 "
                "on Linux x86_64; elsewhere pip builds it from source, which needs Rust 1.86 or "
                "later (https://rustup.rs). Install it, then reinstall rs-trafilatura."
            ) from error
        _binding = rs_trafilatura
    return _binding


def _raw_title(html: str) -> str | None:
    """The raw text between ``<title…>`` and ``</title``, which metadata may report
    with its site name cut off."""
    start = find_ascii_case_insensitive(html, "<title")
    if start == -1:
        return None
    open_end = html.find(">", start)
    if open_end == -1:
        return None
    close = find_ascii_case_insensitive(html, "</title", open_end + 1)
    return None if close == -1 else html[open_end + 1 : close]


def extraction_finds_no_own_text(html: str) -> bool:
    """Whether rs-trafilatura's extraction holds no word of the page's own.

    On an empty shell it falls back to the ``<title>`` and meta description, often
    repeating them with no space between copies, so every word it returns already
    appears there. An extraction error counts as "has text of its own".
    """
    extract = _trafilatura().extract
    try:
        # The extractor's default options.
        extracted = extract(html)
    except Exception:
        return False
    candidates = [extracted.title, extracted.description, extracted.sitename, _raw_title(html)]
    known_texts = [
        text for text in (trim_whitespace(c) for c in candidates if c is not None) if text
    ]
    # Longest first, so a full title goes before the site name it contains.
    # `list.sort` is stable, so texts of equal length keep their order.
    known_texts.sort(key=utf8_byte_length, reverse=True)
    remaining = extracted.main_content or ""
    for text in known_texts:
        remaining = remaining.replace(text, " ")
    known_words = {word for text in known_texts for word in lowercase_words(text)}
    return not any(word not in known_words for word in lowercase_words(remaining))
