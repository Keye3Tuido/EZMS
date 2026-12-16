"""Write the mode pages into the staged site: anm/index.html (animation mode, see features/game/animation.js)
and pure/index.html (pure mode, see features/game/pure.js), both generated from the game page.

Resources resolve from the site root through <base>, so each page loads exactly the same scripts as the game.
"""

from pathlib import Path
import sys


root = Path(sys.argv[1])
source = (root / 'index.html').read_text(encoding='utf-8')
for directory, attribute, title in (('anm', 'data-animation', 'EZMS 自动求解动画'),
                                    ('pure', 'data-pure', 'EZMS 弹幕扫雷')):
    html = source
    for old, new in (('<html lang="zh-CN">', f'<html lang="zh-CN" {attribute}>'),
                     ('<head>', '<head>\n  <base href="../">'),
                     ('<title>无猜扫雷EZMS</title>', f'<title>{title}</title>')):
        if html.count(old) != 1:
            raise ValueError(f'index.html must contain {old!r} exactly once')
        html = html.replace(old, new)
    (root / directory).mkdir()
    (root / directory / 'index.html').write_text(html, encoding='utf-8')
