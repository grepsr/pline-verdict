# JavaScript-shell and partial-render detection.
# ruff: noqa: E501  (HTML page literals are kept on one line, as in the TypeScript tests)
from __future__ import annotations

import pytest

from pline_verdict.strategy.shell import (
    HEADED_PAGE_MIN_VISIBLE_CHARS,
    INLINE_DATA_SHELL_MIN_BYTES,
    SHORT_MARKUP_SHELL_MAX_VISIBLE_CHARS,
    SPARSE_BODY_MAX_VISIBLE_CHARS,
    app_script_count,
    body_text_looks_sparse,
    html_suggests_js_shell,
    html_suggests_partial_render,
    inline_data_bytes,
    strip_html_comments,
)
from pline_verdict.support.text import (
    ascii_lowercase,
    count_occurrences,
    trim_whitespace,
    truncate_to_chars,
    utf8_byte_length,
    visible_text_len,
)

from ..pages import (
    ANALYTICS_AND_JQUERY,
    CLASSIC_EMPTY_SHELL,
    COMMENTED_OUT_SCRIPTS_PAGE,
    SHORT_ERROR_PAGE,
    app_shell_with_heavy_inline_markup,
    heavy_markup_shell,
    hydration_page,
    login_card_page,
    page_with_inline_data,
    quotes_literal,
    short_page,
    short_server_rendered_page,
)

JS_SHELL_SCAN_CHARS = 262_144
IDEOGRAPHIC_SPACE = "\u3000"
REAL_PAGE = "<html><body>real rendered content here</body></html>"


def is_successful_js_shell(status: int, html: str) -> bool:
    """A fetched page with a successful status that is still an unrendered shell."""
    trimmed = trim_whitespace(html)
    return status < 400 and len(trimmed) > 0 and html_suggests_js_shell(trimmed)


def suggests_render_shortfall(html: str) -> bool:
    return html_suggests_js_shell(html) or html_suggests_partial_render(html)


def visible_body_chars(html: str) -> int:
    lower = ascii_lowercase(html)
    return visible_text_len(lower[lower.find("<body") :])


class TestHtmlSuggestsPartialRender:
    def test_flags_thin_text_over_a_large_embedded_state(self) -> None:
        partial = hydration_page(3_000, 30_000, "__PINIA_INITIAL_STATE__")
        assert html_suggests_partial_render(partial) is True
        assert suggests_render_shortfall(partial) is True
        # Markup alone is far beyond the empty-shell threshold, so the classic
        # check must not be what fires here.
        assert html_suggests_js_shell(partial) is False

    def test_accepts_a_rendered_page_with_the_same_state(self) -> None:
        rendered = hydration_page(20_000, 30_000, "__NEXT_DATA__")
        assert html_suggests_partial_render(rendered) is False
        assert suggests_render_shortfall(rendered) is False

    def test_ignores_thin_pages_without_hydration_state(self) -> None:
        assert (
            html_suggests_partial_render(hydration_page(3_000, 30_000, "someUnrelatedConfig"))
            is False
        )
        assert html_suggests_partial_render(hydration_page(3_000, 10_000, "__NUXT__")) is False

    def test_needs_a_body(self) -> None:
        state = f'<script>window.__NUXT__ = {{"blob":"{"x" * 30_000}"}};</script>'
        assert html_suggests_partial_render(state) is False


QUOTES = '{"text": "There are only two ways to live your life."}' * 40


class TestHtmlSuggestsJsShell:
    def test_covers_the_classic_empty_shell(self) -> None:
        assert suggests_render_shortfall(CLASSIC_EMPTY_SHELL) is True
        assert suggests_render_shortfall(REAL_PAGE) is False

    def test_sees_an_empty_mount_behind_heavy_inline_markup(self) -> None:
        shell = app_shell_with_heavy_inline_markup()
        # Markup alone defeats the raw-length sparseness check.
        assert body_text_looks_sparse(ascii_lowercase(shell)) is False
        assert html_suggests_js_shell(shell) is True
        assert suggests_render_shortfall(shell) is True
        assert html_suggests_js_shell(trim_whitespace(shell)) is True

    def test_is_a_successful_shell_only_on_a_successful_status_with_a_body(self) -> None:
        shell = app_shell_with_heavy_inline_markup()
        assert is_successful_js_shell(200, shell) is True
        assert is_successful_js_shell(403, shell) is False
        assert is_successful_js_shell(200, REAL_PAGE) is False
        assert is_successful_js_shell(200, "   ") is False

    def test_treats_a_body_less_script_only_document_as_a_shell(self) -> None:
        stub = """<a id="a-link"></a>
<script charset="utf-8" src="https://cdn.example.com/lib/bridge.js" crossorigin></script>
<script>
  var link = document.getElementById("a-link");
  link.href = "https://login.example.com/login?redirectURL=" + encodeURIComponent(location.href);
  link.click();
</script>
<!--flag:sm-->"""
        assert html_suggests_js_shell(stub) is True
        assert html_suggests_js_shell(trim_whitespace(stub)) is True
        assert is_successful_js_shell(200, stub) is True

    def test_sees_a_sparse_body_hidden_behind_heavy_markup(self) -> None:
        shell = heavy_markup_shell()
        assert body_text_looks_sparse(ascii_lowercase(shell)) is False
        assert html_suggests_js_shell(shell) is True
        assert html_suggests_js_shell(trim_whitespace(shell)) is True

    def test_flags_a_sparse_page_carrying_its_content_as_inline_data(self) -> None:
        shell = page_with_inline_data(quotes_literal(), "")
        assert html_suggests_js_shell(shell) is True
        assert html_suggests_js_shell(trim_whitespace(shell)) is True

        for script in (
            f"<script>window.__app = JSON.parse('[{QUOTES}]');</script>",
            f'<script type="application/json" id="data">[{QUOTES}]</script>',
        ):
            assert html_suggests_js_shell(page_with_inline_data(script, "")) is True, script[:50]

    def test_does_not_count_metadata_external_scripts_or_rendered_text_as_inline_data(
        self,
    ) -> None:
        for script in (
            f'<script type="application/ld+json">[{QUOTES}]</script>',
            f'<script src="/bundle.js">var data = [{QUOTES}];</script>',
            '<script>var config = {"locale": "en"};</script>',
        ):
            assert html_suggests_js_shell(page_with_inline_data(script, "")) is False, script[:50]
        rendered = '<div class="quote">There are only two ways to live your life.</div>' * 10
        assert html_suggests_js_shell(page_with_inline_data(quotes_literal(), rendered)) is False

    def test_accepts_a_short_page_with_few_scripts(self) -> None:
        page = '<html><body><nav><a href="/menu">Menu</a></nav><main><h1>Title</h1><p>Hello world</p><a href="/next">Next</a><script>bad()</script></main></body></html>'
        assert html_suggests_js_shell(page) is False
        assert html_suggests_js_shell(trim_whitespace(page)) is False

    def test_does_not_mistake_a_head_longer_than_the_scan_for_a_body_less_shell(self) -> None:
        inline_css = ".card{display:flex;margin:0 auto}" * 9_000
        article = "Server rendered article text that a reader can see. " * 40
        page = f"<html><head><script src=/a.js></script><style>{inline_css}</style></head><body><article><p>{article}</p></article></body></html>"
        assert len(page) > JS_SHELL_SCAN_CHARS
        assert "<body" not in truncate_to_chars(page, JS_SHELL_SCAN_CHARS)
        assert html_suggests_js_shell(page) is False
        assert is_successful_js_shell(200, page) is False

    def test_finds_an_empty_mount_behind_a_head_longer_than_the_scan(self) -> None:
        # ~570 KB of inlined component CSS in <head>, then an empty #root with the
        # content carried in a page-context JSON script.
        inline_css = ".ant-btn{display:inline-block;margin:0 auto}" * 13_000
        page_context = '{"data":{"jobData":{"title":"Project Manager","job_description":"<p>We are hiring.</p>"}}}'
        page = f"""<!DOCTYPE html><html lang="en"><head><style data-global-app-css>{inline_css}</style><title>Project Manager | Acme Jobs</title></head>
<BODY><div id="root"></div><script id="vike_pageContext" type="application/json">{page_context}</script>
<script src="/assets/entries/entry-server-routing.js" type="module" async></script></BODY></html>"""
        assert len(page) > JS_SHELL_SCAN_CHARS
        assert "<body" not in ascii_lowercase(truncate_to_chars(page, JS_SHELL_SCAN_CHARS))
        assert html_suggests_js_shell(page) is True
        assert html_suggests_js_shell(trim_whitespace(page)) is True

    def test_accepts_a_body_less_document_with_content_or_without_scripts(self) -> None:
        article = "Readable fragment text served without a body tag. " * 10
        fragment = f"<title>Fragment</title><script src=/a.js></script><p>{article}</p>"
        assert html_suggests_js_shell(fragment) is False
        assert html_suggests_js_shell("<ul><li>a</li></ul>") is False
        assert html_suggests_js_shell('{"html":"<script>x</script>"}') is False
        assert html_suggests_js_shell("") is False

    def test_does_not_read_vite_inside_visible_text_as_a_vite_asset(self) -> None:
        # A short rendered page whose French paragraph says "éviter".
        page = """<!DOCTYPE html><html lang="en"><head><title>Example Domain</title></head><body><p lang="en">This domain is for use in documentation examples without needing permission.</p><p lang="fr">Son utilisation à des fins de test ou de surveillance est à éviter.</p><p>You are invited to read more.</p><a href="https://iana.org/help/example-domains">Learn more</a><script src="/s.js"></script>
</body></html>"""
        assert html_suggests_js_shell(page) is False
        assert is_successful_js_shell(200, page) is False

    def test_accepts_a_short_rendered_page_with_a_heading(self) -> None:
        page = short_server_rendered_page()
        assert count_occurrences(page, "<script") >= 3
        assert html_suggests_js_shell(page) is False
        assert is_successful_js_shell(200, page) is False
        assert html_suggests_js_shell(trim_whitespace(page)) is False

    def test_accepts_a_rendered_login_card_despite_its_inline_config(self) -> None:
        card = """<img alt="Portal logo" src="/logo.svg"><h1>Log in</h1><p>Choose an account to continue to Example City</p><a href="/central_keycloak/authenticate/">Continue with Portal ID</a><p>Don't have any account? <a href="/signup">Sign up with Portal ID</a></p>"""
        rendered = login_card_page(card)
        assert inline_data_bytes(ascii_lowercase(rendered)) >= INLINE_DATA_SHELL_MIN_BYTES
        assert html_suggests_js_shell(rendered) is False
        assert is_successful_js_shell(200, rendered) is False

        # The same document before its scripts run still needs a browser.
        unrendered = login_card_page("")
        assert html_suggests_js_shell(unrendered) is True
        assert html_suggests_js_shell(trim_whitespace(unrendered)) is True

    def test_accepts_a_rendered_zero_results_page(self) -> None:
        # "0 results" and a pager under the three scripts a CDN injects.
        page = """<!DOCTYPE html><html lang="en"><head><script src="https://example.com/cdn-cgi/challenge-platform/scripts/precursor/main.js?ray=a648df4fec340193"></script></head><body><h2 class="find-record-record-count-container">0 results</h2><div id="PageOfFindRecordSearchResultsContainer"><div class="find-record-search-results-pager"><ul class="pagination"><li class="page-item disabled"><a class="page-link" href="javascript:advancedRecordSearchFindRecordStep.changePage(1)">First</a></li><li class="page-item disabled"><a class="page-link" href="javascript:advancedRecordSearchFindRecordStep.changePage(0)">Previous</a></li><li class="page-item active"><a class="page-link" href="javascript:advancedRecordSearchFindRecordStep.changePage(1)">1</a></li><li class="page-item disabled"><a class="page-link" href="javascript:advancedRecordSearchFindRecordStep.changePage(2)">Next</a></li><li class="page-item disabled"><a class="page-link" href="javascript:advancedRecordSearchFindRecordStep.changePage(1)">Last</a></li></ul></div></div>
<script>window.__CF$cv$params={r:'a648df4fec340193',t:'MTc5NjM2Njk3OA=='};(function(){var s=document.createElement('script');s.src='/cdn-cgi/challenge-platform/scripts/precursor/main.js';document.head.appendChild(s);})();</script><script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/vce701823e78c4301a35b7e07294d87301792088814092"></script>
</body></html>"""
        assert html_suggests_js_shell(page) is False
        assert is_successful_js_shell(200, page) is False

        # The same fragment with the site's own bundles in place of the CDN's scripts
        # and nothing rendered yet is still judged a shell.
        bundles = '<script src="/js/vendor.js"></script><script src="/js/app.js"></script><script src="/js/search.js"></script>'
        unrendered = f'<!DOCTYPE html><html><head>{bundles}</head><body><div id="PageOfFindRecordSearchResultsContainer"></div></body></html>'
        assert html_suggests_js_shell(unrendered) is True

    def test_accepts_a_short_heading_over_a_sentence(self) -> None:
        assert visible_body_chars(SHORT_ERROR_PAGE) < HEADED_PAGE_MIN_VISIBLE_CHARS
        assert html_suggests_js_shell(SHORT_ERROR_PAGE) is False
        assert is_successful_js_shell(200, SHORT_ERROR_PAGE) is False

        # Under the site's own app bundles, a heading over a link alone is still chrome,
        # not content.
        nav_only = SHORT_ERROR_PAGE.replace(
            "<p>There was no parcel found for Parcel Key: 0</p>",
            '<p><a href="/login">Login</a></p>',
            1,
        ).replace(
            "</head>",
            '<script src="/js/vendor.js"></script><script src="/js/app.js"></script></head>',
            1,
        )
        assert nav_only != SHORT_ERROR_PAGE
        assert html_suggests_js_shell(nav_only) is True

    def test_does_not_count_commented_out_scripts(self) -> None:
        page = COMMENTED_OUT_SCRIPTS_PAGE
        assert count_occurrences(page, "<script") >= 3
        assert count_occurrences(strip_html_comments(page), "<script") < 3
        assert html_suggests_js_shell(page) is False
        assert is_successful_js_shell(200, page) is False

    def test_accepts_a_short_page_showing_its_text_whatever_it_loads(self) -> None:
        text = "Parcel 133401 is assessed at 210,500 for the 2026 tax year. " * 10
        scripts = '<script src="/js/a.js"></script>' * 4
        page = f"<html><head>{scripts}</head><body><table><tr><td>{text}</td></tr></table></body></html>"
        assert body_text_looks_sparse(ascii_lowercase(page)) is True
        assert html_suggests_js_shell(page) is False

        # The same scripts over a few words of chrome are still a shell.
        chrome = f'<html><head>{scripts}</head><body><nav><a href="/">Home</a> <a href="/help">Help</a></nav><div id="main"></div></body></html>'
        assert html_suggests_js_shell(chrome) is True

    @pytest.mark.parametrize(
        "body",
        [
            '<h1>Oops! Page not found</h1><a href="/">Back to homepage</a>',
            '<div class="results"><h2>No results found for "PB260643"</h2></div>',
            '<div class="results"><div class="empty">No records match your search.</div></div>',
            "<table><thead><tr><th>Parcel</th><th>Owner</th></tr></thead><tbody></tbody></table><div>0 records</div>",
            '<form method="post"><h1>Sign in</h1><label>Email</label><input name="email"><label>Password</label><input type="password"><button>Sign in</button></form>',
            '<form id="aspnetForm"><input type="hidden" name="__VIEWSTATE" value="/wEPDwUKLTgy"><span>SMITH JOHN</span><span>12-345-678</span><span>$210,500</span></form>',
            '<div class="hero"><h1>Coming soon</h1></div>',
        ],
    )
    def test_accepts_short_server_rendered_pages_under_third_party_scripts(self, body: str) -> None:
        # Counting every tag made analytics plus jQuery look like an app's bundles.
        page = short_page(ANALYTICS_AND_JQUERY, body)
        assert count_occurrences(page, "<script") >= 3, body
        assert html_suggests_js_shell(page) is False, body
        assert is_successful_js_shell(200, page) is False, body
        assert html_suggests_js_shell(trim_whitespace(page)) is False, body

    @pytest.mark.parametrize(
        "page",
        [
            short_page(
                '<base href="/">',
                '<app-root><div class="app-loading"><p>Loading...</p></div></app-root><script src="runtime.js" type="module"></script><script src="polyfills.js" type="module"></script><script src="main.js" type="module"></script>',
            ),
            short_page(
                '<script src="/assets/vendor.js"></script><script src="/assets/app.js"></script>',
                "",
            ),
            short_page(
                '<script src="/_next/static/chunks/webpack.js" defer></script><script src="/_next/static/chunks/framework.js" defer></script><script src="/_next/static/chunks/main.js" defer></script>',
                '<div id="__next"></div><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{}},"page":"/search"}</script>',
            ),
            short_page(
                ANALYTICS_AND_JQUERY,
                '<header><nav><a href="/">Home</a> <a href="/shop">Shop</a></nav></header><main id="content"></main><script src="/static/js/vendor.js"></script><script src="/static/js/main.js"></script><script src="/static/js/runtime.js"></script>',
            ),
        ],
    )
    def test_flags_framework_shells_whatever_third_party_scripts_they_load(self, page: str) -> None:
        assert html_suggests_js_shell(page) is True, page

    def test_counts_only_scripts_that_can_render_the_page(self) -> None:
        lower = (
            '<script src="/app.js"></script><script type="module" src="/main.js"></script>'
            "<script>window.__app = boot();</script>"
            '<script src="/legacy.js" nomodule></script><script type="application/ld+json">{}</script>'
            '<script type="application/json">{}</script><script></script>'
            '<script src="https://www.googletagmanager.com/gtm.js"></script><script>window.datalayer=[];</script>'
            '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script><script src="/js/jquery-3.7.1.min.js"></script>'
        )
        assert app_script_count(lower) == 3

        # Whitespace around `=` is valid HTML: these are still the site's bundles.
        spaced = (
            '<script src = "/js/vendor.js"></script><script src ="/js/app.js"></script>'
            "<script type=\"module\" src=  '/js/main.js'></script>"
        )
        assert app_script_count(spaced) == 3
        links = '<a href="/x">Section link</a> ' * 25
        spaced_shell = f"<html><head>{spaced}</head><body><my-portal></my-portal><nav>{links}</nav></body></html>"
        visible = visible_body_chars(spaced_shell)
        assert visible >= SPARSE_BODY_MAX_VISIBLE_CHARS
        assert visible < SHORT_MARKUP_SHELL_MAX_VISIBLE_CHARS
        assert html_suggests_js_shell(spaced_shell) is True

    def test_counts_an_unclosed_script_and_stops_at_the_end_of_the_markup(self) -> None:
        assert app_script_count('<script src="/a.js">') == 1
        assert app_script_count('<script src="/a.js"') == 1
        assert app_script_count("<script>boot()") == 0

    def test_flags_a_brand_heading_over_an_empty_app(self) -> None:
        scripts = '<script src="/bundle.js"></script>' * 3
        page = f'<html><head>{scripts}</head><body><header><h1>Acme</h1></header><div id="main"></div></body></html>'
        assert html_suggests_js_shell(page) is True

    def test_flags_a_vite_asset_tag_on_a_sparse_page(self) -> None:
        for tag in (
            '<script type="module" src="/@vite/client"></script>',
            '<link rel="modulepreload" href="/assets/vite-preload.js">',
        ):
            page = f'<html><head>{tag}</head><body><div id="main"></div></body></html>'
            assert html_suggests_js_shell(page) is True, tag
        invite_host = '<html><head><link rel="stylesheet" href="https://invite.example.com/a.css"></head><body><div id="main"></div></body></html>'
        assert html_suggests_js_shell(invite_host) is False

    def test_accepts_an_empty_mount_node_on_a_server_rendered_page(self) -> None:
        article = "Server rendered article text that a reader can see. " * 120
        page = f'<html><body><main><article><p>{article}</p></article></main><div id="root"></div></body></html>'
        assert html_suggests_js_shell(page) is False

    def test_recognises_empty_mount_node_variants(self) -> None:
        inline_css = "a{b:c}" * 2_000
        for mount in (
            '<div id="root"></div>',
            "<div class=\"app\" id='app'>  </div>",
            '<div id="__next"></div>',
            "<div id=root></div>",
            "<div id=app class=x></div>",
            "<app-root></app-root>",
        ):
            page = f"<html><body><style>{inline_css}</style>{mount}</body></html>"
            assert html_suggests_js_shell(page) is True, mount
        for not_a_mount in (
            '<div id="app-footer"></div>',
            '<div id="rooted"></div>',
            '<div data-id="root"></div>',
            '<div data-id="root" id="sidebar"></div>',
            "<div id=app-footer></div>",
        ):
            page = f"<html><body><style>{inline_css}</style><p>Short server-rendered page.</p>{not_a_mount}</body></html>"
            assert html_suggests_js_shell(page) is False, not_a_mount
        filled = f'<html><body><style>{inline_css}</style><div id="root"><p>hello</p></div></body></html>'
        assert html_suggests_js_shell(filled) is False


class TestStripHtmlComments:
    def test_removes_closed_comments_and_keeps_an_unclosed_one(self) -> None:
        assert strip_html_comments("a<!-- b -->c<!--d-->e") == "ace"
        assert strip_html_comments("a<!-- b") == "a<!-- b"
        assert strip_html_comments("a<!-- b -->c<!-- d") == "ac<!-- d"
        assert strip_html_comments("plain") == "plain"


class TestBodyTextLooksSparse:
    def test_measures_the_body_markup_in_bytes_with_whitespace_as_one_byte_each(self) -> None:
        # 1,700 three-byte characters are 5,100 bytes: over the limit though under it in code points.
        assert body_text_looks_sparse(f"<body>{'情' * 1_700}</body>") is False
        assert body_text_looks_sparse(f"<body>{'a' * 1_700}</body>") is True
        # 1,700 ideographic spaces (three bytes each) count as 1,700 one-byte spaces.
        assert body_text_looks_sparse(f"<body>{IDEOGRAPHIC_SPACE * 1_700}</body>") is True
        html = f"<body>{IDEOGRAPHIC_SPACE * 1_700}</body>"
        assert utf8_byte_length(html) > 5_000

    def test_counts_each_script_and_div_as_one_byte_more(self) -> None:
        just_under = f"<body>{'a' * 4_975}<div></div></body>"
        assert utf8_byte_length(just_under) == 4_999
        assert body_text_looks_sparse(just_under) is False
        assert body_text_looks_sparse(f"<body>{'a' * 4_974}<div></div></body>") is True
