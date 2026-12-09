<p align="center">
  <img src="frontend/public/dar/dar-mark.svg" alt="Dar" width="200" />
</p>

# Dar

A self-hosted health record keeper for one family. Dar is a fork of [MediKeep](https://github.com/afairgiant/MediKeep), built with a React frontend and a FastAPI backend. It runs on a Synology NAS and is set up for UAE defaults: AED, DD/MM/YYYY dates and metric units. It is available in English and Arabic.

## What it does

- **Dar look:** a warm paper theme with an indigo accent, serif headings, and light and dark modes. Phones get a bottom tab bar.
- **Arabic and right-to-left:** the whole app switches layout, and PDF reports print in Arabic.
- **Family calendar:** every family member's visits on one month view, colour-coded per person.
- **Many lab reports at once:** import several lab PDFs together, including locked PDFs, which open with the patient's birth date. Lab trends line up across labs and units.
- **Vitals:** home blood sugar can be entered in mmol/L or mg/dL.
- **Passkeys and stay signed in.**

## Android app

The Android app (`app.dar.family`) wraps the same web app with Capacitor, so it works on a phone's home screen.

- **Offline:** records stay readable without a connection, and changes sync when the phone is back online. The sync page shows its status.
- **Medicine reminders:** shown as Android notifications, in the app's current language.
- **Health Connect:** sleep, steps and exercise are imported from Health Connect into the Activity page.
- **Sign-in:** the app can sign in with a key stored on the device.

## Synology and Docker

Dar runs in Docker on a Synology NAS. The step-by-step install, with backups and remote access, is in [`docker/synology/SYNOLOGY-SETUP.md`](docker/synology/SYNOLOGY-SETUP.md). In short, paste [`docker/synology/docker-compose.yml`](docker/synology/docker-compose.yml) into Container Manager, set `DB_PASSWORD` and `SECRET_KEY` in the environment, and open port `8005`.

The image is `ghcr.io/hemorocks/medikeep-family`. It is built from the `family` branch on a PC, not in GitHub Actions.

## Backup and restore

Backups are made from the Admin Dashboard. They are stored under `/app/backups`, which the Synology setup maps to a folder on the NAS. Keep that folder somewhere safe, so a restore is possible if something goes wrong.

## Branches

- `family` is the default branch and the one the NAS image is built from.
- `main` mirrors upstream MediKeep.
- [`FORK.md`](FORK.md) covers the fork rules, how upstream changes are synced in, and the family-only features in detail.
