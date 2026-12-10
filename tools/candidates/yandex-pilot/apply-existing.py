"""Opt-in rehearsal for one empty private function in the teachapp folder."""
import importlib
import json
import os
from pathlib import Path
import subprocess
import sys

from bundle import build
from existing import run_existing
from existing_transport import ExistingTransport
from lifecycle import ID
from operations import wait_one

guard = importlib.import_module("manual-plan")
INTENT = "apply-existing-function"


def apply(env, head, repo):
    guard.checked_context(env, head, INTENT)
    key = env.get("PILOT_FUNCTION_ID", "")
    delete_id = env.get("PILOT_DISPOSAL_APPROVED_ID", "")
    if not ID.fullmatch(key) or key != delete_id:
        raise ValueError("missing exact approved function ID")
    package, manifest = build(repo, head)
    approved = env.get("PILOT_APPROVED_ZIP_SHA256", "")
    if manifest["zipSha256"] != approved:
        raise ValueError("no matching owner-reviewed ZIP digest")
    print("Probe: approved target and ZIP digest", flush=True)
    token, folder_id, folder = guard.authenticate(env, head, INTENT, guard.request_json)
    print("Probe: OIDC and folder verified", flush=True)
    client = ExistingTransport(token, key, delete_id)

    def await_op(op):
        response = wait_one(op, client.read_operation)
        if client.version is None:
            client.bind_version(response)
        return response

    return run_existing(send=client.send, await_op=await_op, folder=folder,
                        approved_folder_id=folder_id, key=key, package=package, approved_sha=approved,
                        approved_delete_id=delete_id, report=lambda step: print("Probe: " + step, flush=True))


if __name__ == "__main__":
    try:
        sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
        print(json.dumps(apply(os.environ, sha, Path.cwd())))
    except Exception:
        sys.exit("Probe not verified. Inspect only the designated private probe function.")
