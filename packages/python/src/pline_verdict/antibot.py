"""Anti-bot block detection: is this response a WAF, CAPTCHA or challenge page?"""

from __future__ import annotations

import regex

from .support.options import ValidityOptions, resolve
from .support.text import (
    ascii_lowercase,
    is_blank,
    truncate_to_chars,
    utf8_byte_length,
    visible_text_len,
)
from .support.unicode_regex import unicode_regex, unicode_regex_any_of

#: Statuses a WAF answers with when it refuses a request. Module-level for tests;
#: only the names in ``pline_verdict.__all__`` are public API.
ANTI_BOT_STATUSES = frozenset({403, 418, 429, 503})
#: Redirect statuses whose final URL is checked against known challenge endpoints.
_ANTI_BOT_REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})

#: A CAPTCHA wall is a small page: a widget on a page larger than this is a form on a real page.
_WIDGET_CAPTCHA_MAX_BLOCK_SIZE = 65_536
#: A CAPTCHA widget on a page showing more text than this is a site's own form, not a wall.
_WIDGET_CAPTCHA_WALL_MAX_VISIBLE_CHARS = 600
#: Providers whose loader script also runs on the real pages they protect. On a 2xx
#: page showing at least this much text the loader is passive, not a challenge.
_PASSIVE_LOADER_PROVIDERS = frozenset({"f5_shape", "aws_waf", "kasada"})
_PASSIVE_LOADER_MAX_VISIBLE_CHARS = 500

#: On a 2xx page larger than this (bytes), a marker that is not explicit about blocking
#: is ignored.
_REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS = 100_000

#: Block signatures are searched for in this many leading characters of the HTML.
_ANTI_BOT_HTML_PREFIX_CHARS = 262_144
#: A DataDome challenge URL on a 2xx page this large (bytes) or smaller is a block page.
_DATADOME_CHALLENGE_MAX_BYTES = 80_000
#: Google's "enable JavaScript" retry page is smaller than this (bytes).
_GOOGLE_JS_CHALLENGE_MAX_BYTES = 100_000


def _signature(provider: str, patterns: list[str]) -> tuple[str, regex.Pattern[str]]:
    return provider, unicode_regex_any_of(patterns, case_insensitive=True)


#: Checked in this order; the first provider whose signature holds names the challenge.
_PROVIDER_SIGNATURES: tuple[tuple[str, regex.Pattern[str]], ...] = (
    _signature(
        "cloudflare",
        [
            r"window\._cf_chl_opt",
            r"<title>\s*Just a moment\.\.\.\s*</title>",
            r"""id=["']challenge-form["']""",
            r"cf-browser-verification",
            r"__cf_chl_jschl_tk__",
            r"cf_chl_managed_tk",
            # Error 1020, a firewall rule's block page.
            r"used\s+Cloudflare\s+to\s+restrict\s+access",
        ],
    ),
    _signature(
        "akamai",
        [
            r"sec-cpt-if",
            r"sec-if-cpt-container",
            r"\bbm-verify=",
            r"scf-akamai-protected-by",
            r"/_sec/cp_challenge/",
            # The edge reference id (`18.9c2f1402.1733300000.1a2b3c`), not any
            # "Reference #" a support or order page shows.
            r"Reference\s+#\s*\d+\.[0-9a-f]+\.\d+\.[0-9a-f]+",
            # The whole title, not an article titled "Access Denied: …".
            r"<title>\s*Access\s+Denied\s*</title>",
            r"The requested URL was rejected",
            r"your request was denied",
        ],
    ),
    _signature(
        "datadome",
        [
            r"dd-captcha-container",
            r"Access\s+is\s+temporarily\s+restricted",
            r"We\s+detected\s+unusual\s+activity\s+from\s+your\s+device\s+or\s+network",
            r"Automated\s*\(bot\)\s*activity",
        ],
    ),
    _signature("perimeterx", [r"px-captcha"]),
    _signature(
        "imperva",
        [
            r"_Incapsula_Resource\?SWKMTFSR",
            r"Incapsula incident ID",
            r"visid_incap_",
        ],
    ),
    _signature(
        "kasada",
        [
            r"window\.KPSDK",
            r"x-kpsdk-",
            r"""/149e9513-[^"'<>\s]*/ips\.js""",
            r"/149e9513-[0-9a-f]{4}/",
        ],
    ),
    _signature(
        "aws_waf",
        [
            r"token\.awswaf\.com",
            r"captcha\.awswaf\.com",
            r"AwsWafIntegration",
            r"AwsWafCaptcha",
        ],
    ),
    _signature("f5_shape", [r"/TSPD/"]),
    # An interstitial whose head holds only this loader script, over a large
    # obfuscated body, served as 200.
    _signature(
        "humbucker",
        [
            r"<head>\s*<script[^>]*/\.humbucker/clients/browser\.js\?client=hb-challenge[^>]*>\s*</script>\s*</head>",
        ],
    ),
    _signature("radware", [r"rbzid=", r"_rbzid"]),
    _signature("sucuri", [r"sucuri_cloudproxy", r"cloudproxy\.sucuri\.net"]),
    _signature(
        "wordfence",
        [
            r"Your\s+access\s+to\s+this\s+site\s+has\s+been\s+limited\s+by\s+the\s+site\s+owner",
            r"generated\s+by\s+Wordfence",
        ],
    ),
    # A JavaScript challenge interstitial served from a `/_fs-ch-<token>/` path.
    _signature(
        "client_challenge",
        [
            r"<title>\s*Client\s+Challenge\s*</title>",
            r"/_fs-ch-[A-Za-z0-9_-]+/",
        ],
    ),
    _signature(
        "amazon_bot_check",
        [
            r"/errors/validateCaptcha",
            r"captcha/Captcha_",
            r"""action=["']\/errors\/validateCaptcha""",
        ],
    ),
)

#: Text and elements of the F5 BIG-IP image CAPTCHA page.
_F5_IMAGE_CAPTCHA_MARKER = unicode_regex_any_of(
    [
        r"This\s+question\s+is\s+for\s+testing\s+whether\s+you\s+are\s+a\s+human\s+visitor",
        r"""id=["']captcha_audio["']""",
    ],
    case_insensitive=True,
)

_F5_LOADER = unicode_regex(r"(?i)/TSPD/")

#: Wording that marks a matched signature as an explicit block. Module-level for tests;
#: only the names in ``pline_verdict.__all__`` are public API.
EXPLICIT_BLOCK = unicode_regex(
    r"(?i)captcha|challenge|access\s+denied|access\s+is\s+temporarily\s+restricted|we\s+detected\s+unusual\s+activity|automated\s*\(bot\)\s*activity|request(?:ed)?\s+(?:was\s+)?(?:denied|rejected)|verify\s+human|incident\s+id|validatecaptcha|cf_chl|challenge-form|sec-(?:if-)?cpt|bm-verify|_incapsula_resource|px-captcha|dd-captcha-container|awswaf"
)

_DATADOME_CHALLENGE_URL = unicode_regex(
    r"(?i)(?:geo\.)?captcha-delivery\.com/(?:captcha|interstitial)[/?]"
)

_DATADOME_BLOCKING_PAGE = unicode_regex(
    r"(?i)dd-captcha-container|please[^<]{0,80}verify[^<]{0,80}human|datadome\s+device\s+check|ct\.captcha-delivery\.com/i\.js|var\s+dd\s*="
)

_REDIRECT_CHALLENGE_URLS: tuple[tuple[str, regex.Pattern[str]], ...] = (
    ("datadome", _DATADOME_CHALLENGE_URL),
    ("akamai", unicode_regex(r"(?i)/_sec/cp_challenge|sec-(?:if-)?cpt|bm-verify")),
    (
        "kasada",
        unicode_regex(r"""(?i)x-kpsdk-|/149e9513-[^"'<>\s]*/ips\.js|/149e9513-[0-9a-f]{4}/"""),
    ),
)

_WIDGET_CAPTCHA_SIGNATURES: tuple[tuple[str, regex.Pattern[str]], ...] = (
    ("recaptcha", unicode_regex(r"(?i)g-recaptcha|recaptcha/(?:api|enterprise)\.js")),
    ("hcaptcha", unicode_regex(r"(?i)h-captcha|hcaptcha\.com/1/api\.js")),
    ("arkose", unicode_regex(r"(?i)arkoselabs\.com|funcaptcha")),
)

#: Text a CAPTCHA wall puts beside its widget.
_CAPTCHA_WALL_PROMPT = unicode_regex(
    r"(?i)verify\s+(?:that\s+)?you\s+are\s+(?:a\s+)?human|"
    r"verify\s+(?:that\s+)?you(?:'|’)re\s+(?:a\s+)?human|"
    r"confirm\s+(?:that\s+)?you\s+are\s+(?:a\s+)?human|"
    r"prove\s+you(?:'|’)re\s+(?:a\s+)?human|are\s+you\s+a\s+robot|"
    r"security\s+check|unusual\s+(?:traffic|activity)|one\s+more\s+step|"
    r"complete\s+the\s+(?:captcha|challenge)"
)


def _is_2xx(http_status: int | None) -> bool:
    return http_status is not None and 200 <= http_status < 300


def _is_anti_bot_status(http_status: int | None) -> bool:
    return http_status is not None and http_status in ANTI_BOT_STATUSES


def _is_f5_image_captcha(snippet: str) -> bool:
    """Whether the page is the F5 BIG-IP image CAPTCHA.

    The help text and audio id alone also appear on ordinary forms, so the F5
    ``/TSPD/`` loader must be there too. Checked apart from the provider
    signatures because the bare loader is a passive marker on large pages, and
    this page's inline base64 audio and image make it large.
    """
    return bool(_F5_LOADER.search(snippet)) and bool(_F5_IMAGE_CAPTCHA_MARKER.search(snippet))


def _visible_body_chars(html: str) -> int:
    lower = ascii_lowercase(html)
    body_start = lower.find("<body")
    return visible_text_len(lower if body_start == -1 else lower[body_start:])


def _widget_captcha_wall(html_total_bytes: int, snippet: str) -> str | None:
    """A small page whose content is a reCAPTCHA, hCaptcha or Arkose widget and a
    prompt to prove you are human. The same widget on a site's own contact or
    login form is not a wall: those pages are larger, show more text, or carry no
    such prompt."""
    if html_total_bytes > _WIDGET_CAPTCHA_MAX_BLOCK_SIZE or not _CAPTCHA_WALL_PROMPT.search(
        snippet
    ):
        return None
    widget = next(
        (provider for provider, pattern in _WIDGET_CAPTCHA_SIGNATURES if pattern.search(snippet)),
        None,
    )
    if widget is None:
        return None
    return widget if _visible_body_chars(snippet) < _WIDGET_CAPTCHA_WALL_MAX_VISIBLE_CHARS else None


def _is_passive_loader_on_real_page(provider: str, http_status: int | None, snippet: str) -> bool:
    """A loader the provider also runs on real pages, matched on a 2xx page that
    shows its own text: the page was served, not challenged."""
    return (
        provider in _PASSIVE_LOADER_PROVIDERS
        and _is_2xx(http_status)
        and _visible_body_chars(snippet) >= _PASSIVE_LOADER_MAX_VISIBLE_CHARS
    )


def _is_empty_2xx_softblock(http_status: int | None, html: str) -> bool:
    return _is_2xx(http_status) and is_blank(html)


def _is_google_js_challenge(html: str, html_total_bytes: int) -> bool:
    return (
        html_total_bytes < _GOOGLE_JS_CHALLENGE_MAX_BYTES
        and "SG_REL" in html
        and "/httpservice/retry/enablejs" in html
    )


def _can_inspect_antibot_status_body(html: str, html_total_bytes: int, min_bytes: int) -> bool:
    return not is_blank(html) and html_total_bytes >= min_bytes


def _is_passive_marker_on_substantial_content(
    http_status: int | None, html_total_bytes: int, matched: str
) -> bool:
    is_substantial_2xx_content = (
        _is_2xx(http_status) and html_total_bytes > _REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS
    )
    return is_substantial_2xx_content and not EXPLICIT_BLOCK.search(matched)


def _is_datadome_challenge_url_blocking(
    http_status: int | None, html_total_bytes: int, snippet: str
) -> bool:
    if not _DATADOME_CHALLENGE_URL.search(snippet):
        return False
    if _is_anti_bot_status(http_status):
        return True
    return html_total_bytes <= _DATADOME_CHALLENGE_MAX_BYTES and bool(
        _DATADOME_BLOCKING_PAGE.search(snippet)
    )


def get_antibot_reason(
    http_status: int | None, html: str, /, options: ValidityOptions | None = None
) -> str | None:
    """Why a response is an anti-bot block rather than the requested page, or
    ``None`` when nothing marks it as one.

    Reasons are ``http_status:<code>``, ``empty_body`` or ``challenge:<provider>``.
    ``http_status`` may be ``None`` when it is unknown; status-dependent rules are
    then skipped.
    """
    min_bytes = resolve(options).antibot_status_bypass_min_bytes
    snippet = truncate_to_chars(html, _ANTI_BOT_HTML_PREFIX_CHARS)
    html_total_bytes = utf8_byte_length(html)
    status_reason: str | None = None
    if _is_anti_bot_status(http_status) and not _can_inspect_antibot_status_body(
        html, html_total_bytes, min_bytes
    ):
        if _is_datadome_challenge_url_blocking(http_status, html_total_bytes, snippet):
            return "challenge:datadome"
        status_reason = f"http_status:{http_status}"
    if _is_empty_2xx_softblock(http_status, html):
        return "empty_body"
    if _is_google_js_challenge(html, html_total_bytes):
        return "challenge:google"
    if not html:
        return status_reason
    if _is_datadome_challenge_url_blocking(http_status, html_total_bytes, snippet):
        return "challenge:datadome"
    if _is_f5_image_captcha(snippet):
        return "challenge:f5_shape"
    for provider, pattern in _PROVIDER_SIGNATURES:
        match = pattern.search(snippet)
        if match is None:
            continue
        if _is_passive_marker_on_substantial_content(http_status, html_total_bytes, match.group()):
            continue
        if _is_passive_loader_on_real_page(provider, http_status, snippet):
            continue
        return f"challenge:{provider}"
    wall_provider = _widget_captcha_wall(html_total_bytes, snippet)
    if wall_provider is not None:
        return f"challenge:{wall_provider}"
    return status_reason


def is_antibot_response(
    http_status: int | None, html: str, /, options: ValidityOptions | None = None
) -> bool:
    """Whether :func:`get_antibot_reason` finds any reason to call the response a block."""
    return get_antibot_reason(http_status, html, options) is not None


def get_antibot_reason_for_response(
    http_status: int | None,
    html: str,
    /,
    final_url: str | None = None,
    options: ValidityOptions | None = None,
) -> str | None:
    """:func:`get_antibot_reason`, plus a redirect whose final URL is a provider's
    challenge endpoint: a 3xx carries no body to inspect, so the URL is the evidence."""
    reason = get_antibot_reason(http_status, html, options)
    return reason if reason is not None else redirect_challenge_reason(http_status, final_url)


def redirect_challenge_reason(http_status: int | None, final_url: str | None, /) -> str | None:
    """The redirect half of :func:`get_antibot_reason_for_response`: a 3xx whose
    final URL is a provider's challenge endpoint."""
    if http_status is None or http_status not in _ANTI_BOT_REDIRECT_STATUSES:
        return None
    url = final_url or ""
    for provider, pattern in _REDIRECT_CHALLENGE_URLS:
        if pattern.search(url):
            return f"challenge:{provider}"
    return None
