from pathlib import Path
import json
import re
import subprocess
import sys
import urllib.parse
import urllib.request

from oidc_exchange import exchange

from bundle import build

FOLDER_API = "https://resource-manager.api.cloud.yandex.net/resource-manager/v1/folders/"


def checked_context(env, head, intent="review-private-probe"):
    expected = {"GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_REPOSITORY_ID": "1456225721",
                "GITHUB_REF": "refs/heads/main", "PILOT_INTENT": intent}
    if any(env.get(k) != v for k, v in expected.items()) or env.get("GITHUB_SHA") != head:
        raise ValueError("unexpected dispatch context")
    ids = [env.get(k, "") for k in ("YC_SERVICE_ACCOUNT_ID", "YC_FOLDER_ID", "YC_PILOT_FOLDER_ID")]
    if intent == "apply-existing-function":
        ids[2] = ids[1]
    if not all(re.fullmatch(r"[a-z0-9]{20}", v) for v in ids):
        raise ValueError("invalid IDs")
    if ids[1] == ids[2] and intent != "apply-existing-function":
        raise ValueError("pilot equals working folder")
    return ids


def verified_folder(folder, pilot_id, name="teachapp-13-pilot"):
    if (folder.get("id"), folder.get("name"), folder.get("status")) != (pilot_id, name, "ACTIVE"):
        raise ValueError("unexpected folder")
    return folder


def request_json(url, headers, form=None):
    data = urllib.parse.urlencode(form).encode() if form else None
    with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=15) as result:
        return json.load(result)


def authenticate(env, head, intent, request):
    account, live_id, pilot_id = checked_context(env, head, intent)
    iam = exchange(env, account, request)
    info = request(FOLDER_API + pilot_id, {"Authorization": "Bearer " + iam})
    name = "teachapp" if intent == "apply-existing-function" else "teachapp-13-pilot"
    folder = verified_folder(info, pilot_id, name)
    return iam, live_id, folder


def plan(env, head, repo, request=request_json):
    authenticate(env, head, "review-private-probe", request)
    _, manifest = build(repo, head)
    return {"mode": "review-only", "folder": "teachapp-13-pilot", "function": "teachapp-13-private-probe",
            "source": manifest, "createsResources": False}


if __name__ == "__main__":
    import os
    try:
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
        print(json.dumps(plan(os.environ, head, Path.cwd()), indent=2))
    except Exception:
        sys.exit("Plan failed.")
