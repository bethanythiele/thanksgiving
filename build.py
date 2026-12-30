#!/usr/bin/env python3
"""Build index.html, the single page GitHub Pages serves, from the files in src/, and demo/index.html, the
portfolio demo (the same app with a pretend database and Assistant, from src/demo/).

    python3 build.py           rebuild both pages
    python3 build.py --check   fail if either page is out of date (used by CI)

The page is one self-contained HTML file: src/shell.html with src/style.css,
src/data.js and every src/app/*.js (joined in file-name order) put in place.
The app files share one script scope, so their order matters: anything a file
uses at load time must come from a file with a smaller number.
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / 'src'
OUT = ROOT / 'index.html'
DEMO_OUT = ROOT / 'demo' / 'index.html'


def read(path):
    return path.read_bytes().decode('utf-8')


def build(demo=False):
    shell = read(SRC / 'shell.html')
    for mark in ('/*CSS*/', '/*DATA*/', '/*APP*/', '<title>Sous Crew</title>'):
        if shell.count(mark) != 1:
            raise SystemExit(f'src/shell.html must contain {mark} exactly once')
    app_files = sorted((SRC / 'app').glob('*.js'))
    if not app_files or not app_files[-1].name.endswith('start.js'):
        raise SystemExit('src/app/ must end with the file that starts the app (*-start.js)')
    css, data = read(SRC / 'style.css'), read(SRC / 'data.js')
    if not demo:
        app = ''.join(read(p) for p in app_files)
    else:
        # the demo: its pretend back end right after the data, its controls just before the app starts
        css += read(SRC / 'demo' / 'demo.css')
        data += read(SRC / 'demo' / 'prelude.js')
        app = ''.join(read(p) for p in app_files[:-1]) + read(SRC / 'demo' / 'ui.js') + read(app_files[-1])
        # the demo lives one folder down: its icons are the app's, up a level
        shell = shell.replace('href="favicon.svg"', 'href="../favicon.svg"').replace('href="favicon-32.png"', 'href="../favicon-32.png"').replace('href="apple-touch-icon.png"', 'href="../apple-touch-icon.png"')
        shell = shell.replace('<title>Sous Crew</title>', '<title>Sous Crew demo</title>\n<meta name="robots" content="noindex, nofollow">\n'
                              '<meta name="description" content="A demo of Sous Crew, a shared cooking planner. Changes stay in your browser.">')
    return shell.replace('/*CSS*/', css).replace('/*DATA*/', data).replace('/*APP*/', app)


def main():
    pages = [(OUT, build().encode('utf-8')), (DEMO_OUT, build(demo=True).encode('utf-8'))]
    if '--check' in sys.argv[1:]:
        stale = [p.relative_to(ROOT).as_posix() for p, page in pages if not p.exists() or p.read_bytes() != page]
        if stale:
            print(', '.join(stale) + ' out of date. Run: python3 build.py')
            return 1
        print('index.html and demo/index.html are up to date')
        return 0
    for path, page in pages:
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(page)
        print(f'wrote {path.relative_to(ROOT).as_posix()} ({len(page):,} bytes)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
