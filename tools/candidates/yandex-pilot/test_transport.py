import unittest
from io import BytesIO
from transport import ProbeTransport, RejectRedirect


class Response(BytesIO):
    code = 200
    headers = {"ETag": '"etag"'}


class Transport(unittest.TestCase):
    def setUp(self):
        self.seen = []
        def open_request(req, timeout):
            self.seen.append(req)
            return Response(b'{}')
        self.client = ProbeTransport("fixture-token", open_request)

    def test_only_named_invoke_get_has_token(self):
        key = "a" * 20
        self.client.send("INVOKE_ANONYMOUS", key, None)
        self.client.send("INVOKE_AUTHORIZED", key, {"if-none-match": '"' + "f" * 64 + '"'})
        self.assertIsNone(self.seen[0].get_header("Authorization"))
        self.assertEqual(self.seen[1].get_header("Authorization"), "Bearer fixture-token")
        self.assertEqual(self.seen[1].get_method(), "GET")

    def test_rejects_other_routes_and_redirects(self):
        for method, path in [("POST", "/functions/v1/functions/id:setAccessBindings"),
                             ("INVOKE_AUTHORIZED", "https://example.invalid/"),
                             ("DELETE", "/functions/v1/functions/" + "a" * 20 + "?force=true")]:
            with self.assertRaises(ValueError):
                self.client.send(method, path, None)
        with self.assertRaises(ValueError):
            self.client.read_operation("https://example.invalid/")
        self.assertEqual(self.seen, [])
        self.assertIsNone(RejectRedirect().redirect_request(None, None, 302, "", None, "https://example.invalid"))
