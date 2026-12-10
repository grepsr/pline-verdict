# Imports the installed package the way a user does and checks it against the
# repository's golden fixtures. Run it against the built wheel in a throwaway
# environment, never the source tree:
#   uv build && uv run --isolated --no-project --with dist/*.whl python scripts/smoke.py
from __future__ import annotations

import json
import platform
import re
import sys
from pathlib import Path

import pline_verdict

EXPECTED_EXPORTS = [
    "DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES",
    "ScrapeValidityResult",
    "ValidityOptions",
    "check_scrape_validity",
    "html_suggests_js_shell",
    "html_suggests_partial_render",
    "is_antibot_response",
    "page_status_is_success",
]


def snake(name: str) -> str:
    return re.sub(r"[A-Z]", lambda match: "_" + match.group().lower(), name)


def main() -> None:
    fixtures = Path(__file__).resolve().parents[3] / "fixtures"
    if "src" in Path(pline_verdict.__file__).parts:
        sys.exit("smoke test must run against an installed wheel, not the source tree")
    if sorted(pline_verdict.__all__) != EXPECTED_EXPORTS:
        sys.exit(f"unexpected exports: {sorted(pline_verdict.__all__)}")
    cases = json.loads((fixtures / "expected.json").read_text(encoding="utf-8"))["cases"]
    for case in cases:
        html = (fixtures / "html" / f"{case['fixture']}.html").read_text(encoding="utf-8")
        result = pline_verdict.check_scrape_validity(status=case["status"], html=html)
        for field, value in case["expected"].items():
            actual = getattr(result, snake(field))
            if actual != value:
                sys.exit(f"{case['fixture']}: {field} is {actual!r}, expected {value!r}")
    print(f"Python smoke test passed on {platform.python_version()} ({len(cases)} fixtures)")


if __name__ == "__main__":
    main()
