"""Write anm/index.html into the staged site: the game page in animation mode (see features/game/animation.js).

Resources resolve from the site root through <base>, so the page loads exactly the same scripts as the game.
"""

from pathlib import Path
import sys


root = Path(sys.argv[1])
html = (root / 'index.html').read_text(encoding='utf-8')
for old, new in (('<html lang="zh-CN">', '<html lang="zh-CN" data-animation>'),
                 ('<head>', '<head>\n  <base href="../">'),
                 ('<title>无猜扫雷EZMS</title>', '<title>EZMS 自动求解动画</title>')):
    if html.count(old) != 1:
        raise ValueError(f'index.html must contain {old!r} exactly once')
    html = html.replace(old, new)
(root / 'anm').mkdir()
(root / 'anm' / 'index.html').write_text(html, encoding='utf-8')
