"""Regression checks for APK reuse during Pages deployments."""
import hashlib
import json
import os
import subprocess
import tempfile
import threading
import unittest
import zipfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLAN = ROOT / 'scripts/plan-apk-release.py'


class QuietFiles(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


class ApkReleaseTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.site = Path(tmp.name)
        (self.site / 'ezms-apk-version.txt').write_text('4\n')
        with zipfile.ZipFile(self.site / 'ezms-4.apk', 'w') as apk:
            apk.writestr('AndroidManifest.xml', 'fixture')
        self.apksum = hashlib.sha256((self.site / 'ezms-4.apk').read_bytes()).hexdigest()
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietFiles, directory=self.site))
        thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.env = dict(os.environ, EZMS_APK_ORIGIN=f'http://127.0.0.1:{self.server.server_port}',
                        GITHUB_RUN_NUMBER='5', GITHUB_REPOSITORY='example/ezms')
        self.env['GITHUB_API_URL'] = self.env['EZMS_APK_ORIGIN']
        self.env['GITHUB_SHA'] = '1' * 40
        self.main_ref = self.site / 'repos/example/ezms/git/ref/heads/main'
        self.main_ref.parent.mkdir(parents=True)
        self.set_main(self.env['GITHUB_SHA'])
        self.tree = subprocess.check_output(['git', 'rev-parse', 'HEAD:android'], cwd=ROOT, text=True).strip()
        self.metadata = self.site / 'ezms-apk-source.txt'
        self.publish_metadata(self.tree)

    def set_main(self, sha):
        self.main_ref.write_text(json.dumps({'ref': 'refs/heads/main', 'object': {'type': 'commit', 'sha': sha}}))

    def check(self, previous='4', staged='4'):
        return subprocess.run(['python3', PLAN, 'check', previous, staged], cwd=ROOT, env=self.env,
                              text=True, capture_output=True)

    def publish_metadata(self, tree):
        self.metadata.write_text(f'4 {tree} {self.apksum}\n')

    def plan(self):
        return subprocess.run(['python3', PLAN, 'plan'], cwd=ROOT, env=self.env,
                              text=True, capture_output=True)

    def set_runs(self, runs):
        path = self.site / 'repos' / self.env['GITHUB_REPOSITORY'] / 'actions/workflows/pages.yml/runs'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({'workflow_runs': runs}))

    def test_web_only_reuses_existing_bytes_and_version(self):
        result = self.plan()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('rebuild=false\n', result.stdout)
        self.assertIn('version=4\n', result.stdout)
        target = self.site / 'reused.apk'
        result = subprocess.run(['python3', PLAN, 'reuse', '4', self.apksum, target],
                                cwd=ROOT, env=self.env, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(target.read_bytes(), (self.site / 'ezms-4.apk').read_bytes())
        output = self.site / 'staged'
        env = dict(self.env, EZMS_PREBUILT_APK=str(target), EZMS_VERSION_CODE='4',
                   EZMS_ANDROID_TREE=self.tree, EZMS_SIGNING_DIR='')
        subprocess.run(['bash', ROOT / 'scripts/build-site.sh', output], cwd=ROOT, env=env, check=True)
        self.assertEqual((output / 'ezms.apk').read_bytes(), target.read_bytes())
        self.assertEqual((output / 'ezms-4.apk').read_bytes(), target.read_bytes())
        self.assertEqual((output / 'ezms-apk-version.txt').read_text(), '4\n')
        self.assertEqual((output / self.metadata.name).read_text(), self.metadata.read_text())
        self.assertTrue((output / 'ezms-release.txt').is_file())
        self.assertFalse((output / 'ezms-site-run.txt').exists())

    def test_legacy_apk_can_be_reused(self):
        self.metadata.unlink()
        commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
        self.set_runs([{'run_number': 4, 'head_sha': commit}])
        result = self.plan()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('rebuild=false\n', result.stdout)
        self.assertIn('version=4\n', result.stdout)

    def test_production_legacy_apk_uses_verified_record_when_run_is_missing(self):
        self.metadata.unlink()
        self.env['GITHUB_REPOSITORY'] = 'Keye3Tuido/EZMS'
        self.set_runs([])
        result = self.plan()
        self.assertEqual(result.returncode, 0, result.stderr)
        outputs = dict(line.split('=', 1) for line in result.stdout.splitlines())
        self.assertEqual(outputs['checksum'], 'c894e8a1fb75997b5bc3e19d2f17dc90229190959ff5cb51268f25eca8cb5339')
        self.assertEqual(outputs['previous'], '4')
        published_tree = '1943fcf1d17a9fdbd04e0e7caefd8567f3af99ac'
        self.assertEqual(outputs['rebuild'], str(self.tree != published_tree).lower())
        self.assertEqual(outputs['version'], '4' if self.tree == published_tree else '5')

    def test_only_first_deployment_builds_without_a_published_apk(self):
        (self.site / 'ezms-apk-version.txt').unlink()
        self.set_runs([])
        result = self.plan()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('rebuild=true\n', result.stdout)
        self.set_runs([{'run_number': 4}])
        self.assertNotEqual(self.plan().returncode, 0)

    def test_predeploy_still_rejects_stale_apk_on_current_main(self):
        original = self.check('4', '5')
        self.assertEqual(original.returncode, 0, original.stderr)
        (self.site / 'ezms-apk-version.txt').write_text('6\n')
        newer_apk = self.check('4', '5')
        self.assertNotEqual(newer_apk.returncode, 0)
        self.assertIn('线上 APK 已变化', newer_apk.stderr)

    def test_predeploy_blocks_superseded_commit_with_unchanged_apk(self):
        self.set_main('2' * 40)
        superseded = self.check()
        self.assertNotEqual(superseded.returncode, 0)
        self.assertIn('main 已有更新的提交', superseded.stderr)

    def test_predeploy_accepts_first_migration_and_same_commit_retry(self):
        self.metadata.unlink()  # The production site predates source metadata.
        for attempt in ('1', '2'):
            with self.subTest(attempt=attempt):
                self.env['GITHUB_RUN_ATTEMPT'] = attempt
                result = self.check()
                self.assertEqual(result.returncode, 0, result.stderr)

    def test_predeploy_rejects_unavailable_or_invalid_main_ref(self):
        self.main_ref.unlink()
        self.assertNotEqual(self.check().returncode, 0)
        self.set_main('invalid')
        result = self.check()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('GitHub 返回的 main 提交无效', result.stderr)

    def test_changed_android_requires_build_even_after_failed_deployment(self):
        self.publish_metadata('f' * 40)
        result = self.plan()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('rebuild=true\n', result.stdout)
        self.assertIn('version=5\n', result.stdout)
        self.env['GITHUB_RUN_NUMBER'] = '4'
        self.assertNotEqual(self.plan().returncode, 0)

    def test_metadata_mismatch_blocks_deployment(self):
        (self.site / 'ezms-apk-version.txt').write_text('5\n')
        self.assertNotEqual(self.plan().returncode, 0)

    def test_apk_hash_mismatch_blocks_reuse(self):
        result = subprocess.run(['python3', PLAN, 'reuse', '4', '0' * 64, self.site / 'reused.apk'],
                                cwd=ROOT, env=self.env, text=True, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.site / 'reused.apk').exists())


if __name__ == '__main__':
    unittest.main()
