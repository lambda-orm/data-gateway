#!/usr/bin/env bash
# python in this folder: the one of a venv in .venv, created on first use with the package in editable mode and its
# dev needs (websockets, build). PYTHON chooses the interpreter that creates it (default python3, ≥ 3.10).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$here"
venv="$here/.venv"
if [ ! -x "$venv/bin/python" ] || [ ! -f "$venv/.installed" ] || [ pyproject.toml -nt "$venv/.installed" ]; then
	if [ ! -x "$venv/bin/python" ]; then
		"${PYTHON:-python3}" -m venv "$venv"
	fi
	"$venv/bin/python" -m pip install -q --disable-pip-version-check -e ".[dev]"
	touch "$venv/.installed"
fi
exec "$venv/bin/python" "$@"
