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
- `favicon.svg` is the app icon (a chef's hat), and `apple-touch-icon.png` the
  same hat at 180 px for iPhone home screens. Both pages link them.
- `demo/index.html` is the portfolio demo, served at `/thanksgiving/demo/`. It's
  the same app built with `src/demo/`: a pretend database kept in the visitor's
  browser tab, seeded with Thanksgiving so dinner is always two days from today,
  a pretend Assistant with prepared answers, and a small Demo bar. Each new
  tab opens on the Welcome page, where the visitor can pick the host, a helper or
  a dish owner. It never reaches Firebase or Gemini, and keeps its data apart from the real
  app's. Also built from `src/`; don't edit it by hand.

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
- Adding dishes makes a job, `events/<id>/jobs/<jid>`, with each dish's prompt
  and photos (`inputs/*`, `images/*`). The Assistant reads every dish at once and
  writes `results/*`. The server function in `functions/` does the reading when
  it's deployed (`config/features.serverReading`), so people can close the app;
  otherwise, or if the server doesn't pick a job up, the app reads it while it's
  open and carries on where it left off. Then the person reviews the dishes: who
  does each step, and when each dish is served (hot at dinner, made ahead, before
  or after dinner). `fitDishes` times them all together around the rest of the
  plan.
- Hosts can delete an event and guests can leave one. The privacy page
  (`#/privacy`) says what's kept and who sees it: keep it in step with the
  rules, and keep it free of contact details.
- `firestore.rules` enforces all of this. The data from before events
  (Thanksgiving 2026, at the top level) is read-only, so the host can move it
  into an event from their home page.

## Making a change

    python3 build.py        # rebuild index.html and demo/index.html from src/
    python3 run_tests.py    # check the build is current, then run every test

Commit `src/` and the rebuilt `index.html` and `demo/index.html` together. Every push runs the same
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
- `test_bulk.py`: adding several dishes, reading them in the background, the
  dashboard card and the review.
- `test_demo.py`: the portfolio demo opens on the Welcome page, lets visitors
  join as the host, a helper or a dish owner, stays on track, resets, answers with its pretend Assistant, and never reaches Firebase,
  Gemini or the real app's saved data.

`functions/test.mjs` tests the server's reading with a fake database and a fake
Gemini (`run_tests.py` runs it too; it needs only Node).

The fake database doesn't enforce access rules. Those are tested separately in
`rules/`, against the real Firestore emulator:

    cd rules && npm install && npm test     # needs Java 25 and Node 22

## What runs on GitHub

- **Checks** (every push): app tests, rules tests, the app against the
  emulators, and the server function loading with its packages. On `main`, once
  they pass, `firestore.rules` is published to Firebase if it changed
  (`.github/deploy_rules.py`, signed in as the deploy service account from the
  `FIREBASE_SERVICE_ACCOUNT` secret), then the server function is deployed if it
  changed (`.github/deploy_functions.py`, with the Gemini key from the
  `GEMINI_API_KEY` secret, which it keeps in Secret Manager).
- **Firebase access check** (by hand): proves the deploy account works, prints
  the live rules and lists its permissions. Changes nothing.

Setup: `pip install playwright==1.63.0 && python3 -m playwright install chromium`
