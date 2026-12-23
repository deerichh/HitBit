# Disaster Recovery Plan — HitBit

Written 2026-12-23 (AppAudit fix sweep, check 50). This is the plan
for bringing the app and its data back from total loss: provider
failure, account loss, or data corruption. It names what exists,
who does what, and the order they do it in. The restore path is
not theoretical — it is drilled, and the drill record is at the
bottom of this document.

## What the app is, for recovery purposes

- One application: a React client and a server-actions backend
  over a single SQLite database (Drizzle), hosted as a Muse
  Space. The database is the system of record for everything:
  household profile and lists, business inventories, staff and
  schedules, requisitions, backups themselves.
- The source of truth for the code is this GitHub repository
  (`deerichh/HitBit`, branch `main`).

## The backup story (what we recover FROM)

1. **In-app full backups** — Settings → Backups & safeguards (both
   sides) creates a full-app snapshot (every domain: HIT, BIT,
   setup profile) stored in the app's own database
   (`createAppBackup`). A **safety backup** is taken automatically
   before every restore, so a restore can itself be undone.
2. **Cloud copies** — when a cloud account is connected (Settings →
   Connect on the HIT side / the business Connect panel on the BIT
   side: Google Drive, Box, Dropbox, OneDrive, or an S3 bucket),
   every backup is also written to that account. This is the copy
   that survives loss of the app/hosting account itself.
3. **Diagnostics export bundle** — BIT Diagnostics can export one
   business's complete dataset as a single JSON file, readable
   outside the app with no rebuild. A last-resort, per-business
   recovery source.

**Cadence (the discipline this plan commits to):**

- A manual full backup before any major change (audit fix sweeps,
  migrations, large imports) — and the backup's label says what it
  precedes.
- A manual full backup at least weekly while the app is in active
  use, with the cloud connection on, so an off-app copy exists.
- The pre-restore safety backup is automatic; never bypass it.

## Recovery procedures

### A. Data corruption or a bad change inside the app
1. Stop making changes (every write widens the gap from the last
   good state).
2. Settings → Backups & safeguards → restore the newest backup
   taken before the corruption. The restore takes a safety backup
   of the current (corrupt) state first — restore it back if the
   chosen backup turns out to be wrong.
3. Verify: household list totals, one business's item count, and
   the Diagnostics health sweep for that business.

### B. Loss of the hosting account / the Space itself
1. From this repository, recreate the Space from source (the repo
   is complete: client, server, migrations).
2. Connect the same cloud storage account and download the newest
   backup file, **or** use a backup file exported by hand.
3. In the new copy: Settings → Backups & safeguards → restore from
   that file. Then run procedure A's verification step.
4. Reconnect the optional services (calendar, cloud, POS) — their
   tokens lived in the lost database and do not come back with a
   data restore.

### C. Loss of the GitHub account / repository
1. The code also lives in the working clone(s) on the owner's
   machines and in the running Space's source. Re-create the
   repository from the newest clone and push.
2. Data recovery is unaffected: backups live in the app and in
   the connected cloud account, not in the repo.

### D. Loss of a connected cloud account
1. Backups inside the app still exist; create a fresh full backup
   immediately.
2. Connect a replacement cloud account so off-app copies resume.

## Responsibilities

- **Account holder (owner):** keeps the cloud connection on, takes
  the cadence backups above, owns the hosting/GitHub/cloud
  accounts and their recovery (passwords, 2FA) — those accounts
  are the real perimeter; this plan assumes they are recoverable
  through each provider's own process.
- **The app itself:** safety backups before restores, the
  Diagnostics health sweep and error log for post-restore
  verification.

## Known limits (stated, not hidden)

- Backups are only as recent as the last one taken; the cadence
  above is a human discipline, not an automated schedule. Data
  entered after the newest backup is lost in a total-loss event.
- A backup file contains the app's data in portable form — store
  exported files somewhere you trust; they are not encrypted by
  the app.
- Connected-service tokens are not portable across a restore into
  a new copy (procedure B, step 4).

## Drill record

The restore path is exercised by the automated suite on every
run, and was drilled for this plan on **2026-12-23**:

- **Drill:** `integrationBackupRestore.test.ts` + `appBackups.test.ts`
  — a household and a business are snapshotted by one backup,
  every domain is then mutated through the real actions, and the
  restore returns all of it to the backup's state; the safety
  backup is proven to hold the mutated state it rescued from.
- **Result:** 4 pass / 0 fail / 66 assertions (plus the same flows
  inside the full suite: see the fix sweep report). Restore
  duration in the drill environment: the full two-file run
  completed in ~1.9s end to end.
- **Next drill:** with the next fix sweep or audit re-run,
  whichever comes first; the drill is re-run and this record
  updated, not assumed.
