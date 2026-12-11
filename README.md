# Cooking game plan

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
  Firebase AI Logic.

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

Setup: `pip install playwright==1.63.0 && python3 -m playwright install chromium`
