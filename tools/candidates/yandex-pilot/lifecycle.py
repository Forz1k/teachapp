"""Single-function rehearsal. Requires a reviewed, separately supplied transport."""
import base64
import hashlib
import json
import re

ID = re.compile(r"[a-z0-9]{20}")


def run_probe(*, send, await_op, pilot, live_id, run_id, package, approved_sha):
    folder_id = pilot.get("id", "")
    if (not ID.fullmatch(folder_id) or not ID.fullmatch(live_id) or folder_id == live_id
            or pilot.get("name") != "teachapp-13-pilot" or pilot.get("status") != "ACTIVE"
            or not re.fullmatch(r"[1-9][0-9]{0,17}-[1-9][0-9]{0,4}", run_id)):
        raise ValueError("unapproved pilot target")
    name = "teachapp-13-probe-" + run_id
    if not package or len(package) > 65536 or hashlib.sha256(package).hexdigest() != approved_sha:
        raise ValueError("package differs from the reviewed digest")
    subject = {"folderId": folder_id, "name": name}
    marker = {"teachapp-pilot-run": run_id}
    created = await_op(send("POST", "/functions/v1/functions", {**subject, "labels": marker}))
    key = created.get("id", "")
    if not ID.fullmatch(key) or not identity_matches(created, subject, marker):
        raise RuntimeError(f"unverified create result; inspect exact pilot name {name}")
    path = "/functions/v1/functions/" + key
    try:
        version = {"functionId": key, "runtime": "nodejs22", "entrypoint": "index.handler",
                   "resources": {"memory": "268435456"}, "executionTimeout": "3s",
                   "content": base64.b64encode(package).decode("ascii")}
        await_op(send("POST", "/functions/v1/versions", version))
        verify_invocation(send, key)
    finally:
        current = send("GET", path, None)
        if not current or current.get("id") != key or not identity_matches(current, subject, marker):
            raise RuntimeError(f"cleanup identity mismatch; inspect exact pilot name {name}")
        await_op(send("DELETE", path, None))
        if send("GET", path, None) is not None:
            raise RuntimeError(f"deletion not confirmed; inspect {name}")
    return {"anonymousDenied": True, "score": "3:2", "cacheValidator": True, "deleted": True}


def identity_matches(candidate, subject, marker):
    return (all(candidate.get(k) == v for k, v in subject.items())
            and candidate.get("labels") == marker)


def verify_invocation(send, key):
    status, _, _ = send("INVOKE_ANONYMOUS", key, None)
    if status not in (401, 403):
        raise RuntimeError("anonymous access was not explicitly denied")
    status, headers, body = send("INVOKE_AUTHORIZED", key, None)
    tag = headers.get("etag", "")
    result = json.loads(body) if status == 200 else {}
    if result.get("id") != "synthetic_match" or result.get("setScore") != [3, 2]:
        raise RuntimeError("unexpected synthetic score")
    if not re.fullmatch(r'"[0-9a-f]{64}"', tag):
        raise RuntimeError("missing or invalid score validator")
    status, _, body = send("INVOKE_AUTHORIZED", key, {"if-none-match": tag})
    if status != 304 or body:
        raise RuntimeError("fixture did not return 304")
