// Drizzle schema for this space.
//
// Shopping List tab:
//   list_items    — one row per Shopping List row. The app's own
//                   database is the system of record (the Google
//                   Sheet was retired — see sheet_retirement below);
//                   saveList replaces these wholesale when the list
//                   is rewritten, and the on-demand sale search
//                   updates rows in place.
//   list_meta     — single-row metadata: the list's "Updated …" stamp
//                   and when the last update landed.
//   checked_items — local check-off state (items the user has purchased),
//                   keyed by section + item so it survives refreshes.
//                   The row carries a checked flag rather than being
//                   deleted on un-check, so restocked_at — set when
//                   that item's on-row "Purchased" button has been
//                   confirmed (its −/+ counter quantity recorded as
//                   a pending stock adjustment) — survives an
//                   un-check / re-check within the same list: a
//                   confirmed item shows "Purchased ✓" again when
//                   re-checked and can't be recorded twice. Rows are
//                   still pruned by saveList when an item leaves the
//                   list, so a new list cycle starts unconfirmed.
//
// HIT List tab:
//   hit_items     — one row per household inventory item
//                   (Category | Item Name | Stock | Store, plus the
//                   item's formal product name / SKU once set). This
//                   table IS the inventory: the app's database is the
//                   authority since the Google Sheet was retired
//                   (see sheet_retirement), and every stock change
//                   writes the count here directly.
//   hit_meta      — single-row metadata: when the inventory last
//                   changed. The Meal Planner tab reads its protein
//                   stock from hit_items, so one inventory feeds both.
//   hit_added_items — items added in the app. They merge into
//                   getHitList alongside hit_items and carry the
//                   formal product name / SKU the user typed and the
//                   automatic Flipp/website price check results
//                   (price_check_started_at stamps when the current
//                   check began; getHitList fails a check still
//                   pending ten minutes later — its task never
//                   reported back). The synced_at column is a
//                   leftover of the retired app-to-app sync bridge
//                   and is no longer read or written with meaning.
//
// Meal Planner tab (ported from the standalone Meal Planner app):
//   meals / meal_proteins / meal_ingredients / picks / meal_matches /
//   shopping_flags — meal ideas with protein option groups (options
//   inside a group are interchangeable; a meal needs one in-stock
//   option per group), structured ingredient lists (quantities for 2
//   people), picks per calendar date, same-meal match records for the
//   heart popup, and proteins flagged for shopping. Every meal idea
//   and every pick carries a meal type — "breakfast", "lunch",
//   "dinner", or "snack" (meals.meal_type / picks.meal_type). A day
//   can hold up to 5 picks in any mix of types (enforced in setPick);
//   several picks may share a type. Picks and matches are addressed
//   by row id / (date, meal_type) — a date alone no longer identifies
//   a pick. Pre-existing rows were migrated to type "dinner".
//   Protein stock is NOT duplicated here: it is looked up from
//   hit_items by exact Item Name (meal_proteins.sheetName).
//
//   web_recipe_loads   — parsed copies of the curated web recipes
//                        the Recipe generator offers per protein
//                        (RecipeTin Eats / BBC Good Food /
//                        Allrecipes). A background agent task reads
//                        the page once and hands the dish title,
//                        stated servings, ingredients (at those
//                        servings) and steps back via
//                        saveWebRecipeLoad; generateRecipe reads the
//                        cached parse and falls back to its
//                        inventory-built recipe when a load failed.
//   meal_sources       — the web source (dish name, site, URL) of a
//                        Meal List meal saved from a generated web
//                        recipe. Local display metadata only — it
//                        never enters the MEAL-SYNC format; it is
//                        attached to the meal's Recipe videos entry
//                        when a cooking video is requested for it.
//
//   item_sources       — where each Shopping List price was found:
//                        the exact URL the price was verified on
//                        (a Flipp flyer/item URL for "flipp", the
//                        store product-page URL for "website"),
//                        keyed by item name + section so the record
//                        survives saveList refreshes and an item
//                        listed in two sections keeps a source per
//                        row. The grocery scan jobs
//                        record them via setItemSource when they
//                        write the Shopping List; getList joins them
//                        onto rows by name + canonical section.
//
// Later additions:
//   stock_adjustments  — pending app-side stock changes (Finish shop
//                        restocks + HIT +/− steppers) the auto-scan
//                        applies to the sheet; effective stock =
//                        sheet stock + unapplied deltas everywhere.
//   watched_items      — sale-watch stars by item name.
//   stock_snapshots    — one stock snapshot per item per day, the
//                        basis for run-out forecasts.
//   price_observations — dated best-price log per Shopping List item,
//                        the basis for lowest-seen price trends.
//   barcode_lookups    — scan-to-add code resolutions.
//   recipe_imports     — recipe-link ingredient import drafts.
//   recipe_video_requests — cooking-video requests (full recipe
//                        snapshots) fulfilled externally by Muse;
//                        listed by the Media tab.
//   usage_log          — explicit usage records (the Meal Planner
//                        calendar's per-pick "Eaten ✓" button, which
//                        logs the meal's proteins at recipe amounts;
//                        the HIT List's old per-item quick-use also
//                        wrote here before it was removed. Picking
//                        a meal never writes here; only an Eaten
//                        tap does. Deductions
//                        also write pending stock_adjustments (source
//                        "usage"); undo writes a reversing adjustment
//                        (source "usage-undo") and marks the entry
//                        undone. Learned defaults are derived from the
//                        most recent non-undone deduction per
//                        (meal, item) and per item.
//   purchase_log       — one row per confirmed Shopping List
//                        purchase (written by confirmPurchased
//                        alongside its "finish-shop" stock
//                        adjustment, linked by adjustment_id). Feeds
//                        the HIT List Activity log next to usage_log
//                        and gives purchases an Undo: undoing deletes
//                        the linked adjustment while it is still
//                        pending, or records a compensating negative
//                        adjustment (source "purchase-undo") once the
//                        auto-scan has applied it.
//   item_expiries      — one optional expiry date ("YYYY-MM-DD") per
//                        HIT List item, keyed by item name. App-side
//                        display data only (the use-soon chip and the
//                        Expiring soon panel) — never written to the
//                        sheet and never synced.
//
// Additions build 2:
//   receipt_scans      — store-receipt photo quick-restock scan
//                        requests (shown in the app as "Receipt
//                        scans"). requestReceiptScan
//                        stores the uploaded receipt photo in
//                        ctx.blobs (only its key +
//                        MIME type live here) and the row sits at
//                        status "pending" until an external process
//                        (Muse, on a schedule, like the recipe-video
//                        pipeline) reads the photo via
//                        getPendingReceiptScans and writes a proposed
//                        restock list back through
//                        setReceiptScanResult (status "proposed"):
//                        lines_json is an array of { receiptText,
//                        item, quantity } — item is the matched HIT
//                        List item name, or null for a receipt line
//                        that matched nothing. The user reviews the
//                        proposal in the app (quantities editable,
//                        lines removable) and ONLY confirmReceiptScan
//                        records anything: one pending
//                        stock_adjustments row per confirmed line
//                        (source "receipt"), and the status becomes
//                        "confirmed". dismissReceiptScan moves a
//                        pending/proposed scan to "dismissed" and
//                        records nothing.
//   alerts             — the in-app alerts feed: rows written by
//                        external jobs (Muse's scans) via addAlert
//                        (kind "sale" | "scan" | "info", title, body,
//                        optional item name) and read in the app via
//                        getAlerts; opening the list marks alerts
//                        read (read_at), dismissAlert stamps
//                        dismissed_at. Display only — alerts never
//                        change inventory, and never sync.

import {
index,
integer,
primaryKey,
real,
sqliteTable,
text,
uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const listItems = sqliteTable("list_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  section: text("section").notNull(),
  item: text("item").notNull(),
  stock: integer("stock").notNull(),
  usualStore: text("usual_store").notNull(),
  bestPriceRaw: text("best_price_raw"),
  priceCents: integer("price_cents"),
  savingsNote: text("savings_note"),
  buyAt: text("buy_at"),
  endOfSale: text("end_of_sale"),
  exactProduct: text("exact_product"),
  sortOrder: integer("sort_order").notNull(),
});

export const listMeta = sqliteTable("list_meta", {
  id: integer("id").primaryKey(),
  updatedStamp: text("updated_stamp"),
  refreshedAt: integer("refreshed_at", { mode: "timestamp_ms" }),
});

// The Shopping List tab's on-demand sale search (the Refresh
// button): one row (id 1) recording the latest run's state, so
// the tab can show "searching", land on the run's real outcome,
// and surface a failure's actual reason instead of spinning
// until a timeout. `refreshList` stamps a run "running" when it
// starts the background search task; `saveSaleSearchResults`
// stamps it "done" (with the counts) or "failed" (with the
// search's own error text) when the task reports back. A run
// still "running" long past the stuck limit is read as failed
// (see getList) — the task died without reporting.
export const listSaleSearch = sqliteTable("list_sale_search", {
  id: integer("id").primaryKey(),
  // "idle" (never run) | "running" | "done" | "failed"
  status: text("status").notNull().default("idle"),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  error: text("error"),
  searchedCount: integer("searched_count"),
  updatedCount: integer("updated_count"),
});

// Sale search area (Derek, 2026-11-22): the household's
// inputted home address and chosen search radius, entered in
// HIT Settings. Every sale search (the daily morning run and a
// manual Refresh press alike) reads this one row: the search
// builds its store list from the stores near this address
// within this radius. Both null until the household sets them —
// the search then falls back to the list's own stores around
// Newmarket, Ontario, as it did before.
// Per-item quick flyer scan (Derek, 2026-11-28): when an item
// goes onto the Shopping List out of stock — its inventory
// count reaches zero — a quick scan of just that item runs
// against the current flyer update. One row per item tracks
// the scan for the item's current out-of-stock episode:
// recordStockChange starts it on the transition to zero and
// deletes the row when the item is restocked above zero, so
// running out again later starts a fresh scan. The scan task
// reports through saveOutOfStockScan, which prices the item's
// Out of Stock row and — when the item's usual store is a
// membership store (membershipStore holds its name) — files
// the best verified non-membership alternative under
// Membership Alternatives. A row still "running" long past
// the stuck limit is read as failed (see getList), like the
// sale search above.
export const outOfStockScans = sqliteTable("out_of_stock_scans", {
  // The inventory item's name, exactly as the inventory
  // stores it (lookups compare case-insensitively).
  item: text("item").primaryKey(),
  // "running" | "done" | "failed"
  status: text("status", { enum: ["running", "done", "failed"] })
    .notNull()
    .default("running"),
  // The item's usual store when it is a membership store
  // (Costco / Amazon), else null.
  membershipStore: text("membership_store"),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  error: text("error"),
});

export const saleSearchSettings = sqliteTable("sale_search_settings", {
  id: integer("id").primaryKey(),
  homeAddress: text("home_address"),
  radiusKm: integer("radius_km"),
});

// Per-store flyer status (Derek, 2026-11-22): one row per store
// the sale search checks, persisted across searches. Status
// flow: a search that finds the store's flyer (on Flipp or on
// the store's own website) sets "found" and resets the miss
// count; a search that completes the full Flipp + website
// check with no flyer increments the consecutive miss count —
// the FIRST miss makes the store "provisional_flyerless" (the
// user is notified through the alerts feed at that point), and
// only after 7 MORE consecutive no-flyer searches (miss count
// 8) does it become "confirmed_flyerless". A flyer turning up
// at any point resets the store to "found" with miss count 0.
export const storeFlyerStatus = sqliteTable("store_flyer_status", {
  store: text("store").primaryKey(),
  status: text("status", {
    enum: [
      "found",
      "not_found",
      "provisional_flyerless",
      "confirmed_flyerless",
    ],
  })
    .notNull()
    .default("not_found"),
  // Where the flyer was last found: "flipp" | "website".
  flyerSource: text("flyer_source", { enum: ["flipp", "website"] }),
  flyerUrl: text("flyer_url"),
  missCount: integer("miss_count").notNull().default(0),
  lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const checkedItems = sqliteTable("checked_items", {
  itemKey: text("item_key").primaryKey(),
  // 1 = currently struck off the list; 0 = un-struck. Kept as a flag
  // (instead of deleting the row) so the restocked confirmation
  // below survives an un-check / re-check.
  checked: integer("checked").notNull().default(1),
  checkedAt: integer("checked_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  // Set by confirmPurchased once this item's bought quantity has
  // been recorded into the inventory; null = not yet confirmed.
  restockedAt: integer("restocked_at", { mode: "timestamp_ms" }),
});

export const hitItems = sqliteTable("hit_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  category: text("category").notNull(),
  item: text("item").notNull(),
  stock: integer("stock").notNull(),
  store: text("store").notNull(),
  // The item's formal product name / SKU, set by an in-app edit
  // (updateHitItem writes them here directly since the sheet
  // retirement; before that they lived in the hit_item_edits
  // overlay). Null until set.
  formalName: text("formal_name"),
  sku: text("sku"),
  sortOrder: integer("sort_order").notNull(),
});

// Sheet retirement (Phase 1, Derek's direction 2026-11-22): a
// single row (id 1) stamped by the retireGoogleSheet action when
// the Google Sheet was retired and the app's database became the
// inventory's authority — when it happened, how many queued
// stock adjustments were folded into the counts, how many item
// counts were updated by the fold, how many app-deleted items
// were removed for good, and how many in-app edit overlays were
// baked into their items. No row = not retired yet. Derek's
// curated inventory itself lives only in this instance's
// hit_items / hit_added_items rows — it is never seed data: the
// base app ships with an empty inventory.
export const sheetRetirement = sqliteTable("sheet_retirement", {
  id: integer("id").primaryKey(),
  retiredAt: integer("retired_at", { mode: "timestamp_ms" }).notNull(),
  foldedAdjustments: integer("folded_adjustments").notNull().default(0),
  itemsUpdated: integer("items_updated").notNull().default(0),
  removedItems: integer("removed_items").notNull().default(0),
  editsApplied: integer("edits_applied").notNull().default(0),
});

export const hitMeta = sqliteTable("hit_meta", {
  id: integer("id").primaryKey(),
  refreshedAt: integer("refreshed_at", { mode: "timestamp_ms" }),
});

// Household setup questionnaire (Alpha 0.90): a single row (id 1)
// holding the answers saved when the HIT setup questionnaire is
// finished — household size, stores, allergies/dietary needs,
// proteins, staples, frequent meals, reminder and sharing choices —
// as one JSON object, plus when it was last completed. Saving is
// non-destructive: it only ever upserts this row, and the starter
// items/meals the finish seeds are added only when not already
// tracked (dedupe by name, case-insensitive).
export const householdSetup = sqliteTable("household_setup", {
  id: integer("id").primaryKey(),
  answersJson: text("answers_json").notNull().default("{}"),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
});

// Primary vs Connected accounts (Beta 0.01 batch, audit #5,
// second half): the single settings row (id 1) for this copy of
// the app. acting_role names the role THIS copy acts as —
// "primary" (the Primary user) or "connected" (a Connected
// account); it defaults to "primary". policy_json is a JSON
// object mapping each undoable action type to "permanent" or
// "reversible"; a type with no entry is Reversible (the default
// for everything). Only the Primary user may edit the policy
// (enforced in setUndoPolicy); the role itself is this copy's
// own identity and can be switched from either role. Every
// undoable record carries the actor role that performed it (the
// `actor` columns added by the same migration; null on records
// from before attribution existed — those read as the Primary
// user's).
export const accountSettings = sqliteTable("account_settings", {
  id: integer("id").primaryKey(),
  actingRole: text("acting_role", { enum: ["primary", "connected"] })
    .notNull()
    .default("primary"),
  policyJson: text("policy_json").notNull().default("{}"),
  // The app's one clock (Derek, 2026-11-22): the IANA time zone
  // every timestamp, "today", and day/month boundary in the app
  // is computed and displayed in, on both sides. Defaults to
  // Eastern (America/Toronto); changeable from Settings on
  // either side (AccountPolicy.tsx) via setTimeZone.
  timeZone: text("time_zone").notNull().default("America/Toronto"),
  // Recipe Generator preferences (Derek, 2026-11-25): the
  // household's food restriction — "none" | "dairy-free" |
  // "vegetarian" | "vegan" — and its allergies as free text
  // (comma-separated, e.g. "peanuts, shellfish"). Both optional:
  // "none" / "" means generation runs with no limitations. Set
  // from the Recipe Generator panel via setRecipePreferences;
  // serveReserveRecipe honours them against each recipe's
  // ingredient list.
  foodRestriction: text("food_restriction").notNull().default("none"),
  allergies: text("allergies").notNull().default(""),
  // Employee-side identity (Derek, 2026-12-11): when THIS copy
  // of the app is acting as a connected employee, these name
  // the bit_employees row and business the copy is linked as,
  // so the bare-bones employee side (Scheduling / Inventory
  // Checks / My Profile) opens on the right person. Set by the
  // join actions (invite code connects at once; a location
  // join code sets them with the row still "join_requested"
  // until the business approves). bit_person_token is this
  // person's stable token, stamped on every employee row they
  // connect with, so their rows at sister locations read as
  // one person's connections. All null on a Primary copy.
  bitEmployeeId: integer("bit_employee_id"),
  bitBusinessId: integer("bit_business_id"),
  bitPersonToken: text("bit_person_token"),
  // Recipe Swipe settings (Derek, 2026-11-27): the HIT Settings
  // "Recipe Swipe" page's adjustments for the Meal Planner's
  // Suggest-a-meal swipe flow. swipe_include_saved: 1 lets
  // recipes already on the Meal List into the swipe deck (for
  // fun); 0 (the default) keeps the deck all fresh, under the
  // generator's usual saved-recipe exclusion. swipe_custom_proteins
  // is a JSON array of protein names the user added in the swipe
  // questionnaire — they join the choice list alongside the
  // defaults and the inventory's own proteins.
  swipeIncludeSaved: integer("swipe_include_saved").notNull().default(0),
  swipeCustomProteins: text("swipe_custom_proteins").notNull().default("[]"),
});

export const hitAddedItems = sqliteTable("hit_added_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  category: text("category").notNull(),
  item: text("item").notNull().unique(),
  stock: integer("stock").notNull(),
  store: text("store").notNull(),
  formalName: text("formal_name"),
  sku: text("sku"),
  // "pending" (check not finished) | "done" | "failed"
  priceStatus: text("price_status").notNull().default("pending"),
  // When the current price check was started (the add, or the
  // latest Recheck). getHitList fails a check still "pending" long
  // past this — its task never reported back — so the item doesn't
  // show "Price check running…" (and keep the tab polling) forever.
  priceCheckStartedAt: integer("price_check_started_at", {
    mode: "timestamp_ms",
  }),
  salePriceCents: integer("sale_price_cents"),
  saleStore: text("sale_store"),
  saleEnd: text("sale_end"),
  regularPriceCents: integer("regular_price_cents"),
  regularStore: text("regular_store"),
  altName: text("alt_name"),
  altPriceCents: integer("alt_price_cents"),
  altStore: text("alt_store"),
  priceNote: text("price_note"),
  priceCheckedAt: integer("price_checked_at", { mode: "timestamp_ms" }),
  syncedAt: integer("synced_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const meals = sqliteTable("meals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  note: text("note"),
  // TheMealDB's own meal id when this meal was saved from the
  // Recipe Generator's library (Derek, 2026-11-25): the saved
  // recipe's permanent identity in the generator — a library
  // recipe whose id is recorded on ANY meal is excluded from
  // the generator completely (never served, never held in a
  // reserve), with a normalised name match as the backstop for
  // copies saved through other paths that carry no id. Null for
  // every meal that didn't come from the library.
  libraryRecipeId: text("library_recipe_id"),
  // "breakfast" | "lunch" | "dinner" | "snack" — which meal of the
  // day this idea is for. Existing ideas predate the column and are
  // all dinners (the migration default).
  mealType: text("meal_type").notNull().default("dinner"),
  // 1 for the built-in "Leftovers" option (one per meal type,
  // created on first use by setLeftoversPick): a system row that
  // backs Leftovers picks so they ride the normal pick machinery,
  // but is never listed as a meal idea — it has no proteins and no
  // ingredients, so it never affects inventory counts.
  isSystem: integer("is_system").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const mealProteins = sqliteTable("meal_proteins", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mealId: integer("meal_id")
    .notNull()
    .references(() => meals.id),
  label: text("label").notNull(),
  sheetName: text("sheet_name").notNull(),
  groupIndex: integer("group_index").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const mealIngredients = sqliteTable("meal_ingredients", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mealId: integer("meal_id")
    .notNull()
    .references(() => meals.id),
  name: text("name").notNull(),
  quantity: real("quantity"),
  unit: text("unit"),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const shoppingFlags = sqliteTable("shopping_flags", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sheetName: text("sheet_name").notNull().unique(),
  flaggedAt: integer("flagged_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Low-stock upgrades (Derek, 2026-11-22): the items the user has
// chosen to "upgrade" from the Shopping List's Low Stock on Sale
// Now section onto the main Shopping List. The sheet owns the
// low-stock section and every refresh rebuilds the cached rows
// from it, so the choice can't be a section edit on the row
// itself — it stands in this table, keyed by the item's name as
// it appears on its low-stock row, and getList shows an upgraded
// item in the Out of Stock (Shopping List) section as a copy of
// its low-stock row — sale price, buy-at store, end of sale and
// source carried over — for as long as the upgrade stands. An
// item the sheet itself lists in Out of Stock is never copied
// (it is already on the list; see getList).
export const lowStockUpgrades = sqliteTable("low_stock_upgrades", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  item: text("item").notNull().unique(),
  upgradedAt: integer("upgraded_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const picks = sqliteTable("picks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  // "breakfast" | "lunch" | "dinner" | "snack". A day holds up to 5
  // picks (enforced in setPick) in any mix of types.
  mealType: text("meal_type").notNull().default("dinner"),
  mealId: integer("meal_id")
    .notNull()
    .references(() => meals.id),
  proteinId: integer("protein_id").references(() => mealProteins.id),
  servings: integer("servings").notNull().default(2),
  variant: text("variant"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const mealMatches = sqliteTable("meal_matches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  // The meal type of the pick this match celebrates; a date can hold
  // one match per type.
  mealType: text("meal_type").notNull().default("dinner"),
  mealId: integer("meal_id").notNull(),
  mealName: text("meal_name").notNull(),
  dismissed: integer("dismissed").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// ---- Google Calendar sync (HIT Meal Planner clash check) ----------
// The user's own Google Calendar, read through the Muse
// google_calendar connector (events.list) by a background task the
// requestCalendarSync action spawns; the task writes what it read
// through saveCalendarEvents. calendar_events holds the synced
// events for the current sync window (replaced in-window on every
// sync, so events deleted from Google disappear here too);
// calendar_sync_state is a single row (id = 1) carrying the
// connection status the Connect page and the Meal Planner show.
// Times are "HH:MM" 24-hour strings in the app's configured time
// zone; date / endDate are yyyy-mm-dd day keys in the same zone
// (endDate is the event's last day, inclusive — Google's exclusive
// all-day end is converted by the sync task before saving).
export const calendarEvents = sqliteTable("calendar_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // "<calendarId>:<eventId>" from Google — unique per event.
  externalId: text("external_id").notNull().unique(),
  calendarName: text("calendar_name").notNull().default(""),
  title: text("title").notNull(),
  date: text("date").notNull(),
  endDate: text("end_date").notNull(),
  allDay: integer("all_day").notNull().default(0),
  startTime: text("start_time"),
  endTime: text("end_time"),
  location: text("location"),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const calendarSyncState = sqliteTable("calendar_sync_state", {
  id: integer("id").primaryKey(),
  // "never" | "syncing" | "connected" | "not_connected" | "error"
  status: text("status").notNull().default("never"),
  accountLabel: text("account_label"),
  note: text("note"),
  connectUrl: text("connect_url"),
  windowFrom: text("window_from"),
  windowTo: text("window_to"),
  lastSyncedAt: integer("last_synced_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// The Gmail connection offered beside Calendar and Cloud in HIT
// Settings → Connect: a single row (id = 1) carrying the honest
// connection status a background task reads from the Muse Gmail
// connector (requestGmailConnect spawns it; saveGmailState records
// what it found — connected with the account label, not connected
// with Google's own connect link, or an error such as Google
// refusing the sign-in with access denied). No mail is read or
// stored by the app; the row is the connection's state only.
export const gmailConnectionState = sqliteTable("gmail_connection_state", {
  id: integer("id").primaryKey(),
  // "never" | "checking" | "connected" | "not_connected" | "error"
  status: text("status").notNull().default("never"),
  accountLabel: text("account_label"),
  note: text("note"),
  connectUrl: text("connect_url"),
  lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// ---- Stock adjustments, watch stars, forecasts, price trends ------
// Every stock change made in the app (the Shopping List per-item
// "Purchased" confirmations, the HIT List +/− steppers, usage
// deductions, receipt confirmations, stocktakes) is applied to the
// inventory count immediately — the database is the authority —
// and recorded here as the change's audit trail: the Activity log
// reads these rows and the Settings Undo reverses them. applied_at
// is stamped at recording time (the change is in the count from
// the moment it is recorded); before the sheet retirement it
// marked the changes the auto-scan still had to write to the
// Google Sheet, and the retirement folded every then-pending row
// into the counts and stamped it applied.
export const stockAdjustments = sqliteTable("stock_adjustments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  item: text("item").notNull(),
  delta: integer("delta").notNull(),
  // "finish-shop" | "quick-adjust" | "usage" | "usage-undo" |
  // "stocktake" | "purchase-undo" | "receipt" | "receipt-undo" |
  // "adjustment-undo" | "voice" (a voice-update proposal the
  // user confirmed on the HIT List — the Activity log labels
  // it "Voice entry"; "quick-adjust" entries label "Manual
  // entry")
  source: text("source").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  appliedAt: integer("applied_at", { mode: "timestamp_ms" }),
  // Undo coverage (Beta 0.01 batch, audit #5): an undone
  // adjustment no longer counts toward effective stock and is
  // never sent to the sheet; when it had already been applied, a
  // compensating adjustment (source "adjustment-undo" /
  // "receipt-undo") carries the correction instead.
  undone: integer("undone").notNull().default(0),
  undoneAt: integer("undone_at", { mode: "timestamp_ms" }),
  // The receipt scan whose confirmation recorded this adjustment
  // (source "receipt" only; null for every other source and for
  // receipt adjustments recorded before this link existed).
  receiptScanId: integer("receipt_scan_id"),
  // Attribution (audit #5, Primary vs Connected): the role that
  // recorded this adjustment — "primary" | "connected"; null on
  // rows from before attribution (read as "primary").
  actor: text("actor", { enum: ["primary", "connected"] }),
});

// Sale-watch stars: item names the household wants sale-checked
// regardless of stock level. Keyed by item name so the set survives
// sheet refreshes.
export const watchedItems = sqliteTable("watched_items", {
  item: text("item").primaryKey(),
  watchedAt: integer("watched_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One stock snapshot per item per day (Toronto date), recorded by
// saveHitList, pruned to the last ~60 days. Run-out forecasts are
// estimated from declines between snapshots — nothing is forecast
// without at least two snapshots showing change. The unique index
// on (date, item) makes the one-row-per-item-per-day rule structural:
// saveHitList upserts against it, so repeated refreshes on the same
// day can never pile up duplicate rows for a day.
export const stockSnapshots = sqliteTable(
  "stock_snapshots",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    date: text("date").notNull(),
    item: text("item").notNull(),
    stock: integer("stock").notNull(),
  },
  (t) => [
    uniqueIndex("stock_snapshots_date_item_unique").on(t.date, t.item),
  ],
);

// One row per dated price observation from saveList (item's numeric
// best price + buy-at store), so the Shopping List can show the
// lowest price seen and a trend vs the previous observation. The log
// starts empty and only grows from real refreshes.
export const priceObservations = sqliteTable("price_observations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  item: text("item").notNull(),
  priceCents: integer("price_cents").notNull(),
  store: text("store"),
  date: text("date").notNull(),
  observedAt: integer("observed_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Where a Shopping List item's price was found: the exact page the
// price was verified on. Keyed by item name + section (composite
// primary key) in its own table — NOT on list_items — because
// saveList replaces list_items wholesale on every sheet refresh and
// recorded sources must survive that. The section half matters
// because the same inventory item can sit in two sections at once
// (Out of Stock + Membership Alternatives) with a different price
// verified on a different page per row; `section` holds the
// canonical section title ("Out of Stock", "Low Stock on Sale Now",
// "Membership Alternatives") or the row's own title when it matches
// none of those. Rows recorded before section keying carry section
// "" and act as a legacy fallback for the item in any section.
// getList matches rows to sources by (item name, canonical section),
// trimmed + case-insensitive, falling back to a legacy "" row.
export const itemSources = sqliteTable(
  "item_sources",
  {
    item: text("item").notNull(),
    // Canonical section title of the Shopping List row this source
    // belongs to; "" for rows recorded before section keying.
    section: text("section").notNull().default(""),
    url: text("url").notNull(),
    // "flipp" | "website"
    sourceType: text("source_type", { enum: ["flipp", "website"] }).notNull(),
    store: text("store"),
    // Toronto date key ("2026-11-13") the source was last recorded.
    updatedDate: text("updated_date").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.item, t.section] })],
);

// Barcode lookups for the Add Item form's scan-to-add: a scanned /
// typed code is checked against known SKUs first, then resolved by a
// background agent task (saveBarcodeLookup hand-back). A lookup never
// saves an item by itself — the form is pre-filled for confirmation.
export const barcodeLookups = sqliteTable("barcode_lookups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  // "pending" | "done" | "failed"
  status: text("status").notNull().default("pending"),
  formalName: text("formal_name"),
  note: text("note"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
});

// Recipe-link ingredient imports: previewRecipeImport starts a
// background task that reads the recipe page and hands a draft
// ingredient list (quantities for 2 people, uncertain amounts
// flagged) back through saveRecipeImport. The user reviews the draft
// in the ingredient editor; saving still goes through
// setMealIngredients. File uploads ride the SAME table and hand-back:
// startRecipeFileImport stores the uploaded file in ctx.blobs (its
// key + MIME type + original name live in the file_* columns; url is
// "" for file rows) and spawns a reader task that opens the file via
// getPendingRecipeFileImports and hands the draft back through the
// same saveRecipeImport.
export const recipeImports = sqliteTable("recipe_imports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  url: text("url").notNull(),
  // File-upload rows only: the blob key of the stored upload, its
  // MIME type, and the original file name. Null on link rows.
  fileBlobKey: text("file_blob_key"),
  fileMimeType: text("file_mime_type"),
  fileName: text("file_name"),
  // "pending" | "done" | "failed"
  status: text("status").notNull().default("pending"),
  // JSON array of { name, quantity, unit, uncertain }
  ingredientsJson: text("ingredients_json"),
  note: text("note"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
});

// Cooking-video requests: the app can't render video, so "Make the
// cooking video" stores a full snapshot of the recipe (name, meal
// type, protein, servings, ingredients with quantities, walkthrough
// steps, and the linked meal id/name when the recipe has been saved
// to the Meal List). Muse picks requests up via
// getPendingVideoRequests, generates the reel-style video externally
// (vertical, under 5 minutes, all ingredients shown, steps walked
// through), and marks it ready with setRecipeVideoStatus. Requests
// are matched by recipe name, so saving a recipe after requesting
// its video links the same entry instead of duplicating it. The
// Media tab lists these rows.
export const usageLog = sqliteTable("usage_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  item: text("item").notNull(),
  deducted: integer("deducted").notNull().default(0),
  // 1 when the user marked "Used some" (partial use, no deduction).
  usedSome: integer("used_some").notNull().default(0),
  // Human-readable source: e.g. "Spaghetti · 2026-11-15" or "manual".
  source: text("source").notNull(),
  mealId: integer("meal_id"),
  mealName: text("meal_name"),
  pickId: integer("pick_id"),
  pickDate: text("pick_date"),
  // Attribution (audit #5, Primary vs Connected): the role whose
  // Eaten tap logged this entry; null reads as "primary".
  actor: text("actor", { enum: ["primary", "connected"] }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  undone: integer("undone").notNull().default(0),
  undoneAt: integer("undone_at", { mode: "timestamp_ms" }),
});

export const recipeVideoRequests = sqliteTable("recipe_video_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  recipeName: text("recipe_name").notNull(),
  mealType: text("meal_type").notNull().default("dinner"),
  protein: text("protein"),
  servings: integer("servings").notNull().default(2),
  // JSON array of { name, quantity, unit } — quantities as they
  // should appear on screen (scaled to `servings`).
  ingredientsJson: text("ingredients_json").notNull().default("[]"),
  // JSON array of walkthrough step strings, in order.
  stepsJson: text("steps_json").notNull().default("[]"),
  mealId: integer("meal_id"),
  mealName: text("meal_name"),
  // "requested" | "ready"
  status: text("status").notNull().default("requested"),
  videoUrl: text("video_url"),
  note: text("note"),
  // Web source of the recipe when it came from one of the curated
  // recipe sites (the generator's per-protein table): the dish name
  // on the site, the site name, and the exact recipe URL. Null for
  // inventory-built recipes. Local display metadata only.
  sourceName: text("source_name"),
  sourceSite: text("source_site"),
  sourceUrl: text("source_url"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Parsed web recipes for the Recipe generator, one row per curated
// URL. generateRecipe inserts a "pending" row and starts a
// background agent task that reads the page (the same machinery as
// the recipe-link import); the task hands the parsed recipe back
// through saveWebRecipeLoad. Ingredients are stored at the recipe's
// own stated servings — the client scales them to the number of
// people chosen. A "failed" row (page blocked / no structured
// recipe) is retried only once it is more than a day old.
export const webRecipeLoads = sqliteTable(
  "web_recipe_loads",
  {
  id: integer("id").primaryKey({ autoIncrement: true }),
  url: text("url").notNull(),
  // The specific dish to extract from the page, when the page
  // holds more than one recipe (the Ground Bison web reserve's
  // source pages are roundups — one load per dish). Null for
  // the curated single-recipe pages generateRecipe reads, where
  // the page's one recipe is the load. Uniqueness is per
  // (url, dish_name) — see the index below.
  dishName: text("dish_name"),
  // "pending" | "done" | "failed"
  status: text("status").notNull().default("pending"),
  // The dish title as it appears on the page.
  title: text("title"),
  // How many people the page says the recipe serves (null when the
  // page doesn't state it).
  servings: integer("servings"),
  // JSON array of { name, quantity, unit } at `servings`.
  ingredientsJson: text("ingredients_json"),
  // JSON array of walkthrough step strings, in order.
  stepsJson: text("steps_json"),
  note: text("note"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("web_recipe_loads_url_dish_unique").on(t.url, t.dishName),
  ],
);

// The web source of a Meal List meal that was saved from a generated
// web recipe. Keyed by meal id. Shown only on the meal's Recipe
// videos entry (attached by requestRecipeVideo); Meal List rows
// themselves don't display it, and it never syncs.
export const mealSources = sqliteTable("meal_sources", {
  mealId: integer("meal_id").primaryKey(),
  sourceName: text("source_name").notNull(),
  sourceSite: text("source_site").notNull(),
  sourceUrl: text("source_url").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One row per confirmed Shopping List purchase, written by
// confirmPurchased together with its "finish-shop" stock adjustment
// and linked to that adjustment by id. The HIT List Activity log
// lists these beside usage_log entries; undo (undoPurchase) marks the
// row undone and reverses the stock effect — deleting the linked
// adjustment while it is still pending, or recording a compensating
// negative adjustment (source "purchase-undo") once the auto-scan
// has applied it to the sheet.
export const purchaseLog = sqliteTable("purchase_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  item: text("item").notNull(),
  quantity: integer("quantity").notNull(),
  // The stock_adjustments row this purchase recorded; null only for
  // rows where the link could not be captured.
  adjustmentId: integer("adjustment_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  undone: integer("undone").notNull().default(0),
  undoneAt: integer("undone_at", { mode: "timestamp_ms" }),
  // Attribution (audit #5, Primary vs Connected): the role that
  // confirmed this purchase; null reads as "primary".
  actor: text("actor", { enum: ["primary", "connected"] }),
});

// One optional expiry date per HIT List item, keyed by item name
// (the sheet's spelling). Date only ("YYYY-MM-DD"), no time. Pure
// app-side display data: it drives the row's use-soon chip and the
// Expiring soon panel, and is never written to the sheet or synced.
export const itemExpiries = sqliteTable("item_expiries", {
  item: text("item").primaryKey(),
  expiryDate: text("expiry_date").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// RETIRED with the Google Sheet: in-app edits to a HIT List
// item's contents used to live in this overlay because the sheet
// connection was read-only. Edits now write the item's own row
// directly (updateHitItem), and retireGoogleSheet baked every
// standing overlay into its item and emptied this table. The
// table stays in the schema so older backups still restore; no
// code reads or writes it anymore. (Historical shape: keyed by
// item name; a null column meant "no override"; for formal_name
// / sku an empty string meant the user cleared the value.)
export const hitItemEdits = sqliteTable("hit_item_edits", {
  item: text("item").primaryKey(),
  category: text("category"),
  store: text("store"),
  formalName: text("formal_name"),
  sku: text("sku"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// RETIRED with the Google Sheet: items the user deleted from
// the HIT List used to be recorded here because the read-only
// sheet kept sending them back on every refresh. Deletion now
// removes the item's row outright (deleteHitItem), and
// retireGoogleSheet removed every item still named here for
// good and emptied this table. The table stays in the schema so
// older backups still restore; no code reads or writes it
// anymore.
export const hitRemovedItems = sqliteTable("hit_removed_items", {
  item: text("item").primaryKey(),
  removedAt: integer("removed_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// HIT item pars (user request, 2026-11-19): an optional par level
// per HIT List item — the amount to keep on hand. The on/off
// switch lives in its own single-row settings table (id 1);
// turning pars off hides them everywhere (HIT List badges and
// the Shopping List's below-par rows) but the per-item values
// stay stored here, so turning pars back on restores them
// exactly. Keyed by item name (the sheet's spelling), like
// item_expiries / hit_item_edits, so the values survive sheet
// refreshes, which replace hit_items wholesale. A par of 0 (or
// no row) means no par set for that item.
export const hitParSettings = sqliteTable("hit_par_settings", {
  id: integer("id").primaryKey(),
  enabled: integer("enabled").notNull().default(0),
});

export const hitItemPars = sqliteTable("hit_item_pars", {
  item: text("item").primaryKey(),
  par: integer("par").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// HIT Analytics monthly reports (Derek, 2026-11-22): one stored
// snapshot per month, generated on the 1st of the following month
// by generateHitMonthlyReport (the artifact's monthly refresh
// trigger) from the household's real records — receipt log
// records, price observations, stock snapshots, purchase and
// usage logs, item expiries. The payload is the whole computed
// report as JSON, frozen as written: later edits to the live
// data never change a stored report. The current month is never
// stored — the tab computes it live and labels it "so far".
export const hitAnalyticsReports = sqliteTable("hit_analytics_reports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // "2026-11" — the month the report covers.
  month: text("month").notNull().unique(),
  payloadJson: text("payload_json").notNull(),
  generatedAt: integer("generated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// HIT Analytics budget settings (Derek, 2026-11-22): a single
// row (id 1) holding the household's monthly grocery budget and
// last pay date, set from the Analytics tab itself. Both null
// until set — the pacing / payday-cycle sections of a report
// stay an honest "not set" state until then. Paydays run on a
// fortnightly cycle: every 14 days from the last pay date
// (Derek, 2026-11-22 — the card asks for the last pay date
// rather than a day of the month, because people are paid in
// a fortnight). The payday_day column is the retired
// day-of-month setting, kept only so the original table shape
// stays intact; nothing reads it any more.
export const hitBudgetSettings = sqliteTable("hit_budget_settings", {
  id: integer("id").primaryKey(),
  monthlyBudgetCents: integer("monthly_budget_cents"),
  paydayDay: integer("payday_day"),
  lastPayDate: text("last_pay_date"),
});

// Store-receipt photo quick-restock scan requests (the app's
// "Receipt scans" area). The receipt photo itself lives in
// ctx.blobs under image_blob_key (the MIME type is kept here so
// readers know what they're fetching); this row carries the
// workflow state. Status flow: "pending" (photo stored, its
// automatic read not yet finished) → "proposed" (the read —
// requestReceiptScan / readReceiptScanNow reading the photo in
// the app, or the fallback background reader via
// setReceiptScanResult — wrote the matched purchased-items
// proposal in lines_json) → "confirmed"
// (the user confirmed in the app; pending stock adjustments with
// source "receipt" were recorded) or "dismissed" (the user
// dismissed it; nothing was recorded). lines_json entries are
// { receiptText, item, quantity, price? }: receiptText is the line as
// printed on the receipt, item the matched HIT List item name
// (null when the line matched nothing), quantity the number
// purchased, price the line's price in dollars when the reader
// could read one (absent on scans read before prices were
// captured). The receipt's grand total lives in the total column. qr_value holds a QR code decoded from the photo in
// the app when the platform supports it (receipts often carry a QR
// code, and some receipts are only a QR code linking to a digital
// copy) so the reader can follow it to the digital receipt; it is
// null when no QR was decoded in-browser — the reader then tries
// decoding the photo itself.
export const receiptScans = sqliteTable("receipt_scans", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  imageBlobKey: text("image_blob_key"),
  imageMimeType: text("image_mime_type"),
  qrValue: text("qr_value"),
  status: text("status", {
    enum: ["pending", "proposed", "confirmed", "dismissed"],
  })
    .notNull()
    .default("pending"),
  linesJson: text("lines_json"),
  // Short note from the reader (e.g. why a read failed, or why a
  // read couldn't be started).
  note: text("note"),
  // The receipt's grand total as printed, in dollars, when the
  // reader could read it (Beta 0.13); null when the total wasn't
  // legible or the scan was read before totals were captured.
  // Per-line prices ride in lines_json (each entry's optional
  // price, dollars) — no column needed for those.
  total: real("total"),
  // The store the receipt is from and the receipt's own date
  // (yyyy-mm-dd), as read off the photo (Beta 0.27); null when
  // the read couldn't make them out or the scan was read before
  // they were captured — the Receipt log record falls back to
  // the scan's note and send date for those.
  store: text("store"),
  receiptDate: text("receipt_date"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  // Undo coverage (Beta 0.01 batch, audit #5): stamped when a
  // confirmed scan's stock additions are undone from the scan's
  // own record (undoReceiptScan). The status stays "confirmed" —
  // the scan WAS confirmed — and this stamp marks its effect
  // reversed.
  undoneAt: integer("undone_at", { mode: "timestamp_ms" }),
  // Attribution (audit #5, Primary vs Connected): the role that
  // confirmed this scan; null reads as "primary".
  actor: text("actor", { enum: ["primary", "connected"] }),
  // Amount-only logging (Derek, 2026-11-19): 1 when the scan
  // was completed by "Log amount only" — its total was saved
  // to the Receipt log (and so counts toward that month's
  // spending) with NO items added to the inventory. The scan
  // still completes as "confirmed" and its record is written
  // by the same recordReceiptLog path as an item confirmation,
  // so a receipt's total enters the month's spending exactly
  // once, whichever way it was completed.
  amountOnly: integer("amount_only").notNull().default(0),
});

// Receipt log records (Beta 0.27): one durable record per
// CONFIRMED receipt scan, written automatically by
// confirmReceiptScan at the moment the scan is confirmed — the
// in-app counterpart of the Receipt Logs spreadsheet's monthly
// tabs (date, store, item, qty, price, receipt total), so a new
// receipt never needs adding to a log by hand. The record is a
// snapshot of the receipt as confirmed: receipt_date is the
// receipt's own date (yyyy-mm-dd; the scan's structured date
// when read, else parsed from its note, else its send date in
// America/Toronto) and decides which month the record files
// under; lines_json is an array of { name, receiptText,
// quantity, price } — name the matched HIT List item name, or
// the printed receipt text for a line that matched nothing.
// image_blob_key points at the scan's saved receipt photo (the
// photo itself stays in ctx.blobs under the scan's key). A
// later totals re-read refreshes the record's total / prices /
// store / date from the scan; undoing the scan's stock does NOT
// remove the record — the receipt still happened, exactly as a
// line stays in the spreadsheet's log.
export const receiptRecords = sqliteTable("receipt_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  receiptScanId: integer("receipt_scan_id").notNull().unique(),
  receiptDate: text("receipt_date").notNull(),
  store: text("store"),
  total: real("total"),
  linesJson: text("lines_json").notNull(),
  imageBlobKey: text("image_blob_key"),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Recipe needs (ingredient coverage) additions:
//   recipe_need_prices — the quick price check for one recipe's
//                        still-needed ingredient: keyed by meal id +
//                        normalized ingredient name. Written by the
//                        background price-check task that
//                        checkRecipeNeeds spawns (handed back via
//                        saveRecipeNeedPrices): a sale price + store
//                        + end-of-sale when the ingredient is on
//                        sale, otherwise the lowest verified regular
//                        price + store. The ingredient coverage
//                        itself (covered / short / missing) is NOT
//                        stored — it is derived on every read from
//                        the meal's ingredients and the live
//                        inventory, so a restock drops an ingredient
//                        off its recipe's needs by itself. Price rows
//                        for ingredients that stop being needed are
//                        simply ignored on read.
//   recipe_need_checks — tap-to-check-off state for recipe-needs
//                        rows on the Shopping List, keyed
//                        "<mealId>::<ingredientKey>". Kept apart
//                        from checked_items because saveList prunes
//                        that table to sheet rows on every refresh;
//                        needs rows are app-derived, never sheet
//                        rows. Checking a needs row is display only
//                        — it never records a purchase or changes
//                        inventory.

// In-app alerts, written by external jobs (Muse's grocery scans)
// via addAlert and shown at the top of the Shopping List tab.
// read_at is stamped when the user opens the alerts list;
// dismissed_at hides the alert for good. Display only.
export const alerts = sqliteTable("alerts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: ["sale", "scan", "info"] }).notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  // The HIT List / Shopping List item the alert is about, when any.
  item: text("item"),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
  dismissedAt: integer("dismissed_at", { mode: "timestamp_ms" }),
  // Attribution (audit #5, Primary vs Connected): the role that
  // dismissed this alert — the dismissal's Undo (restoreAlert)
  // follows the alert-dismissals policy and the ownership rule
  // against this role. Null on dismissals from before
  // attribution (read as "primary").
  dismissedBy: text("dismissed_by", { enum: ["primary", "connected"] }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One price-check row per (meal, needed ingredient). Status flow:
// "pending" (checkRecipeNeeds spawned the background check) →
// "done" (saveRecipeNeedPrices wrote verified prices — sale fields
// set when the ingredient is on sale, regular fields always the
// lowest verified regular price) or "failed" (the check couldn't
// run / found nothing verifiable; note says why). checked_at is
// when the last completed check landed; a "done" row counts as
// fresh for a week (one flyer cycle), then the Shopping List may
// re-check it automatically.
export const recipeNeedPrices = sqliteTable(
  "recipe_need_prices",
  {
    mealId: integer("meal_id").notNull(),
    // Normalized ingredient name (lowercase, punctuation-free,
    // single-spaced) — the join key against the meal's ingredients.
    ingredientKey: text("ingredient_key").notNull(),
    // The ingredient's name as the meal lists it (display).
    ingredient: text("ingredient").notNull(),
    status: text("status", { enum: ["pending", "done", "failed"] })
      .notNull()
      .default("pending"),
    salePriceCents: integer("sale_price_cents"),
    saleStore: text("sale_store"),
    saleEnd: text("sale_end"),
    regularPriceCents: integer("regular_price_cents"),
    regularStore: text("regular_store"),
    note: text("note"),
    // The exact page the shown price was verified on (Flipp item
    // URL or store product page), with which kind it was.
    sourceUrl: text("source_url"),
    sourceType: text("source_type", { enum: ["flipp", "website"] }),
    checkedAt: integer("checked_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.mealId, t.ingredientKey] })],
);

// ---- BIT — Business Inventory Tracker ------------------------------
// The business side of the app, merged in beside the household (HIT)
// side. Its data is COMPLETELY separate: its own tables below, no
// shared rows with any HIT table. The app's launch chooser picks a
// side; the BIT side runs its own setup wizard, rounds, inventory,
// order email, and manifest import against these tables only.
//
//   bit_business       — one row per business (Alpha 0.69: BIT can
//                        hold several businesses and the app switches
//                        between them; every other bit_* table carries
//                        a business_id scoping its rows to one of
//                        them, existing rows defaulting to business 1).
//                        Each row is the business profile written by
//                        the setup wizard: business type (+ free-text
//                        custom type for "Other"), name, the chosen
//                        categories and freezers (JSON arrays), and
//                        the category colour map (JSON object).
//                        Categories are the ONLY organizing concept:
//                        categories_json holds the business's
//                        categories, and the legacy zones_json /
//                        organize_by columns are kept in step with
//                        them (rows written under the earlier
//                        category-or-zone choice record which stored
//                        list/field holds the business's groups, so
//                        those groups read back as its categories).
//                        No row = setup has not been completed yet.
//   bit_items          — the business inventory: one row per item
//                        with category, zone (legacy mirror of the
//                        category), on-hand (book) count, par level,
//                        unit, pack size, supplier, SKU, and tags
//                        (JSON array — allergen / seasonal labels
//                        from the starter packs).
//   bit_rounds         — one row per finished round: who counted,
//                        the category filter used (stored in the
//                        legacy-named zone_filter column), how many
//                        of how many were counted, and JSON
//                        summaries of the variances, below-par
//                        items, and freezer readings (with > −18°C
//                        alerts). Finishing a round writes the
//                        counted values back into bit_items.on_hand.
//   bit_waste_log      — the waste history (Alpha 0.75):
//                        Waste-log-profile businesses log spoiled,
//                        expired, broken or otherwise wasted stock;
//                        each entry deducts from the item's on-hand.
//                        Business-type needs profiles (Alpha 0.75)
//                        are keyed off the business's stored type:
//                        expiry dates live on bit_items.expiry_date,
//                        fractional (tenths) counts in bit_items
//                        .on_hand — no profile column is stored.
//   bit_manifest_scans — manifest PHOTO scans, the same hand-off
//                        shape as receipt_scans: the photo lives in
//                        ctx.blobs (key + MIME type here), the row
//                        sits "pending" until an external reader job
//                        extracts its lines via
//                        getPendingBitManifestScans /
//                        setBitManifestScanResult ("proposed"); the
//                        user reviews them in the manifest review and
//                        only confirming (importBitManifest with the
//                        scan id) imports anything and marks the
//                        scan "confirmed". Dismissing records
//                        nothing. File manifests never touch this
//                        table — they are parsed client-side.
export const bitBusiness = sqliteTable("bit_business", {
  id: integer("id").primaryKey(),
  businessType: text("business_type").notNull(),
  customType: text("custom_type"),
  name: text("name").notNull(),
  zonesJson: text("zones_json").notNull().default("[]"),
  // Legacy organizing axis from the earlier category-or-zone
  // choice. Categories are the only organizing concept now; this
  // records which stored list/field holds the business's groups
  // (its categories) for rows written before the lump.
  organizeBy: text("organize_by", { enum: ["zone", "category"] })
    .notNull()
    .default("zone"),
  categoriesJson: text("categories_json").notNull().default("[]"),
  freezersJson: text("freezers_json").notNull().default("[]"),
  colorsJson: text("colors_json").notNull().default("{}"),
  // POS connection (Alpha 0.64): ONE point-of-sale connection per
  // business, saved from the Inventory tab's "Connect to POS"
  // panel. pos_provider is the provider name; pos_kind is "named"
  // (one of the six listed systems — Square, Shopify POS,
  // Lightspeed Retail (X-Series), Lightspeed Retail (R-Series),
  // Clover, Toast) or "custom" (an "Other / Custom POS" entry from
  // the popup form, displayed as "Custom: <name>").
  // pos_status is "Credentials saved — daily sync ready" for a
  // named provider whose required setup fields are saved,
  // "Awaiting app registration" for Lightspeed Retail (R-Series)
  // (OAuth consent only — nothing for the merchant to paste), or
  // "Details saved" for a custom one. The remaining
  // fields are the custom popup's entries: how the system shares
  // data, its API endpoint URL, the API key / access token the
  // owner pasted, an optional location / store ID, and optional
  // notes. pos_connected_at is when the connection was saved.
  // All null = no POS connected. The daily pull (Alpha 0.67)
  // reads these fields plus pos_details_json for its provider
  // calls and records each run in bit_pos_sync_runs.
  posProvider: text("pos_provider"),
  posKind: text("pos_kind", { enum: ["named", "custom"] }),
  posStatus: text("pos_status"),
  posShareMethod: text("pos_share_method"),
  posEndpointUrl: text("pos_endpoint_url"),
  posApiKey: text("pos_api_key"),
  posLocationId: text("pos_location_id"),
  posNotes: text("pos_notes"),
  // Per-provider setup fields (Alpha 0.66): a JSON object holding
  // the exact values the picked provider's setup asks for (e.g.
  // Square's production access token, Shopify's shop domain +
  // Client ID + Client secret, Toast's restaurant GUID). Secret
  // values inside are NEVER returned raw by getBitState — it masks
  // them to their last 4 characters. Null for custom connections
  // and for Lightspeed Retail (R-Series), which has no fields.
  posDetailsJson: text("pos_details_json"),
  posIntakeToken: text("pos_intake_token"),
  // Daily pull (Alpha 0.67): when a "Sync now" was last requested
  // from the POS panel (the daily pull action clears it once it
  // has run for this business), and the cached provider-id → SKU
  // map (JSON object) built while resolving line items whose POS
  // reference is an internal id rather than a SKU (Square catalog
  // ids, Lightspeed product ids, Clover item ids, Toast menu-item
  // GUIDs). Null until the first pull needs it.
  posSyncRequestedAt: integer("pos_sync_requested_at", {
    mode: "timestamp_ms",
  }),
  posSkuCacheJson: text("pos_sku_cache_json"),
  posConnectedAt: integer("pos_connected_at", { mode: "timestamp_ms" }),
  // Quartermaster requisition workflow (Alpha 0.71, TFS SOG F-SUPP
  // "Supplies and Ordering"): uses_requisition gates the whole
  // requisition flow — set for TFS station 226 only; every other
  // business keeps the Order Email tab exactly as before. division
  // and duty_officer_name are the requisition form's header fields,
  // stored on the business and editable from the Requisition tab;
  // both start blank until the user sets them.
  usesRequisition: integer("uses_requisition").notNull().default(0),
  division: text("division"),
  dutyOfficerName: text("duty_officer_name"),
  // Remembered Duty Officer names (Derek's request): every D.O.
  // name recorded for this business is kept in this JSON list so
  // the D.O. name fields can offer a dropdown of the names
  // already used — per business / hall.
  dutyOfficerNamesJson: text("duty_officer_names_json"),
  // Approver separation (Beta 0.06, audit #15): the requisition's
  // approver is the District Chief (the form's DC name/signature
  // line), recorded separately from the Duty Officer who prepared
  // it — the two names must differ, and no requisition can be
  // marked sent until an approver is recorded. The recorded-at
  // stamps say when each name was last recorded (set when the
  // stored name changes; cleared with the name).
  approverName: text("approver_name"),
  approverRecordedAt: integer("approver_recorded_at", {
    mode: "timestamp_ms",
  }),
  dutyOfficerRecordedAt: integer("duty_officer_recorded_at", {
    mode: "timestamp_ms",
  }),
  // Setup questionnaire team size (Alpha 0.90): the band picked on
  // the wizard's team-size step ("Just me", "2–3", …, "More than
  // 50") or a custom entry typed through Other. Null for businesses
  // set up before the step existed.
  teamSize: text("team_size"),
  // Quick-intake sample (Derek, 2026-12-07): when a business was
  // created by createBitSampleBusiness (the short prospect intake
  // on the Business page), the intake answers that don't live
  // anywhere else — the order model ("pars" | "count_needed"),
  // how often they count and order, the rough staff count and
  // roles, and when the sample was made — are kept here as one
  // JSON object, and getBitState returns it as the business's
  // sampleIntake so the sample is always labelled as one. Null
  // for every business that didn't come from the intake.
  sampleIntakeJson: text("sample_intake_json"),
  // Shift rotation (Derek, 2026-11-19): the business's platoon
  // rotation as entered in the setup questionnaire's rotation
  // step and edited in the business's Settings Specifics — a
  // JSON object { anchorDate: "YYYY-MM-DD", pattern: ["A", …] }:
  // pattern[0] is the shift on duty on the anchor date and the
  // pattern then repeats every pattern.length days, so the
  // shift on duty on any date can be worked out. Null until a
  // rotation is entered. The Inventory Checks calendar reads it
  // to colour each recommended requisition day with the shift
  // working that day.
  shiftRotationJson: text("shift_rotation_json"),
  // Uploaded SOG (Derek, 2026-11-19): the business's standard
  // operating guideline document, uploaded from the business's
  // Settings Specifics so the crew can follow it — the file's
  // bytes live in ctx.blobs under sog_blob_key; the name, type
  // and upload stamp are kept here. The Inventory Checks
  // calendar's SOG link opens this document when one is on
  // file. All null = no SOG uploaded.
  sogName: text("sog_name"),
  sogMimeType: text("sog_mime_type"),
  sogBlobKey: text("sog_blob_key"),
  sogUploadedAt: integer("sog_uploaded_at", { mode: "timestamp_ms" }),
  // Staff connection codes (Derek, 2026-12-11): join_code is
  // this location's join code — an employee enters it on their
  // own copy to ASK to join this location (the business
  // approves each request before the person sees anything).
  // link_code is this location's sister-location link code —
  // another business's manager enters it to ask for a link,
  // approved here before anything is shared. Both are generated
  // the first time the Connections view asks for them and stay
  // stable afterwards; null until then.
  joinCode: text("join_code"),
  linkCode: text("link_code"),
  // Cone-based servings model (Mark feedback, 2026-12-12): for
  // ice-cream businesses, sales are counted by serving — Single
  // (1 scoop), Double (2 scoops) and Waffle. The waffle serving's
  // scoops-per-serving is configurable per business because the
  // exact number is still to be confirmed with Mark; it defaults
  // to 1 and is NEVER hard-coded in derivation logic — every
  // derived-scoop figure reads this column. The three serving
  // prices are the business's own menu prices per serving type
  // (null until the business sets them; the Ed's sample carries
  // its own sample prices client-side).
  waffleScoopsPerServing: integer("waffle_scoops_per_serving")
    .notNull()
    .default(1),
  servingSinglePrice: real("serving_single_price"),
  servingDoublePrice: real("serving_double_price"),
  servingWafflePrice: real("serving_waffle_price"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One sent requisition (Alpha 0.71): the station's current
// outstanding requisition (status "outstanding") or a completed one
// kept on file in the requisition history (status "closed", once
// every line has been checked off Received / Not received).
export const bitRequisitions = sqliteTable("bit_requisitions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  // Fire Station-YY-MM-DD, e.g. 226-26-11-14.
  reqNo: text("req_no").notNull(),
  status: text("status", { enum: ["outstanding", "closed"] })
    .notNull()
    .default("outstanding"),
  // The shift (platoon) that ran the inventory check this
  // requisition was finished from — the Checks tab's Shift
  // selector letter (A–D), recorded at send time so the
  // Requisitions tab can file the requisition under its
  // shift's folder and label which shift saved it. Null on
  // requisitions sent before the shift was recorded.
  shift: text("shift"),
  // Who prepared / approved this requisition, snapshotted from
  // the business's header fields at send time (Beta 0.06, audit
  // #15) so the state — Prepared by → Approved by → Sent — stays
  // on file even if the header names later change. Null on
  // requisitions sent before the approver step existed.
  preparedBy: text("prepared_by"),
  preparedAt: integer("prepared_at", { mode: "timestamp_ms" }),
  approvedBy: text("approved_by"),
  approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
  sentAt: integer("sent_at", { mode: "timestamp_ms" }).notNull(),
  closedAt: integer("closed_at", { mode: "timestamp_ms" }),
  // The approved filled REQ form (PDF), saved when the form is
  // approved from the review pop-up that opens the moment an
  // inventory check finishes: the exact bytes the reviewer
  // approved, kept as base64 so the Requisition tab's Download
  // PDF button serves this copy rather than a rebuild. Null on
  // requisitions sent the older way ("Mark requisition as
  // sent"), which never saved a form.
  formPdfBase64: text("form_pdf_base64"),
  formPageCount: integer("form_page_count"),
  formSavedAt: integer("form_saved_at", { mode: "timestamp_ms" }),
  // The review pop-up's fill-out, retained on the requisition
  // when its form is approved (Derek, 2026-11-19): the
  // Division, the typed D.O. initials, the Notes and the
  // typed Filled by initials exactly as reviewed, so editing
  // that requisition later reopens the review stage
  // auto-populated with them instead of blank. (The D.O. name
  // rides in preparedBy, as before.) Null on requisitions
  // sent before the retention existed or by the older send
  // path.
  formDivision: text("form_division"),
  formDoInitials: text("form_do_initials"),
  formNotes: text("form_notes"),
  formFilledByInitials: text("form_filled_by_initials"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One line of a sent requisition. item_id links back to the
// tracked inventory item when the line came from stock (null for
// catalogue lines ordered straight onto the requisition). status
// is the SOG check-off: "pending" until the Duty Officer checks
// the delivery, then "received" (qty_received applied to stock) or
// "not_received". A not-received line is NEVER back-ordered: it
// resurfaces on the next requisition build badged "Resubmitted"
// until a later requisition line supersedes it (superseded_by =
// that line's id).
export const bitRequisitionLines = sqliteTable("bit_requisition_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  requisitionId: integer("requisition_id").notNull(),
  businessId: integer("business_id").notNull().default(1),
  itemId: integer("item_id"),
  name: text("name").notNull(),
  materialNo: text("material_no"),
  qtyOrdered: integer("qty_ordered").notNull(),
  unit: text("unit").notNull().default("units"),
  category: text("category").notNull().default("Other"),
  status: text("status", {
    enum: ["pending", "received", "not_received"],
  })
    .notNull()
    .default("pending"),
  qtyReceived: integer("qty_received"),
  // Attribution (audit #5, Primary vs Connected): the role that
  // checked this line off; null while pending and on check-offs
  // from before attribution (read as "primary"). The check-off's
  // Undo follows the requisition-check-offs policy and the
  // ownership rule against this role.
  checkedOffBy: text("checked_off_by", {
    enum: ["primary", "connected"],
  }),
  // When the line was checked off (Beta 0.15): the single Undo
  // button in Settings reverts the app's LAST action, and a
  // check-off's place in that order comes from this stamp. Null
  // while pending, and on check-offs from before the column
  // existed (those order by the requisition's sent date instead).
  checkedOffAt: integer("checked_off_at", { mode: "timestamp_ms" }),
  supersededBy: integer("superseded_by"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Quartermaster catalogue reference entries (Alpha 0.71): for TFS,
// the OfficiallyDressed "SHORELINE" PPE catalogue items 125–208
// (description + Material # = the catalogue number), seeded by the
// seed action. Since Alpha 0.72 the catalogue items are regular
// tracked inventory (bit_items, category "Quartermaster
// catalogue", converted by convertBitTfsCatalogueToInventory);
// these rows are kept on file as the original reference list and
// for any draft extras that still point at them.
export const bitCatalogue = sqliteTable(
  "bit_catalogue",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    materialNo: text("material_no").notNull(),
    description: text("description").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    uniqueIndex("bit_catalogue_business_material_unique").on(
      t.businessId,
      t.materialNo,
    ),
  ],
);

// Catalogue entries the user has put straight onto the requisition
// currently being built (they are not tracked inventory). Folded
// into the requisition's lines when it is marked sent, then
// cleared.
export const bitRequisitionDraftExtras = sqliteTable(
  "bit_requisition_draft_extras",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    catalogueId: integer("catalogue_id").notNull(),
    name: text("name").notNull(),
    materialNo: text("material_no"),
    qty: integer("qty").notNull().default(1),
    unit: text("unit").notNull().default("each"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
);

export const bitItems = sqliteTable(
  "bit_items",
  {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // The business this item belongs to (bit_business.id). Item
  // names are unique per business, not globally.
  businessId: integer("business_id").notNull().default(1),
  name: text("name").notNull(),
  category: text("category").notNull(),
  zone: text("zone").notNull(),
  // On-hand is a REAL: whole-number businesses only ever store
  // whole counts, but a Bar / Pub profile business counts open
  // bottles and kegs in tenths (Alpha 0.75 fractional counting),
  // so a count like 0.7 must round-trip. (SQLite stores the
  // fractional values in the integer-affinity column as REAL —
  // the column type in the database is unchanged.)
  onHand: real("on_hand").notNull().default(0),
  unit: text("unit").notNull().default("units"),
  par: integer("par").notNull().default(0),
  // Amount needed for the order (Beta 0.24): requisition
  // businesses (TFS) don't work to pars — on a check the crew
  // walks the storage areas and enters how many of an item to
  // order, and that amount is kept here as the item's standing
  // entry on the order list. The requisition draft is built
  // from these amounts; sending / approving a requisition
  // clears the amounts it carried. Always 0 for businesses
  // that count against pars.
  neededQty: integer("needed_qty").notNull().default(0),
  packSize: integer("pack_size").notNull().default(1),
  supplier: text("supplier"),
  sku: text("sku"),
  // Optional expiry date ("YYYY-MM-DD", Alpha 0.75): only
  // businesses whose needs profile includes expiry tracking set
  // it (Ice Cream Shop, Restaurant, Bakery, Café / Coffee Shop,
  // Food Truck). Null = no date tracked; the item behaves exactly
  // as before.
  expiryDate: text("expiry_date"),
  tagsJson: text("tags_json").notNull().default("[]"),
  // Manifest model (Beta 0.16): a business's items split into the
  // ACTIVE LIST (on_list = 1 — the items its category sections in
  // Inventory Checks, the Inventory tab lists, the order /
  // requisition builders and the weekly cycle count work from)
  // and the MANIFEST (on_list = 0 — the full searchable catalogue:
  // the supplied TFS manifest and every imported manifest's items
  // wait here, out of the category sections, until the user picks
  // one from a search, which puts it on the list, stars it, and
  // asks for its par). Manually added items, starter-pack items
  // and POS items are on the list; manifest imports land in the
  // manifest. starred = 1 marks an item the user picked from a
  // search — starred items sort first in manifest search results.
  onList: integer("on_list").notNull().default(1),
  starred: integer("starred").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  },
  (t) => [
    uniqueIndex("bit_items_business_name_unique").on(t.businessId, t.name),
  ],
);

// Waste log (Alpha 0.75): one row per waste entry recorded from
// the Inventory tab — waste-log-profile businesses only (their
// needs profile is the only one with a waste log). Logging an
// entry deducts the quantity from the item's on-hand count; the
// item's name and unit are snapshotted so the history stays
// readable even if the item is later renamed or removed.
export const bitWasteLog = sqliteTable("bit_waste_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  itemId: integer("item_id"),
  itemName: text("item_name").notNull(),
  unit: text("unit").notNull().default("units"),
  quantity: integer("quantity").notNull(),
  reason: text("reason", {
    enum: [
      "Spoilage",
      "Expired",
      "Breakage",
      "Other",
      // Ice-cream waste reasons (Derek, 2026-12-09): the reasons a
      // make-in-house ice cream shop actually throws tubs away for —
      // offered by the waste log on Ice Cream Shop businesses, on
      // top of the generic four above.
      "Overproduction",
      "Past its best",
      "Melted",
      "Dropped/damaged",
      "Freezer failure",
    ],
  })
    .notNull()
    .default("Spoilage"),
  // Undo coverage (Beta 0.01 batch, audit #5): the quantity
  // actually deducted from on-hand at log time (the log clamps at
  // zero, so it can be less than `quantity`), and the undone flag
  // undoBitWaste sets when it restores exactly that amount and
  // retires the entry. Null stockDeducted on rows logged before
  // this column existed — undo falls back to `quantity`.
  stockDeducted: real("stock_deducted"),
  undone: integer("undone").notNull().default(0),
  // Attribution (audit #5, Primary vs Connected): the role that
  // logged this waste entry; null reads as "primary".
  actor: text("actor", { enum: ["primary", "connected"] }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Production & batch log (Derek, 2026-12-08): one row per batch
// a make-in-house business records from the Inventory tab —
// Ice Cream Shop and Bakery needs profiles (their goods are made,
// not just bought). Logging a batch ADDS its yield to the item's
// on-hand count (the mirror of the waste log's deduction); the
// item's name and unit are snapshotted so the history stays
// readable even if the item is later renamed or removed.
// madeOn is the day the batch was made ("YYYY-MM-DD", chosen by
// the user — a batch can be logged after the fact); batchSize,
// ingredients and notes are the maker's own free-text record of
// the batch ("12 L", "cream, sugar, cocoa…"). batchCost is what
// the batch cost to make (dollars, optional — Derek, 2026-12-08);
// divided by the yield it feeds the Analytics cost-per-unit
// chart. stockAdded is the amount actually added to on-hand at
// log time (the profile's count rounding can change it) so undo
// removes exactly that.
export const bitProductionLog = sqliteTable("bit_production_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  itemId: integer("item_id"),
  itemName: text("item_name").notNull(),
  unit: text("unit").notNull().default("units"),
  yieldQty: real("yield_qty").notNull(),
  batchSize: text("batch_size"),
  ingredients: text("ingredients"),
  notes: text("notes"),
  // What the batch cost to make, in dollars; null when the maker
  // didn't record one. Optional so older entries and quick logs
  // stay valid — the cost-per-unit chart only reads entries that
  // carry a cost.
  batchCost: real("batch_cost"),
  madeOn: text("made_on").notNull(),
  stockAdded: real("stock_added"),
  undone: integer("undone").notNull().default(0),
  // Attribution (audit #5, Primary vs Connected): the role that
  // logged this batch; null reads as "primary".
  actor: text("actor", { enum: ["primary", "connected"] }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bitRounds = sqliteTable("bit_rounds", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  counterName: text("counter_name").notNull(),
  // Category the round was filtered to; null = all categories.
  // (Column name predates categories-only.)
  zoneFilter: text("zone_filter"),
  counted: integer("counted").notNull(),
  total: integer("total").notNull(),
  // JSON array of { item, book, counted } for counted items whose
  // count differed from the book count.
  variancesJson: text("variances_json").notNull().default("[]"),
  // JSON array of item names at or below par after the round.
  belowParJson: text("below_par_json").notNull().default("[]"),
  // JSON array of { freezer, tempC } readings taken during the
  // round (tempC null = not recorded).
  freezerJson: text("freezer_json").notNull().default("[]"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Per-item count history (Alpha 0.79): one row for EVERY item
// counted in a finished check — not just the variances — written
// by finishBitRound alongside the bit_rounds summary. The item's
// name, category, book count before the check, counted value and
// par at the time are snapshotted so the Trends view can show
// counts over time even if the item is later renamed or removed.
// History starts with the first check finished after Alpha 0.79;
// nothing is backfilled.
export const bitItemSnapshots = sqliteTable("bit_item_snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  itemId: integer("item_id"),
  itemName: text("item_name").notNull(),
  category: text("category").notNull(),
  // REAL like bit_items.on_hand: fractional-counting businesses
  // count in tenths.
  bookCount: real("book_count").notNull(),
  counted: real("counted").notNull(),
  par: integer("par").notNull().default(0),
  // Variance follow-through (Alpha 0.82): the reason recorded for
  // this snapshot's variance on the check's Finish summary (null
  // until the counter picks one; only meaningful when counted ≠
  // bookCount), and whether this snapshot's counted value came
  // from the one blind recount allowed per item per round (the
  // recount replaces `counted`; bookCount never changes).
  varianceReason: text("variance_reason", {
    enum: ["Used", "Damaged", "Expired", "Missing", "Counting error"],
  }),
  recounted: integer("recounted").notNull().default(0),
  roundId: integer("round_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Dated stock-in / adjustment events (Alpha 0.79): one row each
// time an item's on-hand changes OUTSIDE a finished check — a
// requisition Received check-off ("requisition_received") or an
// Inventory-tab count change ("manual_count", or "voice_count"
// when the change was a voice update the user confirmed — the
// Recent changes list labels the two "Manual entry" / "Voice
// entry") — so usage between checks can be computed as previous
// count + receipts − current count. `delta` is the signed
// change applied to on-hand.
export const bitStockEvents = sqliteTable("bit_stock_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  itemId: integer("item_id"),
  itemName: text("item_name").notNull(),
  delta: real("delta").notNull(),
  source: text("source", {
    enum: ["requisition_received", "manual_count", "voice_count"],
  }).notNull(),
  // Undo coverage (Beta 0.01 batch, audit #5): an undone event's
  // stock change has been reversed (a manual count from the
  // Inventory tab via undoBitStockEvent, a requisition receipt
  // via undoBitRequisitionCheckOff) and Trends' usage math
  // excludes it, so the numbers stay consistent with the counts.
  undone: integer("undone").notNull().default(0),
  // Attribution (audit #5, Primary vs Connected): the role that
  // made this stock change; null reads as "primary".
  actor: text("actor", { enum: ["primary", "connected"] }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One confirmed manifest import (Beta 0.01 batch, audit #5): the
// record a manifest import's Undo reverts from. changes_json is
// an array of { name, itemId, added, priorOnHand } — one entry
// per line the import touched: `added` lines name the item the
// import created (undo deletes it), the rest carry the item's
// on-hand from BEFORE the import set it (undo restores exactly
// that). Written by importBitManifest for every import that
// changed anything, whether it came from a file or a photo scan
// (scan_id set in the scan case).
export const bitManifestImports = sqliteTable("bit_manifest_imports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  scanId: integer("scan_id"),
  changesJson: text("changes_json").notNull().default("[]"),
  undone: integer("undone").notNull().default(0),
  // Attribution (audit #5, Primary vs Connected): the role that
  // confirmed this import; null reads as "primary".
  actor: text("actor", { enum: ["primary", "connected"] }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Saved manifest files (Beta 0.16): every manifest uploaded to
// the app is kept as its own file in the app's own file storage
// — one row per file, listed in the Inventory tab's Saved
// manifests library. (Beta 0.17: when the business has connected
// its own Google Drive — bit_drive_connections below — each
// saved file is ALSO backed up there as a new Drive file; the
// drive_* columns record that backup. The app's storage stays
// the copy searches and downloads read.) kind "file" is
// an uploaded CSV / TSV / text manifest (its text is kept in
// content_text so the exact file can be downloaded again —
// ctx.blobs has no byte-read, the same reason requisition forms
// keep their PDF in-row); kind "photo" is a manifest photo (its
// bytes are the scan's blob, blob_key mirrors the scan's image
// key, scan_id links the scan); kind "builtin" is a manifest
// that shipped with the app (the TFS Station 226 catalogue —
// content_text holds its bundled export). Searches read the
// manifest ITEMS (bit_items with on_list = 0) these files
// produced; this table is the file record of where they came
// from.
export const bitManifestFiles = sqliteTable("bit_manifest_files", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["file", "photo", "builtin"] })
    .notNull()
    .default("file"),
  itemCount: integer("item_count").notNull().default(0),
  contentText: text("content_text"),
  blobKey: text("blob_key"),
  mimeType: text("mime_type"),
  scanId: integer("scan_id"),
  // Google Drive backup (Beta 0.17): the id and view link of the
  // backup copy in the business's connected Drive, when it was
  // backed up, and the last backup failure for this file (null
  // when the last attempt succeeded or none was made). A failed
  // backup never affects the copy kept here.
  driveFileId: text("drive_file_id"),
  driveUrl: text("drive_url"),
  driveBackedUpAt: integer("drive_backed_up_at", {
    mode: "timestamp_ms",
  }),
  driveError: text("drive_error"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Cloud backup connections (Beta 0.17 as Google Drive only;
// Beta 0.18 generalized to the cloud providers the app can
// reach): ONE connection per business, saved from the setup
// wizard's Cloud step or the Inventory tab's Connect Cloud
// panel. Bring-your-own: each business connects its OWN cloud
// account with its OWN credentials — nothing is shared between
// businesses. The credential columns are provider-shaped:
//  - OAuth providers (google / dropbox / onedrive / box):
//    client_id / client_secret are the owner's own OAuth client,
//    refresh_token is the refresh token minted for that client.
//  - webdav (Nextcloud, ownCloud, a NAS…): client_id is the
//    username, client_secret the password or app password,
//    refresh_token is empty; config_json holds { url } — the
//    server's base address.
//  - s3 (Amazon S3 or an S3-compatible store): client_id is the
//    access key id, client_secret the secret access key,
//    refresh_token is empty; config_json holds
//    { bucket, region, endpoint } (endpoint null = Amazon).
// folder_name is the backup folder / path / key prefix inside
// the cloud; folder_id is its provider-side id where the
// provider has one (Google, Box). Secrets are stored server-side
// only and NEVER returned by getBitState (it reports the
// provider, the connected account's label, the folder name and
// when it was connected). account_email holds that account
// label (an email where the provider reports one; the bucket or
// server host otherwise). Deleting the row disconnects.
export const bitDriveConnections = sqliteTable("bit_drive_connections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().unique(),
  provider: text("provider", {
    enum: ["google", "dropbox", "onedrive", "box", "webdav", "s3"],
  })
    .notNull()
    .default("google"),
  clientId: text("client_id").notNull(),
  clientSecret: text("client_secret").notNull(),
  refreshToken: text("refresh_token").notNull(),
  configJson: text("config_json"),
  accountEmail: text("account_email"),
  folderId: text("folder_id"),
  folderName: text("folder_name")
    .notNull()
    .default("HitBit manifest backups"),
  lastError: text("last_error"),
  connectedAt: integer("connected_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bitManifestScans = sqliteTable("bit_manifest_scans", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  imageBlobKey: text("image_blob_key"),
  imageMimeType: text("image_mime_type"),
  status: text("status", {
    enum: ["pending", "proposed", "confirmed", "dismissed"],
  })
    .notNull()
    .default("pending"),
  // JSON array of { name, category, count, unit, par, supplier }
  // extracted by the reader job.
  linesJson: text("lines_json"),
  note: text("note"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bitPosTransactions = sqliteTable("bit_pos_transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  itemId: integer("item_id"),
  itemName: text("item_name"),
  posRef: text("pos_ref").notNull(),
  quantity: integer("quantity").notNull(),
  source: text("source").notNull(),
  externalId: text("external_id"),
  matched: integer("matched").notNull().default(1),
  belowPar: integer("below_par").notNull().default(0),
  undone: integer("undone").notNull().default(0),
  // Attribution (audit #5, Primary vs Connected): the role this
  // copy was acting as when the sale/sync was applied; null
  // reads as "primary".
  actor: text("actor", { enum: ["primary", "connected"] }),
  resolved: integer("resolved").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One row per daily-pull run (Alpha 0.67): when it ran, which
// provider, which day it pulled (day_key — a YYYY-MM-DD calendar
// day, or a Toast YYYYMMDD businessDate), how many orders it saw,
// how many lines applied / stayed unmatched / were duplicates of
// an earlier pull, and its outcome — status "ok", "skipped" (the
// provider cannot be pulled yet), or "error" with the failure in
// `error`. The POS panel shows the newest row as the last pull.
export const bitPosSyncRuns = sqliteTable("bit_pos_sync_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  provider: text("provider").notNull(),
  status: text("status").notNull(),
  dayKey: text("day_key"),
  ordersSeen: integer("orders_seen").notNull().default(0),
  linesApplied: integer("lines_applied").notNull().default(0),
  linesUnmatched: integer("lines_unmatched").notNull().default(0),
  duplicates: integer("duplicates").notNull().default(0),
  error: text("error"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bitPosMappings = sqliteTable(
  "bit_pos_mappings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    // Unique per business: two businesses can each remember a
    // mapping for the same POS reference.
    posRef: text("pos_ref").notNull(),
    itemId: integer("item_id").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    uniqueIndex("bit_pos_mappings_business_pos_ref_unique").on(
      t.businessId,
      t.posRef,
    ),
  ],
);

// Business analytics (Alpha 0.76): a per-business monthly
// dataset behind the BIT Analytics tab, which is shown only for
// businesses that have rows here. Seeded for The Daily Scoop from
// the "BIT Sim 01" 12-month simulation (Dec 2025 – Nov 2026) by
// the seedBitSim01 action; every statistic the tab shows is
// computed from these rows (plus the live item list for the
// current inventory value). Money columns are REAL dollars.
export const bitAnalyticsMonths = sqliteTable(
  "bit_analytics_months",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    // "YYYY-MM" — the sort key; label is the display form
    // ("Dec 2025").
    monthKey: text("month_key").notNull(),
    label: text("label").notNull(),
    daysOpen: integer("days_open").notNull(),
    transactions: integer("transactions").notNull(),
    unitsSold: integer("units_sold").notNull(),
    revenue: real("revenue").notNull(),
    cogs: real("cogs").notNull(),
    wasteCost: real("waste_cost").notNull(),
    grossProfit: real("gross_profit").notNull(),
    netProfit: real("net_profit").notNull(),
    ordersPlaced: integer("orders_placed").notNull(),
    stockoutEvents: integer("stockout_events").notNull(),
    endingInventoryValue: real("ending_inventory_value").notNull(),
  },
  (t) => [
    uniqueIndex("bit_analytics_months_business_month_unique").on(
      t.businessId,
      t.monthKey,
    ),
  ],
);

// Annual menu results for the same dataset: one row per menu
// item with its units sold and revenue over the period.
export const bitAnalyticsMenu = sqliteTable(
  "bit_analytics_menu",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    name: text("name").notNull(),
    units: integer("units").notNull(),
    revenue: real("revenue").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    uniqueIndex("bit_analytics_menu_business_name_unique").on(
      t.businessId,
      t.name,
    ),
  ],
);

// One summary row per business with a dataset: the dataset's
// label and period, the stockout loss figures, the notable waste
// breakdown (JSON array of { name, tubs }), and the per-item unit
// costs (JSON object, inventory item name → dollars) the tab
// multiplies by the LIVE on-hand counts to value the inventory
// currently on the shelves.
export const bitAnalyticsSummary = sqliteTable(
  "bit_analytics_summary",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    label: text("label").notNull(),
    periodLabel: text("period_label").notNull(),
    lostRevenue: real("lost_revenue").notNull(),
    lostUnits: integer("lost_units").notNull(),
    stockoutEvents: integer("stockout_events").notNull(),
    wasteJson: text("waste_json").notNull().default("[]"),
    itemCostsJson: text("item_costs_json").notNull().default("{}"),
  },
  (t) => [
    uniqueIndex("bit_analytics_summary_business_unique").on(t.businessId),
  ],
);

// ---- BIT Suppliers (Derek, 2026-12-07) ---------------------------
// The Suppliers tab's own records, per business. Items already
// carry a free-text supplier name; these tables let the user
// keep a proper book on each supplier: a profile (contact,
// lead time, notes), the orders placed with them (order date,
// expected and actual delivery dates, status, total), a dated
// price log per item (so price fluctuations read as a history,
// never a single overwritten number), and sale scans — dated
// sale / offer observations recorded against a supplier (sale
// price vs regular price, validity window). Orders, prices and
// scans snapshot the supplier's name so the history stays
// readable even if the profile is later renamed or removed.
export const bitSuppliers = sqliteTable(
  "bit_suppliers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    name: text("name").notNull(),
    contactName: text("contact_name"),
    email: text("email"),
    phone: text("phone"),
    website: text("website"),
    notes: text("notes"),
    leadTimeDays: integer("lead_time_days"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    uniqueIndex("bit_suppliers_business_name_unique").on(
      t.businessId,
      t.name,
    ),
  ],
);

export const bitSupplierOrders = sqliteTable("bit_supplier_orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  supplierId: integer("supplier_id"),
  supplierName: text("supplier_name").notNull(),
  // Calendar dates as "YYYY-MM-DD" keys, like item expiries.
  orderDate: text("order_date").notNull(),
  expectedDate: text("expected_date"),
  deliveredDate: text("delivered_date"),
  status: text("status", {
    enum: ["ordered", "in_transit", "delivered", "cancelled"],
  })
    .notNull()
    .default("ordered"),
  total: real("total"),
  notes: text("notes"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bitSupplierPrices = sqliteTable("bit_supplier_prices", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  supplierId: integer("supplier_id"),
  supplierName: text("supplier_name").notNull(),
  itemName: text("item_name").notNull(),
  price: real("price").notNull(),
  unit: text("unit").notNull().default("units"),
  recordedDate: text("recorded_date").notNull(),
  note: text("note"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bitSupplierSaleScans = sqliteTable(
  "bit_supplier_sale_scans",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    supplierId: integer("supplier_id"),
    supplierName: text("supplier_name").notNull(),
    itemName: text("item_name"),
    title: text("title").notNull(),
    salePrice: real("sale_price"),
    regularPrice: real("regular_price"),
    validFrom: text("valid_from"),
    validTo: text("valid_to"),
    note: text("note"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
);

// Check-off state for recipe-needs rows on the Shopping List,
// keyed "<mealId>::<ingredientKey>". Same flag pattern as
// checked_items (the row is kept and flipped, never deleted on
// un-check), but pruned by getRecipeNeeds reads instead of
// saveList: a row whose meal or ingredient no longer needs
// anything is dropped when it is next read as stale.
export const recipeNeedChecks = sqliteTable("recipe_need_checks", {
  needKey: text("need_key").primaryKey(),
  checked: integer("checked").notNull().default(1),
  checkedAt: integer("checked_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Whole-app backups (Beta 0.29, HIT To Do item 15 — "Backups and
// safeguards", slice 1): one row per saved backup of the ENTIRE
// app database (both sides — HIT lists/planner and every BIT
// business), taken from the Backups & safeguards page in Settings.
// `payload` is the backup file itself as JSON text: every app
// table's rows, keyed by table name, in raw stored form so a
// restore round-trips exactly. `kind` is "manual" for a backup
// the user asked for, or "safety" for the automatic snapshot the
// restore path takes of the CURRENT data immediately before it
// replaces anything — a restore can therefore always be undone
// by restoring its safety snapshot. `summary` is JSON counts
// (per-table row counts + headline figures) computed at creation
// and re-verified against the live tables after a restore.
// Receipt / manifest / requisition photos live in blob storage,
// not the database; their rows (and blob keys) are backed up
// here, the photo bytes stay in the app's own file storage.
// Recipe Generator library rotation (Derek, 2026-11-25): one row
// per recipe TheMealDB library search has ever suggested, keyed by
// the library's own meal id. `suggested_round` is the search round
// (each search stamps one past the highest round stamped so far)
// in which the recipe was most recently shown as a suggestion;
// `acted_round`
// is the round in which the user last USED one of its suggestions
// (opened it in full) or SAVED it to the Meal List — 0 when neither
// has ever happened. A recipe whose latest suggestion round is
// newer than its last acted round was passed over, so the next
// search sorts it behind recipes never suggested (or acted on
// since) — the end of the line — while matched-item count stays
// the ranking within each group. RETIRED the same day by the
// reserve-library rework: suggestion ordering went random, then
// the reserve model (library_recipe_reserve below) replaced the
// search outright. The table and its rows stay in place,
// untouched, as history; nothing reads or writes it any more.
export const libraryRecipeRotation = sqliteTable(
  "library_recipe_rotation",
  {
    recipeId: text("recipe_id").primaryKey(),
    suggestedRound: integer("suggested_round").notNull().default(0),
    actedRound: integer("acted_round").notNull().default(0),
  },
);

// Recipe Generator reserve library (Derek, 2026-11-25): the
// mini library the generator serves from. One row per recipe
// held in reserve for ONE pool — a pool is a (meal type ×
// protein option) pair, plus a vegetarian pool per meal type
// (protein_key "__vegetarian__"). Each pool holds 5 recipes:
// built automatically for every food protein option in the
// user's inventory (ensureRecipeReserves) and topped back up
// to 5 whenever it drops below (a pick, a second denial, or a
// newly added protein). `term` is the TheMealDB ingredient the
// pool's recipes were found under (a protein's own name, or a
// protein keyword inside it when the name itself lists
// nothing). `denies` counts the times this recipe was served
// from this pool and NOT picked: at 2 the row is deleted, the
// recipe is recorded in library_recipe_exclusions, and the
// pool tops up with a fresh recipe. `last_served_at` drives
// the round-robin serve order (never-served first, then
// longest-ago) — a passed recipe goes to the back of the
// rotation for one more round. Rows are written only by the
// reserve actions in actions.ts (ensure / serve / pick).
export const libraryRecipeReserve = sqliteTable(
  "library_recipe_reserve",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    mealType: text("meal_type").notNull(),
    proteinKey: text("protein_key").notNull(),
    proteinName: text("protein_name").notNull(),
    term: text("term").notNull(),
    recipeId: text("recipe_id").notNull(),
    recipeName: text("recipe_name").notNull(),
    thumb: text("thumb"),
    // Web-sourced reserve rows only (the Ground Bison web
    // reserve, Derek 2026-11-26): the source page the recipe is
    // read from when served, and the site's name for the source
    // link. Null on TheMealDB rows, whose details come from the
    // library by recipeId instead.
    sourceUrl: text("source_url"),
    sourceSite: text("source_site"),
    denies: integer("denies").notNull().default(0),
    lastServedAt: integer("last_served_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    uniqueIndex("library_recipe_reserve_pool_idx").on(
      t.mealType,
      t.proteinKey,
      t.recipeId,
    ),
  ],
);

// Library recipes removed from the generator for good (Derek,
// 2026-11-25): one row per TheMealDB recipe id that must never
// be suggested, served, or held in reserve again — reason
// "saved" when the user picked it onto the Meal List, "denied"
// when it was served and passed over twice. Written by
// pickReserveRecipe and serveReserveRecipe (the second-denial
// path); read by the exclusion loader alongside the saved
// meals' own library ids and names.
export const libraryRecipeExclusions = sqliteTable(
  "library_recipe_exclusions",
  {
    recipeId: text("recipe_id").primaryKey(),
    recipeName: text("recipe_name").notNull(),
    reason: text("reason", { enum: ["saved", "denied"] }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
);

// Recipe Swipe web searches (Derek, 2026-11-27): the swipe
// deck's third search tier. When the reserve pool and the wider
// TheMealDB search both come up empty for the picked proteins,
// startSwipeWebSearch opens one of these rows and a background
// agent task searches the wider web for "recipe" + the protein
// names, handing whatever recipes it finds — however unusual —
// back through saveSwipeWebResults, one swipe_web_recipes row
// each. A row is reused while an identical protein set has a
// search pending, or one that finished within the last hour.
export const swipeWebSearches = sqliteTable("swipe_web_searches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // The picked proteins as a JSON array of display names.
  proteinsJson: text("proteins_json").notNull(),
  // The questionnaire's limitation choices for this search, as
  // JSON { foodRestriction, allergies } — honoured when the
  // results are read back, exactly as the other tiers honour
  // them.
  prefsJson: text("prefs_json").notNull().default("{}"),
  // "pending" | "done" | "failed"
  status: text("status").notNull().default("pending"),
  note: text("note"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
});

// One recipe found by a swipe web search: its name, where it
// lives (the exact page URL and the site's name), its photo
// copied into the app's own blob storage when one could be
// fetched (image_blob_key; null renders without a photo — never
// a remote URL), and its ingredients / method exactly as the
// reader task extracted them from the page.
export const swipeWebRecipes = sqliteTable("swipe_web_recipes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  searchId: integer("search_id").notNull(),
  name: text("name").notNull(),
  sourceUrl: text("source_url").notNull(),
  sourceSite: text("source_site").notNull(),
  imageBlobKey: text("image_blob_key"),
  // JSON array of { name, quantity, unit }.
  ingredientsJson: text("ingredients_json").notNull().default("[]"),
  // JSON array of step strings, in order.
  stepsJson: text("steps_json").notNull().default("[]"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Idempotency ledger for the offline counting outbox: when a
 * count action (applyStockUpdate, adjustStock, recordStocktake,
 * setBitItemCount, finishBitRound) arrives carrying a clientOpId,
 * its response is stored here under that id. A replay of the same
 * op id (the device re-sending an action whose first response it
 * never saw) returns the stored response instead of applying the
 * count a second time, so outbox replay is exactly-once.
 */
export const clientOps = sqliteTable("client_ops", {
  opId: text("op_id").primaryKey(),
  action: text("action").notNull(),
  responseJson: text("response_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// ---- BIT Staff & Scheduling (generic template, Derek, 2026-12-07) ----
// A generic staffing template for every BIT business — no
// business-specific roles, areas or rules are baked in: roles and
// shift areas are free text the business itself uses. Employees
// carry contact details, an emergency contact, status, hire date,
// an optional hourly wage (used only for the week's labour-cost
// estimate), and a weekly availability pattern stored as JSON:
// { mon: { available, start, end }, … } keyed by weekday
// ("mon".."sun"); start/end are "HH:MM" or null (no set hours).
// Certifications and time off are their own rows so expiry /
// absence warnings can be computed per employee. Shifts are one
// row per placed shift: a date, start/end "HH:MM" times, a role,
// an optional area, and the assigned employee — employee_id null
// means the shift is still open (unfilled). The employee's name
// is snapshotted on shifts, time off and certifications so the
// history stays readable if a profile is later renamed/removed.
// Alpha 0.25 additions (Derek, 2026-12-07): optional per-employee
// HR caps (max weekly hours / shifts / consecutive days) the
// schedule's Auto-populate respects alongside availability and
// time off (vacation days), and a sick call-in safety net on
// shifts — a called-in flag plus a designated backup per shift.
export const bitEmployees = sqliteTable("bit_employees", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  name: text("name").notNull(),
  // JSON array of role names (free text, e.g. "Counter", "Kitchen").
  rolesJson: text("roles_json").notNull().default("[]"),
  phone: text("phone"),
  email: text("email"),
  emergencyContactName: text("emergency_contact_name"),
  emergencyContactPhone: text("emergency_contact_phone"),
  status: text("status", { enum: ["active", "seasonal", "inactive"] })
    .notNull()
    .default("active"),
  hireDate: text("hire_date"),
  // Optional dollars-per-hour; only feeds the labour estimate.
  hourlyWage: real("hourly_wage"),
  // Optional employer HR caps (Derek, 2026-12-07): the most hours
  // and shifts this person may be scheduled in one week, and the
  // most days in a row they may work. Null = no cap set. The
  // schedule's Auto-populate never assigns past a cap, and the
  // week view flags anyone scheduled over one.
  maxWeeklyHours: real("max_weekly_hours"),
  maxShiftsPerWeek: integer("max_shifts_per_week"),
  maxConsecutiveDays: integer("max_consecutive_days"),
  notes: text("notes"),
  // JSON weekly availability pattern (see header comment).
  availabilityJson: text("availability_json").notNull().default("{}"),
  // Employee-side connection (Derek, 2026-12-11 — the approved
  // scheduling sample built into BIT): how this profile is
  // linked to a person's own copy of the app. "none" — a plain
  // profile the business keeps; "invited" — the business sent an
  // invite and invite_code is waiting to be entered on the
  // person's copy; "join_requested" — the person asked to join
  // with the location's join code and the business hasn't
  // approved yet; "connected" — the person is linked and uses
  // the bare-bones employee side (Scheduling / Inventory Checks
  // / My Profile). person_token ties together the rows that are
  // the SAME person at more than one business (set from the
  // person's copy when they connect; null for profiles a
  // business created on its own).
  connectionStatus: text("connection_status", {
    enum: ["none", "invited", "join_requested", "connected"],
  })
    .notNull()
    .default("none"),
  inviteCode: text("invite_code"),
  personToken: text("person_token"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bitEmployeeCertifications = sqliteTable(
  "bit_employee_certifications",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    employeeId: integer("employee_id").notNull(),
    employeeName: text("employee_name").notNull(),
    name: text("name").notNull(),
    issuedDate: text("issued_date"),
    expiryDate: text("expiry_date"),
    notes: text("notes"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
);

export const bitEmployeeTimeOff = sqliteTable("bit_employee_time_off", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  employeeId: integer("employee_id").notNull(),
  employeeName: text("employee_name").notNull(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  reason: text("reason"),
  notes: text("notes"),
  // Request state (Derek, 2026-12-11): entries the business
  // records itself are "approved" (in force) — including every
  // row from before this column existed. An employee's own
  // request from their side starts "requested" and only takes
  // effect when the business approves it; "declined" requests
  // stay on the record so both sides can see the answer.
  status: text("status", { enum: ["requested", "approved", "declined"] })
    .notNull()
    .default("approved"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bitShifts = sqliteTable("bit_shifts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  // Null = an open shift nobody is assigned to yet.
  employeeId: integer("employee_id"),
  employeeName: text("employee_name"),
  date: text("date").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  role: text("role").notNull().default(""),
  area: text("area"),
  notes: text("notes"),
  // Sick call-in safety net (Derek, 2026-12-07): calledIn = 1
  // when the assigned employee has called in for this shift — the
  // assignment is cleared (employee_id null) and the shift stays
  // on the schedule flagged as needing cover, with the call-in
  // note. backupEmployeeId/Name name the designated backup the
  // Auto-populate picked for this shift (someone available, not
  // on time off, not already working then, under their HR caps),
  // so a call-in has a first person to ask.
  calledIn: integer("called_in").notNull().default(0),
  calledInNote: text("called_in_note"),
  backupEmployeeId: integer("backup_employee_id"),
  backupEmployeeName: text("backup_employee_name"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// ---- Employee connections, availability book & sister
// locations (Derek, 2026-12-11 — the approved scheduling
// sample, built into BIT on its existing staff model) --------
// bit_employee_availability_weeks — the dated availability
// book: one row per employee per week the employee has
// actually set, keyed by the week's Monday (YYYY-MM-DD).
// days_json is an array of 7 day objects (Monday first), each
// { am, mid, eve } booleans — the parts of the day the person
// can work. The book runs 8 weeks out (about 2 months); a week
// with NO row is "not set yet", which the manager side shows
// as exactly that — never as time off. This sits alongside the
// older repeating weekly pattern on bit_employees (which the
// schedule's Auto-populate still reads); the book is what the
// employee edits on their own side.
export const bitEmployeeAvailabilityWeeks = sqliteTable(
  "bit_employee_availability_weeks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    employeeId: integer("employee_id").notNull(),
    weekStart: text("week_start").notNull(),
    daysJson: text("days_json").notNull().default("[]"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
);

// bit_location_links — a sister-location link between two
// businesses in this app: from_business_id asked (by entering
// to_business_id's link code), to_business_id approves.
// status "requested" until approved, then "linked"; declining
// deletes the row, so a stored row is always a live request or
// a live link. Linked locations see each other's coverage
// requests (below) — nothing else is shared.
export const bitLocationLinks = sqliteTable("bit_location_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fromBusinessId: integer("from_business_id").notNull(),
  toBusinessId: integer("to_business_id").notNull(),
  status: text("status", { enum: ["requested", "linked"] })
    .notNull()
    .default("requested"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// bit_coverage_requests — one location (from_business_id)
// asking a linked sister location (to_business_id) to cover a
// shift. The asked location's manager offers one of their own
// employees (offered_*), and that employee answers from their
// own side: status flows open → offered → covered / declined
// (a declined offer returns the request to the asking location
// as declined; the asked location can offer someone else only
// by the asking location re-asking — kept simple, as sampled).
export const bitCoverageRequests = sqliteTable("bit_coverage_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fromBusinessId: integer("from_business_id").notNull(),
  toBusinessId: integer("to_business_id").notNull(),
  date: text("date").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  role: text("role").notNull().default(""),
  status: text("status", {
    enum: ["open", "offered", "covered", "declined"],
  })
    .notNull()
    .default("open"),
  offeredEmployeeId: integer("offered_employee_id"),
  offeredEmployeeName: text("offered_employee_name"),
  // Swap / coverage confirmation (Mark feedback, 2026-12-12):
  // when the offered employee confirms "I'll work this shift"
  // in the confirmation window, the acceptance takes effect and
  // this stamp records exactly when they confirmed. Null until
  // confirmed (and on every declined / still-open request). The
  // full commitment snapshot lives in bit_shift_confirmations
  // so the record survives even if the request row is later
  // edited — the manager's documented proof of commitment.
  confirmedAt: integer("confirmed_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// bit_shift_confirmations — the documented commitment log for
// shift swaps / coverage acceptances (Mark feedback, 2026-12-12).
// One row per employee confirmation: who confirmed, which shift
// (date + start–end + role), at which location (the business the
// shift is AT — the asking location for coverage), and when they
// confirmed. No manager approval is involved — the row IS the
// record the manager relies on if the employee doesn't show.
// coverage_id links back to the coverage request when the
// confirmation came through that flow; it stays nullable so a
// future direct-swap flow can log here too. Rows are never
// edited or deleted by the app.
export const bitShiftConfirmations = sqliteTable(
  "bit_shift_confirmations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // The business whose manager sees this record (the location
    // providing the cover — the offered employee's employer).
    businessId: integer("business_id").notNull().default(1),
    coverageId: integer("coverage_id"),
    employeeId: integer("employee_id").notNull(),
    employeeName: text("employee_name").notNull(),
    // The location the shift is at, snapshotted so the record
    // stays readable if a business is later renamed.
    locationBusinessId: integer("location_business_id").notNull(),
    locationBusinessName: text("location_business_name").notNull(),
    date: text("date").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    role: text("role").notNull().default(""),
    confirmedAt: integer("confirmed_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
);

// bit_analytics_servings — the servings layer for ice-cream
// businesses (Mark feedback, 2026-12-12): one row per serving
// type per business, holding how many of that serving were sold
// over the analytics dataset's period and the price charged for
// that serving type. Serving types: "single" (1 scoop),
// "double" (2 scoops), "waffle" (scoops-per-serving from the
// business's waffle_scoops_per_serving setting). Revenue per
// type is quantity × price; derived scoops per type are
// quantity × scoops-per-serving. The production analytics
// (produced vs scooped, days of cover, cost per tub) keep
// working off the DERIVED scoop total, never off raw serving
// counts. Non-ice-cream businesses simply have no rows here.
export const bitAnalyticsServings = sqliteTable(
  "bit_analytics_servings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    servingType: text("serving_type", {
      enum: ["single", "double", "waffle"],
    }).notNull(),
    quantity: integer("quantity").notNull().default(0),
    price: real("price").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    uniqueIndex("bit_analytics_servings_business_type_unique").on(
      t.businessId,
      t.servingType,
    ),
  ],
);

// ---- Employee-to-employee chat (Derek, 2026-12-12) --------------
// An in-app text chat inside the bare-bones employee side so the
// connected staff of ONE business can message each other —
// primarily to arrange shift swaps and coverage between
// themselves. Strictly employee-to-employee: the manager side
// has NO read path into these tables (the only thing a manager
// ever sees is the confirmation record in
// bit_shift_confirmations when a chat arrangement is confirmed
// through the Build 1 window).
// bit_employee_conversations — one 1:1 thread per pair of
// employees at one business. The pair is stored low-id first
// (employee_low_id < employee_high_id) with a unique index, so
// a pair has exactly one thread no matter who opens it first.
// bit_employee_messages — one row per message; sender name is
// snapshotted so the thread stays readable if a profile is
// renamed. kind "text" is a normal message; kind "proposal" is
// the system card a swap proposal posts into the thread (its
// proposal_id links to bit_swap_proposals).
// bit_swap_proposals — a shift swap / cover proposal made inside
// a conversation: the proposer offers a shift (their own shift
// row when shift_id is set, otherwise the date/times/role as
// described) to the other employee. Status flows proposed →
// confirmed / declined. Confirming goes through the SAME Build 1
// confirmation step: it writes a bit_shift_confirmations row
// (coverage_id null, location = this business) and, when
// shift_id names one of the proposer's shifts, reassigns that
// shift to the confirming employee — the arrangement leaves chat
// text and becomes a documented commitment.
export const bitEmployeeConversations = sqliteTable(
  "bit_employee_conversations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    businessId: integer("business_id").notNull().default(1),
    employeeLowId: integer("employee_low_id").notNull(),
    employeeHighId: integer("employee_high_id").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    uniqueIndex("bit_emp_conv_pair_unique").on(
      t.businessId,
      t.employeeLowId,
      t.employeeHighId,
    ),
  ],
);

export const bitEmployeeMessages = sqliteTable("bit_employee_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  businessId: integer("business_id").notNull().default(1),
  senderEmployeeId: integer("sender_employee_id").notNull(),
  senderName: text("sender_name").notNull(),
  body: text("body").notNull(),
  kind: text("kind", { enum: ["text", "proposal"] })
    .notNull()
    .default("text"),
  proposalId: integer("proposal_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bitSwapProposals = sqliteTable("bit_swap_proposals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull().default(1),
  conversationId: integer("conversation_id").notNull(),
  proposerEmployeeId: integer("proposer_employee_id").notNull(),
  proposerName: text("proposer_name").notNull(),
  recipientEmployeeId: integer("recipient_employee_id").notNull(),
  recipientName: text("recipient_name").notNull(),
  // The proposer's own shift being handed over, when the
  // proposal was made from one of their scheduled shifts; null
  // for a described cover shift (date/times/role below carry it).
  shiftId: integer("shift_id"),
  date: text("date").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  role: text("role").notNull().default(""),
  status: text("status", {
    enum: ["proposed", "confirmed", "declined"],
  })
    .notNull()
    .default("proposed"),
  confirmedAt: integer("confirmed_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// ---- Diagnostics & data health (producer tracker) ----------------
// bit_diagnostic_events — the in-app activity & error log for the
// producer view: one row per significant BIT event the server
// records (counts finished, batches logged / undone, waste logged /
// undone, manual count changes, health-check runs, bundle exports,
// failed operations the actions catch). business_id is the business
// the event belongs to (null for app-wide events). level is
// "info" | "warn" | "error"; kind is a short machine key
// (e.g. "round_finished", "production_logged", "health_run",
// "export", "error"); message is the human line shown in the log;
// detail_json is an optional JSON object with the event's figures.
// Rows are never edited — clearing the log deletes them outright
// (clearBitDiagnosticLog, producer only).
export const bitDiagnosticEvents = sqliteTable("bit_diagnostic_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id"),
  level: text("level", { enum: ["info", "warn", "error"] })
    .notNull()
    .default("info"),
  kind: text("kind").notNull(),
  message: text("message").notNull(),
  detailJson: text("detail_json"),
  actor: text("actor", { enum: ["primary", "connected"] }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// bit_health_runs — one row per data-health sweep run from the
// Diagnostics view: when it ran, for which business, how many
// checks passed / warned / failed, and the full results as JSON
// (array of { id, label, status, summary, issues: string[] }).
// The Diagnostics view shows the newest run; the export bundle
// carries it too.
export const bitHealthRuns = sqliteTable("bit_health_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull(),
  passCount: integer("pass_count").notNull().default(0),
  warnCount: integer("warn_count").notNull().default(0),
  failCount: integer("fail_count").notNull().default(0),
  resultsJson: text("results_json").notNull().default("[]"),
  actor: text("actor", { enum: ["primary", "connected"] }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// ---- BIT Help chatbot (v1) ---------------------------------------
// bit_help_conversations — one row per help-chat conversation: the
// business it belongs to, the role that asked (Primary / Connected —
// the bot serves BOTH; only the producer's review of these rows is
// Primary-only), and whether the user marked it resolved. The
// producer reads these in the Diagnostics "Help & support" section
// and in the export bundle: what users ask, what the bot couldn't
// answer (messages with no matched topic), and what stayed
// unresolved IS the refinement list.
// bit_help_messages — one row per message in a conversation, user
// and bot alike. A bot message carries the topic it matched
// (matched_topic_id) or null when it was the honest fallback; a user
// message carries the topic the bot matched it to, so top-asked
// topics and unresolved questions can be ranked straight from the
// user rows.
export const bitHelpConversations = sqliteTable("bit_help_conversations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  businessId: integer("business_id").notNull(),
  actor: text("actor", { enum: ["primary", "connected"] }),
  resolved: integer("resolved").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bitHelpMessages = sqliteTable("bit_help_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  businessId: integer("business_id").notNull(),
  role: text("role", { enum: ["user", "bot"] }).notNull(),
  text: text("text").notNull(),
  matchedTopicId: text("matched_topic_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const appBackups = sqliteTable("app_backups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  label: text("label").notNull(),
  kind: text("kind", { enum: ["manual", "safety"] })
    .notNull()
    .default("manual"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  payload: text("payload").notNull(),
  summary: text("summary").notNull().default("{}"),
  byteSize: integer("byte_size").notNull().default(0),
  // Cloud copy (2026-11-28): when a cloud is connected in
  // Settings (Connect → Cloud), that connected cloud is the
  // app's save path — every backup (manual and safety alike)
  // is ALSO written there as a new file in the connection's
  // backup folder, so nobody has to share a file out by hand
  // and hunt for it afterwards. These columns record that
  // copy: the provider and account it went to, the provider's
  // file id / path / key, a view link where the provider gives
  // one, when it landed — or the failure instead. The app's
  // own list always keeps the full backup; Download / Share
  // stays the outside-copy route when no cloud is connected.
  cloudProvider: text("cloud_provider"),
  cloudAccount: text("cloud_account"),
  cloudFileId: text("cloud_file_id"),
  cloudFileName: text("cloud_file_name"),
  cloudUrl: text("cloud_url"),
  cloudBackedUpAt: integer("cloud_backed_up_at", {
    mode: "timestamp_ms",
  }),
  cloudError: text("cloud_error"),
});

// ---- Rate limiting (Audit Fail #10, 2026-12-16) -------------------
// rate_limit_events — one row per counted attempt at a throttled
// action, keyed by scope. created_at is epoch milliseconds (plain
// integer, not timestamp_ms) because the limiter compares raw
// millisecond windows. Rows older than a scope's window are
// deleted opportunistically when the limiter runs for that scope,
// so the table stays small. Scope keys never carry secrets: the
// POS webhook scopes are keyed by a hash of the presented token,
// never the token itself.
export const rateLimitEvents = sqliteTable(
  "rate_limit_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    scopeKey: text("scope_key").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("rate_limit_events_scope_key_created_at_idx").on(
      t.scopeKey,
      t.createdAt,
    ),
  ],
);

// ---- App error reports (Audit fix sweep, 2026-12-23 — checks 56/41/42)
// app_error_reports — the app's own crash/error capture. One row
// per captured error or notable operational event:
//   source "client" — reported by the running app (error boundary,
//     window error / unhandled-rejection listeners, or the
//     Diagnostics "send test error" button) through
//     reportClientError.
//   source "server" — written by the action wrapper in actions.ts
//     when a server action throws (kind "action_error") or runs
//     past the slow threshold (kind "slow_action", with
//     duration_ms).
// message/detail are truncated at write time and must never carry
// secrets or personal data beyond what the error itself contained;
// the log is visible in the BIT Diagnostics "App status & error
// log" panel and is cleared from there (clearAppErrorLog). Rows
// are never edited.
export const appErrorReports = sqliteTable(
  "app_error_reports",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source", { enum: ["client", "server"] }).notNull(),
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    detail: text("detail"),
    actionName: text("action_name"),
    durationMs: integer("duration_ms"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("app_error_reports_created_at_idx").on(t.createdAt)],
);
