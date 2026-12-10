# JavaScript-shell and partial-render detection.
#
# The constants and helpers without a leading underscore are module-level so the
# tests can reach them; only the names in `pline_verdict.__all__` are public API.
from __future__ import annotations

from ..support.text import (
    ascii_lowercase,
    count_occurrences,
    find_ascii_case_insensitive,
    non_ascii_whitespace_bytes_saved,
    trim_whitespace,
    trim_whitespace_start,
    truncate_to_chars,
    utf8_byte_length,
    visible_text_len,
)
from ..support.unicode_regex import unicode_regex
from .extraction import extraction_finds_no_own_text

#: The shell check reads this many leading characters (or as many past `<body`).
_JS_SHELL_SCAN_CHARS = 262_144
#: An empty mount node with less visible text than this is an unrendered SPA,
#: however much inline CSS, JSON or SVG surrounds it.
_EMPTY_MOUNT_SHELL_MAX_VISIBLE_CHARS = 1_500
#: A body showing less text than this is sparse however much markup carries it:
#: inline config, SVG and empty layout `<div>`s defeat the raw-length check.
SPARSE_BODY_MAX_VISIBLE_CHARS = 200
#: A sparse body with at least this much inline data has its content in a script.
INLINE_DATA_SHELL_MIN_BYTES = 2_000
#: A short body showing at least this much text has rendered, whatever scripts it loads.
SHORT_MARKUP_SHELL_MAX_VISIBLE_CHARS = 500
#: A body-less document with less visible text than this, outside its scripts, is a stub.
_BODYLESS_SHELL_MAX_VISIBLE_CHARS = 200
#: A body this long that also shows a heading is a short server-rendered page,
#: however many scripts it loads.
HEADED_PAGE_MIN_VISIBLE_CHARS = 100
#: Raw body markup shorter than this (bytes) is short enough to be a bare app shell.
_SPARSE_BODY_MARKUP_MAX_BYTES = 5_000
#: This many scripts that could render the page make it script-heavy.
_SCRIPT_HEAVY_MIN_APP_SCRIPTS = 3

#: Element ids frameworks mount their app on: React/Vite, Vue, Next.js, Nuxt, Svelte.
_SPA_MOUNT_IDS = "root|app|__next|__nuxt|svelte"

_SCRIPT_OPEN = "<script"
_SCRIPT_CLOSE = "</script>"

#: An empty `<div>` whose `id` attribute (not `data-id`) is exactly a known SPA
#: mount ID, or an empty Angular `<app-root>`.
_EMPTY_MOUNT_NODE = unicode_regex(
    rf"""<div\b[^>]*\sid\s*=\s*(?:"(?:{_SPA_MOUNT_IDS})"[^>]*|'(?:{_SPA_MOUNT_IDS})'[^>]*|(?:{_SPA_MOUNT_IDS})(?:\s[^>]*)?)>\s*</div>|<app-root\b[^>]*>\s*</app-root>"""
)

_INLINE_DATA_LITERAL = unicode_regex(
    r"""=\s*[\[{]|json\.parse\(|type\s*=\s*["']?application/json"""
)

#: A `src` attribute, with any whitespace HTML allows around its `=` (`src = "/app.js"`),
#: and not a `data-src` placeholder.
_SCRIPT_SRC_ATTRIBUTE = unicode_regex(r"\ssrc\s*=")

_SCRIPT_TYPE = unicode_regex(r"""\stype\s*=\s*["']?([^"'\s>]+)""")

_RENDERING_SCRIPT_TYPES = frozenset({"module", "text/javascript", "application/javascript"})

#: External scripts that never render a page's content.
_NON_RENDERING_SCRIPT_SRC = unicode_regex(
    # Analytics, tag managers and ad tags.
    r"googletagmanager\.|google-analytics\.|googleadservices\.|doubleclick\.|"
    r"googlesyndication\.|/gtag/js|hotjar\.|clarity\.ms|facebook\.net|"
    r"connect\.facebook|segment\.(?:com|io)|newrelic\.|nr-data\.|matomo|piwik|"
    r"plausible\.io|mixpanel|fullstory|quantserve|scorecardresearch|criteo|"
    r"taboola|outbrain|bat\.bing|snap\.licdn|ads-twitter|analytics\.tiktok|"
    r"hs-scripts|hs-analytics|hsforms|"
    # CDN and bot-management injections.
    r"/cdn-cgi/|cloudflareinsights|"
    # Consent, chat, accessibility and CAPTCHA widgets.
    r"onetrust|cookielaw|cookiebot|consentmanager|usercentrics|termly|"
    r"intercom|zdassets|zendesk|livechatinc|tawk\.to|crisp\.chat|drift\.com|"
    r"userway|accessibe|docaccess|recaptcha|hcaptcha|"
    # Libraries and third-party polyfill services. A framework's own
    # `polyfills.js` (Angular's) is one of its bundles, so it still counts.
    r"jquery|polyfill\.io|polyfill-fastly"
)

#: Inline snippets that only configure analytics, ads or bot telemetry.
_NON_RENDERING_INLINE_SCRIPT = unicode_regex(
    r"^(?:\(function\s*\(\)\s*\{\s*)?(?:window\.)?(?:"
    r"datalayer|gtag\s*\(|_gaq|ga\s*\(|ga\.|fbq\s*\(|!function\s*\(f,\s*b,\s*e,\s*v|"
    r"_paq|_hsq|hj\s*\(|\(function\s*\(h,\s*o,\s*t,\s*j|clarity|nreum|"
    r"googletag|adsbygoogle|_linkedin|twq\s*\(|ttq\.|__cf\$cv\$params|"
    r"var\s+_gaq|var\s+_paq|var\s+googletag"
    r")"
)

#: An `<h1>`-`<h6>` whose content starts with text, possibly inside inline tags.
_HEADING_WITH_TEXT = unicode_regex(r"<h[1-6]\b[^>]*>(?:\s*<[^>]+>)*\s*[^<\s]")

#: A `<p>` that opens with text of its own, not a link or other tag: a sentence,
#: not a nav entry such as `<p><a href="/login">Login</a></p>`.
_PARAGRAPH_WITH_TEXT = unicode_regex(r"<p\b[^>]*>\s*[^<\s]")

#: A `<script>` or `<link>` tag naming Vite (`/@vite/client`, `data-vite-dev-id`).
#: Matching the bare word would flag visible text such as French "éviter" or "invite".
_VITE_ASSET_TAG = unicode_regex(r"<(?:script|link)\b[^>]*\bvite\b[^>]*>")


def html_suggests_js_shell(html: str, /) -> bool:
    """Whether the HTML is an application shell that still needs JavaScript to
    show its content: an empty mount node, a body with almost no text under the
    site's own script bundles, or content carried as inline data for a script to
    render.

    Pass the body as fetched; leading and trailing whitespace is the caller's to
    trim (:func:`~pline_verdict.check_scrape_validity` does).
    """
    scan = truncate_to_chars(html, _JS_SHELL_SCAN_CHARS)
    lower_scan = ascii_lowercase(scan)
    if "<body" not in lower_scan:
        if len(scan) == len(html):
            return _bodyless_script_shell(lower_scan)
        # An oversized `<head>` (inlined CSS frameworks run to hundreds of KB) pushed
        # the body past the scan window: judge the body itself, not the head.
        body_index = find_ascii_case_insensitive(html, "<body")
        if body_index == -1:
            return False
        lower_scan = ascii_lowercase(truncate_to_chars(html[body_index:], _JS_SHELL_SCAN_CHARS))
    # Commented-out markup is not on the page: a disabled analytics `<script>` must
    # not make a server-rendered page look script-heavy.
    lower = strip_html_comments(lower_scan)
    body_start = lower.find("<body")
    if body_start == -1:
        return False
    body = lower[body_start:]
    body_visible_chars = visible_text_len(body)
    if _EMPTY_MOUNT_NODE.search(body) and body_visible_chars < _EMPTY_MOUNT_SHELL_MAX_VISIBLE_CHARS:
        return True
    closed_body = "</body>" in lower
    # A page showing its own headline and some text has rendered, so its script
    # count says nothing. A heading over a paragraph of text has rendered however
    # short both are (an error page: "Error" over one sentence).
    shows_rendered_heading = bool(_HEADING_WITH_TEXT.search(body)) and (
        body_visible_chars >= HEADED_PAGE_MIN_VISIBLE_CHARS
        or bool(_PARAGRAPH_WITH_TEXT.search(body))
    )
    script_heavy = not shows_rendered_heading and (
        bool(_VITE_ASSET_TAG.search(lower))
        or app_script_count(lower) >= _SCRIPT_HEAVY_MIN_APP_SCRIPTS
    )
    # Short markup alone is not a shell: a plain page that shows its text has
    # rendered, however many scripts it loads.
    if (
        closed_body
        and body_text_looks_sparse(lower)
        and body_visible_chars < SHORT_MARKUP_SHELL_MAX_VISIBLE_CHARS
        and (script_heavy or 'id="root"' in lower or 'id="app"' in lower or "__next" in lower)
    ):
        return True
    # Heavy markup (loader `<div>`s, inline config) defeats the raw-length check, so
    # a page is also judged by the text it shows: script-heavy, or carrying its
    # content as an inline data literal for a script to render. A page already
    # showing its headline has rendered, so inline config it carries is not
    # unrendered content.
    sparse_body = closed_body and body_visible_chars < SPARSE_BODY_MAX_VISIBLE_CHARS
    carries_unrendered_data = (
        not shows_rendered_heading and inline_data_bytes(lower) >= INLINE_DATA_SHELL_MIN_BYTES
    )
    if sparse_body and (script_heavy or carries_unrendered_data):
        return True
    # Second opinion for sparse pages the markup rules above cannot place (a custom
    # element mount, one or two scripts, only nav and footer chrome): ask a content
    # extractor whether the body says anything beyond the page's own title.
    return sparse_body and _SCRIPT_OPEN in lower and extraction_finds_no_own_text(html)


def inline_data_bytes(lower: str) -> int:
    """Bytes of inline ``<script>`` blocks that hold a data literal (``= [``,
    ``= {``, ``JSON.parse(``, ``type="application/json"``). External scripts and
    JSON-LD metadata are not content waiting to be rendered."""
    total = 0
    cursor = lower.find(_SCRIPT_OPEN)
    while cursor != -1:
        end = lower.find(_SCRIPT_CLOSE, cursor)
        if end == -1:
            break
        block = lower[cursor:end]
        open_tag_end = block.find(">")
        open_tag = block if open_tag_end == -1 else block[:open_tag_end]
        if (
            " src=" not in open_tag
            and "ld+json" not in open_tag
            and _INLINE_DATA_LITERAL.search(block)
        ):
            total += utf8_byte_length(block)
        cursor = lower.find(_SCRIPT_OPEN, end + len(_SCRIPT_CLOSE))
    return total


def _bodyless_script_shell(lower: str) -> bool:
    """A document with no ``<body>`` at all whose markup is only scripts: a
    bootstrap or redirect stub (for example a login-jump page) with nothing to read
    until it runs."""
    return (
        trim_whitespace_start(lower).startswith("<")
        and _SCRIPT_OPEN in lower
        and visible_text_len(lower) < _BODYLESS_SHELL_MAX_VISIBLE_CHARS
    )


def app_script_count(lower: str) -> int:
    """Scripts that could render the page: the site's own bundles and inline code.

    Analytics, tag managers, consent and chat widgets, CDN and bot-telemetry
    injections, libraries such as jQuery, data blocks (``application/json``,
    JSON-LD) and empty tags render nothing, so a short server-rendered page
    loading only those is not an app shell.
    """
    count = 0
    cursor = lower.find(_SCRIPT_OPEN)
    while cursor != -1:
        open_tag_close = lower.find(">", cursor)
        open_tag_end = len(lower) if open_tag_close == -1 else open_tag_close + 1
        open_tag = lower[cursor:open_tag_end]
        close = lower.find(_SCRIPT_CLOSE, open_tag_end)
        inline = "" if close == -1 else lower[open_tag_end:close]
        if _script_can_render_page(open_tag, inline):
            count += 1
        cursor = lower.find(
            _SCRIPT_OPEN, open_tag_end if close == -1 else close + len(_SCRIPT_CLOSE)
        )
    return count


def _script_can_render_page(open_tag: str, inline: str) -> bool:
    script_type = _SCRIPT_TYPE.search(open_tag)
    if script_type is not None and script_type.group(1) not in _RENDERING_SCRIPT_TYPES:
        return False
    if "nomodule" in open_tag:
        return False
    if _SCRIPT_SRC_ATTRIBUTE.search(open_tag):
        return not _NON_RENDERING_SCRIPT_SRC.search(open_tag)
    code = trim_whitespace(inline)
    return bool(code) and not _NON_RENDERING_INLINE_SCRIPT.search(code)


def strip_html_comments(markup: str) -> str:
    """The markup with every closed ``<!-- … -->`` comment removed. An unclosed
    comment is left as it is."""
    opening, closing = "<!--", "-->"
    kept: list[str] = []
    cursor = 0
    while True:
        start = markup.find(opening, cursor)
        if start == -1:
            break
        end = markup.find(closing, start + len(opening))
        if end == -1:
            break
        kept.append(markup[cursor:start])
        cursor = end + len(closing)
    if cursor == 0:
        return markup
    kept.append(markup[cursor:])
    return "".join(kept)


def body_text_looks_sparse(lower: str) -> bool:
    """Whether the raw body markup is short, measured this way: every whitespace
    character is replaced by a one-byte space, and a space is added before each
    ``<script`` and ``<div``, before the UTF-8 length is compared."""
    body_start = max(lower.find("<body"), 0)
    body = lower[body_start:]
    normalized_bytes = (
        utf8_byte_length(body)
        - non_ascii_whitespace_bytes_saved(body)
        + count_occurrences(body, _SCRIPT_OPEN)
        + count_occurrences(body, "<div")
    )
    return normalized_bytes < _SPARSE_BODY_MARKUP_MAX_BYTES


#: The partial-render check reads this many leading characters.
_PARTIAL_RENDER_SCAN_CHARS = 1_048_576
#: Below this much embedded state there is nothing meaningful left to paint.
_PARTIAL_RENDER_MIN_STATE_BYTES = 20_000
#: Pages showing more text than this are treated as rendered whatever their state size.
_PARTIAL_RENDER_MAX_VISIBLE_CHARS = 8_000
#: Visible text must be under a third of the embedded state to count as a shortfall.
_PARTIAL_RENDER_STATE_RATIO = 3
_EMBEDDED_STATE_MARKERS = (
    "__next_data__",
    "__nuxt__",
    "__pinia_initial_state__",
    "__apollo_state__",
    "__initial_state__",
    "__preloaded_state__",
    "__redux_state__",
    "__remixcontext",
    "__sveltekit",
    "__staticrouterhydrationdata",
    "window.__data",
)


def html_suggests_partial_render(html: str, /) -> bool:
    """Server-rendered skeleton with a large hydration payload and little visible
    text: the framework has not run its client render yet."""
    lower = ascii_lowercase(truncate_to_chars(html, _PARTIAL_RENDER_SCAN_CHARS))
    body_start = lower.find("<body")
    if body_start == -1:
        return False
    state_bytes = _embedded_state_bytes(lower)
    if state_bytes < _PARTIAL_RENDER_MIN_STATE_BYTES:
        return False
    visible = visible_text_len(lower[body_start:])
    return (
        visible < _PARTIAL_RENDER_MAX_VISIBLE_CHARS
        and visible * _PARTIAL_RENDER_STATE_RATIO < state_bytes
    )


def _embedded_state_bytes(lower: str) -> int:
    total = 0
    cursor = lower.find(_SCRIPT_OPEN)
    while cursor != -1:
        end = lower.find(_SCRIPT_CLOSE, cursor)
        if end == -1:
            break
        block = lower[cursor:end]
        if any(marker in block for marker in _EMBEDDED_STATE_MARKERS):
            total += utf8_byte_length(block)
        cursor = lower.find(_SCRIPT_OPEN, end + len(_SCRIPT_CLOSE))
    return total
