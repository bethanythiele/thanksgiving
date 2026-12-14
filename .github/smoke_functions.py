"""Checks the deployed server function reads a dish, end to end, on the live project:
makes a throwaway event and job (as the deploy account), queues it, waits for the function to read it,
then deletes everything it made. Costs one tiny Gemini request.

    PROJECT=thanksgiving-planner-bd998 python3 .github/smoke_functions.py
"""
import json
import os
import random
import string
import subprocess
import sys
import time
import urllib.error
import urllib.request

PROJECT = os.environ['PROJECT']
TOKEN = subprocess.run(['gcloud', 'auth', 'print-access-token'], check=True, capture_output=True, text=True).stdout.strip()
DOCS = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents'
EID = 'smoke-' + ''.join(random.choices(string.ascii_lowercase + string.digits, k=10))
WHO = 'smoke-test-host'
PROMPT = ('This is a test. Reply with only this JSON and nothing else: '
          '{"name":"Smoke test toast","short":"Toast","tasks":[{"title":"Toast the bread","who":"mm","day":0,"t":"12:00","dur":5}]}')


def value(v):
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, str): return {'stringValue': v}
    if v is None: return {'nullValue': None}
    if isinstance(v, list): return {'arrayValue': {'values': [value(x) for x in v]}}
    return {'mapValue': {'fields': {k: value(x) for k, x in v.items()}}}


def plain(v):
    if 'mapValue' in v: return {k: plain(x) for k, x in v['mapValue'].get('fields', {}).items()}
    if 'arrayValue' in v: return [plain(x) for x in v['arrayValue'].get('values', [])]
    if 'integerValue' in v: return int(v['integerValue'])
    return next(iter(v.values()))


def call(method, path, body=None, ok404=False):
    req = urllib.request.Request(f'{DOCS}/{path}', method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': f'Bearer {TOKEN}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        if ok404 and e.code == 404: return None
        raise SystemExit(f'{method} {path} failed: {e.code} {e.read().decode()[:800]}')


def put(path, data):
    call('PATCH', path, {'fields': {k: value(v) for k, v in data.items()}})


def get(path):
    d = call('GET', path, ok404=True)
    return {k: plain(v) for k, v in d.get('fields', {}).items()} if d else None


job = f'events/{EID}/jobs/j1'
made = [f'events/{EID}', job, f'{job}/inputs/0', f'{job}/results/0', f'events/{EID}/ai/{WHO}']
ok = False
try:
    put(f'events/{EID}', {'name': 'Smoke test (deleted automatically)', 'owner': WHO, 'hostIds': [WHO], 'cohostEmails': []})
    put(job, {'by': WHO, 'n': 1, 'own': False, 'status': 'uploading', 'labels': ['Smoke test']})
    put(f'{job}/inputs/0', {'kind': 'text', 'url': '', 'text': '', 'link': None, 'images': 0, 'prompt': PROMPT})
    call('PATCH', f'{job}?updateMask.fieldPaths=status', {'fields': {'status': value('queued')}})
    print('Queued a test dish; waiting for the server to read it…')
    for _ in range(36):
        time.sleep(5)
        j = get(job) or {}
        if j.get('status') in ('ready', 'failed'):
            break
    j = get(job) or {}
    print('Job:', json.dumps({k: j.get(k) for k in ('status', 'runner', 'd0')}))
    res = get(f'{job}/results/0')
    ok = j.get('status') == 'ready' and j.get('runner') == 'server' and res and json.loads(res['json']).get('name')
    print('Result:', json.loads(res['json']).get('name') if res else None)
finally:
    for p in reversed(made):
        call('DELETE', p, ok404=True)
    print('Cleaned up', EID)
sys.exit(0 if ok else 'The server did not read the test dish.')
