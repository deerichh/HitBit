# Review Notes — HitBit

For the store reviewer. Written 2026-12-23 (AppAudit fix sweep,
checks 58/71). Everything below can be done with the demo data the
app loads itself — no real business data, no external accounts,
and no purchase is involved anywhere in this app.

## What the app does

HitBit is an inventory tracker with two sides:

- **HIT (household):** a household's grocery/inventory lists —
  shopping list, stock counts, meal planning, recipes, receipt
  scans, price watching.
- **BIT (business):** a small business's stock — inventory counts,
  freezer/temperature checks, staff and scheduling, requisitions
  and supplier order emails, point-of-sale sync, production and
  waste logs, diagnostics.

## How to sign in

Sign in with the platform account provided for this review. The
app itself has no separate password: within the app, an account
holder works as the **Primary** role; businesses can invite team
members in Connected / employee roles from the Staff tab.

## The reviewer demo (fastest path to everything)

1. On first launch the app asks a short household questionnaire —
   answer it with anything (it only seeds starter list items), or
   skip straight to step 2 if the app is already set up.
2. Open **Settings** (gear icon) → **App** → **Load reviewer demo
   data**. This is idempotent — tapping it again changes nothing.
   It:
   - completes the household setup with clearly-labelled demo
     answers, if no setup exists yet (an existing setup is never
     overwritten);
   - creates a sample business named **Reviewer Demo Store** on
     the BIT side, with seeded items (Pantry / Dairy / Produce),
     one sample supplier, and sample staff roles (Manager, Stock
     Clerk) — all labelled sample data.
3. Switch sides any time from Settings → App → **Switch to BIT /
   Switch to HIT**, or from the entry doors.

## Where the features live

**Household (HIT) side**

- Bottom tabs: Dashboard, Shopping List, HIT List (inventory),
  Meal Planner.
- Meal Planner: meal ideas, recipe swipe, recipe import (paste a
  recipe page URL), calendar clash check (needs a Google Calendar
  connection — optional, off by default).
- Shopping List: check-off, purchased recording, sale Refresh
  (searches store flyers — needs network), out-of-stock scans.
- Add Item (HIT List): manual entry, or barcode scan (camera) —
  the barcode is looked up in the Open Food Facts / Open Products
  Facts libraries.
- Receipt scan: from the HIT List / Shopping flows — photographs
  a receipt and files the records it reads.

**Business (BIT) side** (open the Reviewer Demo Store)

- Tabs: Dashboard, Inventory, Checks (incl. freezer checks),
  Requisitions, Staff & Scheduling, Suppliers, Analytics,
  Diagnostics.
- Inventory: counts, count rounds, import manifest, add section.
- Requisitions: build a requisition and open the order email in
  your own mail app (the app does not send mail itself).
- Staff: employee profiles, availability, shift scheduling and
  swap requests, employee chat.
- Suppliers: supplier profiles; POS connection (Square / Toast)
  is optional and off until a business connects its own account.
- Diagnostics (Primary role): data-health sweep, activity & error
  log, the **App status & error log** panel (the app's own error
  reporting — the "Send test error" button demonstrates it), and
  the full-dataset export bundle.

**Both sides**

- Settings → Backups & safeguards: full-app backups and restores.
- Settings → App: **Privacy Policy** (including the privacy
  label), **Terms of Service**, and the reviewer demo loader.
- Settings → Connect: optional connections (Google Calendar,
  Gmail connection check, cloud backup storage). All are off
  until the account holder connects them; none is needed to
  review the app.

## Things a reviewer should know

- **No purchases.** This version has no in-app purchases,
  subscriptions or paid content, and no advertising.
- **No tracking.** The app does not track users across other
  apps or websites and contains no third-party analytics. The
  Privacy Policy page in Settings carries the full declaration
  and the privacy label.
- **Optional connections stay off.** POS, cloud storage,
  calendar and Gmail features do nothing until the account
  holder connects their own accounts; the demo needs none of
  them.
- **Demo data is labelled.** The sample business and its staff
  are marked as samples everywhere they appear; loading the demo
  never touches real data.
- **Data removal:** individual records and backups can be
  deleted inside the app. The app creates no accounts of its
  own (sign-in is the platform's); removing everything is done
  by deleting the app and its database from the platform
  account. There is no separate in-app account-deletion button
  in this version.
