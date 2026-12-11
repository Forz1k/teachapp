import hashlib
import json
import unittest

from lifecycle import run_probe


class Lifecycle(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.pilot = {"id": "p" * 20, "status": "ACTIVE", "name": "teachapp-13-pilot"}
        self.ident = {"id": "f" * 20, "folderId": self.pilot["id"],
                      "name": "teachapp-13-probe-123-1", "labels": {"teachapp-pilot-run": "123-1"}}
        self.package = b"synthetic"
        self.cfg = dict(pilot=self.pilot, live_id="l" * 20, run_id="123-1", package=self.package,
                        approved_sha=hashlib.sha256(self.package).hexdigest())
        self.anonymous = 403
        self.deleted = False

    def send(self, method, path, body):
        self.calls.append((method, path, body))
        if method == "DELETE":
            self.deleted = True
        if method in ("POST", "DELETE"):
            return {"response": self.ident if path == "/functions/v1/functions" else {}}
        if method == "GET":
            return None if self.deleted else self.ident
        if method == "INVOKE_ANONYMOUS":
            return self.anonymous, {}, b""
        if body:
            return 304, {}, b""
        return 200, {"etag": '"' + "a" * 64 + '"'}, json.dumps({"id": "synthetic_match", "setScore": [3, 2]})

    def run_it(self, **kw):
        return run_probe(send=self.send, await_op=lambda op: op["response"], **{**self.cfg, **kw})

    def test_create_invoke_delete_only_exact_function(self):
        self.assertTrue(self.run_it()["deleted"])
        self.assertEqual([x[0] for x in self.calls], [
            "POST", "POST", "INVOKE_ANONYMOUS", "INVOKE_AUTHORIZED", "INVOKE_AUTHORIZED", "GET", "DELETE", "GET"])
        self.assertEqual(self.calls[-2][1], "/functions/v1/functions/" + self.ident["id"])
        self.assertNotIn("serviceAccountId", self.calls[1][2])

    def test_denies_prod_or_unreviewed_bytes_before_any_calls(self):
        for args in ({"live_id": self.pilot["id"]}, {"approved_sha": "0"*64}, {"run_id": "unsafe"}):
            with self.assertRaises(ValueError):
                self.run_it(**args)
        self.assertEqual(self.calls, [])

    def test_fails_closed_and_deletes_when_anonymous_is_allowed(self):
        self.anonymous = 200
        with self.assertRaisesRegex(RuntimeError, "anonymous access"):
            self.run_it()
        self.assertEqual([x[0] for x in self.calls][-3:], ["GET", "DELETE", "GET"])
        self.assertFalse(any(x[0] == "INVOKE_AUTHORIZED" for x in self.calls))

    def test_never_deletes_unverified_resource(self):
        self.ident["folderId"] = "x" * 20
        with self.assertRaisesRegex(RuntimeError, "unverified create"):
            self.run_it()
        self.assertEqual([x[0] for x in self.calls], ["POST"])
