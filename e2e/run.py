"""End-to-end checks: the real app, the real Firebase SDK and the real firestore.rules, against Firebase's local
emulators (Auth and Firestore). Runs in CI:

    cd rules && npx firebase emulators:exec --only auth,firestore --project demo-sous "python3 ../e2e/run.py"

The app talks to the emulators when it's opened on 127.0.0.1 with ?emulator in the address (see EMULATOR in the app).
App Check and the Assistant are off in that mode, so these checks cover signing in, joining and the database.
"""
import functools
import http.server
import json
import pathlib
import subprocess
import sys
import threading
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FS = 'http://127.0.0.1:8080/v1/projects/demo-sous/databases/(default)/documents'
APP = 'http://127.0.0.1:8000/?emulator'
INVITE = 'tok-e2e-invite-0001'


def value(v):
    if v is None: return {'nullValue': None}
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, float): return {'doubleValue': v}
    if isinstance(v, str): return {'stringValue': v}
    if isinstance(v, list): return {'arrayValue': {'values': [value(x) for x in v]}}
    return {'mapValue': {'fields': {k: value(x) for k, x in v.items()}}}


def put(path, data):
    """Write a document as an admin (the emulator lets 'owner' skip the rules)."""
    req = urllib.request.Request(f'{FS}/{path}', method='PATCH', data=json.dumps({'fields': {k: value(v) for k, v in data.items()}}).encode(),
                                 headers={'Authorization': 'Bearer owner', 'Content-Type': 'application/json'})
    urllib.request.urlopen(req).read()


def get(path):
    req = urllib.request.Request(f'{FS}/{path}', headers={'Authorization': 'Bearer owner'})
    try:
        return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e:
        if e.code == 404: return None
        raise


def seed():
    plan = json.loads(subprocess.run(['node', '-e', """
        const fs = require('fs'); const src = fs.readFileSync(process.argv[1], 'utf8');
        eval(src.replace('const DEFAULT_PLAN', 'globalThis.DEFAULT_PLAN').replace(/const LEGACY_STEPS_V1[\\s\\S]*/, ''));
        process.stdout.write(JSON.stringify(DEFAULT_PLAN));""", str(ROOT / 'src' / 'data.js')], check=True, capture_output=True, text=True).stdout)
    plan['tz'] = 'America/Los_Angeles'
    put('events/ev1', {'name': 'Thanksgiving', 'owner': 'host-1', 'hostIds': ['host-1'], 'cohostEmails': [], 'date': plan.get('date', '2026-11-26')})
    put(f'events/ev1/invites/{INVITE}', {'by': 'host-1', 'eventName': 'Thanksgiving', 'hostName': 'Bethany'})
    put('events/ev1/plan/current', {'plan': plan, 'at': 1, 'by': 'host-1'})
    put('events/ev1/people/host-1-bethany', {'name': 'Bethany', 'role': 'host'})


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    handler.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8000), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()


results = []


def check(name, fn, browser, mobile=True):
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=mobile, has_touch=mobile)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    try:
        fn(page)
        if errors: raise AssertionError('JavaScript errors: ' + '; '.join(errors[:3]))
        results.append((name, True, ''))
    except Exception as e:
        try:
            page.screenshot(path=str(ROOT / 'e2e' / f'fail-{name}.png'))
        except Exception:
            pass   # the page may be mid-reload; the error below is what matters
        results.append((name, False, str(e)[:600] + (' | JS errors: ' + '; '.join(errors[:3]) if errors else '')))
    finally:
        ctx.close()


def ready_on(page, hash_, timeout=20000):
    page.wait_for_function(f"location.hash === {json.dumps(hash_)} && typeof S !== 'undefined' && S.ready", timeout=timeout)


def guest_joins_with_the_link(page):
    page.goto(f'{APP}#/join/ev1/{INVITE}')
    ready_on(page, '#/e/ev1')
    page.wait_for_function("S.view === 'landing'", timeout=10000)
    assert page.evaluate("sessionStorage.getItem('sc-retried')") is None, 'the app had to reload itself to finish loading'
    uid = page.evaluate('AUTH.user.uid')
    assert get(f'events/ev1/members/{uid}'), 'no membership was saved'
    page.fill('#land-name', 'Riley')
    page.click('input[name=role][value=h]')
    page.click('[data-act=landContinue]')
    page.wait_for_function("S.view === 'helper'", timeout=10000)
    page.wait_for_timeout(1000)
    assert get(f'events/ev1/people/{uid}-riley'), 'the name was not saved'
    assert 'Loading' not in page.inner_text('#app')


def guest_comes_back_later(page):
    page.goto(f'{APP}#/join/ev1/{INVITE}')
    ready_on(page, '#/e/ev1')
    page.wait_for_function("S.view === 'landing'", timeout=10000)   # the fresh load after joining has finished
    page.goto(f'{APP}#/e/ev1')
    page.reload()
    ready_on(page, '#/e/ev1')
    page.wait_for_function("S.view === 'landing' && S.conn === 'live'", timeout=15000)


def stranger_is_kept_out(page):
    page.goto(f'{APP}#/e/ev1')
    page.wait_for_function("typeof S !== 'undefined' && S.page === 'noAccess'", timeout=20000)
    assert 'Brisket' not in page.inner_text('#app')


def old_link_says_so(page):
    page.goto(f'{APP}#/join/ev1/tok-not-a-real-link')
    page.wait_for_function("typeof S !== 'undefined' && S.page === 'badInvite'", timeout=20000)


DISH = {'name': 'Garlic green beans', 'short': 'Beans', 'serve': {'when': 'hot', 'why': 'Best straight from the pan'},
        'meta': [], 'notes': [], 'ingredients': [{'g': 'Beans', 'items': ['2 lb green beans']}], 'steps': [{'h': 'Cook', 'x': 'Blanch, then saute.'}],
        'tasks': [{'title': 'Trim beans', 'who': 'h', 'day': 0, 't': '15:00', 'dur': 15, 'for': 'Blanch beans', 'before': 10, 'steps': ['Trim 2 lb beans.']},
                  {'title': 'Blanch beans', 'who': 'mm', 'day': 0, 't': '16:00', 'dur': 8, 'after': [], 'uses': {'burner': 1}, 'steps': ['Boil 4 minutes.']},
                  {'title': 'Saute with garlic', 'who': 'mm', 'day': 0, 't': '16:30', 'dur': 10, 'after': ['Blanch beans'], 'uses': {'burner': 1}, 'active': True, 'steps': ['Saute.']}]}


def guest_reads_a_dish_and_sends_it_to_the_host(page):
    """Every write of adding a dish (the job, its input, claiming it, the result, the review) against the real rules.
    The Assistant is off in emulator mode, so the page reads with a stand-in that answers with DISH."""
    page.goto(f'{APP}#/join/ev1/{INVITE}')
    ready_on(page, '#/e/ev1')
    page.wait_for_function("S.view === 'landing'", timeout=10000)
    page.fill('#land-name', 'Casey')
    page.click('input[name=role][value=owner]')
    page.click('input[name=newdish]')
    page.click('[data-act=landContinue]')
    page.wait_for_function("S.view === 'addDish'", timeout=10000)
    page.evaluate("(dish) => { gemini = gemini || {M: {}}; window.getSample = async () => ({json: async () => dish}); render(); }", DISH)
    page.wait_for_selector('.dq input[type=url]', timeout=5000)
    page.fill('.dq input[type=url]', 'https://cooking.test/garlic-green-beans')
    page.click('[data-act=bulkRead]')
    page.wait_for_function("Object.values(S.jobs || {}).some(j => j.status === 'ready')", timeout=20000)
    uid = page.evaluate('AUTH.user.uid')
    jid = page.evaluate("Object.keys(S.jobs)[0]")
    job = get(f'events/ev1/jobs/{jid}')['fields']
    assert job['by']['stringValue'] == uid and job['runner']['stringValue'] == 'page', job
    assert get(f'events/ev1/jobs/{jid}/results/0'), 'no result was saved'
    page.evaluate("go('mine')")
    page.click('.jobcard [data-act=jobReview]')
    page.wait_for_function("S.view === 'bulkReview'", timeout=10000)
    page.click('[data-act=rvNext]')
    page.click('[data-act=rvAdd]')
    page.wait_for_function("!Object.keys(S.jobs || {}).length", timeout=10000)
    page.wait_for_timeout(1000)
    assert get(f'events/ev1/jobs/{jid}') is None, 'the job was not cleaned up'
    assert get(f'events/ev1/jobs/{jid}/inputs/0') is None, 'the job input was not cleaned up'
    subs = json.load(urllib.request.urlopen(urllib.request.Request(f'{FS}/events/ev1/submissions', headers={'Authorization': 'Bearer owner'})))
    names = [d['fields']['recipe']['mapValue']['fields']['name']['stringValue'] for d in subs.get('documents', [])]
    assert 'Garlic green beans' in names, names


def main():
    seed()
    serve()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        check('guest_joins_with_the_link', guest_joins_with_the_link, browser)
        check('guest_joins_with_the_link_on_a_laptop', guest_joins_with_the_link, browser, mobile=False)
        check('guest_comes_back_later', guest_comes_back_later, browser)
        check('stranger_is_kept_out', stranger_is_kept_out, browser)
        check('old_link_says_so', old_link_says_so, browser)
        check('guest_reads_a_dish_and_sends_it_to_the_host', guest_reads_a_dish_and_sends_it_to_the_host, browser)
        browser.close()
    for name, ok, why in results:
        print(('ok    ' if ok else 'FAIL  ') + name + ('' if ok else '\n      ' + why))
    sys.exit(0 if all(ok for _, ok, _ in results) else 1)


if __name__ == '__main__':
    main()
