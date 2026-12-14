#!/usr/bin/env python3
"""Run every check: index.html matches the source, then all tests.

    python3 run_tests.py                 everything
    python3 run_tests.py -k kitchen      only tests whose name contains "kitchen"

Needs Python 3.10+ and Playwright with Chromium:
    pip install playwright==1.63.0 && python3 -m playwright install chromium
"""
import pathlib
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent


def script_parses():
    """Fail fast on a syntax error: otherwise every test waits out its timeout on a page that never starts."""
    import re
    import shutil
    if not shutil.which('node'):
        return True
    html = (ROOT / 'index.html').read_text()
    script = re.findall(r'<script>([\s\S]*?)</script>', html)[-1]
    r = subprocess.run(['node', '-e', 'new Function(require("fs").readFileSync(0, "utf8"))'], input=script, text=True, capture_output=True)
    if r.returncode:
        print('index.html has a JavaScript syntax error:\n' + r.stderr.strip().splitlines()[-1] if r.stderr.strip() else r.stderr)
    return r.returncode == 0


def server_tests_pass():
    """The server function's reading logic (functions/test.mjs), which needs only node."""
    import shutil
    if not shutil.which('node'):
        return True
    r = subprocess.run(['node', '--test', 'test.mjs'], cwd=ROOT / 'functions', text=True, capture_output=True)
    if r.returncode:
        print('functions/test.mjs failed:\n' + r.stdout[-4000:] + r.stderr[-2000:])
    return r.returncode == 0


def main():
    if subprocess.call([sys.executable, str(ROOT / 'build.py'), '--check']):
        return 1
    if not script_parses():
        return 1
    if '-k' not in sys.argv[1:] and not server_tests_pass():
        return 1
    sys.path.insert(0, str(ROOT / 'tests'))
    loader = unittest.TestLoader()
    args = sys.argv[1:]
    if '-k' in args:
        loader.testNamePatterns = ['*' + args[args.index('-k') + 1] + '*']
    suite = loader.discover(str(ROOT / 'tests'), top_level_dir=str(ROOT / 'tests'))
    result = unittest.TextTestRunner(verbosity=1).run(suite)
    return 0 if result.wasSuccessful() else 1


if __name__ == '__main__':
    sys.exit(main())
