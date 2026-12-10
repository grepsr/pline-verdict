# The page-status, JavaScript-shell and partial-render checks, one module per concern.
from .shell import html_suggests_js_shell, html_suggests_partial_render
from .status import page_status_is_success

__all__ = [
    "html_suggests_js_shell",
    "html_suggests_partial_render",
    "page_status_is_success",
]
