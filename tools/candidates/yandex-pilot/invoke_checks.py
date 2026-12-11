import json
import re


def verify_invocation(send, key, report=lambda step: None):
    status, _, _ = send("INVOKE_ANONYMOUS", key, None)
    if status not in (401, 403):
        raise RuntimeError("anonymous access was not explicitly denied")
    report("anonymous-denied")
    status, headers, body = send("INVOKE_AUTHORIZED", key, None)
    tag = headers.get("etag", "")
    result = json.loads(body) if status == 200 else {}
    if result.get("id") != "synthetic_match" or result.get("setScore") != [3, 2]:
        raise RuntimeError("unexpected synthetic score")
    if not re.fullmatch(r'"[0-9a-f]{64}"', tag):
        raise RuntimeError("missing or invalid score validator")
    report("authorized-score-verified")
    status, _, body = send("INVOKE_AUTHORIZED", key, {"if-none-match": tag})
    if status != 304 or body:
        raise RuntimeError("fixture did not return 304")
    report("etag-304-verified")
