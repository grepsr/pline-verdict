# Whole-result tests for check_scrape_validity.
from __future__ import annotations

import dataclasses
import math

import pytest

from pline_verdict import ScrapeValidityResult, ValidityOptions, check_scrape_validity

from .pages import fixture, hydration_page

WIN = ScrapeValidityResult(
    is_win=True,
    page_status_success=True,
    is_blocked=False,
    is_js_shell=False,
    is_partial_render=False,
)


class TestCheckScrapeValidityOnRealPages:
    def test_accepts_a_plain_server_rendered_page(self) -> None:
        assert check_scrape_validity(status=200, html=fixture("article")) == WIN

    def test_accepts_a_real_404_page_the_site_answered_the_page_just_does_not_exist(
        self,
    ) -> None:
        assert check_scrape_validity(status=404, html=fixture("not-found")) == WIN

    def test_accepts_a_real_page_that_carries_a_waf_loader_script(self) -> None:
        assert check_scrape_validity(status=200, html=fixture("passive-waf-loader")) == WIN

    def test_accepts_a_contact_form_that_uses_a_captcha_widget(self) -> None:
        html = fixture("contact-form-with-captcha")
        assert check_scrape_validity(status=200, html=html) == WIN

    def test_judges_an_unknown_status_as_200_for_page_status_and_unknown_for_the_block_check(
        self,
    ) -> None:
        # A 200 for page status, unknown for the block check.
        assert check_scrape_validity(status=None, html=fixture("article")) == WIN
        # The block check judges the status as reported. With none, the
        # status-dependent `empty_body` rule is skipped, so the verdict is a win.
        assert check_scrape_validity(status=None, html=fixture("empty-body")) == (
            ScrapeValidityResult(
                is_win=True,
                page_status_success=True,
                is_blocked=False,
                is_js_shell=False,
                is_partial_render=False,
            )
        )
        assert check_scrape_validity(status=200, html=fixture("empty-body")).is_win is False


class TestCheckScrapeValidityOnBlockedResponses:
    def test_rejects_a_cloudflare_challenge(self) -> None:
        result = check_scrape_validity(status=403, html=fixture("cloudflare-challenge"))
        # The block decides the verdict, so the shell check is not run.
        assert result == ScrapeValidityResult(
            is_win=False,
            page_status_success=False,
            is_blocked=True,
            is_js_shell=None,
            is_partial_render=False,
        )

    def test_rejects_a_challenge_served_with_a_200(self) -> None:
        result = check_scrape_validity(status=200, html=fixture("cloudflare-challenge"))
        assert result.is_win is False
        assert result.page_status_success is True
        assert result.is_blocked is True

    def test_rejects_an_akamai_denial_page(self) -> None:
        result = check_scrape_validity(status=403, html=fixture("akamai-access-denied"))
        assert result.is_win is False
        assert result.is_blocked is True

    def test_rejects_the_same_waf_loader_when_the_page_around_it_is_the_challenge(self) -> None:
        result = check_scrape_validity(status=200, html=fixture("aws-waf-challenge"))
        assert result.is_win is False
        assert result.is_blocked is True

    def test_rejects_a_page_that_is_only_a_captcha_widget_and_a_prompt(self) -> None:
        result = check_scrape_validity(status=200, html=fixture("captcha-wall"))
        assert result.is_win is False
        assert result.is_blocked is True

    def test_rejects_a_blocking_status_that_names_no_provider(self) -> None:
        result = check_scrape_validity(status=429, html="<html>Too many requests</html>")
        assert result.is_win is False
        assert result.is_blocked is True

    def test_rejects_an_empty_body_served_as_a_success(self) -> None:
        assert check_scrape_validity(status=200, html=fixture("empty-body")) == (
            ScrapeValidityResult(
                is_win=False,
                page_status_success=True,
                is_blocked=True,
                is_js_shell=None,
                is_partial_render=False,
            )
        )

    def test_rejects_a_404_with_nothing_in_it_or_with_a_challenge_in_it(self) -> None:
        empty = check_scrape_validity(status=404, html="")
        assert empty.is_win is False
        assert empty.page_status_success is False
        assert empty.is_blocked is False

        challenged = check_scrape_validity(status=404, html=fixture("cloudflare-challenge"))
        assert challenged.is_win is False
        assert challenged.page_status_success is False
        assert challenged.is_blocked is True

    def test_rejects_a_server_error_even_when_it_carries_a_readable_page(self) -> None:
        result = check_scrape_validity(status=500, html=fixture("article"))
        assert result == ScrapeValidityResult(
            is_win=False,
            page_status_success=False,
            is_blocked=False,
            is_js_shell=False,
            is_partial_render=False,
        )

    def test_reads_the_final_url_of_a_redirect_that_ended_on_a_challenge_endpoint(self) -> None:
        final_url = "https://geo.captcha-delivery.com/captcha/?initialCid=placeholder"
        result = check_scrape_validity(status=302, html="", final_url=final_url)
        assert result.is_win is False
        assert result.is_blocked is True

        # The same URL on a 200 is not evidence: the body is.
        served = check_scrape_validity(status=200, html=fixture("article"), final_url=final_url)
        assert served.is_win is True


class TestCheckScrapeValidityOnUnrenderedPages:
    def test_rejects_a_single_page_app_shell(self) -> None:
        assert check_scrape_validity(status=200, html=fixture("spa-shell")) == (
            ScrapeValidityResult(
                is_win=False,
                page_status_success=True,
                is_blocked=False,
                is_js_shell=True,
                is_partial_render=False,
            )
        )

    def test_ignores_whitespace_around_the_document_when_looking_for_a_shell(self) -> None:
        padded = f"\n\n  {fixture('spa-shell')}\n\n"
        assert check_scrape_validity(status=200, html=padded).is_js_shell is True

        # Padding long enough to fill the scan window must not hide a redirect stub.
        stub = '<html><script>location.replace("/login")</script></html>'
        result = check_scrape_validity(status=200, html=" " * 300_000 + stub)
        assert result.is_js_shell is True

    def test_reports_a_partial_render_without_failing_the_page_for_it(self) -> None:
        skeleton = hydration_page(600, 60_000, "__NUXT__")
        result = check_scrape_validity(status=200, html=skeleton)
        assert result.is_partial_render is True
        assert result.is_win is True


class TestCheckScrapeValidityWithAttemptErrors:
    def test_rejects_a_good_looking_page_from_an_attempt_that_raised_an_error(self) -> None:
        result = check_scrape_validity(
            status=200,
            html=fixture("article"),
            attempt_errors=['action "click #load-more" timed out'],
        )
        assert result == dataclasses.replace(WIN, is_win=False)

    def test_treats_an_empty_error_list_as_no_errors(self) -> None:
        result = check_scrape_validity(status=200, html=fixture("article"), attempt_errors=[])
        assert result.is_win is True


BLOCKED_STATUS_LONG_BODY = f"<html><body><p>{'word ' * 600}</p></body></html>"


class TestCheckScrapeValidityOptions:
    def test_trusts_a_long_body_over_a_blocking_status_only_from_the_configured_size(
        self,
    ) -> None:
        by_default = check_scrape_validity(status=403, html=BLOCKED_STATUS_LONG_BODY)
        assert by_default.is_blocked is True

        lowered = check_scrape_validity(
            status=403,
            html=BLOCKED_STATUS_LONG_BODY,
            options=ValidityOptions(antibot_status_bypass_min_bytes=2_000),
        )
        assert lowered.is_blocked is False
        # Not blocked, but a 403 is still not a successful page status.
        assert lowered.page_status_success is False
        assert lowered.is_win is False

    @pytest.mark.parametrize(
        ("antibot_status_bypass_min_bytes", "error"),
        [(-1, ValueError), (1.5, TypeError), (math.nan, TypeError), (math.inf, TypeError)],
    )
    def test_rejects_an_invalid_size(
        self, antibot_status_bypass_min_bytes: object, error: type[Exception]
    ) -> None:
        with pytest.raises(error):
            check_scrape_validity(
                status=200,
                html=fixture("article"),
                options=ValidityOptions(
                    antibot_status_bypass_min_bytes=antibot_status_bypass_min_bytes,  # type: ignore[arg-type]
                ),
            )


class TestCheckScrapeValidityInputChecks:
    @pytest.mark.parametrize("status", [0, -1, 99, 1000])
    def test_rejects_a_status_out_of_the_http_range(self, status: int) -> None:
        with pytest.raises(ValueError):
            check_scrape_validity(status=status, html="<html></html>")

    @pytest.mark.parametrize("status", [200.5, math.nan, "200", True])
    def test_rejects_a_status_that_is_not_an_int(self, status: object) -> None:
        with pytest.raises(TypeError):
            check_scrape_validity(status=status, html="<html></html>")  # type: ignore[arg-type]

    @pytest.mark.parametrize("html", [None, 42, b"<html></html>"])
    def test_rejects_html_that_is_not_a_string(self, html: object) -> None:
        with pytest.raises(TypeError):
            check_scrape_validity(status=200, html=html)  # type: ignore[arg-type]

    @pytest.mark.parametrize(
        "attempt_errors",
        ["timeout", iter(["timeout"]), (error for error in ["timeout"]), {"timeout"}],
    )
    def test_rejects_attempt_errors_that_is_not_a_sequence_of_strings(
        self, attempt_errors: object
    ) -> None:
        with pytest.raises(TypeError):
            check_scrape_validity(
                status=200,
                html=fixture("article"),
                attempt_errors=attempt_errors,  # type: ignore[arg-type]
            )

    def test_judges_a_missing_status_as_unknown(self) -> None:
        assert check_scrape_validity(status=None, html=fixture("article")).is_win is True
