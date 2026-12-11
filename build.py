#!/usr/bin/env python3
"""Build index.html, the single page GitHub Pages serves, from the files in src/.

    python3 build.py           rebuild index.html
    python3 build.py --check   fail if index.html is out of date (used by CI)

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


def read(path):
    return path.read_bytes().decode('utf-8')


def build():
    shell = read(SRC / 'shell.html')
    for mark in ('/*CSS*/', '/*DATA*/', '/*APP*/'):
        if shell.count(mark) != 1:
            raise SystemExit(f'src/shell.html must contain {mark} exactly once')
    app_files = sorted((SRC / 'app').glob('*.js'))
    if not app_files:
        raise SystemExit('no files in src/app/')
    app = ''.join(read(p) for p in app_files)
    return (shell.replace('/*CSS*/', read(SRC / 'style.css'))
                 .replace('/*DATA*/', read(SRC / 'data.js'))
                 .replace('/*APP*/', app))


def main():
    page = build().encode('utf-8')
    if '--check' in sys.argv[1:]:
        if not OUT.exists() or OUT.read_bytes() != page:
            print('index.html is out of date. Run: python3 build.py')
            return 1
        print('index.html is up to date')
        return 0
    OUT.write_bytes(page)
    print(f'wrote {OUT.name} ({len(page):,} bytes)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
