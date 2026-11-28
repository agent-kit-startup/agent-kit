---
name: cursor-skills-python
description: Kit guidance for Python (Django, Flask, FastAPI, data work): pinned environment, type hints, pytest.
version: 0.2.0
category: language
---

# Python (Django, Flask, FastAPI, data work)

- **Environment:** pin the Python version, use one virtual environment per project (uv, venv or poetry) and lock dependencies. Never install into the system interpreter.
- **Style:** PEP 8 through the repo's formatter and linter (ruff when none is set); type hints on public functions, checked by mypy or pyright where the repo has one.
- **Layout:** `pyproject.toml`, a `src/` package, console entry points instead of loose scripts.
- **Errors:** raise specific exceptions, no bare `except`, context managers for files and connections, `logging` instead of `print`.
- **Django:** logic in models and services rather than views, migrations committed, settings from the environment.
- **Flask and FastAPI:** app factory, Pydantic or equivalent models at the boundary, dependencies injected.
- **Data work:** notebooks are not the source of truth, seed randomness, keep datasets out of git.
- **Tests:** pytest with fixtures; no network in unit tests.
