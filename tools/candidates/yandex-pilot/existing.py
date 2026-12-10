"""One probe version on one owner-prepared function. Never delete the function."""
import base64
import hashlib

from lifecycle import ID, verify_invocation

NAME = "teachapp-13-private-probe"
MARKER = {"teachapp-pilot": "synthetic"}
VERSIONS = "/functions/v1/versions"


def run_existing(*, send, await_op, folder, approved_folder_id, key, package, approved_sha):
    if (not ID.fullmatch(key) or not ID.fullmatch(approved_folder_id)
            or folder.get("id") != approved_folder_id or folder.get("name") != "teachapp"
            or folder.get("status") != "ACTIVE"):
        raise ValueError("unapproved function or folder")
    if not package or len(package) > 65536 or hashlib.sha256(package).hexdigest() != approved_sha:
        raise ValueError("package differs from the reviewed digest")
    resource = "/functions/v1/functions/" + key
    function = send("GET", resource, None)
    if any(function.get(field) != value for field, value in
           dict(id=key, folderId=approved_folder_id, name=NAME, labels=MARKER).items()):
        raise RuntimeError("function identity differs from approved target")
    bindings = send("GET", resource + ":listAccessBindings", None)
    if bindings.get("nextPageToken") or any(
        item.get("subject", {}).get("type") == "system" or
        item.get("subject", {}).get("id") in ("allUsers", "allAuthenticatedUsers")
        for item in bindings.get("accessBindings", [])
    ):
        raise RuntimeError("function has public or unverified access bindings")
    versions = VERSIONS + "?functionId=" + key
    require_versions(send, versions, [])
    data = {"functionId": key, "runtime": "nodejs22", "entrypoint": "index.handler",
            "resources": {"memory": "268435456"}, "executionTimeout": "3s",
            "content": base64.b64encode(package).decode("ascii")}
    created = await_op(send("POST", VERSIONS, data))
    version = created.get("id", "")
    if not ID.fullmatch(version) or created.get("functionId") != key:
        raise RuntimeError("version identity unverified; inspect only approved function")
    path = VERSIONS + "/" + version
    try:
        require_versions(send, versions, [version])
        verify_invocation(send, key)
    finally:
        owned = send("GET", path, None)
        if owned.get("id") != version or owned.get("functionId") != key:
            raise RuntimeError("cleanup identity mismatch")
        await_op(send("DELETE", path, None))
        require_versions(send, versions, [])
    return {"anonymousDenied": True, "score": "3:2", "cacheValidator": True, "versionRemoved": True}


def require_versions(send, list_url, expected):
    listing = send("GET", list_url, None)
    if listing.get("nextPageToken") or [row.get("id") for row in listing.get("versions", [])] != expected:
        raise RuntimeError("function version inventory differs from approved run")
