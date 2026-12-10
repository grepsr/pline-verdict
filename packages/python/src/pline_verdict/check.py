# check_scrape_validity: the verdict on one fetch attempt, composed from the individual checks.
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from .antibot import get_antibot_reason, redirect_challenge_reason
from .strategy.shell import html_suggests_js_shell, html_suggests_partial_render
from .support.options import ValidityOptions, resolve
from .support.text import is_blank, trim_whitespace

#: The status assumed when the pipeline did not report one.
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

    is_blocked: bool
    """The response is an anti-bot block: a challenge or denial page, a status a WAF
    answers with, an empty 2xx body, or a redirect to a challenge endpoint. Judged
    with the status as given: when it is ``None``, the status-dependent rules
    (status-only blocks, empty body) are skipped."""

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
    shell. The block check runs once per call (twice when ``status`` is ``None``).
    The shell check, the costly one because it may run the content extractor, runs
    at most once and is skipped only on a block page, where ``is_js_shell`` is
    ``None``. On any other failure (a 5xx, an attempt error) it still runs, to fill
    ``is_js_shell``.

    Args:
        status: HTTP status of the final response. ``None`` when the pipeline has
            none to give (for example HTML read out of a browser page). ``None`` is
            judged as a 200 for the page status, while the block check behind
            ``is_blocked`` and ``is_win`` skips its status-dependent rules.
        html: The response body, decoded to text.
        final_url: URL the fetch ended on after redirects. Only read on a 3xx status.
        attempt_errors: Errors this attempt raised itself: a timeout, a failed
            navigation, a crashed action. Any entry means the attempt is not a
            win, whatever the HTML.
        options: Thresholds; see :class:`ValidityOptions`.

    Raises:
        TypeError: ``html`` is not a ``str``, ``status`` is not an ``int`` or ``None``
            (``bool`` included), ``attempt_errors`` is a single string or not a
            sequence (a generator, say), or ``options`` is not a
            :class:`ValidityOptions`.
        ValueError: ``status`` is outside 100 to 999.
    """
    if not isinstance(html, str):
        raise TypeError(f"html must be a str, received {type(html).__name__}")
    effective_status = _effective_status(status)
    if isinstance(attempt_errors, str) or not isinstance(attempt_errors, Sequence):
        raise TypeError(
            "attempt_errors must be a sequence of strings such as a list or tuple, received "
            f"{type(attempt_errors).__name__}"
        )
    resolved = resolve(options)
    trimmed = trim_whitespace(html)

    # The block check, read two ways. Page status judges an unknown status as 200. The
    # verdict and `is_blocked` judge the status as reported: when it is unknown, the
    # status-dependent rules are skipped. With a known status the two are the same
    # check, so it runs once.
    block_reason = get_antibot_reason(effective_status, html, resolved)
    is_block_page = block_reason is not None
    reported_block_reason = (
        get_antibot_reason(None, html, resolved) if status is None else block_reason
    )
    is_blocked = (
        reported_block_reason is not None
        or redirect_challenge_reason(status, final_url) is not None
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
    verdict_needs_shell = page_status_success and len(attempt_errors) == 0 and not is_blocked
    is_win = verdict_needs_shell and not is_js_shell_page()

    return ScrapeValidityResult(
        is_win=is_win,
        page_status_success=page_status_success,
        is_blocked=is_blocked,
        # A block page already decides the verdict, so its shell check is skipped.
        is_js_shell=None if is_block_page and not verdict_needs_shell else is_js_shell_page(),
        is_partial_render=html_suggests_partial_render(html),
    )
