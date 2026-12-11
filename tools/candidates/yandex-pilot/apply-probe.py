"""Opt-in entry point for the inert, protected manual rehearsal template."""
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from bundle import build
from lifecycle import run_probe
from operations import wait_one
from transport import ProbeTransport

guard = importlib.import_module("manual-plan")


def apply(env, head, repo):
    guard.checked_context(env, head, "create-single-private-probe")
    key = env.get("GITHUB_RUN_ID", "") + "-" + env.get("GITHUB_RUN_ATTEMPT", "")
    if not re.fullmatch(r"[1-9][0-9]{0,17}-[1-9][0-9]{0,4}", key):
        raise ValueError("invalid run identity")
    package, manifest = build(repo, head)
    approved = env.get("PILOT_APPROVED_ZIP_SHA256", "")
    if manifest["zipSha256"] != approved:
        raise ValueError("no matching owner-reviewed ZIP digest")
    token, live, folder = guard.authenticate(env, head, "create-single-private-probe", guard.request_json)
    client = ProbeTransport(token)
    print("Approved pilot function name: teachapp-13-probe-" + key, flush=True)
    return run_probe(send=client.send, await_op=lambda op: wait_one(op, client.read_operation),
                     pilot=folder, live_id=live, run_id=key, package=package, approved_sha=approved)


if __name__ == "__main__":
    try:
        sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
        print(json.dumps(apply(os.environ, sha, Path.cwd())))
    except Exception:
        sys.exit("Probe failed. If the function name was printed, check that exact resource in the pilot folder.")
