# The options object the checks take, in place of environment variables.
from __future__ import annotations

from dataclasses import dataclass

#: A status-only block is trusted unless the body is at least this large (bytes).
DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES = 20_000


@dataclass(frozen=True)
class ValidityOptions:
    """Settings for the checks. Every field has a default.

    Raises:
        TypeError: ``antibot_status_bypass_min_bytes`` is not an ``int`` (``bool``
            included).
        ValueError: ``antibot_status_bypass_min_bytes`` is negative.
    """

    antibot_status_bypass_min_bytes: int = DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES
    """Minimum body size, in UTF-8 bytes, at which a 403/418/429/503 response is
    judged by its body instead of its status. A smaller body with one of those
    statuses counts as blocked."""

    def __post_init__(self) -> None:
        value = self.antibot_status_bypass_min_bytes
        if isinstance(value, bool) or not isinstance(value, int):
            raise TypeError(
                f"antibot_status_bypass_min_bytes must be an int, received {type(value).__name__}"
            )
        if value < 0:
            raise ValueError(
                f"antibot_status_bypass_min_bytes must not be negative, received {value}"
            )


DEFAULT_OPTIONS = ValidityOptions()


def resolve(options: ValidityOptions | None) -> ValidityOptions:
    if options is None:
        return DEFAULT_OPTIONS
    if not isinstance(options, ValidityOptions):
        raise TypeError(f"options must be a ValidityOptions, received {type(options).__name__}")
    return options
