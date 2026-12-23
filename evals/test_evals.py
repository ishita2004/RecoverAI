"""Runs the eval cases offline as part of the normal test run."""

import asyncio
import importlib.util
from pathlib import Path

_spec = importlib.util.spec_from_file_location("run_evals", Path(__file__).with_name("run_evals.py"))
run_evals = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(run_evals)


def test_all_eval_cases_pass_offline():
    assert asyncio.run(run_evals.main(live=False)) == 0
