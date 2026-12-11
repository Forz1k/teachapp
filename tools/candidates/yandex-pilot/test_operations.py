import unittest
from operations import wait_one, OPS


class Operations(unittest.TestCase):
    def test_waits_for_same_operation(self):
        op = "x" * 20
        final = {"id": op, "done": True, "response": {"id": "y" * 20}}
        reads = []
        def read(url):
            reads.append(url)
            return final
        self.assertEqual(wait_one({"id": op}, read, delay=lambda _: None), final["response"])
        self.assertEqual(reads, [OPS + op])

    def test_not_done_mismatch_and_error_never_succeed(self):
        op = "x" * 20
        for result, error in (
                ({"id": op}, TimeoutError), ({"id": "y" * 20}, RuntimeError),
                ({"id": op, "done": True, "error": {}}, RuntimeError)):
            with self.assertRaises(error):
                wait_one({"id": op}, lambda _: result, delay=lambda _: None, attempts=1)
