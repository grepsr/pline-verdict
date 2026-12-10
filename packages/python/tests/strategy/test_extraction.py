# The content-extractor second opinion on sparse pages.
# ruff: noqa: E501  (HTML page literals are kept on one line, as in the TypeScript tests)
from __future__ import annotations

import json

import pytest

from pline_verdict import check_scrape_validity
from pline_verdict.strategy.extraction import extraction_finds_no_own_text
from pline_verdict.strategy.shell import html_suggests_js_shell

from ..pages import fixture


class TestExtractionSecondOpinion:
    # Sparse shells the markup rules cannot place: a custom element mount, one or
    # two scripts, or only nav and footer chrome around an empty container.
    @pytest.mark.parametrize(
        "shell",
        [
            '<!DOCTYPE html><html><head><title>Dashboard | Acme</title><script type="module" src="/main.js"></script></head><body><acme-app></acme-app></body></html>',
            '<!DOCTYPE html><html><head><title>Flights from London to Paris | FlyCo</title><meta name="description" content="Compare cheap flights from London to Paris."></head><body><div id="main-app"><div class="spinner"></div></div><script src="/vendor.js"></script><script src="/bundle.js"></script></body></html>',
            '<!DOCTYPE html><html><head><title>Acme Portal</title><script src="/runtime.js"></script></head><body><nav><a href="/">Home</a> <a href="/about">About</a> <a href="/contact">Contact</a></nav><div class="page"></div><footer>© 2026 Acme Inc. All rights reserved. Privacy policy · Terms of use</footer></body></html>',
        ],
    )
    def test_flags_sparse_shells_with_no_text_beyond_their_title(self, shell: str) -> None:
        assert html_suggests_js_shell(shell) is True, shell
        assert extraction_finds_no_own_text(shell) is True, shell

    @pytest.mark.parametrize(
        "page",
        [
            '<html><head><title>Status</title><script src="/s.js"></script></head><body><p>OK</p></body></html>',
            '<!DOCTYPE html><html><head><title>Unsubscribed</title><script src="/s.js"></script></head><body><h1>You have been unsubscribed</h1><p>You will no longer receive these emails.</p></body></html>',
            '<!DOCTYPE html><html><head><title>Acme Portal</title><script src="/runtime.js"></script></head><body><nav><a href="/">Home</a> <a href="/about">About</a></nav><main><p>Your order 1234 has shipped.</p></main><footer>© 2026 Acme Inc.</footer></body></html>',
            '<!DOCTYPE html><html><head><title>Opening hours</title><script src="/s.js"></script></head><body><div class="cookie">We use cookies. Accept all | Privacy policy</div><main><h1>Opening hours</h1><p>Mon-Fri 9:00-17:00. Closed on weekends.</p></main><footer>© 2026 Shop</footer></body></html>',
        ],
    )
    def test_keeps_tiny_real_pages_that_say_something_of_their_own(self, page: str) -> None:
        assert html_suggests_js_shell(page) is False, page
        assert extraction_finds_no_own_text(page) is False, page

    def test_sees_through_a_title_repeated_with_no_space_between_copies(self) -> None:
        # With no body text the extractor returns the text of <html>, <head> and
        # <title> back to back: "Acme PortalAcme PortalAcme Portal".
        shell = '<html><head><title>Acme Portal</title></head><body><div id="shell"></div><script src="/a.js"></script></body></html>'
        assert extraction_finds_no_own_text(shell) is True

    def test_counts_text_outside_paragraphs_as_the_pages_own(self) -> None:
        page = '<html><head><title>Acme Portal</title></head><body><div>Maintenance tonight</div><script src="/a.js"></script></body></html>'
        assert extraction_finds_no_own_text(page) is False

    def test_treats_the_meta_description_and_site_name_as_already_known(self) -> None:
        shell = '<html><head><title>Fares</title><meta property="og:site_name" content="FlyCo"><meta name="description" content="Compare cheap flights."></head><body><div>FlyCo</div><div>Compare cheap flights.</div><script src="/a.js"></script></body></html>'
        assert extraction_finds_no_own_text(shell) is True

    def test_treats_a_title_cut_down_by_the_extractor_as_known_in_full(self) -> None:
        # The extractor's title drops the part after the separator, so only the raw
        # <title> makes "Open roles" known.
        html = '<html><head><title>Project Manager : Open roles</title></head><body><span>Open roles.</span><script src="/a.js"></script></body></html>'
        assert extraction_finds_no_own_text(html) is True

    def test_skips_a_paragraph_whose_parent_is_boilerplate(self) -> None:
        # Were the menu paragraph scraped, it alone would be the content and the
        # page would look empty; skipping it lets the <div> text be read instead.
        page = '<html><head><title>Acme</title></head><body><ul><li class="menu-item"><p>Acme</p></li></ul><div>Maintenance tonight</div><script src="/a.js"></script></body></html>'
        assert extraction_finds_no_own_text(page) is False

    def test_ignores_boilerplate_containers_when_scraping_paragraphs(self) -> None:
        shell = '<html><head><title>Acme</title></head><body><div class="cookie-notice"><p>We value your privacy.</p></div><ul><li class="menu-item"><p>Pricing</p></li></ul><script src="/a.js"></script></body></html>'
        # The cookie <div> is cleaned away. The menu paragraph is discarded with its
        # <li>, but its text still shows up once the whole document is read.
        assert extraction_finds_no_own_text(shell) is False
        hidden_only = '<html><head><title>Acme</title></head><body><div class="cookie-notice"><p>We value your privacy.</p></div><script src="/a.js"></script></body></html>'
        assert extraction_finds_no_own_text(hidden_only) is True

    def test_reads_article_text_published_as_json_ld(self) -> None:
        article_body = "The council approved the new budget on Tuesday after a long debate. " * 3
        page = f'<html><head><title>Budget</title><script type="application/ld+json">{{"@type":"NewsArticle","headline":"Budget","articleBody":{json.dumps(article_body)}}}</script></head><body><div id="shell"></div></body></html>'
        assert extraction_finds_no_own_text(page) is False

    def test_does_not_let_text_hidden_in_noscript_or_scripts_count(self) -> None:
        shell = '<html><head><title>Acme</title></head><body><noscript>Please enable JavaScript to use this application.</noscript><script>var message = "Loading the dashboard";</script></body></html>'
        assert extraction_finds_no_own_text(shell) is True

    def test_removes_the_text_trailing_a_cleaned_element_along_with_it(self) -> None:
        # "tail" text after </footer> goes with the footer; text before it stays.
        tail_only = '<html><head><title>Acme</title></head><body><footer>Legal</footer>trailing words<div></div><script src="/a.js"></script></body></html>'
        assert extraction_finds_no_own_text(tail_only) is True
        leading = '<html><head><title>Acme</title></head><body>leading words<footer>Legal</footer><script src="/a.js"></script></body></html>'
        assert extraction_finds_no_own_text(leading) is False

    def test_copes_with_markup_nested_far_deeper_than_a_call_stack_allows(self) -> None:
        # rs-trafilatura is slow on very deep nesting (tens of seconds at 20,000
        # levels), so the test stays at a depth that runs quickly.
        depth = 2_000
        nested = f'<html><head><title>Deep</title></head><body>{"<div>" * depth}{"</div>" * depth}<script src="/a.js"></script></body></html>'
        assert extraction_finds_no_own_text(nested) is True


# Pages where text the extractor keeps decides the answer.
class TestTextTheExtractorKeeps:
    def test_counts_noscript_and_cookie_banner_text_the_extractor_keeps_as_the_pages_own(
        self,
    ) -> None:
        assert (
            extraction_finds_no_own_text(
                "<noscript>Please enable JavaScript to use this application."
            )
            is False
        )
        assert (
            extraction_finds_no_own_text(
                '<div class="cookie">We use cookies. Accept all | Privacy policy'
            )
            is False
        )

    def test_accepts_a_real_page_whose_links_sit_inside_an_unclosed_noscript(self) -> None:
        result = check_scrape_validity(status=200, html=fixture("unclosed-noscript-page"))
        assert result.is_js_shell is False
        assert result.is_win is True

    def test_rejects_a_shell_whose_only_text_sits_inside_unclosed_noscript_notices(
        self,
    ) -> None:
        result = check_scrape_validity(status=200, html=fixture("unclosed-noscript-shell"))
        assert result.is_js_shell is True
        assert result.is_win is False


class TestLoadingTheExtractor:
    def test_names_the_package_and_platform_and_keeps_the_import_error(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        import sys

        from pline_verdict.strategy import extraction

        monkeypatch.setattr(extraction, "_binding", None)
        # A `None` entry in `sys.modules` makes `import rs_trafilatura` raise ImportError.
        monkeypatch.setitem(sys.modules, "rs_trafilatura", None)
        with pytest.raises(RuntimeError, match='"rs-trafilatura"') as raised:
            extraction_finds_no_own_text("<html><body><script></script></body></html>")
        assert "https://rustup.rs" in str(raised.value)
        assert isinstance(raised.value.__cause__, ImportError)
