# Anti-bot detection.
# ruff: noqa: E501  (HTML page literals are kept on one line, as in the TypeScript tests)
from __future__ import annotations

import math

import pytest

from pline_verdict import DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES, ValidityOptions
from pline_verdict.antibot import (
    _REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS as REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS,
)
from pline_verdict.antibot import (
    EXPLICIT_BLOCK,
    get_antibot_reason,
    get_antibot_reason_for_response,
    is_antibot_response,
)
from pline_verdict.support.text import utf8_byte_length


def humbucker_interstitial(body_bytes: int) -> str:
    """An interstitial whose head holds only the challenge loader, over an obfuscated body."""
    return f"""
    <!DOCTYPE html>
    <html>
        <head>
            <script type="text/javascript" src="https://www.example.com/.humbucker/clients/browser.js?client=hb-challenge&amp;v=1"></script>
        </head>
        <body><script type="text/javascript">(function(){{var a="{"x" * body_bytes}";}})()</script></body>
    </html>"""


def f5_image_captcha_page(audio_base64_bytes: int) -> str:
    return f"""<!DOCTYPE html><html><head><script type="text/javascript">window["bobcmn"] = "...";</script><script type="text/javascript" src="/TSPD/080512577aab2000?type=5"></script></head><body>
This question is for testing whether you are a human visitor and to prevent automated spam submission.
<br><img src="data:image/png;base64,R0lGODdh" alt="Red dot" /> <audio id="captcha_audio"> <source src="data:audio/mpeg;base64,{"A" * audio_base64_bytes}"></audio>
<b>What code is in the image?</b><input type = "text" id="ans" name = "answer" value = "" /><button id="jar" type="button">submit</button>
Your support ID is: 10364057429326197528.</body></html>"""


class TestGetAntibotReason:
    def test_reports_a_bare_blocking_status(self) -> None:
        assert get_antibot_reason(403, "<html>blocked</html>") == "http_status:403"
        assert get_antibot_reason(200, "<html>ok</html>") is None

    def test_reports_an_empty_2xx_body_as_a_soft_block(self) -> None:
        assert get_antibot_reason(200, "   \n  ") == "empty_body"

    def test_detects_a_cloudflare_challenge_form(self) -> None:
        html = '<html><body><form id="challenge-form" action="/cdn-cgi/challenge-platform/"></form></body></html>'
        assert get_antibot_reason(200, html) == "challenge:cloudflare"

    def test_names_cloudflare_on_a_small_403_wait_page(self) -> None:
        html = '<!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title><meta name="robots" content="noindex,nofollow"></head><body><div class="main-content">Enable JavaScript and cookies to continue</div></body></html>'
        assert get_antibot_reason(403, html) == "challenge:cloudflare"

    def test_does_not_treat_the_cloudflare_jsd_script_on_a_real_200_page_as_a_challenge(
        self,
    ) -> None:
        articles = "<article>Real product content</article>" * 6_000
        html = f'<html><body><main><h1>Products</h1>{articles}</main><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></body></html>'
        assert get_antibot_reason(200, html) is None

    def test_detects_a_datadome_captcha_delivery_iframe_on_a_403(self) -> None:
        html = '<html><body><iframe src="https://geo.captcha-delivery.com/captcha/?initialCid=abc"></iframe></body></html>'
        assert get_antibot_reason(403, html) == "challenge:datadome"

    def test_ignores_a_passive_datadome_iframe_on_a_rendered_200_page(self) -> None:
        html = '<html><body><main><h1>Directory</h1><p>Loaded content.</p><iframe src="https://geo.captcha-delivery.com/interstitial/?initialCid=abc"></iframe></main></body></html>'
        assert get_antibot_reason(200, html) is None

    def test_detects_the_datadome_device_check_interstitial_served_as_200(self) -> None:
        html = """<html lang="de"><head><title>example</title></head><body><script data-cfasync="false">var dd={'rt':'i','cid':'AHrlqAA','host':'geo.captcha-delivery.com'}</script><script data-cfasync="false" src="https://ct.captcha-delivery.com/i.js"></script><iframe src="https://geo.captcha-delivery.com/interstitial/?initialCid=AHrlqAA&hash=F366" title="DataDome Device Check" width="100%" height="100%"></iframe></body></html>"""
        assert get_antibot_reason(200, html) == "challenge:datadome"

    def test_lets_a_large_real_page_through_despite_a_blocking_status(self) -> None:
        big = f"<html><body>{'x' * 150_000}</body></html>"
        assert get_antibot_reason(403, big) is None

    def test_lets_a_medium_public_page_without_markers_through_despite_a_blocking_status(
        self,
    ) -> None:
        items = "".join(
            f'<li><a href="/guide/{i}">Chemicals and Bioassays {i}</a></li>' for i in range(650)
        )
        html = f"<html><body><h1>Reference Guide</h1><ul>{items}</ul></body></html>"

        assert utf8_byte_length(html) >= DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES
        assert utf8_byte_length(html) < REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS
        assert get_antibot_reason(403, html) is None

    def test_still_detects_an_access_denied_page_of_medium_size(self) -> None:
        body = "Access Denied. The requested URL was rejected. Reference #18.abc123"
        html = f"<html><head><title>Access Denied</title></head><body>{'x' * DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES}{body}</body></html>"
        assert get_antibot_reason(403, html) == "challenge:akamai"

    def test_detects_an_akamai_access_denied_page_served_as_200(self) -> None:
        html = "<html><head><title>Access Denied</title></head><body>The requested URL was rejected. Reference #18.abc123</body></html>"
        assert get_antibot_reason(200, html) == "challenge:akamai"

    def test_detects_perimeterx_and_imperva_markers(self) -> None:
        assert get_antibot_reason(200, "<div class=px-captcha></div>") == "challenge:perimeterx"
        assert get_antibot_reason(200, "Incapsula incident ID 1234") == "challenge:imperva"

    def test_detects_the_humbucker_interstitial_on_a_200_even_when_it_is_large(self) -> None:
        # The real interstitial is ~590 KB of obfuscated script, well past the passive-marker bypass size.
        for body_bytes in (1_000, 600_000):
            assert get_antibot_reason(200, humbucker_interstitial(body_bytes)) == (
                "challenge:humbucker"
            )

    def test_does_not_detect_the_humbucker_loader_on_a_real_page(self) -> None:
        html = '<html><head><title>Sale Transactions</title><script src="/.humbucker/clients/browser.js?client=hb-challenge"></script></head><body><table><tr><td>Harbour District</td></tr></table></body></html>'
        assert get_antibot_reason(200, html) is None

    def test_detects_the_f5_image_captcha_on_a_200_even_when_it_is_large(self) -> None:
        # The inline base64 audio pushes the real page past the passive-marker bypass size, where
        # the bare /TSPD/ loader alone is skipped.
        for audio_bytes in (1_000, 150_000):
            assert get_antibot_reason(200, f5_image_captcha_page(audio_bytes)) == (
                "challenge:f5_shape"
            )

    def test_does_not_detect_captcha_help_text_on_an_ordinary_form(self) -> None:
        # A site's own contact form can carry the same help text and audio id, but without the F5
        # loader it is the page the caller asked for, not an interstitial.
        html = '<html><head><title>Contact us</title></head><body><form><label>Name</label><input name="name"><p>This question is for testing whether you are a human visitor and to prevent automated spam submission.</p><audio id="captcha_audio"></audio><button>Send</button></form></body></html>'
        assert get_antibot_reason(200, html) is None

    def test_does_not_detect_the_f5_loader_on_a_large_real_page(self) -> None:
        listing = "<p>Product listing</p>" * 6_000
        html = f'<html><head><script src="/TSPD/080512577aab2000?type=5"></script></head><body><main>{listing}</main></body></html>'
        assert get_antibot_reason(200, html) is None

    def test_detects_the_kasada_ips_js_path(self) -> None:
        html = '<html><head><script src="/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?x-kpsdk-im=abc"></script></head></html>'
        assert get_antibot_reason(429, html) == "challenge:kasada"

    def test_detects_a_client_challenge_interstitial_served_as_200(self) -> None:
        html = """<!DOCTYPE html><html lang="en"><head><link href="/_fs-ch-1T1wmsGaOgGaSxcX/assets/styles.css" rel="stylesheet" /><title>Client Challenge</title></head><body><noscript><span>JavaScript is disabled in your browser.</span><p>Please enable JavaScript to proceed.</p></noscript><div id="loading-error" role="alert">A required part of this site couldn't load. This may be due to a browser extension, network issues, or browser settings. Please check your connection, disable any ad blockers, or try using a different browser.</div><script>loadScript('/_fs-ch-1T1wmsGaOgGaSxcX/errors.js');</script></body></html>"""
        assert get_antibot_reason(200, html) == "challenge:client_challenge"

    def test_detects_a_wordfence_block_page_served_as_200(self) -> None:
        html = "<html><head><title>example.com</title></head><body><h1>Your access to this site has been limited by the site owner</h1><p>If you think you have been blocked in error, contact the owner of this site for assistance.</p><p>This response was generated by Wordfence.</p></body></html>"
        assert get_antibot_reason(200, html) == "challenge:wordfence"

    def test_detects_a_cloudflare_1020_block_page_served_as_200(self) -> None:
        html = '<!DOCTYPE html><html><head><title>Access denied | example.com used Cloudflare to restrict access</title></head><body><div id="cf-error-details"><h1>Access denied</h1><span>Error code 1020</span><p>You do not have access to example.com.</p></div></body></html>'
        assert get_antibot_reason(200, html) == "challenge:cloudflare"

    def test_detects_captcha_walls_served_as_200(self) -> None:
        recaptcha = '<html><head><script src="https://www.google.com/recaptcha/api.js" async defer></script></head><body><h1>Please verify you are a human</h1><form method="post"><div class="g-recaptcha" data-sitekey="6Lc"></div><button>Continue</button></form></body></html>'
        assert get_antibot_reason(200, recaptcha) == "challenge:recaptcha"
        hcaptcha = '<html><head><script src="https://js.hcaptcha.com/1/api.js" async defer></script></head><body><h1>One more step</h1><p>Please complete the security check to access example.com</p><div class="h-captcha" data-sitekey="10000000"></div></body></html>'
        assert get_antibot_reason(200, hcaptcha) == "challenge:hcaptcha"

    def test_does_not_treat_a_captcha_widget_on_a_site_form_as_a_wall(self) -> None:
        # A short contact form: the widget, but no prompt to prove you are human.
        contact = '<html><head><script src="https://www.google.com/recaptcha/api.js"></script></head><body><h1>Contact us</h1><form><label>Name</label><input><label>Message</label><textarea></textarea><div class="g-recaptcha" data-sitekey="6Lc"></div><button>Send</button></form></body></html>'
        assert get_antibot_reason(200, contact) is None

        # A content page whose form carries the widget and the same prompt.
        article = (
            "<p>The county assessor publishes parcel values every spring and the appeal window stays open for thirty days.</p>"
            * 10
        )
        page = f'<html><head><script src="https://www.google.com/recaptcha/api.js"></script></head><body><h1>Appeals</h1>{article}<form><p>Please verify you are a human.</p><div class="g-recaptcha" data-sitekey="6Lc"></div><button>Submit appeal</button></form></body></html>'
        assert get_antibot_reason(200, page) is None

    def test_does_not_detect_passive_loaders_on_real_pages(self) -> None:
        content = (
            "<p>The county assessor publishes parcel values every spring and the appeal window stays open for thirty days.</p>"
            * 6
        )
        for loader in (
            '<script src="/TSPD/08e1b5?type=7"></script>',
            '<script src="https://abc.edge.sdk.awswaf.com/abc/def/challenge.js" defer></script><script>AwsWafIntegration.saveReferrer();</script>',
            "<script>window.KPSDK={};</script>",
        ):
            html = (
                f"<html><head>{loader}</head><body><h1>Property search</h1>{content}</body></html>"
            )
            assert utf8_byte_length(html) < REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS
            assert get_antibot_reason(200, html) is None, loader

    def test_still_detects_the_challenge_pages_of_passive_loader_providers(self) -> None:
        f5 = '<html><head><script type="text/javascript">window["bobcmn"]="1111";</script><script type="text/javascript" src="/TSPD/08e1b5?type=7"></script><noscript>Please enable JavaScript to view the page content.<br/>Your support ID is: 1036405742.</noscript></head><body></body></html>'
        assert get_antibot_reason(200, f5) == "challenge:f5_shape"
        aws = '<html><head><script src="https://token.awswaf.com/abc/challenge.js"></script><script>AwsWafIntegration.checkForceRefresh().then(() => window.location.reload(true));</script></head><body><div id="challenge-container"></div></body></html>'
        assert get_antibot_reason(200, aws) == "challenge:aws_waf"

    def test_does_not_read_access_denied_or_a_reference_number_on_a_real_page_as_akamai(
        self,
    ) -> None:
        content = (
            "<p>Routers refuse a connection when the password stored on the device is out of date.</p>"
            * 6
        )
        article = f"<html><head><title>Access Denied: fixing Wi-Fi errors</title></head><body><h1>Access Denied: fixing Wi-Fi errors</h1>{content}</body></html>"
        assert get_antibot_reason(200, article) is None
        ticket = f"<html><head><title>Your ticket</title></head><body><h1>Your ticket</h1><p>Reference # 12345 was opened on 4 December.</p>{content}</body></html>"
        assert get_antibot_reason(200, ticket) is None

        edge_reference = "<html><body><h1>Access Denied</h1>You don't have permission to access this server.<p>Reference #18.9c2f1402.1733300000.1a2b3c</p></body></html>"
        assert get_antibot_reason(200, edge_reference) == "challenge:akamai"

    def test_flags_the_google_enable_javascript_shell(self) -> None:
        html = "<title>Google Search</title><a href=\"/httpservice/retry/enablejs\">click</a><script>var x='SG_REL'</script>"
        assert get_antibot_reason(200, html) == "challenge:google"


class TestGetAntibotReasonForResponse:
    def test_detects_redirects_that_land_on_a_provider_challenge_url(self) -> None:
        assert (
            get_antibot_reason_for_response(
                307, "", "https://geo.captcha-delivery.com/interstitial/?initialCid=abc"
            )
            == "challenge:datadome"
        )
        assert (
            get_antibot_reason_for_response(302, "", "https://example.com/_sec/cp_challenge/foo")
            == "challenge:akamai"
        )
        assert (
            get_antibot_reason_for_response(307, "", "https://example.com/normal-redirect") is None
        )

    def test_only_reads_the_final_url_on_a_redirect_status(self) -> None:
        challenge_url = "https://geo.captcha-delivery.com/interstitial/?initialCid=abc"
        assert get_antibot_reason_for_response(200, "<html>ok</html>", challenge_url) is None
        assert get_antibot_reason_for_response(307, "", None) is None
        assert get_antibot_reason_for_response(307, "") is None


class TestExplicitBlockWording:
    @pytest.mark.parametrize(
        "marker",
        [
            "captcha",
            "challenge",
            "access denied",
            "request was rejected",
            "verify human",
            "incident id",
            "validatecaptcha",
            "cf_chl",
            "challenge-form",
            "sec-cpt",
            "sec-if-cpt",
            "bm-verify",
            "_incapsula_resource",
            "px-captcha",
            "dd-captcha-container",
            "awswaf",
        ],
    )
    def test_covers_every_branch(self, marker: str) -> None:
        assert EXPLICIT_BLOCK.search(marker) is not None, marker


class TestUnknownStatus:
    def test_skips_the_rules_that_need_a_status(self) -> None:
        # No status: an empty body is not provably a 2xx soft block.
        assert get_antibot_reason(None, "   ") is None
        assert get_antibot_reason(None, "<div class=px-captcha></div>") == "challenge:perimeterx"
        assert is_antibot_response(None, "<html>ok</html>") is False


MEDIUM_PAGE = f"<html><body><h1>Guide</h1>{'<p>Public reference text.</p>' * 400}</body></html>"


class TestAntibotStatusBypassMinBytes:
    def test_moves_the_size_at_which_a_blocking_status_is_judged_by_its_body(self) -> None:
        assert utf8_byte_length(MEDIUM_PAGE) < DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES
        assert get_antibot_reason(403, MEDIUM_PAGE) == "http_status:403"
        assert (
            get_antibot_reason(
                403, MEDIUM_PAGE, ValidityOptions(antibot_status_bypass_min_bytes=5_000)
            )
            is None
        )
        assert (
            get_antibot_reason(
                403,
                f"<html><body>{'x' * 150_000}</body></html>",
                ValidityOptions(antibot_status_bypass_min_bytes=1_000_000),
            )
            == "http_status:403"
        )

    def test_measures_the_body_in_utf8_bytes(self) -> None:
        # 4,000 three-byte characters: 4,000 code points but 12,000 bytes.
        cjk_page = f"<html><body><p>{'情' * 4_000}</p></body></html>"
        assert len(cjk_page) < 10_000
        assert (
            get_antibot_reason(
                403, cjk_page, ValidityOptions(antibot_status_bypass_min_bytes=10_000)
            )
            is None
        )

    @pytest.mark.parametrize(
        ("invalid", "error"),
        [
            (-1, ValueError),
            (1.5, TypeError),
            (math.nan, TypeError),
            (math.inf, TypeError),
            (True, TypeError),
            ("5", TypeError),
        ],
    )
    def test_rejects_a_value_that_is_not_a_non_negative_integer(
        self, invalid: object, error: type[Exception]
    ) -> None:
        with pytest.raises(error):
            get_antibot_reason(
                200,
                "ok",
                ValidityOptions(antibot_status_bypass_min_bytes=invalid),  # type: ignore[arg-type]
            )
