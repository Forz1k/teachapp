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

    def send(self, method, path, body):
        self.calls.append((method, path))
        if path == RESOURCE:
            return self.function
        if path == RESOURCE + ":listAccessBindings":
            return self.bindings
        if path == VERSIONS + "?functionId=" + K:
            return {"versions": self.versions}
        if method == "POST" and path == VERSIONS:
            self.versions = [self.version]
            return self.version
        if path == VERSIONS + "/" + V:
            if method == "DELETE":
                self.versions = []
            return self.version
        if method == "INVOKE_ANONYMOUS":
            return self.anon, {}, b""
        if body:
            return 304, {}, b""
        return 200, {"etag": '"' + "a" * 64 + '"'}, b'{"id":"synthetic_match","setScore":[3,2]}'

    def execute(self):
        args = {"folder": {"id": F, "name": "teachapp", "status": "ACTIVE"}, "approved_folder_id": F,
                "key": K, "package": b"fixture", "approved_sha": hashlib.sha256(b"fixture").hexdigest()}
        return run_existing(send=self.send, await_op=lambda op: op, **args)

    def test_only_created_version_is_deleted(self):
        self.assertTrue(self.execute()["versionRemoved"])
        self.assertEqual(self.versions, [])
        self.assertIn(("DELETE", VERSIONS + "/" + V), self.calls)
        self.assertNotIn(("DELETE", RESOURCE), self.calls)

    def test_refuses_existing_versions_and_public_bindings(self):
        self.versions = [{"id": "z" * 20}]
        with self.assertRaises(RuntimeError):
            self.execute()
        self.versions = []
        self.bindings = {"accessBindings": [{"subject": {"id": "allUsers", "type": "system"}}]}
        with self.assertRaises(RuntimeError):
            self.execute()
        self.assertTrue(all(m == "GET" for m, _ in self.calls))

    def test_cleans_version_after_failed_privacy_check(self):
        self.anon = 200
        with self.assertRaisesRegex(RuntimeError, "anonymous access"):
            self.execute()
        self.assertEqual(self.versions, [])
        self.assertNotIn(("INVOKE_AUTHORIZED", K), self.calls)
