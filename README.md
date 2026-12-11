# Sous Crew

A shared plan for cooking a big meal together: the host's timeline, helper jobs,
dish owners, live progress and an Assistant that turns recipes into steps.
Live at https://bethanythiele.github.io/thanksgiving/

## How it's put together

- `index.html` is the whole app in one file. GitHub Pages serves it as is.
  **Don't edit it by hand.** It's built from `src/`.
- `src/shell.html` is the page skeleton, `src/style.css` the styles,
  `src/data.js` the starting plan, and `src/app/*.js` the app itself, split by
  area. The app files share one scope and are joined in file-name order, so
  something a file needs while loading must come from a lower-numbered file.
- Shared data lives in Firebase (Firestore). The Assistant uses Gemini through
  Firebase AI Logic, with App Check (reCAPTCHA Enterprise) proving requests come
  from this site.

## Accounts, events and who can see what

- Hosts sign in with Google. Guests (helpers and dish owners) don't make an
  account: the app signs them in anonymously, and they join an event by opening
  its invite link.
- The address says what's open: `#/` is your events (or the welcome page),
  `#/e/<id>` an event, `#/join/<id>/<code>` an invite link.
- Each event's data is under `events/<id>/` in Firestore: `plan/current`,
  `tasks/*`, `people/*`, `submissions/*`, `chats/*`, `meta/rev`, plus
  `invites/*` (the invite links) and `members/*` (who joined through one).
  Inside an event the app's `db` is scoped to that folder.
- Only an event's owner adds or removes co-hosts, by the email they use with
  Google. The co-host accepts the invitation on their home page.
- Each person's Assistant requests are counted per day in `events/<id>/ai/<uid>`
  (200 for hosts, 30 for guests); the rules enforce the cap.
- Hosts can delete an event, guests can leave one, and a host can delete their
  account (which deletes the events they own). The privacy page (`#/privacy`)
  says what's kept and who sees it: keep it in step with the rules.
- `firestore.rules` enforces all of this. The data from before events
  (Thanksgiving 2026, at the top level) is read-only, so the host can move it
  into an event from their home page.

## Making a change

    python3 build.py        # rebuild index.html from src/
    python3 run_tests.py    # check the build is current, then run every test

Commit `src/` and the rebuilt `index.html` together. Every push runs the same
checks on GitHub (see the Checks tab).

## Tests

`tests/` loads the built page in Chromium with an in-memory stand-in for
Firebase (`tests/fake_firebase.js`) and a seeded dinner in progress:

- `test_logic.py`: conflict checks, equipment, upgrades of old saved plans, dates.
- `test_screens.py`: every screen and dialog, for each kind of person, on a
  laptop and a phone. No JavaScript errors, no sideways scrolling.
- `test_flows.py`: things people do, clicked through.
- `test_accounts.py`: signing in, events, invite links, co-hosts, and moving
  the old Thanksgiving plan into an event.

The fake database doesn't enforce access rules. Those are tested separately in
`rules/`, against the real Firestore emulator:

    cd rules && npm install && npm test     # needs Java 21 and Node 22

## What runs on GitHub

- **Checks** (every push): app tests, then rules tests. On `main`, once both
  pass, `firestore.rules` is published to Firebase if it changed
  (`.github/deploy_rules.py`, signed in as the deploy service account from the
  `FIREBASE_SERVICE_ACCOUNT` secret).
- **Firebase access check** (by hand): proves the deploy account works, prints
  the live rules and lists its permissions. Changes nothing.

Setup: `pip install playwright==1.63.0 && python3 -m playwright install chromium`
