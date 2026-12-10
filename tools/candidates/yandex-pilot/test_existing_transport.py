import unittest
from io import BytesIO

from existing_transport import ExistingTransport


class Response(BytesIO):
    code = 200
    headers = {}


class ExistingWire(unittest.TestCase):
    def setUp(self):
        self.target = "a" * 20
        self.version = "b" * 20
        self.calls = []
        def opener(request, timeout):
            self.calls.append((request.get_method(), request.full_url, request.get_header("Authorization")))
            return Response(b'{}')
        self.client = ExistingTransport("synthetic-token", self.target, self.target, opener)

    def test_denies_second_creation_and_cross_function_cleanup(self):
        path = "/functions/v1/versions"
        with self.assertRaises(ValueError):
            self.client.send("POST", path, {"functionId": "c" * 20})
        self.assertEqual(self.calls, [])
        self.client.send("POST", path, {"functionId": self.target})
        with self.assertRaises(ValueError):
            self.client.send("POST", path, {"functionId": self.target})
        with self.assertRaises(ValueError):
            self.client.bind_version({"id": self.version, "functionId": "c" * 20})
        self.client.bind_version({"id": self.version, "functionId": self.target})
        with self.assertRaises(ValueError):
            self.client.send("DELETE", "/functions/v1/functions/" + "c"*20, None)
        with self.assertRaises(ValueError):
            self.client.send("DELETE", path + "/" + "c" * 20, None)
        self.client.send("DELETE", "/functions/v1/functions/" + self.target, None)
        self.assertEqual([x[0] for x in self.calls], ["POST", "DELETE"])
