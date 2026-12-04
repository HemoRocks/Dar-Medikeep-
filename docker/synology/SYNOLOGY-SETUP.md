# Installing Family Health on the Synology NAS

This sets up Family Health on the DS425+ with Container Manager. It takes
about 15 minutes. You need the DSM admin account and the file
`docker-compose.yml` that sits next to this guide.

## 1. Install Container Manager

1. Open **Package Center**, search for **Container Manager** and install it.
2. Open it once so it finishes setting up.

## 2. Create the folders

1. Open **File Station**. Go to the `docker` shared folder. Container Manager
   creates it; if it's missing, create a shared folder named `docker` in
   **Control Panel > Shared Folder**.
2. Inside `docker`, create a folder `medikeep`. Inside that, create four
   folders:
   - `db` (the database)
   - `uploads` (files you attach to records)
   - `backups` (the app's backups)
   - `logs`
3. Check your user number. The compose file assumes `PUID: 1026`, which is
   the first admin account DSM creates. To confirm, turn on SSH in **Control
   Panel > Terminal & SNMP**, connect with `ssh <your-user>@192.168.1.168` and
   run `id`. If `uid` isn't 1026, put your number in `PUID`. Leave `PGID` at
   1026. Don't set it to 100, because the image already uses that group
   number and the app won't start. You can turn SSH off again afterwards.

## 3. Make your two secrets

You need a database password and a secret key. Generate both on the PC in
PowerShell:

```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 32 | ForEach-Object {[char]$_})
```

Run it once for the database password (32 characters). Then build the secret
key from two runs pasted together (64 characters). Save both in your password
manager. You'll need the database password again if you ever restore a
backup, and changing the secret key later signs everyone out.

## 4. Create the project

1. In **Container Manager**, go to **Project > Create**.
2. **Project name:** `familyhealth`.
3. **Path:** pick `docker/medikeep`.
4. **Source:** choose **Create docker-compose.yml** and paste the whole
   compose file.
5. Replace the placeholders:
   - `CHANGE_ME_DB_PASSWORD` appears **twice**. Put the same database
     password in both places.
   - `CHANGE_ME_SECRET_KEY` gets the secret key.
6. Click **Next**. Skip the Web Station portal option, then click **Done**.
   Container Manager pulls the images and starts both containers. The first
   start takes a few minutes while the database is created.

When both containers show as running (green) under **Container**, open
`http://192.168.1.168:8005` in a browser.

## 5. First sign-in

1. Sign in as `admin`. The first-time password is `admin123`.
2. The app makes you choose a new password straight away. Pick a strong one
   and store it in your password manager.
3. Under **Settings**, set the language (English or العربية) and the date
   format.
4. Create an account for each family member who will sign in, and add the
   people whose records you'll keep (kids, parents) as patients.

## 6. Back up

The app writes its own backups into `docker/medikeep/backups`. Copy that
folder off the NAS so a disk failure doesn't take everything:

1. Install **Hyper Backup** from Package Center.
2. **Create > Data backup task.** Choose a destination: a USB drive, another
   NAS, or a cloud such as Synology C2.
3. Select the `docker/medikeep/backups` and `docker/medikeep/uploads` folders.
   Don't select `db`: the live database files can't be copied safely while
   the app is running, and the app's backups already contain the database.
4. Schedule it daily, keep several versions, and turn on client-side
   encryption. This is medical data.
5. In the app, open **Admin > Backups** and set up a scheduled backup so new
   files keep landing in that folder. Do one restore test after a week.

## 7. Open it from outside the house (optional)

Don't forward port 8005 on the router, and don't use QuickConnect for it.
Use a VPN so the app is never exposed to the internet.

**Tailscale (easiest):**

1. Install **Tailscale** from Package Center and sign in.
2. Install the Tailscale app on each phone and laptop with the same account.
3. From anywhere, open `http://<NAS Tailscale name or 100.x address>:8005`.
   The NAS's Tailscale address is shown in the Tailscale app.

### Secure address (https) so phones can install the app

Phones only offer **Install app** on an https address. Tailscale gives the NAS
one for free, with a real certificate:

1. On https://login.tailscale.com/admin/dns turn on **MagicDNS**, then under
   **HTTPS Certificates** click **Enable HTTPS**.
2. Turn on SSH on the NAS (**Control Panel > Terminal & SNMP**) and connect
   from the PC: `ssh <your-user>@192.168.1.168`.
3. Run:

   ```
   sudo /var/packages/Tailscale/target/bin/tailscale serve --bg 8005
   ```

   It prints the new address, like `https://<nas-name>.<tailnet>.ts.net`.
   This setting survives restarts. You can turn SSH off again.
4. On each phone, install the Tailscale app, sign in with the same account
   and keep it connected. Open the https address in Chrome (Android) or
   Safari (iPhone); the app now offers to install.

### Passkeys (Face ID / fingerprint sign-in)

Passkeys only work on the https address. In the project's YAML put that
address in `FAMILY_WEBAUTHN_RP_ID` (just the name, like
`<nas-name>.<tailnet>.ts.net`) and in `FAMILY_WEBAUTHN_ORIGINS` (with
`https://` in front), then **Stop** and **Build** the project. Each person
then opens **Settings > Security > Add a passkey on this device** once on
each phone or laptop. On the sign-in page the phone offers the passkey in
the username box, or under **Sign in with a passkey**.

A passkey belongs to the address it was made on: if the https address ever
changes, add the passkeys again.

The old `http://192.168.1.168:8005` address keeps working at home (with a
password; passkeys need https). To undo:
`sudo /var/packages/Tailscale/target/bin/tailscale serve --https=443 off`.

**Or Synology VPN Server:** install **VPN Server**, enable WireGuard or
OpenVPN, and forward only the VPN port on the router.

## Updating

When a new version is built, open **Container Manager > Project >
familyhealth** and choose **Action > Stop**, then **Action > Build**. The
compose file has `pull_policy: always`, so Build downloads the newest image
first. Data stays in the folders.

If the app still looks the same afterwards (or your project was created
before `pull_policy: always` was added), force a fresh download:

1. **Project > familyhealth > Action > Stop.**
2. **Image**, select `ghcr.io/hemorocks/medikeep-family`, click **Delete**.
   Only the downloaded program is removed; your records are in the folders.
3. **Project > familyhealth > Action > Build.** With the image gone it has to
   download the new one.
4. Reload the page in the browser.

To go back to an earlier build, change `:latest` in the compose file to a
`:sha-xxxxxxx` tag from
`https://github.com/HemoRocks/MediKeep/pkgs/container/medikeep-family`.
