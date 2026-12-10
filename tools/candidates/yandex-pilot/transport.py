"""Allowlisted private probe transport."""
import json
import re
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPRedirectHandler, Request

API = "https://serverless-functions.api.cloud.yandex.net"
INVOKE = "https://functions.yandexcloud.net/"
JSON_MAX = 262144


class RejectRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class ProbeTransport:
    def __init__(self, token, opener=None):
        if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9._~+/-]+=*", token):
            raise ValueError("invalid short-lived IAM token")
        self.auth = "Bearer " + token
        self.open = opener or build_opener(RejectRedirect()).open

    def send(self, method, path, body):
        if method in {"INVOKE_ANONYMOUS", "INVOKE_AUTHORIZED"}:
            if not re.fullmatch(r"[a-z0-9]{20}", path) or (method == "INVOKE_ANONYMOUS" and body):
                raise ValueError("invalid invoke target")
            headers = {}
            if method == "INVOKE_AUTHORIZED":
                headers = {"Authorization": self.auth}
                if body:
                    value = body.get("if-none-match", "")
                    if not re.fullmatch(r'"[0-9a-f]{64}"', value):
                        raise ValueError("invalid validator")
                    headers["If-None-Match"] = value
            return self.raw("GET", INVOKE + path, headers)
        if not (((method == "POST") and path in ("/functions/v1/functions", "/functions/v1/versions"))
                or (method in ("GET", "DELETE") and re.fullmatch(r"/functions/v1/functions/[a-z0-9]{20}", path))):
            raise ValueError("operation is not in the private probe")
        status, _, data = self.raw(method, API + path, {"Authorization": self.auth}, body)
        if method == "GET" and status == 404:
            return None
        return decoded(status, data)

    def read_operation(self, url):
        if not re.fullmatch(r"https://operation\.api\.cloud\.yandex\.net/operations/[a-z0-9]{20}", url):
            raise ValueError("invalid operation URL")
        status, _, data = self.raw("GET", url, {"Authorization": self.auth})
        return decoded(status, data)

    def raw(self, method, url, headers, body=None):
        if body is not None:
            headers = {**headers, "Content-Type": "application/json"}
        data = json.dumps(body).encode() if body is not None else None
        try:
            response = self.open(Request(url, data, headers, method=method), timeout=12)
        except HTTPError as error:
            response = error
        with response:
            result = response.read(JSON_MAX + 1)
            if len(result) > JSON_MAX:
                raise RuntimeError("response exceeds pilot limit")
            return response.code, {k.lower(): v for k, v in response.headers.items()}, result


def decoded(status, data):
    if not 200 <= status < 300:
        raise RuntimeError(f"probe API returned HTTP {status}")
    return json.loads(data)
