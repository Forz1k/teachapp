"""Read-only RC8 review of downloaded exact-SHA GitHub artifacts.

A locally saved review snapshot is NOT a signature. Obtain it freshly through
release-candidate-review.mjs and verify the GitHub identity before using it.
Never extracts archives, deploys, or marks manual acts as passed.
"""
import argparse
import hashlib
import io
import json
import re
import stat
import sys
import zipfile
from pathlib import Path

MAX_ZIP = 64 * 1024 * 1024
MAX_STATIC = 32 * 1024 * 1024
MAX_FILE = 8 * 1024 * 1024
WORKFLOWS = ("TeachApp", "TeachApp WebKit", "TeachApp Cloudflare",
             "TeachApp Delta synthetic", "TeachApp Platform synthetic",
             "TeachApp Firebase archive")
ARTIFACTS = ("teachapp-static-review", "teachapp-static-manifest", "teachapp-ui-smoke")
REQUIRED = {"index.html", "live/index.html", "manifest.webmanifest", "sw.js",
            "js/app.js", "js/public-view.js", "js/version.js", "vendor/xlsx.full.min.js"}
VIEWER_FILES = {"fan-sw.js", "live/fan-sw.js", "fan-viewer.webmanifest",
                "live/fan-viewer.webmanifest"}
SPECTATOR_SHELL = {"css/public-spectator.css", "js/public-spectator.js", "icons/spectator-court.webp","icons/match-huddle.webp","icons/match-huddle-mobile.webp"}
BROADCAST_V5_STYLE = "css/public-volley26-broadcast-v5.css"
BROADCAST_V5_MEDIA = {
    "icons/volley26-v5-arena.webp", "icons/volley26-v5-arena-small.webp",
    "icons/volley26-v5-ball.webp", "icons/volley26-v5-kit.webp",
}
V7_STYLE = "css/public-volley26-fx-runtime-v7.css"
V7_ROOT = "icons/volley26-fx-v7/"
V7_PLATES = ("tip", "openCourt", "setPoint", "matchPoint", "comeback", "setWin",
             "matchWin", "mvp", "streak5", "streak7", "streak10")
V7_ONLINE = ({f"js/volley26-fx-v7/{n}.js" for n in ("authority", "catalog", "champion",
    "classic", "engine", "paths", "player", "sequence", "session", "teachapp-adapter", "titles")}
    | {V7_ROOT+f"gallery/{n}.mp4" for n in range(4)}
    | {V7_ROOT+f"plates/{n}.mp4" for n in V7_PLATES}
    | {V7_ROOT+f"fallback/{n}.v26" for n in (*range(4), *V7_PLATES)}
    | {V7_ROOT+f"models/{n}.png" for n in ("owl", "kit", "medal")}
    | {V7_ROOT+"fonts/"+n for n in ("volley.woff", "oswald.woff",
                                   "NotoSans-LICENSE.txt", "Oswald-OFL.txt")})
REDESIGN_STYLE = "css/public-volley26-redesign.css"
REDESIGN_ART = {f"icons/volley26-redesign-{page}.webp" for page in ("home", "matches", "team", "tournament", "media", "about")}
REDESIGN_TYPE = {
    "fonts/volley26-condensed-regular.woff2", "fonts/volley26-condensed-italic.woff2",
    "fonts/volley26-condensed-ofl.txt",
}
REDESIGN_TILES = {f"icons/volley26-shortcut-{tile}.svg" for tile in ("calendar", "chart", "lens")}
REDESIGN_V3 = REDESIGN_ART | REDESIGN_TYPE | REDESIGN_TILES
REDESIGN_V4 = {
    "icons/volley26-redesign-home.webp", "icons/volley26-redesign-matches.webp",
    "icons/volley26-v4-trophy.svg", "icons/volley26-v4-flag.svg",
} | REDESIGN_TYPE | REDESIGN_TILES
REDESIGN_GATEWAY_V4 = {
    p.replace("fonts/", "icons/", 1) if p.startswith("fonts/") and p.endswith(".woff2") else p
    for p in REDESIGN_V4
}
REDESIGN_ASSETS = REDESIGN_V3 | REDESIGN_V4 | REDESIGN_GATEWAY_V4
ARENA_ADAPTER = "js/public-arena-replay.js"
ARENA_LAZY = {"css/public-arena-replay.css", "js/arena.js", "js/arena-model.js", "js/arena-render.js"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def exact(value, keys):
    return type(value) is dict and set(value) == set(keys)


def positive(value):
    return type(value) is int and value > 0


def sha_ok(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{40}", value) is not None


def bounded_file(path, limit):
    path = Path(path)
    require(not path.is_symlink() and path.is_file(), "Not a regular local file")
    require(path.stat().st_size <= limit, "Input exceeds size budget")
    with path.open("rb") as stream:
        raw = stream.read(limit + 1)
    require(len(raw) <= limit, "Input exceeds size budget")
    return raw


def strict_json(raw):
    def pairs(rows):
        result = {}
        for key, value in rows:
            require(key not in result, "Duplicate JSON key")
            result[key] = value
        return result

    def bad_constant(_):
        raise ValueError("Invalid JSON number")

    return json.loads(raw.decode("utf-8"), object_pairs_hook=pairs, parse_constant=bad_constant)


def safe_name(name):
    return (isinstance(name, str) and len(name) <= 240 and
            re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*", name) is not None and
            all(part not in (".", "..") and not part.endswith(".") for part in name.split("/")))


def static_name(name):
    return name in REQUIRED or name in VIEWER_FILES or name in V7_ONLINE or name in BROADCAST_V5_MEDIA or name in REDESIGN_ASSETS or name in {".nojekyll", "live/obs.html", "live/admin/index.html", "icons/spectator-court.webp","icons/match-huddle.webp","icons/match-huddle-mobile.webp"} or re.fullmatch(
        r"(?:js/(?:[a-z0-9_-]+/)*[a-z0-9_-]+\.js|css/[a-z0-9_-]+\.css|icons/[a-z0-9_-]+\.(?:png|svg))", name) is not None


def inspect_zip(raw, *, total_limit, entry_limit, file_limit, read_contents):
    """No extraction: reject aliases, special files, traversal, encrypted entries and bombs."""
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        items = archive.infolist()
        require(0 < len(items) <= entry_limit, "ZIP entry budget exceeded")
        seen, files, dirs, total = set(), {}, set(), 0
        for item in items:
            name = item.filename.rstrip("/") if item.is_dir() else item.filename
            require(safe_name(name) and item.orig_filename == item.filename and name.casefold() not in seen,
                    "Unsafe or duplicate ZIP path")
            seen.add(name.casefold())
            mode = stat.S_IFMT(item.external_attr >> 16)
            require(mode in (0, stat.S_IFDIR if item.is_dir() else stat.S_IFREG), "Special file in ZIP")
            require(not item.flag_bits & 1 and item.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                    "Unsupported ZIP entry")
            if item.is_dir():
                require(item.file_size == 0, "Invalid ZIP directory")
                dirs.add(name)
                continue
            total += item.file_size
            require(0 <= item.file_size <= file_limit and total <= total_limit, "ZIP expanded size budget exceeded")
            files[name] = archive.read(item) if read_contents else None
            if read_contents:
                require(len(files[name]) == item.file_size, "ZIP size mismatch")
        require(all(any(f.startswith(d + "/") for f in files) for d in dirs), "Unexpected ZIP directory")
        require(not any(any("/".join(f.split("/")[:i]).casefold() in
                            {n.casefold() for n in files} for i in range(1, len(f.split("/"))))
                        for f in files), "File/directory path collision")
        return files


ACCOUNT_GATES = ["backup-school-coach","cloudflare-firebase-owner","dedicated-worker-health-cors","configured-build-exact-sha-ci","owner-recovery","pc-iphone-remembered-login","device-revocation-pairing","first-sync-both-areas","spectator-live-finish","physical-rollback","security-review"]

def review_metadata(review, sha, expected_pr=116):
    if type(review) is dict and review.get("format") == 2:
        return account_review_metadata(review, sha, expected_pr)
    require(sha_ok(sha) and exact(review, ("format", "sha", "base", "pr", "checks", "artifacts",
                                          "automaticReviewReady", "manualPending", "releaseAuthorized")) and
            review["format"] == 1 and review["sha"] == sha and sha_ok(review["base"]) and
            review["base"] != sha and positive(expected_pr) and expected_pr >= 116 and
            type(review["pr"]) is int and review["pr"] == expected_pr and
            review["automaticReviewReady"] is True and review["releaseAuthorized"] is False,
            "Review snapshot not ready or wrong SHA")
    checks = review["checks"]
    require(type(checks) is list and len(checks) == 12, "Incomplete CI evidence")
    seen, runs = set(), set()
    primary = None
    for row in checks:
        require(exact(row, ("name", "event", "id", "attempt", "status")) and
                row["name"] in WORKFLOWS and row["event"] in ("push", "pull_request") and
                positive(row["id"]) and positive(row["attempt"]) and row["status"] == "passed",
                "Invalid or unfinished CI evidence")
        key = (row["name"], row["event"])
        require(key not in seen and row["id"] not in runs, "Duplicate CI evidence")
        seen.add(key)
        runs.add(row["id"])
        if key == ("TeachApp", "push"):
            primary = row["id"]
    require(primary is not None, "Missing main push CI")
    rows = review["artifacts"]
    require(type(rows) is list and len(rows) == 3, "Incomplete artifact evidence")
    result, ids = {}, set()
    for row in rows:
        require(exact(row, ("name", "id", "digest", "bytes", "runId")) and row["name"] in ARTIFACTS and
                row["name"] not in result and positive(row["id"]) and row["id"] not in ids and
                row["runId"] == primary and positive(row["bytes"]) and row["bytes"] <= MAX_ZIP and
                isinstance(row["digest"], str) and re.fullmatch(r"sha256:[0-9a-f]{64}", row["digest"]),
                "Invalid artifact evidence")
        result[row["name"]] = row
        ids.add(row["id"])
    return result


def account_review_metadata(review, sha, expected_pr):
    require(expected_pr == 216 and exact(review, ("format", "sha", "base", "stableSha", "mergeSha", "pr",
             "checks", "artifacts", "automaticReviewReady", "manualPending", "releaseAuthorized")) and
            review["pr"] == 216 and review["sha"] == sha and
            all(sha_ok(review[k]) for k in ("sha", "base", "stableSha", "mergeSha")) and
            len({review[k] for k in ("sha", "base", "stableSha", "mergeSha")}) == 4 and
            review["automaticReviewReady"] is True and review["releaseAuthorized"] is False and
            review["manualPending"] == ACCOUNT_GATES, "Account review snapshot not ready or wrong chain")
    checks = review["checks"]
    require(type(checks) is list and len(checks) == len(WORKFLOWS), "Incomplete account PR CI evidence")
    seen, runs, primary = set(), set(), None
    for row in checks:
        require(exact(row, ("name", "event", "id", "attempt", "status")) and row["name"] in WORKFLOWS and
                row["event"] == "pull_request" and row["status"] == "passed" and positive(row["id"]) and
                positive(row["attempt"]) and row["name"] not in seen and row["id"] not in runs,
                "Invalid or duplicate account CI evidence")
        seen.add(row["name"])
        runs.add(row["id"])
        if row["name"] == "TeachApp":
            primary = row["id"]
    rows = review["artifacts"]
    require(type(rows) is list and len(rows) == 3 and primary is not None, "Incomplete account artifact evidence")
    result, ids = {}, set()
    for row in rows:
        require(exact(row, ("name", "id", "digest", "bytes", "runId")) and row["name"] in ARTIFACTS and
                row["name"] not in result and positive(row["id"]) and row["id"] not in ids and
                row["runId"] == primary and positive(row["bytes"]) and row["bytes"] <= MAX_ZIP and
                isinstance(row["digest"], str) and re.fullmatch(r"sha256:[0-9a-f]{64}", row["digest"]),
                "Invalid account artifact evidence")
        result[row["name"]] = row
        ids.add(row["id"])
    return result


def verify_archives(review, sha, paths, expected_pr=116):
    records = review_metadata(review, sha, expected_pr)
    account = review["format"] == 2
    package_sha = review["mergeSha"] if account else sha
    require(set(paths) == set(ARTIFACTS), "Missing local artifact")
    raw = {}
    for name, record in records.items():
        data = bounded_file(paths[name], MAX_ZIP)
        require(len(data) == record["bytes"] and "sha256:" + digest(data) == record["digest"],
                "Artifact ZIP size or digest mismatch: " + name)
        raw[name] = data
    manifest_files = inspect_zip(raw["teachapp-static-manifest"], total_limit=1024 * 1024,
                                 entry_limit=4, file_limit=1024 * 1024, read_contents=True)
    require(set(manifest_files) == {"teachapp-static-manifest.json"}, "Unexpected manifest archive")
    manifest = strict_json(manifest_files["teachapp-static-manifest.json"])
    require(exact(manifest, ("format", "sha", "version", "files")) and manifest["format"] == 1 and
            manifest["sha"] == package_sha and isinstance(manifest["version"], str) and
            re.fullmatch(r"(?:8\.0\.(?:0(?:-rc\.[1-9][0-9]*)?|1)|8\.1\.0(?:-rc\.[1-9][0-9]*)?|8\.2\.0-rc\.[1-9][0-9]*|8\.3\.0-rc\.[1-9][0-9]*|9\.0\.(?:0(?:-rc\.[1-9][0-9]*)?|1)|9\.1\.0(?:-rc\.[1-9][0-9]*)?|9\.2\.0|9\.3\.0|9\.4\.0|9\.9\.0|10\.0\.[0123456]|10\.1\.[01234]|10\.[23456]\.0|10\.7\.[01234]|10\.8\.0|10\.9\.[012]|11\.[01234568]\.0|12\.0\.0|12\.9\.[01234])", manifest["version"]) and
            type(manifest["files"]) is list and 0 < len(manifest["files"]) <= 1000,
            "Manifest SHA or format mismatch")
    package = inspect_zip(raw["teachapp-static-review"], total_limit=MAX_STATIC,
                          entry_limit=1500, file_limit=MAX_FILE, read_contents=True)
    require(REQUIRED | {".nojekyll"} <= set(package) and all(static_name(p) for p in package),
            "Missing or forbidden static path")
    require(V7_ONLINE & set(package) == (V7_ONLINE if V7_STYLE in package else set()), "Incomplete V7 assets")
    packaged_broadcast = BROADCAST_V5_MEDIA & set(package)
    require(packaged_broadcast == (BROADCAST_V5_MEDIA if BROADCAST_V5_STYLE in package else set()),
            "Unmatched lazy broadcast media")
    packaged_redesign = REDESIGN_ASSETS & set(package)
    if REDESIGN_STYLE in package:
        # Accept the previous all-art candidate; a single font or licence is
        # never accepted without its matching faces and all reviewed art.
        stylesheet = package[REDESIGN_STYLE].decode("utf-8")
        v4 = "volley26-v4-flag.svg" in stylesheet
        gateway_fonts = b"Viewer font delivery: gateway-icon-path" in package["sw.js"]
        expected = ((REDESIGN_GATEWAY_V4 if gateway_fonts else REDESIGN_V4),) if v4 else (REDESIGN_ART, REDESIGN_V3)
        require(packaged_redesign in expected, "Incomplete or obsolete redesign assets")
        if gateway_fonts:
            require(v4 and all("../" + p in stylesheet for p in REDESIGN_GATEWAY_V4 - REDESIGN_V4),
                    "Redesign fonts must use the gateway-supported paths")
        require(("volley26-condensed-" in stylesheet) == bool(packaged_redesign & (REDESIGN_TYPE | (REDESIGN_GATEWAY_V4 - REDESIGN_V4))),
                "Unmatched redesign licence and typography")
    else:
        require(not packaged_redesign, "Unmatched redesign assets")
    paths_in_manifest = []
    for row in manifest["files"]:
        require(exact(row, ("path", "bytes", "sha256")) and isinstance(row["path"], str) and
                row["path"] in package and type(row["bytes"]) is int and row["bytes"] >= 0 and
                isinstance(row["sha256"], str) and re.fullmatch(r"[0-9a-f]{64}", row["sha256"]),
                "Invalid manifest file record")
        data = package[row["path"]]
        require(len(data) == row["bytes"] and digest(data) == row["sha256"], "Static file integrity mismatch")
        paths_in_manifest.append(row["path"])
    require(paths_in_manifest == sorted(package), "Missing, duplicate or extra static file")
    version = manifest["version"]
    if version.startswith(("10.7.", "10.8.", "10.9.", "11.0.", "11.1.", "11.2.", "11.3.", "11.4.", "11.5.", "11.6.", "11.8.", "12.0.", "12.9.")):
        require(VIEWER_FILES <= set(package) and ("const VERSION = 'v" + version + "';").encode("utf-8") in
                package["fan-sw.js"].splitlines(), "Incomplete or stale viewer package")
    if account:
        require(re.fullmatch(r"8\.1\.0-rc\.[1-9][0-9]*", version) and
                re.search(rb"^\s*export const teachappIdConfig\s*=\s*null;\s*$",
                          package.get("js/teachapp-id-config.js", b""), re.M),
                "Account candidate must be an unactivated 8.1 RC")
    worker = package["sw.js"].decode("utf-8")
    require(package[".nojekyll"] == b"" and
            package["js/version.js"].decode("utf-8").strip() == "export const APP_VERSION = '" + version + "';" and
            "const VERSION = 'v" + version + "';" in worker.splitlines(), "Static version mismatch")
    match = re.search(r"const PRECACHE = \[([\s\S]*?)\];", worker)
    require(match is not None and re.fullmatch(r"'\./[^'\r\n]*'(?:\s*,\s*'\./[^'\r\n]*')*\s*,?",
                                               match.group(1).strip()), "Invalid static precache")
    precache = [p[2:] for p in re.findall(r"'([^']+)'", match.group(1))]
    online = set()
    if version in ("12.9.2", "12.9.3", "12.9.4"):
        admin = {"live/admin/index.html", "css/public-admin.css", "css/public-admin-tournaments.css",
                 "js/public-admin.js", "js/public-admin-service.js", "js/public-admin-tournaments.js",
                 "js/public-tournament-edit.js"}
        marker = re.search(r"const ONLINE_ONLY = \[([\s\S]*?)\];", worker)
        require(marker is not None and re.fullmatch(r"'\./[^'\r\n]*'(?:\s*,\s*'\./[^'\r\n]*')*\s*,?",
                                                    marker.group(1).strip()), "Invalid online-only release assets")
        entries = [p[2:] for p in re.findall(r"'([^']+)'", marker.group(1))]
        online = set(entries)
        require(len(entries) == len(online) and online == admin and not online.intersection(precache),
                "Missing, excess or cached online-only release assets")
    cached = set(precache)
    require(not cached.intersection(SPECTATOR_SHELL) or SPECTATOR_SHELL <= cached,
            "Incomplete spectator shell")
    require(not cached.intersection(ARENA_LAZY), "Arena payload must be lazy, not precached")
    require(not cached.intersection(V7_ONLINE), "V7 assets must remain lazy")
    require(not cached.intersection(BROADCAST_V5_MEDIA), "Broadcast art must be lazy, not precached")
    require(not cached.intersection(REDESIGN_ASSETS), "Redesign assets must be lazy, not precached")
    lazy = ARENA_LAZY if ARENA_ADAPTER in cached else set()
    require(not lazy or SPECTATOR_SHELL <= cached, "Missing spectator shell for Arena")
    if lazy:
        # The independently scoped viewer worker must not pre-cache the Arena payload either.
        require("fan-sw.js" in package, "Missing Arena viewer worker")
        fan = package["fan-sw.js"].decode("utf-8")
        marker = re.search(r"const shellFiles=\[([\s\S]*?)\];", fan)
        require(marker is not None, "Missing viewer shell asset list")
        viewer_cache = set(re.findall(r"'([^']+)'", marker.group(1)))
        require((SPECTATOR_SHELL | {ARENA_ADAPTER}) <= viewer_cache
                and not ((V7_ONLINE | ARENA_LAZY | BROADCAST_V5_MEDIA | REDESIGN_ASSETS) & viewer_cache), "Invalid Arena viewer cache")
        require(not packaged_broadcast or BROADCAST_V5_STYLE in viewer_cache, "Missing V5 viewer stylesheet")
        require(not packaged_redesign or REDESIGN_STYLE in viewer_cache, "Missing V2 viewer stylesheet")
    require(len(precache) == len(cached) and "" in cached and "index.html" in cached and
            set(package) == (cached - {""}) | {"sw.js", ".nojekyll"} | online | lazy | packaged_broadcast | packaged_redesign | (V7_ONLINE if V7_STYLE in package else set()), "Static precache mismatch")
    # UI artifact provenance and bounded structure only; never interpret screenshots.
    ui = inspect_zip(raw["teachapp-ui-smoke"], total_limit=MAX_ZIP, entry_limit=1000,
                     file_limit=MAX_FILE, read_contents=account)
    require(bool(ui), "Empty UI artifact")
    if account:
        require("report.json" in ui, "Missing account UI report")
        ui_report = strict_json(ui.pop("report.json"))
        require(exact(ui_report, ("screens", "exceptions")) and ui_report["exceptions"] == [] and
                type(ui_report["screens"]) is list and len(ui_report["screens"]) > 0 and
                all(type(row) is dict and isinstance(row.get("name"), str) and
                    safe_name(row["name"] + ".png") for row in ui_report["screens"]),
                "Invalid account UI report")
        screen_names = [row["name"] + ".png" for row in ui_report["screens"]]
        require(len(screen_names) == len(set(screen_names)) and set(screen_names) == set(ui) and
                all(name.endswith(".png") and raw.startswith(b"\x89PNG\r\n\x1a\n") for name, raw in ui.items()),
                "Unexpected account UI artifact")
    return {"sha": sha, "base": review["base"], **({"mergeSha": package_sha, "stableSha": review["stableSha"],
            "manualPending": review["manualPending"]} if account else {}), "version": version, "staticFiles": len(package),
            "verifiedZipArtifacts": 3, "releaseAuthorized": False, "manualAcceptanceVerified": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pr", type=int, default=116, help="Expected review PR number (explicit for final candidate)")
    parser.add_argument("sha")
    parser.add_argument("review")
    parser.add_argument("static_zip")
    parser.add_argument("manifest_zip")
    parser.add_argument("ui_zip")
    args = parser.parse_args()
    try:
        review = strict_json(bounded_file(args.review, 1024 * 1024))
        result = verify_archives(review, args.sha, dict(zip(ARTIFACTS,
                                 (args.static_zip, args.manifest_zip, args.ui_zip))), expected_pr=args.pr)
        print(json.dumps(result, indent=2))
        return 0
    except (OSError, ValueError, TypeError, KeyError, zipfile.BadZipFile, RuntimeError, UnicodeError) as exc:
        print("Artifact review refused: " + str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
