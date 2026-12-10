"""Build a deterministic, private function source ZIP from an immutable commit."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import zipfile

FILES = ("index.js", "package.json")
PREFIX = "tools/candidates/yandex-pilot/"


def build(repo, commit):
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("use the full source commit SHA")
    if subprocess.check_output(
        ["git", "-C", str(repo), "cat-file", "-t", commit],
        stderr=subprocess.DEVNULL,
    ).strip() != b"commit":
        raise ValueError("the source object must be a commit")
    archive = io.BytesIO()
    files = {}
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_STORED) as zipped:
        for name in FILES:
            data = subprocess.check_output(
                ["git", "-C", str(repo), "show", f"{commit}:{PREFIX}{name}"],
                stderr=subprocess.DEVNULL,
            )
            if not data or len(data) > 32768:
                raise ValueError("invalid input file size")
            item = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            zipped.writestr(item, data)
            files[name] = hashlib.sha256(data).hexdigest()
    data = archive.getvalue()
    return data, {"commit": commit, "files": files, "zipSha256": hashlib.sha256(data).hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repo", type=Path)
    parser.add_argument("commit")
    parser.add_argument("output", type=Path, help="new directory for ZIP and manifest")
    args = parser.parse_args()
    try:
        data, manifest = build(args.repo, args.commit)
        args.output.mkdir()
        (args.output / "function.zip").write_bytes(data)
        (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    except (ValueError, subprocess.CalledProcessError, OSError):
        parser.exit(1, "Could not build the private function package. Check source SHA and output.\n")


if __name__ == "__main__":
    main()
