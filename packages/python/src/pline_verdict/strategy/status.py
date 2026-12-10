# Whether a status is one a real page is served with.
from __future__ import annotations

from ..antibot import is_antibot_response
from ..support.options import ValidityOptions, resolve
from ..support.text import is_blank


def page_status_is_success(
    status: int, html: str, /, options: ValidityOptions | None = None
) -> bool:
    """Whether the status is one a real page is served with: anything below 400,
    or a 404 that carries a body and is not a block page. A site's own "not found"
    page is a truthful answer, not a failed fetch."""
    # Checked up front, so a wrong `options` fails even when the status alone decides.
    resolved = resolve(options)
    return status < 400 or (
        status == 404 and not is_blank(html) and not is_antibot_response(status, html, resolved)
    )
