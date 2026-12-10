# The order check_scrape_validity evaluates its steps in, and which checks it skips.
# ruff: noqa: E501  (HTML page literals are kept on one line, as in the TypeScript tests)
from __future__ import annotations

from dataclasses import dataclass

import pytest

from pline_verdict import check_scrape_validity

# A sparse page the markup rules cannot place, so only the extractor decides it.
SPARSE_CUSTOM_ELEMENT = '<html><head><title>Dashboard</title><script src="/main.js"></script></head><body><acme-app></acme-app></body></html>'


@dataclass
class FakeExtractor:
    """Counts calls into the content extractor, the costly step behind the shell check."""

    calls: int = 0
    answer: bool = True

    def __call__(self, html: str) -> bool:
        self.calls += 1
        return self.answer


@pytest.fixture
def extractor(monkeypatch: pytest.MonkeyPatch) -> FakeExtractor:
    fake = FakeExtractor()
    monkeypatch.setattr("pline_verdict.strategy.shell.extraction_finds_no_own_text", fake)
    return fake


class TestCheckScrapeValidityEvaluatesItsStepsInOrder:
    def test_skips_the_shell_check_on_a_block_page(self, extractor: FakeExtractor) -> None:
        result = check_scrape_validity(status=403, html=SPARSE_CUSTOM_ELEMENT)
        assert result.anti_bot_reason == "http_status:403"
        assert result.is_js_shell is None
        assert extractor.calls == 0

    def test_runs_the_extractor_at_most_once_per_call(self, extractor: FakeExtractor) -> None:
        result = check_scrape_validity(status=200, html=SPARSE_CUSTOM_ELEMENT)
        assert result.is_js_shell is True
        assert result.is_win is False
        assert extractor.calls == 1

    def test_still_reports_the_shell_on_a_failing_status(self, extractor: FakeExtractor) -> None:
        # The verdict stops at the status, but `is_js_shell` is still reported.
        extractor.answer = False
        result = check_scrape_validity(status=500, html=SPARSE_CUSTOM_ELEMENT)
        assert result.is_win is False
        assert result.is_js_shell is False
        assert extractor.calls == 1
