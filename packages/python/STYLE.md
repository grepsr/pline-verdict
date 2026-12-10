# Code style: Python package

Formatting is automated; nothing here needs to be done by hand. Run `uv run ruff format . && uv run
ruff check --fix .` before committing, and the full set below to see what CI will see.

## Tools

| Tool                                           | Config                            | Run                                                     |
| ---------------------------------------------- | --------------------------------- | ------------------------------------------------------- |
| [Ruff](https://docs.astral.sh/ruff/) formatter | `[tool.ruff.format]` in pyproject | `uv run ruff format .` / `uv run ruff format --check .` |
| Ruff linter (includes import sorting)          | `[tool.ruff.lint]` in pyproject   | `uv run ruff check .` / `uv run ruff check --fix .`     |
| [mypy](https://mypy-lang.org), strict          | `[tool.mypy]` in pyproject        | `uv run mypy`                                           |
| pytest                                         | `[tool.pytest.ini_options]`       | `uv run pytest`                                         |

The project is managed with [uv](https://docs.astral.sh/uv/). `uv sync` creates `.venv` with
Python 3.12 (from `.python-version`), the package in editable mode and the tools above, at the
exact versions in `uv.lock`; `uv run <command>` syncs first, so it is always current. After
changing a dependency in `pyproject.toml`, run `uv lock` and commit `uv.lock` with it;
`uv lock --upgrade` moves every dependency to its newest allowed version. Ruff is also held to
one minor version in `pyproject.toml`, so formatting does not change under you between releases.

To run the tests on another supported version (3.11 or 3.13): `uv run --python 3.11 pytest`. On any version
but 3.12, uv builds rs-trafilatura from source, which needs Rust 1.86 or later.

CI installs with `uv sync --locked` (it fails if `uv.lock` is out of date with `pyproject.toml`),
then runs, in this order: `ruff format --check .`, `ruff check .`, `mypy`, `pytest`, then builds the
wheel with `uv build` and smoke-tests it in a clean environment.

### Editor setup

- Select `packages/python/.venv/bin/python` (created by `uv sync`) as the project's interpreter,
  so the editor sees the same package and tool versions as CI.
- Install the Ruff extension for your editor, make it the Python formatter, and enable format on
  save and "fix all" / "organize imports" on save. It reads the settings from `pyproject.toml`.
- Point the editor's type checker at mypy (or use its mypy extension) so strict typing errors
  show while you write.
- The repository's `.editorconfig` sets UTF-8, LF line endings, a final newline and four-space
  indentation for Python.
- Optional: `pre-commit install` at the repository root runs Ruff on each commit (see
  `.pre-commit-config.yaml`).

## Formatting rules (enforced by Ruff)

- Lines up to 100 characters.
- Four-space indentation, double quotes, LF line endings.
- Code examples inside docstrings are formatted too.
- Imports sorted in three groups: standard library, third-party, then `pline_verdict`.

## Lint rules (enforced by Ruff)

pycodestyle (`E`, `W`), Pyflakes (`F`), import sorting (`I`), PEP 8 naming (`N`), bugbear (`B`),
pyupgrade for Python 3.11 (`UP`), simplifications (`SIM`) and Ruff's own rules (`RUF`). The
ambiguous-Unicode-character rules (`RUF001`–`RUF003`) are off because some signature patterns
contain typographic punctuation on purpose.

## Conventions (not enforced by a tool)

**Names say what a thing is.** `html_total_bytes`, not `n`; `is_block_page`, not `flag`.
Booleans read as questions (`is_win`, `html_suggests_js_shell`). Units go in the name when
there is one: `…_BYTES` for UTF-8 bytes, `…_CHARS` for code points.

**No magic numbers.** Every threshold is a named constant at the top of its module, in
`UPPER_SNAKE_CASE`, with a `#:` comment saying what it means and why it has that value.

**Private by default.** Module-level names start with `_` unless they are public API or the
tests need them. The public API is exactly `pline_verdict.__all__`.

**Comments explain why.** Don't restate what the code does. Say why a rule exists, which page
it was written for, or what goes wrong without it.

**Every module starts with a docstring or a one-line comment** saying what it holds.

**Docstrings.** Every name in `__all__` has one. Functions that can raise have a `Raises:`
section. Dataclass fields are documented with a docstring under the field.

**Typing.** Everything is annotated and passes `mypy --strict`. Use `X | None`, built-in
generics (`list[str]`) and `Literal` for fixed string values.

**Arguments.** The verdict function takes keyword-only arguments. The individual checks take
status and HTML as positional-only (`/`), with `options` last.

**Layout.** `check.py` holds `check_scrape_validity`; `antibot.py` the anti-bot detection;
`strategy/` one module per check; `support/` the text helpers, the signature-pattern compiler
and the options. `tests/` mirrors `src/pline_verdict/` module for module. The npm package in
`../npm` has the same layout, so a change can be made in the same place in both.

**Errors.** Raise `TypeError` for a wrong type and `ValueError` for a value out of range, with a
message that says what was received and what is accepted.

**Strings.** Text is measured in UTF-8 bytes, code points and Unicode `White_Space` through the
helpers in `support/text.py`, never with `str.strip()`, `str.isspace()` or `str.isalnum()` on page
text. Signature patterns are compiled with `unicode_regex`, never with `re` or `regex` directly.
Invisible characters are written as `\u` escapes, never typed raw.

**Tests.** Test names are behaviour sentences (`test_accepts_a_real_404_page`), grouped in
classes by subject. Pages used by several tests go in `tests/pages.py`; full saved pages go in the
repository's `fixtures/html/` with their verdict in `fixtures/expected.json`.

**No output.** The package never logs, prints or makes network requests.
