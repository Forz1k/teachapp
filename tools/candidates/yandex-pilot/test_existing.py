import hashlib
import unittest

from existing import NAME, MARKER, run_existing

F = "f" * 20
K = "k" * 20
V = "v" * 20
RESOURCE = "/functions/v1/functions/" + K
VERSIONS = "/functions/v1/versions"


class ExistingTests(unittest.TestCase):
    def setUp(self):
        self.function = {"id": K, "name": NAME, "folderId": F, "labels": MARKER}
        self.bindings = {}
        self.versions = []
        self.calls = []
        self.version = {"id": V, "functionId": K}
        self.anon = 403
        self.deleted = False
        self.reported = []

    def send(self, method, path, body):
        self.calls.append((method, path))
        if path == RESOURCE:
            if method == "DELETE":
                self.deleted = True
                self.versions = []
                return {}
            return None if self.deleted else self.function
        if path == RESOURCE + ":listAccessBindings":
            return self.bindings
        if path == VERSIONS + "?functionId=" + K:
            return {"versions": self.versions}
        if method == "POST" and path == VERSIONS:
            self.versions = [self.version]
            return self.version
        if method == "INVOKE_ANONYMOUS":
            return self.anon, {}, b""
        if body:
            return 304, {}, b""
        return 200, {"etag": '"' + "a" * 64 + '"'}, b'{"id":"synthetic_match","setScore":[3,2]}'

    def execute(self, delete_id=K):
        args = {"folder": {"id": F, "name": "teachapp", "status": "ACTIVE"}, "approved_folder_id": F,
                "key": K, "package": b"fixture", "approved_sha": hashlib.sha256(b"fixture").hexdigest(),
                "approved_delete_id": delete_id, "report": self.reported.append}
        return run_existing(send=self.send, await_op=lambda op: op, **args)

    def test_disposes_only_approved_target(self):
        self.assertTrue(self.execute()["functionRemoved"])
        self.assertNotIn(("DELETE", VERSIONS + "/" + V), self.calls)
        self.assertIn(("DELETE", RESOURCE), self.calls)
        self.assertEqual(self.reported[-3:], ["etag-304-verified", "disposal-started", "disposal-confirmed"])

    def test_requires_delete_approval(self):
        with self.assertRaises(ValueError):
            self.execute(delete_id="x"*20)
        self.assertEqual(self.calls, [])

    def test_refuses_nonempty_or_public(self):
        self.versions = [{"id": "z" * 20}]
        with self.assertRaises(RuntimeError):
            self.execute()
        self.versions = []
        self.bindings = {"accessBindings": [{"subject": {"id": "allUsers", "type": "system"}}]}
        with self.assertRaises(RuntimeError):
            self.execute()
        self.assertTrue(all(m == "GET" for m, _ in self.calls))

    def test_disposes_on_privacy_failure(self):
        self.anon = 200
        with self.assertRaisesRegex(RuntimeError, "anonymous access"):
            self.execute()
        self.assertNotIn(("INVOKE_AUTHORIZED", K), self.calls)
        self.assertNotIn("authorized-score-verified", self.reported)
