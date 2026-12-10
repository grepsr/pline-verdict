# check_scrape_validity computes each check once and reuses it, so it restates the
# individual checks' logic; these tests keep the two in step.
from __future__ import annotations

import pytest

from pline_verdict import (
    check_scrape_validity,
    html_suggests_js_shell,
    html_suggests_partial_render,
    page_status_is_success,
)
from pline_verdict.antibot import get_antibot_reason, redirect_challenge_reason
from pline_verdict.support.text import trim_whitespace

from .pages import (
    FIXTURES,
    app_shell_with_heavy_inline_markup,
    heavy_markup_shell,
    hydration_page,
    short_server_rendered_page,
)

PAGES = {
    **{path.stem: path.read_text(encoding="utf-8") for path in sorted(FIXTURES.glob("*.html"))},
    "empty": "",
    "app-shell-with-heavy-inline-markup": app_shell_with_heavy_inline_markup(),
    "heavy-markup-shell": heavy_markup_shell(),
    "hydration-page": hydration_page(600, 60_000, "__NUXT__"),
    "short-server-rendered-page": short_server_rendered_page(),
}
STATUSES = [None, 200, 302, 403, 404, 429, 500]
CHALLENGE_URL = "https://geo.captcha-delivery.com/captcha/?initialCid=placeholder"


@pytest.mark.parametrize("status", STATUSES)
@pytest.mark.parametrize("name", sorted(PAGES))
def test_every_field_matches_the_check_it_restates(name: str, status: int | None) -> None:
    html = PAGES[name]
    result = check_scrape_validity(status=status, html=html, final_url=CHALLENGE_URL)
    # Page status judges an unknown status as 200; the block check judges it as unknown.
    as_200 = 200 if status is None else status

    assert result.page_status_success == page_status_is_success(as_200, html)
    assert result.is_blocked == (
        get_antibot_reason(status, html) is not None
        or redirect_challenge_reason(status, CHALLENGE_URL) is not None
    )
    assert result.is_partial_render == html_suggests_partial_render(html)
    if result.is_js_shell is not None:
        assert result.is_js_shell == html_suggests_js_shell(trim_whitespace(html))
    assert result.is_win == (
        result.page_status_success
        and not result.is_blocked
        and not html_suggests_js_shell(trim_whitespace(html))
    )
