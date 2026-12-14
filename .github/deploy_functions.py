"""Deploying the server function that reads dishes (functions/), in steps the workflow calls:

    python3 .github/deploy_functions.py need       is there anything to deploy? (writes deploy=yes|no for the workflow)
    python3 .github/deploy_functions.py prepare    switch on the Google services it needs, store the Gemini key in
                                                   Secret Manager (only if it changed), and pick the region
    python3 .github/deploy_functions.py announce   tell the app the server reads dishes now (config/features)

Signed in as the deploy service account (gcloud). The Gemini key comes from the GEMINI_API_KEY GitHub secret
in the KEY variable and is never printed.
"""
import base64
import datetime
import hashlib
import json
import os
import pathlib
import subprocess
import sys
import time
import urllib.error
import urllib.request

PROJECT = os.environ['PROJECT']
ROOT = pathlib.Path(__file__).resolve().parent.parent
KEY = os.environ.get('KEY', '')
SERVICES = ['cloudfunctions.googleapis.com', 'cloudbuild.googleapis.com', 'artifactregistry.googleapis.com', 'run.googleapis.com',
            'eventarc.googleapis.com', 'pubsub.googleapis.com', 'secretmanager.googleapis.com', 'storage.googleapis.com',
            'compute.googleapis.com',   # functions run as the Compute Engine default service account
            'cloudbilling.googleapis.com']   # the Firebase CLI checks the project is on the pay-as-you-go plan
TOKEN = subprocess.run(['gcloud', 'auth', 'print-access-token'], check=True, capture_output=True, text=True).stdout.strip()
FEATURES = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/config/features'


def call(method, url, body=None, ok404=False):
    for attempt in range(20):
        req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                     headers={'Authorization': f'Bearer {TOKEN}', 'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if ok404 and e.code == 404:
                return None
            text = e.read().decode()
            # a service that was just switched on takes a few minutes to answer
            if e.code == 403 and 'SERVICE_DISABLED' in text and attempt < 19:
                print(f'Waiting for {url.split("/")[2]} to come on…')
                time.sleep(20)
                continue
            sys.exit(f'{method} {url.split("?")[0]} failed: {e.code} {text[:1500]}')


def output(name, value):
    with open(os.environ.get('GITHUB_OUTPUT', '/dev/null'), 'a') as f:
        f.write(f'{name}={value}\n')


def need():
    if not KEY:
        print('::notice::The GEMINI_API_KEY secret is not set, so the server function is not deployed. The app reads dishes itself.')
        return output('deploy', 'no')
    changed = subprocess.run(['git', 'diff', '--name-only', 'HEAD~1', 'HEAD'], capture_output=True, text=True, cwd=ROOT).stdout.split()
    if any(p.startswith('functions/') or p in ('firebase.json', '.github/deploy_functions.py') for p in changed):
        print('The server function changed in this push.')
        return output('deploy', 'yes')
    doc = call('GET', FEATURES, ok404=True)
    on = bool(doc and doc.get('fields', {}).get('serverReading', {}).get('booleanValue'))
    print('Already deployed and switched on.' if on else 'Not switched on yet.')
    output('deploy', 'no' if on else 'yes')


def prepare():
    # 1. the Google services Cloud Functions (2nd gen) runs on
    op = call('POST', f'https://serviceusage.googleapis.com/v1/projects/{PROJECT}/services:batchEnable', {'serviceIds': SERVICES})
    for _ in range(60):
        if op.get('done') or not op.get('name'):
            break
        time.sleep(5)
        op = call('GET', f'https://serviceusage.googleapis.com/v1/{op["name"]}')
    if op.get('error'):
        sys.exit(f'Switching on services failed: {op["error"]}')
    print('Services on:', ', '.join(SERVICES))
    # 2. the Gemini key, as a new secret version only when it changed
    sm = f'https://secretmanager.googleapis.com/v1/projects/{PROJECT}/secrets/GEMINI_API_KEY'
    if call('GET', sm, ok404=True) is None:
        call('POST', f'https://secretmanager.googleapis.com/v1/projects/{PROJECT}/secrets?secretId=GEMINI_API_KEY', {'replication': {'automatic': {}}})
        print('Made the GEMINI_API_KEY secret.')
    latest = call('GET', sm + '/versions/latest:access', ok404=True)
    have = base64.b64decode(latest['payload']['data']).decode() if latest else None
    if have is None or hashlib.sha256(have.encode()).digest() != hashlib.sha256(KEY.encode()).digest():
        call('POST', sm + ':addVersion', {'payload': {'data': base64.b64encode(KEY.encode()).decode()}})
        print('Stored a new version of the Gemini key.')
    else:
        print('The stored Gemini key is current.')
    # 3. the function runs where the database is (multi-region locations map to their main region)
    db = call('GET', f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)', ok404=True) or {}
    loc = db.get('locationId', '')
    region = {'nam5': 'us-central1', 'nam7': 'us-central1', 'eur3': 'europe-west1'}.get(loc, loc or 'us-central1')
    (ROOT / 'functions' / 'region.json').write_text(json.dumps({'region': region}))
    print(f'Database location {loc or "unknown"}: deploying to {region}.')


def announce():
    now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    call('PATCH', FEATURES + '?updateMask.fieldPaths=serverReading&updateMask.fieldPaths=at',
         {'fields': {'serverReading': {'booleanValue': True}, 'at': {'timestampValue': now}}})
    print('The app now hands dishes to the server to read.')


if __name__ == '__main__':
    {'need': need, 'prepare': prepare, 'announce': announce}[sys.argv[1]]()
