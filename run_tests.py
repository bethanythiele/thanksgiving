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


def main():
    if subprocess.call([sys.executable, str(ROOT / 'build.py'), '--check']):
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
