"""Publish firestore.rules to the live project, unless the live rules already match.

Runs in CI after the app and rules tests pass on main (see workflows/checks.yml), signed in
as the deploy service account. Uses the Firebase Rules API: make a ruleset from the file,
then point the Firestore release at it. Older rulesets stay in the project's history.
"""
import json
import os
import pathlib
import subprocess
import sys
import urllib.error
import urllib.request

PROJECT = os.environ['PROJECT']
API = 'https://firebaserules.googleapis.com/v1'
RELEASE = f'projects/{PROJECT}/releases/cloud.firestore'
RULES = (pathlib.Path(__file__).resolve().parent.parent / 'firestore.rules').read_text()
TOKEN = subprocess.run(['gcloud', 'auth', 'print-access-token'], check=True, capture_output=True, text=True).stdout.strip()


def call(method, path, body=None):
    req = urllib.request.Request(f'{API}/{path}', method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': f'Bearer {TOKEN}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f'{method} {path} failed: {e.code} {e.read().decode()[:2000]}')


live = call('GET', RELEASE)
current = call('GET', live['rulesetName'])
if any(f['content'] == RULES for f in current.get('source', {}).get('files', [])):
    print('The live rules already match firestore.rules:', live['rulesetName'])
    sys.exit(0)
made = call('POST', f'projects/{PROJECT}/rulesets', {'source': {'files': [{'name': 'firestore.rules', 'content': RULES}]}})
print('Made ruleset', made['name'])
done = call('PATCH', RELEASE, {'release': {'name': RELEASE, 'rulesetName': made['name']}})
print('Live now:', done.get('rulesetName'), 'updated', done.get('updateTime'))
print('Replaced:', live['rulesetName'])
