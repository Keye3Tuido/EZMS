"""Compare the Android source with the APK currently served by GitHub Pages."""

import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4
import zipfile

SITE = os.environ.get('EZMS_APK_ORIGIN', 'https://ezms.keye3tuido.site').rstrip('/')
VERSION = r'[1-9][0-9]{0,9}'
TREE = r'[0-9a-f]{40}'
DIGEST = r'[0-9a-f]{64}'
MAX_APK_SIZE = 32 * 1024 * 1024

# The last EZMS APK published before source records. Bind it to the Android tree
# from its Pages deployment and the SHA-256 of the published, signed package.
LEGACY_EZMS_APK = (
    '4',
    '1943fcf1d17a9fdbd04e0e7caefd8567f3af99ac',
    'c894e8a1fb75997b5bc3e19d2f17dc90229190959ff5cb51268f25eca8cb5339',
)


def site_file(name):
    # Each Pages run gets a fresh cache key, including when a failed job is rerun.
    url = f'{SITE}/{name}?deploy={uuid4().hex}'
    return urlopen(Request(url, headers={'Cache-Control': 'no-cache'}), timeout=30)


def android_tree(revision):
    return subprocess.check_output(['git', 'rev-parse', f'{revision}:android'], text=True).strip()


def github_json(path):
    repository = os.environ['GITHUB_REPOSITORY']
    api = os.environ.get('GITHUB_API_URL', 'https://api.github.com')
    headers = {'Accept': 'application/vnd.github+json', 'Cache-Control': 'no-cache'}
    if token := os.environ.get('GH_TOKEN'):
        headers['Authorization'] = f'Bearer {token}'
    with urlopen(Request(f'{api}/repos/{repository}/{path}', headers=headers), timeout=30) as response:
        return json.load(response)


def successful_runs(page):
    path = f'actions/workflows/pages.yml/runs?branch=main&status=success&per_page=100&page={page}'
    return github_json(path)['workflow_runs']


def legacy_android_tree(version):
    # Older APKs used the Pages run number as their version code.
    page = 1
    while True:
        runs = successful_runs(page)
        for run in runs:
            if run['run_number'] == int(version):
                commit = run['head_sha']
                if not re.fullmatch(TREE, commit):
                    raise ValueError('发布记录中的 Git 提交无效。')
                return android_tree(commit)
        if len(runs) < 100:
            raise ValueError(f'找不到当前 APK（版本 {version}）的成功发布记录。')
        page += 1


def published_source(version):
    try:
        with site_file('ezms-apk-source.txt') as response:
            if response.headers.get_content_type() != 'text/html':
                record = response.read(128).decode('ascii').strip()
                match = re.fullmatch(fr'({VERSION}) ({TREE}) ({DIGEST})', record)
                if not match or match[1] != version:
                    raise ValueError('线上 APK 版本和来源记录不一致，请重新运行发布。')
                return match[2], match[3]
    except HTTPError as error:
        if error.code != 404:
            raise
    if os.environ['GITHUB_REPOSITORY'].lower() == 'keye3tuido/ezms' and version == LEGACY_EZMS_APK[0]:
        return LEGACY_EZMS_APK[1:]
    return legacy_android_tree(version), ''


def published_version():
    try:
        with site_file('ezms-apk-version.txt') as response:
            version = response.read(32).decode('ascii').strip()
    except HTTPError as error:
        if error.code == 404:
            return '0'
        raise
    if not re.fullmatch(VERSION, version):
        raise ValueError('线上 APK 版本号无效。')
    return version


def workflow_run_number():
    run = os.environ['GITHUB_RUN_NUMBER']
    if not re.fullmatch(VERSION, run):
        raise ValueError('工作流运行编号无效。')
    return run


def plan():
    published = published_version()
    run = workflow_run_number()
    current_tree = android_tree('HEAD')
    if published == '0':
        if successful_runs(1):
            raise ValueError('曾成功部署过站点，但目前无法读取线上 APK 版本。')
        released_tree, checksum = '', ''
    else:
        released_tree, checksum = published_source(published)
    rebuild = current_tree != released_tree
    if rebuild and int(run) <= int(published):
        raise ValueError('本次运行的 APK 版本不会高于线上版本，请从 main 启动新的发布。')
    print(f'rebuild={str(rebuild).lower()}')
    print(f'version={run if rebuild else published}')
    print(f'previous={published}')
    print(f'tree={current_tree}')
    print(f'checksum={checksum}')


def reuse(version, checksum, target):
    if not re.fullmatch(VERSION, version) or (checksum and not re.fullmatch(DIGEST, checksum)):
        raise ValueError('要下载的 APK 版本号或校验值无效。')
    with site_file(f'ezms-{version}.apk') as response:
        data = response.read(MAX_APK_SIZE + 1)
        if len(data) > MAX_APK_SIZE or response.headers.get_content_type() == 'text/html':
            raise ValueError('线上 APK 超出大小限制或返回了网页。')
    if checksum and hashlib.sha256(data).hexdigest() != checksum:
        raise ValueError('线上 APK 的校验值与发布记录不匹配。')
    with zipfile.ZipFile(BytesIO(data)) as apk:
        if 'AndroidManifest.xml' not in apk.namelist() or apk.testzip() is not None:
            raise ValueError('线上 APK 文件不完整。')
    Path(target).write_bytes(data)


def check_before_deploy(previous, staged):
    # A rerun can reuse an artifact built from an older commit. Verify its ref with GitHub.
    main_ref = github_json('git/ref/heads/main')
    commit = main_ref['object']
    sha = commit['sha']
    if (main_ref['ref'] != 'refs/heads/main' or commit['type'] != 'commit'
            or not isinstance(sha, str) or not re.fullmatch(TREE, sha)):
        raise ValueError('GitHub 返回的 main 提交无效。')
    if sha != os.environ['GITHUB_SHA']:
        raise ValueError('main 已有更新的提交，请从最新提交运行发布工作流。')
    if published_version() not in (previous, staged):
        raise ValueError('线上 APK 已变化，请完整重跑发布工作流。')


if __name__ == '__main__':
    try:
        command, *args = sys.argv[1:]
        if command == 'plan' and not args:
            plan()
        elif command == 'reuse' and len(args) == 3:
            reuse(*args)
        elif command == 'check' and len(args) == 2:
            check_before_deploy(*args)
        else:
            raise ValueError(f'无效的命令参数。{command}')
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError, zipfile.BadZipFile) as error:
        sys.exit(f'准备 APK 发布失败。{error}')
