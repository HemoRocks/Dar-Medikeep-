# MediKeep, family edition

This is a personal fork of [afairgiant/MediKeep](https://github.com/afairgiant/MediKeep),
self-hosted on a Synology NAS. Upstream's own docs (README, wiki) still apply;
this file only covers what is different about the fork.

## Branches

| Branch   | What it is |
|----------|------------|
| `main`   | Exact mirror of upstream `main`. Never commit here. |
| `family` | Default branch. `main` plus our personal changes. The NAS image is built from here. |

Work for something we may contribute upstream (for example Arabic/RTL) goes on a
short-lived branch cut from `main`, so the upstream PR contains no family-only
changes. It is merged into `family` too, so we can use it before upstream does.

## Staying in sync with upstream

- **Automatic:** the *Family sync upstream* workflow runs at 06:00 Dubai time on the 1st of each month (run it by hand from the Actions tab any time).
  It fast-forwards `main` to upstream and opens a PR `main -> family` when there
  is something new. Review and merge it with a **merge commit** (not squash).
  You can also run it any time from the Actions tab.
- **Manual / conflicts:** run `./scripts/family/sync-upstream.ps1 -Push` locally.
  It stops and lists files if there are conflicts.
- **SYNC_TOKEN:** GitHub's built-in token cannot push commits that touch
  `.github/workflows/`. If the sync fails with a push error, create a
  fine-grained personal access token for this repo only with *Contents*,
  *Workflows* and *Pull requests* set to read & write, and save it as the
  repository secret `SYNC_TOKEN`.

## Rules that keep syncing painless

1. **Prefer new files over editing upstream files.** Fork-only files are named
   `family-*` or live under `*/family/` (workflows, compose override, scripts).
2. **Configuration over code.** Use environment variables and the compose
   override before touching source.
3. **Database changes only as new Alembic migrations** in
   `alembic/migrations/versions/`, with a filename containing `family`.
   Never edit an upstream migration. When upstream later adds its own migration,
   Alembic will report two heads; fix it with
   `alembic -c alembic/alembic.ini merge heads -m "family merge heads"`.
4. When an upstream file must change, keep the edit small and mark it with a
   `FAMILY:` comment so conflicts are easy to spot.

## Dar branding and theme

- The app name comes from `VITE_NAME` in `frontend/.env.production`. Translation
  strings that say "MediKeep" are rewritten at runtime by
  `frontend/src/family/brand.ts`, so no locale files are edited.
- The "Dar" look (spec v3: warm paper, indigo accent, serif display type,
  light and dark) lives in `frontend/src/family/theme.js` (extends upstream's
  Mantine theme) and `frontend/src/family/dar.css` (CSS layered on top of
  upstream styles, `--dar-*` tokens, dark overrides on `[data-theme='dark']`).
  Fonts are self-hosted through `@fontsource` packages, imported in
  `frontend/src/family/dar.js`. Upstream's light/dark toggle is reused.
- Logo files are in `frontend/public/dar/` (doorway mark, dark mark, app icon,
  favicon, PNG sizes). Upstream's heart logo is swapped in CSS, so upstream's
  image files are untouched.
- Phones get a bottom tab bar (`frontend/src/family/BottomTabBar.jsx`); "More"
  opens upstream's navigation drawer.
- The page footer (copyright, GitHub and Sponsor links) is not shown:
  `App.jsx` no longer renders upstream's `Footer`.
- Phone layout (`dar.css`, "Phones: fit the screen"): 17px text in every
  field (iPhones zoom in on anything smaller), 52px fields, forms as
  full-width sheets, long page titles shrink, wide tables scroll in place,
  settings rows stack, list filters stack (`MantineFilters.jsx` got a
  `dar-filters` class). `components/admin/AdminLayout.css` had bare
  `button`, `table`, `h1` and `*` rules that leaked into the whole app after
  the admin pages loaded (tiny buttons on phones); they are scoped to
  `.admin-layout`, marked FAMILY. Worth offering upstream.
- Upstream files touched, each with a `FAMILY` marker: `App.jsx` (theme import),
  `index.jsx` (brand + CSS import), `App.jsx` (bottom tab bar), `Login.jsx`, `ForceChangePassword.tsx`,
  `Dashboard.jsx`, `Footer.tsx` (app name), plus `index.html` and
  `public/manifest.json` (name and colours for the phone home screen).

## Family calendar

`/calendar` (menu and dashboard tile) shows every family member's visits on
one month calendar, colour-coded per person. Appointments are ordinary
MediKeep visits, so notes and links to lab results, treatments, procedures,
medications etc. come from the visit itself; no database changes. Code:
`frontend/src/family/calendar/`. Family-only strings live in the `family`
i18n namespace in `frontend/src/family/i18n.ts`.

## Arabic and right-to-left

Built on `feat/arabic-rtl` (cut from upstream `main`, so it can be offered
upstream as a PR) and merged into `family`. It adds:

- `ar` as a language, with every namespace translated in
  `frontend/public/locales/ar/`. Layout flips through Mantine's
  DirectionProvider and CSS logical properties (`inset-inline-*`,
  `margin-inline-*`); side drawers use `LogicalDrawer`.
- Arabic PDF reports: `app/services/report_rtl.py` joins letters
  (arabic-reshaper) and reorders lines (python-bidi), mirrors tables and
  page headers. It switches on per report via a ContextVar, so other
  languages are untouched. The image installs `fonts-dejavu-core`, whose
  DejaVu Sans has the Arabic glyphs.
- Family-only strings get their Arabic in `frontend/src/family/i18n.ts`.

Dates in Arabic follow dayjs's `ar` locale, which uses Arabic-Indic digits
in some formats.

## Docker image

Images are built and pushed from the PC, not GitHub Actions (the free
Actions minutes ran out). With Docker Desktop running, from the repo root:

```powershell
.\scriptsamilyuild-image.ps1          # build, then push latest and sha-<commit>
.\scriptsamilyuild-image.ps1 -NoPush  # build only
```

Pushing uses the GitHub CLI's login; it needs the `write:packages` scope once:
`gh auth refresh -s write:packages`. The *Family image* workflow still exists
but only runs when started by hand (Actions > Family image > Run workflow).
Upstream's own workflows are disabled in this fork so they don't run or email.

The package is private by default. Either make it public
(GitHub > Packages > medikeep-family > Package settings > Change visibility), or
log the NAS in once with a classic PAT that has `read:packages`:

```sh
docker login ghcr.io -u HemoRocks
```

## Running on the Synology NAS

The simplest route is `docker/synology/`: a single compose file to paste into
Container Manager, plus `SYNOLOGY-SETUP.md` with the step-by-step install,
backups and remote access. The two-file route below also works.

Copy `docker/docker-compose.yml`, `docker/docker-compose.family.yml` and a
`.env` file to a folder on the NAS (for example `/volume1/docker/medikeep`), then:

```sh
docker compose -f docker-compose.yml -f docker-compose.family.yml pull
docker compose -f docker-compose.yml -f docker-compose.family.yml up -d
```

In Container Manager, create a Project from that folder and point it at the
same two files. The override switches the image to the family build and sets
`TZ` to `Asia/Dubai`. The app is on port `8005` unless `APP_PORT` says otherwise.

Minimum `.env`:

```env
DB_PASSWORD=change-me
SECRET_KEY=a-long-random-string
```

Pin a specific build with `MEDIKEEP_TAG=sha-abc1234` in `.env` to roll back.

## UAE defaults

- New users start with metric units (kg, cm, °C) and DD/MM/YYYY dates
  (`app/family/regional_defaults.py`; override with `FAMILY_UNIT_SYSTEM` and
  `FAMILY_DATE_FORMAT`). The migration `..._family_uae_units_and_dates.py`
  moved existing users over once. Settings still let anyone change it.
- Money shows in AED (`VITE_CURRENCY` in `frontend/.env.production`).
- Lab result units are kept exactly as typed from the lab's report.
- Home blood sugar can be typed in mmol/L or mg/dL (switch under the field,
  remembered per device, mmol/L first). It is still stored in mg/dL;
  `frontend/src/family/glucose.js` converts, and screens and PDFs show both.

## Locked clinic PDFs

`app/family/pdf_unlock.py` runs on every file upload. A locked PDF is opened
with the patient's birth date as DDMMYYYY; if that fails the app asks for the
password (`frontend/src/family/pdfPassword.js`) and sends the file again. The
unlocked copy is stored; the password is never stored or logged. The lab
report reader (Quick PDF Import, `/lab-results/{id}/ocr-parse`) does the same
before reading the text. The image also has Arabic OCR (`OCR_LANGUAGES=eng+ara`
in `docker/Dockerfile`) for bilingual scanned reports.

## UAE hospital lab reports

`app/family/uae_lab_parser.py` reads reports laid out as
"Test / Result / Flag / Units / Ref. Range / Method" (Medcare and similar UAE
hospital lab systems). It skips the hospital and patient header repeated on
every page, joins names that wrap onto a second line, ignores the Method
column, keeps "<2.04" style results with their unit and range, and turns
"103/µL" into x10E3/uL. It is added to the upstream parser registry on first
use (`app/services/lab_parsers/__init__.py`, marked FAMILY) and asks for
layout text with tighter word spacing (`layout_x_tolerance`), because these
PDFs set words so close that the default reads "TOTALPROTEIN".

## Many lab reports at once, and lab trends

- **Reading** (`app/family/lab_reader.py`): Medcare reports go to the parser
  above; everything else (GMC, NMC and other table layouts) to
  `generic_lab_parser.py`, which keeps each page's own collection date. Pages
  whose results are pictures (scans, or GMC's image-only results) are read
  with OCR (Tesseract, only inside the Docker image). Lines from a report's
  notes ("Note:-", "Deficiency:") are dropped. The upstream Quick PDF Import
  uses the same reader (`pdf_text_extraction_service.py`, FAMILY).
- **Names and units** (`lab_names.py`): labs' names map to the test library
  (bracketed short forms, British spellings, "Bilirubin, Total", urine
  dipstick lines), and values convert between units so trends line up across
  labs. Tests our labs report that upstream's library lacks are in
  `shared/data/family_test_library.json`, merged by
  `app/services/test_library_loader.py` and
  `frontend/src/constants/testLibrary.ts` (both FAMILY).
- **Bulk import** (`lab_import.py`, `/family/lab-import/read` and `/save`;
  page `/lab-results/import`): one entry per test date, duplicates (in the
  batch or already saved) start unticked, a report whose name, birth date or
  age fits another family member is flagged and set to them
  (`lab_identity.py`). Nothing is saved before the review; the PDF is attached
  to each saved result.
- **Trends** (`lab_analysis.py`, `/family/lab-import/insights/{patient}`;
  page `/lab-results/insights`): out-of-range now, newly out, back in range,
  still out, a chart per test with the normal range shaded, and a summary per
  report. Both pages are linked from Lab Results.
- Tests use made-up reports only (`tests/test_family_lab_import.py`). Real
  reports stay out of git; `tests/test_zz_private_samples.py` (git-ignored)
  runs them from a local folder.

## Apple Health and Samsung Health

Neither has a web API; their data stays on the phone. Both can export it, and
the import page takes the export (`app/family/health_import.py`,
`/family/health-import/read` and `/save`, linked from Vitals):

- Apple Health: Health app, profile picture, Export All Health Data, then
  share export.zip to Dar (or pick it on the import page).
- Samsung Health: Settings, Download personal data; zip the folder it makes,
  or pick its CSV files.

Blood pressure and glucose come in reading by reading; weight, height, BMI,
resting heart rate, oxygen, breathing rate and temperature as one row a day.
Rows already imported (same source and time) are skipped. Live sync would need
a native app (HealthKit, Health Connect).

## Share to Dar

`frontend/public/manifest.json` has a `share_target`, so an installed Dar
appears in Android's share sheet for PDFs, zips, CSV and XML. The service
worker keeps the shared files and opens the import page, which picks them up
(`frontend/src/family/labs/sharedFiles.js`); `app/family/share_target.py`
catches the first share before the service worker runs. iPhone Safari does
not support share targets; on iPhone use the import page's file picker.

## Phone home screen

`frontend/src/family/InstallPrompt.jsx` offers to save Dar to the home screen
on the dashboard (phones only, hidden for 30 days after "Not now"). A real
install button needs HTTPS; over plain http it explains the browser menu steps.

## Passkeys and staying signed in

- `app/family/passkeys.py` (+ `passkey_models.py`, migration `a7c3d9e1b5f2`)
  adds passkey sign-in with py_webauthn. Passkeys are discoverable, so the
  sign-in page offers them in the username box (`autocomplete="username
  webauthn"`) or with a button (`frontend/src/family/LoginExtras.jsx`). They
  are added in Settings > Security (`family/PasskeySettings.jsx`). The
  relying party comes from `FAMILY_WEBAUTHN_RP_ID` / `FAMILY_WEBAUTHN_ORIGINS`,
  or from the browser's address when it matches the request's host.
- `app/family/session_renewal.py`: sessions last `FAMILY_STAY_SIGNED_IN_DAYS`
  (30) and the cookie is renewed past half its life. `0` restores upstream's
  lifetimes (the test suite sets that in `tests/conftest.py`). The sign-in
  page has "Keep me signed in" (on by default); when it is off, the upstream
  inactivity sign-out applies.
- Password fields carry `autocomplete` hints so password managers fill them.

## App-styled dialogs and dropdowns

No native `window.confirm`, `<select>` or date inputs: use
`family/confirmDialog.js` (`if (!(await confirmDialog(text))) return;`),
`family/DarSelect.jsx` for selects, and Mantine date pickers. Under vitest
`confirmDialog` falls back to `window.confirm`, so upstream tests that stub it
still work.
