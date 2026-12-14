"""Check the public file list before staging, or check tracked files in CI."""
import argparse
import json
from pathlib import Path
import subprocess

from demo import demo


ROOT = Path(__file__).resolve().parent
SITE = set('index.html app.js data-worker.js style.css icon.svg app.webmanifest sw.js .nojekyll'.split())
PUBLIC = {'docs/' + name for name in SITE} | set('''
    .editorconfig .gitignore .github/workflows/ci.yml LICENSE README.md
    PRIVACY.md SECURITY.md ARCHITECTURE.md examples/demo.json
    examples/seznam.png examples/karty.png audit.py check_public.py
    check_topics.py convert.py demo.py topics.py test_browser.cjs test_convert.py
'''.split())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tracked', action='store_true')
    args = parser.parse_args()
    cmd = ['git', 'ls-files', '-z', '--cached']
    if not args.tracked:
        cmd += ['--others', '--exclude-standard']
    files = set(subprocess.check_output(cmd, cwd=ROOT).decode().split('\0')) - {''}
    if files != PUBLIC:
        raise SystemExit(f'Unexpected: {sorted(files - PUBLIC)}; missing: {sorted(PUBLIC - files)}')
    if any((ROOT / name).is_symlink() for name in files):
        raise SystemExit('Symlinks are not allowed in the public project.')
    if {p.name for p in (ROOT / 'docs').iterdir()} != SITE:
        raise SystemExit('Check docs/ for extra files, including ignored ones.')
    if json.loads((ROOT / 'examples/demo.json').read_text(encoding='utf8')) != demo():
        raise SystemExit('Demo does not match the synthetic fixture.')
    print(f'Public files: {len(files)}; Pages: {len(SITE)}; demo verified.')


if __name__ == '__main__':
    main()
