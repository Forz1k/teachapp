import importlib
from pathlib import Path
import unittest
from unittest.mock import patch

from test_manual_plan import ENV, SHA

apply_probe = importlib.import_module("apply-probe")
FIXTURE = {**ENV, "PILOT_INTENT": "create-single-private-probe", "GITHUB_RUN_ID": "123",
           "GITHUB_RUN_ATTEMPT": "1"}


class ApplyGate(unittest.TestCase):
    def test_digest_required_before_authentication(self):
        with patch.object(apply_probe, "build", return_value=(b"zip", {"zipSha256": "a" * 64})), \
             patch.object(apply_probe.guard, "authenticate", side_effect=AssertionError("network")):
            for values in ({}, {"PILOT_APPROVED_ZIP_SHA256": "b" * 64}, {"GITHUB_RUN_ID": "bogus"}):
                with self.assertRaises(ValueError):
                    apply_probe.apply({**FIXTURE, **values}, SHA, Path("."))

    def test_review_intent_cannot_apply(self):
        with patch.object(apply_probe, "build", side_effect=AssertionError("build")):
            with self.assertRaises(ValueError):
                apply_probe.apply(ENV, SHA, Path("."))
