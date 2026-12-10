"""Judge whether a scraped HTTP response is usable page content or a block,
challenge, empty body, or unrendered JavaScript shell.

It makes no network requests and does nothing to get past a block: you fetch,
it judges.
"""

from .antibot import (
    get_antibot_reason,
    get_antibot_reason_for_response,
    is_antibot_response,
)
from .check import ScrapeValidityResult, check_scrape_validity
from .strategy import (
    html_suggests_js_shell,
    html_suggests_partial_render,
    page_status_is_success,
)
from .support.options import DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES, ValidityOptions

__all__ = [
    "DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES",
    "ScrapeValidityResult",
    "ValidityOptions",
    "check_scrape_validity",
    "get_antibot_reason",
    "get_antibot_reason_for_response",
    "html_suggests_js_shell",
    "html_suggests_partial_render",
    "is_antibot_response",
    "page_status_is_success",
]
