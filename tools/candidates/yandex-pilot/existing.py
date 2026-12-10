"""Single disposable private probe."""
import base64
import hashlib

from lifecycle import ID
from invoke_checks import verify_invocation

NAME = "teachapp-13-disposable-probe"
MARKER = {"teachapp-pilot": "disposable"}
VERSIONS = "/functions/v1/versions"


def run_existing(*, send, await_op, folder, approved_folder_id, key, package, approved_sha,
                 approved_delete_id, report=lambda step: None):
    if (not ID.fullmatch(key) or not ID.fullmatch(approved_folder_id)
            or folder.get("id") != approved_folder_id or folder.get("name") != "teachapp"
            or folder.get("status") != "ACTIVE" or approved_delete_id != key):
        raise ValueError("unapproved function or folder")
    if not package or len(package) > 65536 or hashlib.sha256(package).hexdigest() != approved_sha:
        raise ValueError("unreviewed ZIP digest")
    resource = "/functions/v1/functions/" + key
    target = dict(id=key, folderId=approved_folder_id, name=NAME, labels=MARKER)
    require_target(send("GET", resource, None), target)
    bindings = send("GET", resource + ":listAccessBindings", None)
    if bindings.get("nextPageToken") or any(
        item.get("subject", {}).get("type") == "system" or
        item.get("subject", {}).get("id") in ("allUsers", "allAuthenticatedUsers")
        for item in bindings.get("accessBindings", [])
    ):
        raise RuntimeError("public or unverified access bindings")
    versions = VERSIONS + "?functionId=" + key
    require_versions(send, versions, [])
    report("private-empty-target-verified")
    data = {"functionId": key, "runtime": "nodejs22", "entrypoint": "index.handler",
            "resources": {"memory": "268435456"}, "executionTimeout": "3s",
            "content": base64.b64encode(package).decode("ascii")}
    created = await_op(send("POST", VERSIONS, data))
    version = created.get("id", "")
    if not ID.fullmatch(version) or created.get("functionId") != key:
        raise RuntimeError("version identity unverified")
    report("version-created")
    try:
        require_versions(send, versions, [version])
        verify_invocation(send, key, report)
    finally:
        report("disposal-started")
        require_target(send("GET", resource, None), target)
        require_versions(send, versions, [version])
        await_op(send("DELETE", resource, None))
        if send("GET", resource, None) is not None:
            raise RuntimeError("function removal not confirmed")
        report("disposal-confirmed")
    return {"anonymousDenied": True, "score": "3:2", "cacheValidator": True, "functionRemoved": True}


def require_target(value, target):
    if not value or any(value.get(k) != v for k, v in target.items()):
        raise RuntimeError("unverified function")


def require_versions(send, list_url, expected):
    listing = send("GET", list_url, None)
    if listing.get("nextPageToken") or [row.get("id") for row in listing.get("versions", [])] != expected:
        raise RuntimeError("unexpected version inventory")
