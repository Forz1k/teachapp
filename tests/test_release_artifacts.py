"""Synthetic archive review regressions and optional actual built-package rehearsal."""
import copy
import hashlib
import importlib.util
import io
import json
import os
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("release_artifacts", Path(__file__).resolve().parents[1] / "tools/release-artifacts.py")
R = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(R)
SHA = "a" * 40


def zipped(items):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for name, data in items:
            z.writestr(name, data)
    return out.getvalue()


def synthetic(version="8.0.0-rc.8"):
    files = {p: b"synthetic" for p in R.REQUIRED}
    if version.startswith(("10.7.", "10.8.", "10.9.", "11.0.", "11.1.", "11.2.", "11.3.", "11.4.", "11.5.", "11.6.", "11.8.", "12.0.", "12.9.", "13.0.")):
        files.update({p: b"synthetic viewer" for p in R.VIEWER_FILES})
        files["fan-sw.js"] = ("const VERSION = 'v" + version + "';").encode()
    admin = {"live/admin/index.html", "css/public-admin.css", "css/public-admin-tournaments.css",
             "js/public-admin.js", "js/public-admin-service.js", "js/public-admin-tournaments.js",
             "js/public-tournament-edit.js"} if version in ("12.9.2", "13.0.0-rc.1") else set()
    files[".nojekyll"] = b""
    files["js/version.js"] = ("export const APP_VERSION = '" + version + "';\n").encode()
    files["sw.js"] = ("const VERSION = 'v" + version + "';\nconst PRECACHE = [" +
                      ",".join("'" + p + "'" for p in ["./"] +
                               ["./" + p for p in sorted(files) if p not in ("sw.js", ".nojekyll")]) + "];").encode()
    if admin:
        files.update({p: b"synthetic admin" for p in admin})
        files["sw.js"] += ("\nconst ONLINE_ONLY = [" + ",".join("'./" + p + "'" for p in sorted(admin)) + "];").encode()
    return files, make_manifest(files, version, SHA)


def make_manifest(files, version, sha):
    return {"format": 1, "sha": sha, "version": version,
            "files": [{"path": p, "bytes": len(files[p]), "sha256": hashlib.sha256(files[p]).hexdigest()}
                      for p in sorted(files)]}


def write_review(directory, files, manifest, ui=None, sha=SHA, extra=()):
    blobs = [zipped([*files.items(), *extra]),
             zipped([("teachapp-static-manifest.json", json.dumps(manifest).encode())]),
             ui if ui is not None else zipped([("synthetic.png", b"synthetic screenshot")])]
    paths, artifacts = {}, []
    for i, (name, raw) in enumerate(zip(R.ARTIFACTS, blobs)):
        path = Path(directory) / (name + ".zip")
        path.write_bytes(raw)
        paths[name] = path
        artifacts.append({"name": name, "id": 800 + i, "digest": "sha256:" + R.digest(raw),
                          "bytes": len(raw), "runId": 100})
    checks = [{"name": name, "event": event, "id": 100 + i * 2 + j,
               "attempt": 1, "status": "passed"} for i, name in enumerate(R.WORKFLOWS)
              for j, event in enumerate(("push", "pull_request"))]
    review = {"format": 1, "sha": sha, "base": "b" * 40, "pr": 116, "checks": checks,
              "artifacts": artifacts, "automaticReviewReady": True,
              "manualPending": ["manual"], "releaseAuthorized": False}
    return review, paths


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.files, self.manifest = synthetic()

    def check(self, **kw):
        return write_review(self.dir.name, self.files, self.manifest, **kw)

    def test_verify_and_raw_digest(self):
        review, paths = self.check()
        report = R.verify_archives(review, SHA, paths)
        self.assertEqual(report["staticFiles"], len(self.files))
        self.assertEqual(report["verifiedZipArtifacts"], 3)
        self.assertFalse(report["releaseAuthorized"])
        self.assertFalse(report["manualAcceptanceVerified"])
        path = paths[R.ARTIFACTS[0]]
        path.write_bytes(path.read_bytes() + b"x")
        with self.assertRaisesRegex(ValueError, "ZIP size or digest"):
            R.verify_archives(review, SHA, paths)

    def test_patch_release_version_is_supported_without_loosening_version_gate(self):
        for version in ("8.0.0", "8.0.1", "8.1.0-rc.1", "8.1.0-rc.2", "8.1.0-rc.3", "8.1.0-rc.4", "8.1.0-rc.5", "8.0.2", "8.0.1-rc.1", "8.1.0", "8.1.0-rc.0", "8.2.0-rc.1", "8.2.0-rc.2", "8.2.0", "8.2.0-rc.0", "8.2.1", "8.3.0-rc.1", "8.3.0-rc.2", "8.3.0", "8.3.0-rc.0", "8.3.1", "9.0.0-rc.1", "9.0.0-rc.0", "9.0.0", "9.0.1", "9.0.2", "9.0.1-rc.1", "9.1.0-rc.1", "9.1.0-rc.2", "9.1.0-rc.0", "9.1.0", "9.1.1", "9.2.0", "9.2.0-rc.1", "9.2.1", "9.3.0", "9.3.0-rc.1", "9.3.1", "9.4.0", "9.9.0", "10.0.0", "10.0.0-rc.1", "10.0.1", "10.0.2", "10.0.3", "10.0.4", "10.0.5", "10.0.6", "10.0.7", "10.1.0", "10.1.1", "10.1.2", "10.1.3", "10.1.4", "10.1.5", "10.6.0", "10.5.0", "10.4.0", "10.3.0", "10.2.0", "10.2.0-rc.1", "10.2.1"):
            self.files, self.manifest = synthetic(version)
            review, paths = self.check()
            if version in ("8.0.0", "8.0.1", "8.1.0", "8.1.0-rc.1", "8.1.0-rc.2", "8.1.0-rc.3", "8.1.0-rc.4", "8.1.0-rc.5", "8.2.0-rc.1", "8.2.0-rc.2", "8.3.0-rc.1", "8.3.0-rc.2", "9.0.0-rc.1", "9.0.0", "9.0.1", "9.1.0-rc.1", "9.1.0-rc.2", "9.1.0", "9.2.0", "9.3.0", "9.4.0", "9.9.0", "10.0.0", "10.0.1", "10.0.2", "10.0.3", "10.0.4", "10.0.5", "10.0.6", "10.1.0", "10.1.1", "10.1.2", "10.1.3", "10.1.4", "10.6.0", "10.5.0", "10.4.0", "10.3.0", "10.2.0"):
                self.assertEqual(R.verify_archives(review, SHA, paths)["version"], version)
            else:
                with self.assertRaisesRegex(ValueError, "Manifest"):
                    R.verify_archives(review, SHA, paths)

    def test_viewer_releases_require_current_worker_and_allowlisted_version(self):
        for version in ("10.7.0", "10.7.1", "10.7.2", "10.7.3", "10.7.4", "10.8.0", "10.9.0", "10.9.1", "10.9.2", "11.0.0", "11.1.0", "11.2.0", "11.3.0", "11.4.0", "11.5.0", "11.6.0", "11.8.0", "12.0.0", "12.9.0", "12.9.1", "12.9.2"):
            self.files, self.manifest = synthetic(version)
            review, paths = self.check()
            self.assertEqual(R.verify_archives(review, SHA, paths)["version"], version)
        self.files["fan-sw.js"] = b"const VERSION = 'v10.7.2';"
        self.manifest = make_manifest(self.files, "12.9.2", SHA)
        review, paths = self.check()
        with self.assertRaisesRegex(ValueError, "stale viewer"):
            R.verify_archives(review, SHA, paths)
        for pending in ("10.7.5", "10.8.1", "10.9.3", "11.0.1", "12.0.1", "12.9.3", "13.0.0"):
            self.files, self.manifest = synthetic(pending)
            review, paths = self.check()
            with self.assertRaisesRegex(ValueError, "Manifest"):
                R.verify_archives(review, SHA, paths)

    def test_13_closed_candidate_retains_admin_and_viewer_guards_without_release_approval(self):
        version = "13.0.0-rc.1"
        self.files, self.manifest = synthetic(version)
        review, paths = self.check()
        report = R.verify_archives(review, SHA, paths)
        self.assertEqual(report["version"], version)
        self.assertFalse(report["releaseAuthorized"])
        for missing in ("fan-sw.js", "live/admin/index.html"):
            with self.subTest(missing=missing):
                self.files, _ = synthetic(version)
                del self.files[missing]
                self.manifest = make_manifest(self.files, version, SHA)
                review, paths = self.check()
                with self.assertRaises(ValueError):
                    R.verify_archives(review, SHA, paths)
        for not_approved in ("13.0.0", "13.0.0-rc.0", "13.0.0-rc.2"):
            with self.subTest(not_approved=not_approved):
                self.files, self.manifest = synthetic(not_approved)
                review, paths = self.check()
                with self.assertRaisesRegex(ValueError, "Manifest"):
                    R.verify_archives(review, SHA, paths)

    def test_reviewed_arena_is_in_package_but_not_in_either_precache(self):
        def setup():
            self.files, _ = synthetic("12.9.2")
            shell = R.SPECTATOR_SHELL | {R.ARENA_ADAPTER}
            additions = ",".join("'./" + p + "'" for p in sorted(shell))
            self.files["sw.js"] = self.files["sw.js"].replace(b"const PRECACHE = [",
                ("const PRECACHE = [" + additions + ",").encode())
            self.files["fan-sw.js"] += ("\nconst shellFiles=[" +
                ",".join("'" + p + "'" for p in sorted(shell)) + "];").encode()
            self.files.update((p, b"synthetic spectator asset") for p in shell | R.ARENA_LAZY)
        def verify():
            self.manifest = make_manifest(self.files, "12.9.2", SHA)
            review, paths = self.check()
            return R.verify_archives(review, SHA, paths)
        setup()
        self.assertEqual(verify()["staticFiles"], len(self.files))
        self.files.pop("js/arena-render.js")
        with self.assertRaisesRegex(ValueError, "Static precache mismatch"):
            verify()
        setup()
        self.files["fan-sw.js"] = self.files["fan-sw.js"].replace(
            b"const shellFiles=[", b"const shellFiles=['js/arena.js',")
        with self.assertRaisesRegex(ValueError, "Invalid Arena viewer cache"):
            verify()
        setup()
        self.files["sw.js"] = self.files["sw.js"].replace(
            b"const PRECACHE = [", b"const PRECACHE = ['./js/arena.js',")
        with self.assertRaisesRegex(ValueError, "must be lazy"):
            verify()
        setup()
        self.files["icons/unreviewed-photo.webp"] = b"not allowlisted"
        with self.assertRaisesRegex(ValueError, "forbidden static path"):
            verify()

    def test_wrong_sha_unfinished_duplicate_ci_and_authorization(self):
        review, paths = self.check()
        for change in (lambda r: r.update(sha="c" * 40),
                       lambda r: r["checks"][0].update(status="pending"),
                       lambda r: r["checks"][1].update(id=100),
                       lambda r: r["artifacts"][1].update(runId=101),
                       lambda r: r.update(releaseAuthorized=True)):
            bad = copy.deepcopy(review)
            change(bad)
            with self.assertRaises(ValueError):
                R.verify_archives(bad, SHA, paths)

    def test_explicit_final_pr(self):
        review, paths = self.check()
        review["pr"] = 214
        with self.assertRaises(ValueError):
            R.verify_archives(review, SHA, paths)
        self.assertFalse(R.verify_archives(review, SHA, paths, expected_pr=214)["releaseAuthorized"])
        with self.assertRaises(ValueError):
            R.verify_archives(review, SHA, paths, expected_pr=215)

    def test_account_stack_verifies_merge_manifest_and_never_authorizes_release(self):
        merge, stable = "c" * 40, "d" * 40
        self.files, _ = synthetic("8.1.0-rc.5")
        config = "js/teachapp-id-config.js"
        self.files[config] = b"export const teachappIdConfig=null;\n"
        self.files["sw.js"] = self.files["sw.js"].replace(b"const PRECACHE = [", b"const PRECACHE = ['./js/teachapp-id-config.js',")
        self.manifest = make_manifest(self.files, "8.1.0-rc.5", merge)
        review, paths = self.check(ui=zipped([("synthetic.png", b"\x89PNG\r\n\x1a\nsynthetic"),
                                    ("report.json", b'{"screens":[{"name":"synthetic"}],"exceptions":[]}')]))
        review.update(format=2, pr=216, mergeSha=merge, stableSha=stable, manualPending=R.ACCOUNT_GATES)
        review["checks"] = [row for row in review["checks"] if row["event"] == "pull_request"]
        for row in review["artifacts"]:
            row["runId"] = 101
        report = R.verify_archives(review, SHA, paths, expected_pr=216)
        self.assertEqual(report["mergeSha"], merge)
        self.assertFalse(report["releaseAuthorized"])
        self.assertFalse(report["manualAcceptanceVerified"])
        for change in (lambda r: r.update(mergeSha="e" * 40),
                       lambda r: r.update(manualPending=[]),
                       lambda r: r["checks"][0].update(status="pending"),
                       lambda r: r["checks"][0].update(event="push"),
                       lambda r: r["artifacts"][0].update(runId=100)):
            bad = copy.deepcopy(review)
            change(bad)
            with self.assertRaises(ValueError):
                R.verify_archives(bad, SHA, paths, expected_pr=216)
        with self.assertRaises(ValueError):
            R.verify_archives(review, SHA, paths, expected_pr=215)
        self.files[config] = b"export const teachappIdConfig={};"
        self.manifest = make_manifest(self.files, "8.1.0-rc.5", merge)
        fresh, paths = self.check(ui=zipped([("synthetic.png", b"\x89PNG\r\n\x1a\nsynthetic"),
                                    ("report.json", b'{"screens":[{"name":"synthetic"}],"exceptions":[]}')]))
        review["artifacts"] = fresh["artifacts"]
        for row in review["artifacts"]:
            row["runId"] = 101
        with self.assertRaisesRegex(ValueError, "unactivated"):
            R.verify_archives(review, SHA, paths, expected_pr=216)

    def test_changed_static_even_with_matching_zip_digest(self):
        self.files["js/app.js"] = b"modified"
        review, paths = self.check()
        with self.assertRaisesRegex(ValueError, "Static file integrity"):
            R.verify_archives(review, SHA, paths)

    def test_forbidden_path_and_duplicate_and_symlink(self):
        for extra in [[("../escape", b"x")], [("server/private.js", b"x")],
                      [("JS/app.js", b"x")], [("js/app.js", b"x")]]:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                review, paths = self.check(extra=extra)
            with self.assertRaises(ValueError):
                R.verify_archives(review, SHA, paths)
        item = zipfile.ZipInfo("link")
        item.create_system = 3
        item.external_attr = 0o120777 << 16
        review, paths = self.check(ui=zipped([(item, b"target")]))
        with self.assertRaisesRegex(ValueError, "Special file"):
            R.verify_archives(review, SHA, paths)

    def test_broadcast_v5_allows_only_the_reviewed_webp_names(self):
        for name in R.BROADCAST_V5_MEDIA:
            self.assertTrue(R.static_name(name))
        self.assertFalse(R.static_name("icons/volley26-v5-player.webp"))
        self.assertFalse(R.static_name("icons/volley26-v5-photo.webp"))
        self.assertFalse(R.static_name("artifacts/volley26/v5/authorized-shots/player.webp"))

    def test_no_unknown_manifest_fields_or_duplicate_keys(self):
        self.manifest["extra"] = "x"
        review, paths = self.check()
        with self.assertRaisesRegex(ValueError, "Manifest"):
            R.verify_archives(review, SHA, paths)
        with self.assertRaisesRegex(ValueError, "Duplicate JSON"):
            R.strict_json(b'{"sha":"a","sha":"b"}')

    def test_actual_static_package_when_supplied_by_ci(self):
        root, manifest_path = os.getenv("TEACHAPP_STATIC_REHEARSAL"), os.getenv("TEACHAPP_MANIFEST_REHEARSAL")
        if not root or not manifest_path:
            self.skipTest("Actual package supplied by CI after static build")
        root = Path(root)
        manifest = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
        files = {p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob("*") if p.is_file()}
        review, paths = write_review(self.dir.name, files, manifest, sha=manifest["sha"])
        result = R.verify_archives(review, manifest["sha"], paths)
        self.assertEqual(result["staticFiles"], len(files))
        self.assertFalse(result["releaseAuthorized"])
        print("RC8 ARCHIVE REHEARSAL PASS: actual built static files and manifest in synthetic ZIPs; no production approval.")


if __name__ == "__main__":
    unittest.main()
