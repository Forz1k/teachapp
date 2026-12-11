"""Constrain write endpoints to the one approved function and approved for disposal."""
import re

from lifecycle import ID
from transport import API, ProbeTransport, decoded


class ExistingTransport(ProbeTransport):
    def __init__(self, token, function_id, approved_delete_id, opener=None):
        if not ID.fullmatch(function_id) or approved_delete_id != function_id:
            raise ValueError("invalid function ID")
        super().__init__(token, opener)
        self.key = function_id
        self.version = None
        self.create_sent = False

    def send(self, method, path, body):
        key = self.key
        fn = "/functions/v1/functions/" + key
        vs = "/functions/v1/versions"
        if method in {"INVOKE_ANONYMOUS", "INVOKE_AUTHORIZED"} and path == key and self.version:
            return super().send(method, path, body)
        read = path in (fn, fn + ":listAccessBindings", vs + "?functionId=" + key)
        allowed = ((method == "GET" and read and body is None)
                   or (method == "POST" and path == vs and isinstance(body, dict) and body.get("functionId") == key and not self.create_sent)
                   or (method == "DELETE" and self.version and path == fn and body is None))
        if not allowed:
            raise ValueError("operation is outside the approved function")
        if method == "POST":
            self.create_sent = True
        status, _, data = self.raw(method, API + path, {"Authorization": self.auth}, body)
        if method == "GET" and path == fn and status == 404:
            return None
        return decoded(status, data)

    def bind_version(self, response):
        version = response.get("id", "")
        if self.version or not re.fullmatch(r"[a-z0-9]{20}", version) or response.get("functionId") != self.key:
            raise ValueError("version not verified")
        self.version = version
