# Whether a status is one a real page is served with.
from __future__ import annotations

import pytest

from pline_verdict.strategy.status import page_status_is_success

REAL_PAGE = "<html><body>real rendered content here</body></html>"


class TestPageStatusIsSuccess:
    def test_accepts_anything_below_400_and_a_real_404(self) -> None:
        assert page_status_is_success(200, REAL_PAGE) is True
        assert page_status_is_success(301, "") is True
        assert page_status_is_success(404, "<html>not found</html>") is True

    def test_rejects_an_empty_or_blocked_404_and_every_other_failing_status(self) -> None:
        assert page_status_is_success(404, "   ") is False
        assert page_status_is_success(404, "<html><title>Just a moment...</title></html>") is False
        assert page_status_is_success(403, REAL_PAGE) is False
        assert page_status_is_success(500, REAL_PAGE) is False
        assert page_status_is_success(410, REAL_PAGE) is False

    def test_rejects_options_of_the_wrong_type_even_when_the_status_alone_decides(self) -> None:
        with pytest.raises(TypeError):
            page_status_is_success(200, REAL_PAGE, options=5)  # type: ignore[arg-type]
