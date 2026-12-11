import unittest
from unittest.mock import patch
from pathlib import Path

from importlib import import_module

plan = import_module("manual-plan")
SHA = "a" * 40
ENV = {
    "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_REPOSITORY_ID": "1456225721",
    "GITHUB_REF": "refs/heads/main", "GITHUB_SHA": SHA, "PILOT_INTENT": "review-private-probe",
    "YC_SERVICE_ACCOUNT_ID": "s" * 20, "YC_FOLDER_ID": "p" * 20, "YC_PILOT_FOLDER_ID": "t" * 20,
    "ACTIONS_ID_TOKEN_REQUEST_URL": "https://example.invalid/oidc?api=1",
    "ACTIONS_ID_TOKEN_REQUEST_TOKEN": "fixture",
}


class ManualPlan(unittest.TestCase):
    def test_denies_unsafe_dispatch_without_network(self):
        for change in (
                {"GITHUB_EVENT_NAME": "pull_request"}, {"GITHUB_REF": "refs/heads/candidate"},
                {"GITHUB_REPOSITORY_ID": "1"}, {"PILOT_INTENT": "deploy"},
                {"GITHUB_SHA": "b" * 40}, {"YC_PILOT_FOLDER_ID": ENV["YC_FOLDER_ID"]}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                plan.plan({**ENV, **change}, SHA, Path("."), self.no_request)

    def test_read_only_request_sequence(self):
        seen = []
        folder = {"id": ENV["YC_PILOT_FOLDER_ID"], "name": "teachapp-13-pilot", "status": "ACTIVE"}
        def fake(url, headers, form=None):
            seen.append((url, form))
            return [{"value": "fixture-oidc"}, {"access_token": "fixture-iam"}, folder][len(seen)-1]
        with patch.object(plan, "build", return_value=(b"", {"commit": SHA})):
            result = plan.plan(ENV, SHA, Path("."), fake)
            folder["name"] = "teachapp"
            with self.assertRaises(ValueError):
                plan.verified_folder(folder, ENV["YC_PILOT_FOLDER_ID"])
        self.assertEqual(len(seen), 3)
        self.assertIn("audience=https%3A%2F%2Fgithub.com%2FForz1k", seen[0][0])
        self.assertEqual(seen[1][1]["audience"], ENV["YC_SERVICE_ACCOUNT_ID"])
        self.assertEqual(seen[2], (plan.FOLDER_API + ENV["YC_PILOT_FOLDER_ID"], None))
        self.assertFalse(result["createsResources"])
        self.assertNotIn("fixture", repr(result))

    @staticmethod
    def no_request(*args):
        raise AssertionError("request must not be sent")
