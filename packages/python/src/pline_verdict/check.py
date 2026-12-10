# check_scrape_validity: the verdict on one fetch attempt, composed from the individual checks.
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from .antibot import get_antibot_reason, redirect_challenge_reason
from .strategy.shell import html_suggests_js_shell, html_suggests_partial_render
from .support.options import ValidityOptions, resolve
from .support.text import is_blank, trim_whitespace

#: The status assumed when the fetcher did not report one.
_STATUS_WHEN_UNKNOWN = 200
_MIN_HTTP_STATUS = 100
_MAX_HTTP_STATUS = 999


@dataclass(frozen=True)
class ScrapeValidityResult:
    """The verdict on one fetch attempt."""

    is_win: bool
    """The response is the page that was asked for. ``False`` means: do not store or
    parse it."""

    page_status_success: bool
    """The status is one a real page is served with: below 400, or a 404 with a real body."""

    anti_bot_reason: str | None
    """``http_status:<code>``, ``empty_body`` or ``challenge:<provider>``; ``None`` if
    not blocked. Judged with the status as given: when it is ``None``, the
    status-dependent rules (status-only blocks, ``empty_body``) are skipped."""

    is_js_shell: bool | None
    """The HTML is an application shell that needs JavaScript to show its content.
    ``None`` on a block page: the block already decides the verdict, so the shell check
    is not run there."""

    is_partial_render: bool
    """The page rendered a skeleton over a large hydration payload. Informational:
    it does not make ``is_win`` false."""


def _effective_status(status: int | None) -> int:
    if status is None:
        return _STATUS_WHEN_UNKNOWN
    if isinstance(status, bool) or not isinstance(status, int):
        raise TypeError(
            f"status must be an int, or None when unknown; received {type(status).__name__}"
        )
    if not _MIN_HTTP_STATUS <= status <= _MAX_HTTP_STATUS:
        raise ValueError(
            f"status must be an integer from {_MIN_HTTP_STATUS} to {_MAX_HTTP_STATUS}, or None "
            f"when unknown; received {status}. Report a transport failure through "
            "attempt_errors, not as a status."
        )
    return status


def check_scrape_validity(
    *,
    status: int | None,
    html: str,
    final_url: str | None = None,
    attempt_errors: Sequence[str] = (),
    options: ValidityOptions | None = None,
) -> ScrapeValidityResult:
    """Judge one fetch attempt: is this response the page that was asked for, and
    if not, what kind of failure is it?

    ``is_win`` requires, in this order: a page status, no error raised by the
    attempt, no anti-bot block, and HTML that is not an unrendered JavaScript
    shell. Each step runs only if the ones before it passed, so the costly shell
    check (which may run the content extractor) is skipped once the answer is
    known. The other fields reuse the same results: the block check runs once per
    call (twice when ``status`` is ``None``) and the shell check at most once.

    Args:
        status: HTTP status of the final response. ``None`` when the fetcher has
            none to give (for example HTML read out of a browser page). ``None`` is
            judged as a 200 for the page status, while the block check behind
            ``anti_bot_reason`` and ``is_win`` skips its status-dependent rules.
        html: The response body, decoded to text.
        final_url: URL the fetch ended on after redirects. Only read on a 3xx status.
        attempt_errors: Errors this attempt raised itself: a timeout, a failed
            navigation, a crashed action. Any entry means the attempt is not a
            win, whatever the HTML.
        options: Thresholds; see :class:`ValidityOptions`.

    Raises:
        TypeError: ``html`` is not a ``str``, ``status`` is not an ``int`` or ``None``
            (``bool`` included), ``attempt_errors`` is a single string, or
            ``options`` is not a :class:`ValidityOptions`.
        ValueError: ``status`` is outside 100 to 999.
    """
    if not isinstance(html, str):
        raise TypeError(f"html must be a str, received {type(html).__name__}")
    effective_status = _effective_status(status)
    if isinstance(attempt_errors, str):
        raise TypeError("attempt_errors must be a sequence of strings, not a single string")
    resolved = resolve(options)
    trimmed = trim_whitespace(html)

    # The block reason, read two ways. Page status judges an unknown status as 200. The
    # verdict and `anti_bot_reason` judge the status as reported: when it is unknown, the
    # status-dependent rules are skipped. With a known status the two are the same
    # check, so it runs once.
    block_reason = get_antibot_reason(effective_status, html, resolved)
    is_block_page = block_reason is not None
    reported_block_reason = (
        get_antibot_reason(None, html, resolved) if status is None else block_reason
    )
    anti_bot_reason = (
        reported_block_reason
        if reported_block_reason is not None
        else redirect_challenge_reason(status, final_url)
    )
    # `page_status_is_success`, with the block check above.
    page_status_success = effective_status < 400 or (
        effective_status == 404 and not is_blank(html) and not is_block_page
    )

    js_shell: bool | None = None

    def is_js_shell_page() -> bool:
        nonlocal js_shell
        if js_shell is None:
            js_shell = html_suggests_js_shell(trimmed)
        return js_shell

    # The verdict: each step only if the previous ones passed.
    verdict_needs_shell = (
        page_status_success and len(attempt_errors) == 0 and anti_bot_reason is None
    )
    is_win = verdict_needs_shell and not is_js_shell_page()

    return ScrapeValidityResult(
        is_win=is_win,
        page_status_success=page_status_success,
        anti_bot_reason=anti_bot_reason,
        # A block page already decides the verdict, so its shell check is skipped.
        is_js_shell=None if is_block_page and not verdict_needs_shell else is_js_shell_page(),
        is_partial_render=html_suggests_partial_render(html),
    )
