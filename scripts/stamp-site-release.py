"""Stamp the staged website with a release ID and write the version file and offline inventory."""

from hashlib import sha256
from pathlib import Path
import re
import sys


root = Path(sys.argv[1])
paths = sorted(
    path for path in root.rglob('*')
    if path.is_file() and path.suffix != '.apk' and path.relative_to(root).as_posix() != 'CNAME'
)
suffixes = {'.html', '.js', '.mjs', '.css', '.gif', '.svg', '.png', '.webp', '.jpg', '.jpeg'}
entries = {}
for path in paths:
    name = '/' + path.relative_to(root).as_posix()
    if not re.fullmatch(r'(?:/[A-Za-z0-9_-][A-Za-z0-9_.-]*)+', name):
        raise ValueError(f'Unsupported offline resource path {name}')
    if name != '/LICENSE' and path.suffix not in suffixes:
        raise ValueError(f'Unsupported offline resource type {name}')
    entries[name] = path.read_bytes()

if len(entries) > 256 or any(len(data) > 8 * 1024**2 for data in entries.values()):
    raise ValueError('Offline cache file limits exceeded')
release = sha256(''.join(f'{sha256(data).hexdigest()} {name}\n' for name, data in entries.items()).encode()).hexdigest()
for name in ('/index.html', '/guide.html'):
    head = f'<head>\n    <meta name="ezms-release" content="{release}">'.encode()
    entries[name], count = re.subn(b'<head>', head, entries[name], count=1)
    if count != 1:
        raise ValueError(f'Missing head in {name}')
    (root / name[1:]).write_bytes(entries[name])

if sum(map(len, entries.values())) > 24 * 1024**2:
    raise ValueError('Offline cache size limit exceeded')
manifest = release + '\n' + ''.join(f'{sha256(data).hexdigest()} {name}\n' for name, data in entries.items())
(root / 'ezms-release.txt').write_text(manifest, encoding='ascii')
(root / 'ezms-site-version.txt').write_text(release + '\n', encoding='ascii')
