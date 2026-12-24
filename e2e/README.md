# HitBit end-to-end suite (Audit check 36)

A real, saved, re-runnable E2E suite: it drives the actual app UI
in a real Chromium at a phone viewport (390×844, touch), the way a
user does, against the app's real server actions. It exists to
close Audit check 36 (gate N2) and stays in the tree as a
permanent suite, alongside the #34/#35 harness suites in
`server/src/*.test.ts`.

## Run it

```sh
bun run test:e2e
```

Exit code 0 only when every flow passes AND the post-run data
hygiene check passes. Every run overwrites `last-run.json`
(machine-readable) and `LAST-RUN.md` (the human record) in this
directory; a failing flow also drops a screenshot in `failures/`.

## The flows

1. **Entry chooser → HIT → Dashboard renders** — both doors show;
   entering HIT lands on the Dashboard with its greeting and
   stocked sections.
2. **HIT add item with an EMPTY barcode** — the barcode field is
   left blank on purpose (barcode is optional; this regressed
   once for a real user). The item must appear, and the flow then
   deletes its own test item through the UI.
3. **BIT count round on a throwaway sample business** — creates
   "The Daily Scoop" through the Quick Intake with three test
   items, counts them 5 / 3 / 2 in Inventory Checks, finishes the
   round, and asserts the finish summary, the variance lines, and
   the landed on-hand counts. **Never run a count round on TFS or
   Ed's**: finishing writes counts back as on-hand with no undo.
4. **BIT Diagnostics** — headline counts and the Data health
   section render on the sample business, and the data-health
   sweep runs and reports.
5. **BIT help chat** — asks "How do I log waste?" and asserts the
   curated KB answer (the waste log lives in the Inventory tab)
   renders with its steps.
6. **BIT Analytics in SAMPLE mode** — on Ed's, toggles "View
   12-month sample" and asserts the simulated dataset and charts
   render, then toggles back to live data. Read-only; live
   analytics data is never touched.
7. **Account deletion reachability** — Settings → App → Delete
   account opens the explanation page (real counts, permanence
   warning), Continue opens the type-DELETE step, a partial
   "DELET" leaves the final button disabled, and the flow backs
   out through Cancel. **It never types the full word and never
   taps the final button.**

## Determinism rules

- No hard-coded calendar dates or weekday names, ever. "Today" is
  whatever the app reports at runtime; the suite never selects a
  calendar cell by name. (The first attempt at this suite, Dec 16,
  died on a hard-coded `calendar day "Wednesday, December 16,
  2026"` selector and never completed a run.)
- Selectors are roles / labels / text the app actually ships.
- Waits are on UI state via Playwright auto-waiting, not sleeps.

## Data hygiene

- Setup pre-clean removes any leftover sample business and any
  leftover HIT test item from an interrupted earlier run, so the
  suite is safe to re-run after a crash.
- The sample business is removed after the flows through the
  app's own `removeDailyScoopBusiness` action — the shipped
  removal path for that exact business, which deletes every row
  keyed to it. There is no in-app delete for a business; this
  action is why the suite's sample carries that name.
- Before and after the run, the harness reads the account
  summary (the same `getDeleteAccountSummary` read the Delete
  account screen uses) and requires Derek's live data to be
  exactly: **2 businesses, 531 BIT items (TFS 485 + Ed's 46),
  75 HIT items, 34 meals, 6 backups, 8 receipt scans, role
  Primary** — identical to the baseline taken at the start.

## Reaching the app (transport)

- `HITBIT_E2E_BASE_URL` set → the suite navigates to that base
  URL and calls its `./actions` endpoint directly. Use this
  against any running instance of the app.
- Unset (Muse sandbox) → the app is served by the platform
  daemon over a unix socket (`HITBIT_E2E_SOCKET`, default
  `/run/hatch/sandbox-api/api.sock`). The page is loaded under a
  reserved `.invalid` origin and every request is forwarded to
  the socket — the same transport the platform's own audit uses,
  because this Chromium build refuses plain loopback navigation.
  Third-party requests (webfonts) are blocked in this mode; the
  app must, and does, work without them.
- Chromium: `HITBIT_E2E_CHROMIUM` overrides the executable;
  otherwise the Muse browser build is used when present, else
  playwright-core's default. The WebGL policy flags the Muse
  build needs are added automatically when its policy file
  exists.

## Files

- `run.ts` — the seven flows, the runner, hygiene verification,
  and the report writers.
- `harness.ts` — transport, browser launch, the harness-only API
  client (summary reads + sample removal), and the assertion
  collector.
- `last-run.json` / `LAST-RUN.md` — the record of the most
  recent full run.
