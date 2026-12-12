// BIT Help chatbot v1 — curated knowledge base + matcher.
//
// The help bot is deliberately NOT a free-form AI agent: it answers
// only from the curated topics below, which are written from BIT's
// verified flows (the same flows the pilot pre-flight walks). Every
// topic carries the exact tap path, so answers guide the user
// instead of describing the app in paragraphs. Matching is plain
// keyword / alias scoring — deterministic, offline-safe, and unit-
// testable. A question that doesn't clear the confidence threshold
// gets the honest fallback (no answer invented) and the escalation
// offer; the conversation is logged either way so the producer can
// see where users stumble.
//
// On top of each topic's own keywords, the matcher works off
// BIT_APP_SEARCH_TERMS below: the searchable vocabulary of the app
// itself — every tab name, section heading, button, field label,
// chart title and settings entry a user might type verbatim (or
// near enough), gathered by reading BIT's screens (BitApp.tsx and
// the BIT panels) rather than guessing how people talk. Each app
// term points at the topic(s) that answer for that part of the
// app, and QUESTION_SYNONYMS bridges the everyday words users
// reach for instead ("rota", "stocktake", "till") to the app's
// own words. Plurals are folded ("counts" → "count") on both
// sides, so the query is figured out from its focal words even
// when the phrasing matches no FAQ's wording.

export interface BitHelpContext {
  businessName: string;
  businessType: string;
  hasWasteLog: boolean;
  hasProductionLog: boolean;
  hasExpiryTracking: boolean;
  usesRequisition: boolean;
  isProducer: boolean;
  hasFreezers: boolean;
}

/** FAQ categories: the database is browsed by area of BIT, in
    tab order, so a user who doesn't know what to ask can still
    find the answer. */
export type BitHelpCategory =
  | "getting-started"
  | "dashboard"
  | "checks"
  | "inventory"
  | "production-waste"
  | "ordering"
  | "staff"
  | "analytics-pos"
  | "settings-data";

export const BIT_HELP_CATEGORIES: { id: BitHelpCategory; label: string; blurb: string }[] = [
  { id: "getting-started", label: "Getting started", blurb: "Moving around BIT, switching businesses, and getting help." },
  { id: "dashboard", label: "Dashboard", blurb: "The day at a glance: today's staff, urgent flags and the stats strip." },
  { id: "checks", label: "Inventory Checks", blurb: "Counting: starting, entering counts and Need amounts, freezer readings, finishing." },
  { id: "inventory", label: "Inventory", blurb: "The item list: pars, on-hand counts, categories and zones, expiry dates, recent changes." },
  { id: "production-waste", label: "Production & waste", blurb: "Batch logging, yields and costs, and the waste log with its reasons." },
  { id: "ordering", label: "Suppliers & Orders", blurb: "Supplier profiles, prices, the order list, order emails and requisitions." },
  { id: "staff", label: "Staff & Scheduling", blurb: "People, availability, shifts, call-ins and cover, time off and certifications." },
  { id: "analytics-pos", label: "Analytics & POS", blurb: "The sales and waste charts, and connecting a point-of-sale system." },
  { id: "settings-data", label: "Settings, backups & data", blurb: "Roles, Undo, backups, offline work, diagnostics and exporting your data." },
];

export interface BitHelpTopic {
  id: string;
  category: BitHelpCategory;
  title: string;
  /** Single words / short tokens that signal this topic. */
  keywords: string[];
  /** Whole phrases (matched against the normalized question). */
  phrases: string[];
  /** One-tap suggested question shown in the chat panel. */
  suggestion: string;
  /** Builds the answer for the asking business's context. */
  answer: (ctx: BitHelpContext) => string;
  /** Guided tap path, in order. */
  steps: (ctx: BitHelpContext) => string[];
  /** When false for a context, the topic is not offered or matched. */
  available?: (ctx: BitHelpContext) => boolean;
}

const wasteSteps = (): string[] => [
  "Open the Inventory tab",
  "Find the Waste log section",
  "Pick the item, enter the quantity wasted, choose a reason, then submit",
];

export const BIT_HELP_TOPICS: BitHelpTopic[] = [
  {
    id: "log-waste",
    category: "production-waste",
    title: "Log waste",
    keywords: ["waste", "wasted", "throw", "threw", "spoiled", "melted", "dropped", "tub", "discard"],
    phrases: ["log waste", "record waste", "throw away", "waste log", "how do i log waste"],
    suggestion: "How do I log waste?",
    answer: (ctx) =>
      ctx.hasWasteLog
        ? `Waste is logged in the Inventory tab's Waste log. Enter the quantity wasted and pick a reason — the quantity comes straight off that item's on-hand count (never below zero) and the entry lands in the waste history. If you log the wrong amount, Undo restores exactly what was deducted.`
        : `${ctx.businessName} doesn't have the waste log switched on — it is on for Ice Cream Shop, Restaurant and Independent Restaurant businesses. Waste can't be recorded as its own entry here; adjust the count in an inventory check instead and note the reason there.`,
    steps: (ctx) => (ctx.hasWasteLog ? wasteSteps() : ["Open the Inventory Checks tab", "Count the item at its corrected amount", "Finish the check so the corrected count is saved"]),
  },
  {
    id: "waste-reasons",
    category: "production-waste",
    title: "Waste reasons",
    keywords: ["reason", "reasons", "overproduction", "category", "categories"],
    phrases: ["waste reason", "waste reasons", "which reason", "what reason", "reason should i pick"],
    suggestion: "Which waste reason should I pick?",
    answer: (ctx) =>
      ctx.businessType === "Ice Cream Shop"
        ? "For an ice cream shop the reasons are: Overproduction (made more than sold), Past its best, Melted, Dropped/damaged, Freezer failure, Spoilage, Expired, and Other for anything that doesn't fit. Pick the closest one — the Waste by flavour & reason chart in Analytics groups by these reasons, so filing overproduction under Other would hide your biggest number."
        : "The waste reasons are Spoilage, Expired, Breakage and Other. Pick the closest one — waste reporting groups by reason, so a consistent pick keeps the numbers meaningful.",
    steps: () => ["Open the Inventory tab", "Open the Waste log", "The Reason list is on the waste entry form"],
    available: (ctx) => ctx.hasWasteLog,
  },
  {
    id: "log-batch",
    category: "production-waste",
    title: "Log a production batch",
    keywords: ["batch", "production", "made", "make", "yield", "batch cost", "recipe"],
    phrases: ["log a batch", "log batch", "production log", "record a batch", "made a batch"],
    suggestion: "How do I log a batch I made?",
    answer: (ctx) =>
      ctx.hasProductionLog
        ? "Batches are logged in the Production & batch log at the bottom of the Inventory Checks tab. Record what you made, the yield and the batch cost — the yield is added to that item's on-hand count, and the cost feeds the cost-per-unit figures in Analytics."
        : `${ctx.businessName} doesn't have the production & batch log switched on — it is on for businesses that make what they sell (Ice Cream Shop, Bakery). Stock you receive instead goes on through a check count or a supplier delivery.`,
    steps: (ctx) =>
      ctx.hasProductionLog
        ? ["Open the Inventory Checks tab", "Scroll to the Production & batch log at the bottom", "Pick the item, enter the yield, batch size and cost, then save"]
        : ["Open the Inventory Checks tab", "Count the item at its new amount", "Finish the check"],
    available: () => true,
  },
  {
    id: "finish-check",
    category: "checks",
    title: "Do a count / inventory check",
    keywords: ["count", "check", "inventory check", "weekly", "stocktake", "counting"],
    phrases: ["inventory check", "do a check", "weekly count", "finish a check", "how do i count", "start a check"],
    suggestion: "How do I do an inventory check?",
    answer: (ctx) =>
      `Counts happen in the Inventory Checks tab. Search or scan items and enter what you actually have${ctx.hasFreezers ? ", and enter the freezer temperatures when asked" : ""}. Finishing the check writes the counted values back as the new on-hand counts and keeps a snapshot of the check, so finish only when the count is complete.`,
    steps: (ctx) => [
      "Open the Inventory Checks tab",
      "Search for an item (or scan its barcode) and enter its counted amount",
      ...(ctx.hasFreezers ? ["Enter the freezer temperature readings"] : []),
      "Tap Finish check when every item is counted",
    ],
  },
  {
    id: "order-email",
    category: "ordering",
    title: "Send the supplier order email",
    keywords: ["order", "email", "supplier order", "ordering", "reorder", "mail"],
    phrases: ["order email", "send the order", "email the supplier", "how do i order", "place an order"],
    suggestion: "How do I send the order email?",
    answer: (ctx) =>
      ctx.usesRequisition
        ? "This business orders by requisition, not order email: enter the amounts needed in an inventory check, then build and send the requisition from the Suppliers & Orders tab."
        : "Ordering by email happens in the Inventory Checks tab, in the Suppliers section under the check — the suppliers are listed there as well as in Suppliers & Orders. The Orders email button opens one order-specific email covering every supplier's items at or below par, each line with its order quantity, on-hand and par. Each supplier's card in that section has its own Order email button too — the same order-specific email for just that supplier, pre-addressed to their profile email, greeted by their contact name, listing only their items at the quantities set in the order list. The Email button on a supplier's card in the Suppliers & Orders tab is a different, lesser email: a short general message with no order list in it, for anything that isn't an order. A supplier with no email address on their profile gets a prompt to add one first instead of a composer with nowhere to send. You can send the order email even when nothing is at or below par: the composer still opens, its message starts by saying there's no order list, and you can edit the message to say whatever you need.",
    steps: (ctx) =>
      ctx.usesRequisition
        ? ["Open the Inventory Checks tab and enter Need amounts", "Open the Suppliers & Orders tab", "Review the requisition and mark it sent"]
        : ["Open the Inventory Checks tab", "Scroll to the Suppliers section and review the order list (items at or below par), setting the quantities", "Tap Orders email for everyone, or the Order email button on one supplier's card in the Suppliers section for just them", "Tap Open in email app and choose Mail in the sheet that opens — the email arrives filled in, with the supplier's address on its first line to put in the To field — check the greeting and amounts, then send"],
    available: (ctx) => !ctx.usesRequisition,
  },
  {
    id: "requisition",
    category: "ordering",
    title: "Build and send a requisition",
    keywords: ["requisition", "req", "order form", "duty officer", "approver"],
    phrases: ["send a requisition", "build a requisition", "mark requisition as sent"],
    suggestion: "How do I send a requisition?",
    answer: () =>
      "A requisition is built from the Need amounts entered during an inventory check. Review it in the Suppliers & Orders tab, record the Duty Officer who prepared it and the approver (the two names must differ), then mark it sent — the filled form can be downloaded as a PDF from the requisition history.",
    steps: () => [
      "Open the Inventory Checks tab and enter the Need amount on each item to order",
      "Finish the check",
      "Open the Suppliers & Orders tab and review the requisition",
      "Record the preparer and approver names, then mark it sent",
    ],
    available: (ctx) => ctx.usesRequisition,
  },
  {
    id: "supplier-profile",
    category: "ordering",
    title: "Add a supplier's contact details",
    keywords: ["supplier", "contact", "email address", "lead time", "vendor"],
    phrases: ["supplier profile", "supplier contact", "add a supplier", "supplier email"],
    suggestion: "Where do I add a supplier's email?",
    answer: () =>
      "Supplier profiles live at the top of the Suppliers & Orders tab. Open the supplier, add the real contact name and email (and lead time if you know it) and save. The order email reads its greeting and address from this profile — a name-only profile can't be emailed until the contact is added.",
    steps: () => ["Open the Suppliers & Orders tab", "Pick the supplier from the profiles at the top", "Add their contact name and email, then save"],
  },
  {
    id: "add-item",
    category: "inventory",
    title: "Add an item to the list",
    keywords: ["add item", "new item", "manifest", "add to list"],
    phrases: ["add an item", "add item", "new item", "add to the list", "add to list"],
    suggestion: "How do I add an item?",
    answer: () =>
      "Search for the item first — if it is in the manifest, Add to list puts it on the active list (you set its par as you add it, unless this business counts by Need amounts). If the search finds nothing, the Inventory tab's Add Item form creates it by hand with its category, unit and par.",
    steps: () => ["Open the Inventory Checks tab (or Inventory tab) and search the item's name", "If it appears, tap Add to list and set its par", "If nothing appears, use Add Item in the Inventory tab and fill in its details"],
  },
  {
    id: "barcode-scan",
    category: "checks",
    title: "Scan a barcode",
    keywords: ["barcode", "scan", "camera", "sku", "material"],
    phrases: ["scan a barcode", "barcode scan", "scan an item"],
    suggestion: "How do I scan a barcode?",
    answer: () =>
      "In the Inventory Checks tab, tap the Scan a barcode dropdown — it sits under the search bar, in the block it shares with the Total items line. A scan that matches an item surfaces it for counting; a code the app doesn't know offers a manual add with the code kept as the item's SKU / Material #, and the form warns you if what you type matches an item already here (the scan may have misread a digit).",
    steps: () => ["Open the Inventory Checks tab", "Tap Scan a barcode, under the search bar", "Point the camera at the code, upload a photo of one, or type the code in"],
  },
  {
    id: "undo",
    category: "settings-data",
    title: "Undo the last action",
    keywords: ["undo", "mistake", "wrong", "revert", "mistyped"],
    phrases: ["undo that", "undo last", "i made a mistake", "entered the wrong"],
    suggestion: "I entered something wrong — how do I undo it?",
    answer: () =>
      "The app has one Undo: Settings → Undo last action reverts the app's most recent undoable action (a count change, a waste or batch entry, a purchase, and more), restoring exactly what it changed. It reverts one action at a time, most recent first — so undo a mistake before doing more work on top of it.",
    steps: () => ["Tap the gear (Settings) beside the BIT title", "Tap Undo last action", "Confirm the action it names is the one you want reverted"],
  },
  {
    id: "health-check",
    category: "settings-data",
    title: "What a data-health result means",
    keywords: ["health", "diagnostics", "warning", "data health", "check failed"],
    phrases: ["data health", "health check", "health warning", "what does the warning mean"],
    suggestion: "What does a health-check warning mean?",
    answer: (ctx) =>
      ctx.isProducer
        ? "Data health lives in the Diagnostics tab: Run data-health checks sweeps the business's data for negative or impossible counts, entries pointing at deleted items, requisition lines that don't add up, batches whose yield doesn't match stock, items never counted, and more. Each check reports Pass, Warning or Fail with the offending rows listed — a Warning is worth a look, a Fail is a real data problem. Running it changes nothing; it only reports."
        : "Data-health checks are run by the producer in the Diagnostics view, which this copy doesn't show (it acts as a Connected account). If something looks wrong with your numbers, use Help → Send support report and the producer can run the sweep on your exported data.",
    steps: (ctx) =>
      ctx.isProducer
        ? ["Open the Diagnostics tab", "Tap Run data-health checks", "Tap any check to see its offending rows"]
        : ["Open Help", "Tap Send support report", "Send the downloaded file to the producer"],
  },
  {
    id: "export-bundle",
    category: "settings-data",
    title: "Export the diagnostics bundle",
    keywords: ["export", "bundle", "download data", "send data", "json"],
    phrases: ["export bundle", "diagnostics bundle", "download my data", "send my data"],
    suggestion: "How do I export my data?",
    answer: (ctx) =>
      ctx.isProducer
        ? "In the Diagnostics tab, Download diagnostics bundle (.json) saves one file with the business's complete dataset plus the activity log and health results. It is plain JSON — it can be read outside the app with no rebuild. Credentials and photo bytes are never included."
        : "Use Help → Send support report: it packages this conversation together with a diagnostics snapshot of the business into one file you can send to the producer, who can read it without rebuilding the app.",
    steps: (ctx) =>
      ctx.isProducer
        ? ["Open the Diagnostics tab", "Tap Download diagnostics bundle (.json)", "Send the saved file to whoever needs to inspect the data"]
        : ["Open Help", "Tap Send support report", "Send the downloaded file to the producer"],
  },
  {
    id: "analytics",
    category: "analytics-pos",
    title: "Read the Analytics charts",
    keywords: ["analytics", "chart", "graph", "cost per tub", "profit", "sales"],
    phrases: ["analytics chart", "cost per tub", "sales and profit", "waste chart"],
    suggestion: "Where are the cost and waste charts?",
    answer: () =>
      "Analytics is its own tab (for Ed's Real Scoop). It shows Sales & profit, Revenue vs costs, Transactions & units and Inventory value, switchable between month and week views, plus waste by flavour & reason — the chart that shows which reason (for example Overproduction) is costing the most.",
    steps: () => ["Open the Analytics tab", "Use the month / week switch to change the view", "Scroll for the waste-by-reason chart"],
  },
  {
    id: "offline",
    category: "settings-data",
    title: "Working offline / in a dead zone",
    keywords: ["offline", "signal", "dead zone", "freezer", "sync", "no connection", "internet"],
    phrases: ["no signal", "offline counting", "does it work offline", "freezer dead zone"],
    suggestion: "Does counting work with no signal?",
    answer: () =>
      "Counts tapped with no connection are recorded on the device the moment you tap and replay to the server when the connection returns — the numbers you see already include anything still waiting to sync. Keep working as normal in a dead zone; don't re-enter a count just because it hasn't synced yet, or it would be applied twice (the app guards against that with the same tap's id, but a second manual entry is a second count).",
    steps: () => ["Count as normal — entries are kept on the device", "Return to coverage; pending entries sync on their own", "Check the sync indicator has cleared before finishing for the day"],
  },
  {
    id: "staff",
    category: "staff",
    title: "Staff & scheduling basics",
    keywords: ["staff", "schedule", "shift", "employee", "rota"],
    phrases: ["add an employee", "schedule a shift", "staff tab"],
    suggestion: "How do I add staff or a shift?",
    answer: () =>
      "Staff & Scheduling is its own tab: add each person with their roles there first, then schedule shifts against them. Time off and certifications are recorded on the person's entry.",
    steps: () => ["Open the Staff tab", "Add the person (name and roles)", "Open the schedule and add their shifts"],
  },
  {
    id: "backup",
    category: "settings-data",
    title: "Back up or restore the app",
    keywords: ["backup", "restore", "safeguard", "save a copy"],
    phrases: ["make a backup", "restore a backup", "back up"],
    suggestion: "How do I back up the app?",
    answer: () =>
      "Backups live in Settings → Data & Backup → Backups & safeguards. A backup covers BOTH sides of the app (household and business) together. During a pilot, exporting the diagnostics bundle weekly doubles as a full data snapshot of the business.",
    steps: () => ["Tap the gear (Settings) beside the BIT title", "Open Data & Backup", "Open Backups & safeguards and make a backup"],
  },
  {
    id: "cloud-backup",
    category: "settings-data",
    title: "Connect a cloud backup (Connect Cloud)",
    keywords: ["cloud", "drive", "dropbox", "onedrive", "webdav", "nextcloud", "s3"],
    phrases: ["connect cloud", "cloud backup", "connect a cloud", "google drive", "cloud account"],
    suggestion: "How do I connect a cloud backup?",
    answer: () =>
      "Connect Cloud lives in Settings (the gear beside the BIT title): each business connects its own cloud with its own credentials, and every manifest saved in the app is then also backed up there as a new file. Google Drive, Dropbox, OneDrive and Box connect with your own OAuth client and refresh token; WebDAV (Nextcloud, ownCloud, a NAS) with a server address, username and password; S3 with an access key. iCloud Drive and MEGA expose no API an app like this can use, so they're listed honestly as not connectable in-app.",
    steps: () => ["Tap the gear (Settings) beside the BIT title", "Open Connect Cloud", "Pick the provider and enter its connection details"],
  },
  {
    id: "pos",
    category: "analytics-pos",
    title: "Connect a POS system",
    keywords: ["pos", "square", "toast", "clover", "lightspeed", "shopify", "till", "register"],
    phrases: ["connect pos", "point of sale", "connect square", "pos sync"],
    suggestion: "How do I connect my POS?",
    answer: () =>
      "The POS connection is made from Settings: the gear beside the BIT title → Data & Backup → Connect to POS, which switches to the Inventory tab and opens the POS panel there. Pick your system (Square, Shopify POS, Lightspeed, Clover, Toast, or a custom one) and save its setup fields — the app then pulls the day's sales and applies them to stock, and any sale it can't match to an item is flagged rather than guessed.",
    steps: () => ["Tap the gear (Settings) beside the BIT title", "Open Data & Backup, then tap Connect to POS", "Pick your POS system and save its setup details"],
  },
  {
    id: "preflight",
    category: "settings-data",
    title: "Run the pilot pre-flight",
    keywords: ["preflight", "pre-flight", "pilot", "test run"],
    phrases: ["pilot pre-flight", "run the pre-flight", "preflight test"],
    suggestion: "How do I test the pilot flow?",
    answer: () =>
      "The Pilot pre-flight card in the Diagnostics tab clones the business, walks the pilot flow on the clone (batch with cost, weekly count with freezer readings, waste entry, order-email supplier coverage, health sweep, bundle check), verifies each step saved, then deletes the clone. Your live data is never written to.",
    steps: () => ["Open the Diagnostics tab", "Find the Pilot pre-flight card", "Tap Run pilot pre-flight"],
    available: (ctx) => ctx.isProducer,
  },
  // ---- Getting started -------------------------------------------
  {
    id: "navigate-tabs",
    category: "getting-started",
    title: "Move around BIT — what each tab does",
    keywords: ["tab", "tabs", "navigate", "navigation", "where", "menu", "screen"],
    phrases: ["what does each tab", "which tab", "how do i get to"],
    suggestion: "What does each tab do?",
    answer: () =>
      "BIT's tabs run across the top of the screen, in a swipeable row of icons just under the Business Inventory Tracker title: Dashboard (the day at a glance), Inventory Checks (counting, plus the suppliers list and the order email), Inventory (the item list and its on-hand counts, plus the waste log), Suppliers & Orders (supplier profiles, prices, orders on record and requisitions), Staff (people and scheduling), Analytics (charts — Ed's Real Scoop only), and Diagnostics (producer role only). The icons carry no words — the current tab's name shows under the title — and the Help button floats over every tab.",
    steps: () => ["Look at the icon row across the top, under the Business Inventory Tracker title", "Tap a tab icon, or swipe the row sideways — more tabs sit off either end", "The current tab's name shows under the title"],
  },
  {
    id: "switch-business",
    category: "getting-started",
    title: "Switch to another business",
    keywords: ["switch", "change business", "another business", "different business", "multiple"],
    phrases: ["switch business", "change business", "another business", "work on a different"],
    suggestion: "How do I switch to another business?",
    answer: () =>
      "BIT can hold several businesses and you work on one at a time. Switching changes every tab to that business's own items, checks, suppliers and staff — nothing is shared between businesses.",
    steps: () => ["Tap the gear (Settings) beside the BIT title", "Tap the Business entry under General — it names the business you're working on", "Pick the business on the Business page; every tab now shows that business's data"],
  },
  {
    id: "add-business",
    category: "getting-started",
    title: "Add another business",
    keywords: ["add business", "new business", "second business", "create business", "setup"],
    phrases: ["add a business", "add another business", "new business", "set up a business"],
    suggestion: "How do I add another business?",
    answer: () =>
      "Adding a business lives in Settings, not on the tabs. You pick a business type (or describe your own), answer the setup questions, and the app builds a starter setup for that type — its zones or areas, starter categories and the features that type uses (for example a fire department counts by halls, a restaurant by front and back of house). A type the app doesn't list gets a bare starter setup with no guesses filled in.",
    steps: () => ["Tap the gear (Settings) beside the BIT title", "Open the Business entry and choose Add another business", "Pick the business type and answer the setup questions"],
  },
  {
    id: "business-types",
    category: "getting-started",
    title: "What a business type changes",
    keywords: ["type", "types", "profile", "template", "ice cream", "restaurant", "bakery"],
    phrases: ["business type", "what does the type change", "which type"],
    suggestion: "What does my business type change?",
    answer: (ctx) =>
      `Your business type (${ctx.businessType}) decides which features are switched on. Ice Cream Shops get expiry tracking, the waste log and the production & batch log; Restaurants get expiry tracking and the waste log; Independent Restaurants get expiry tracking and the waste log, and count in tenths; Bakeries get production and expiry; Bars / Pubs count in tenths (part-used bottles and kegs); Cafés and Food Trucks get expiry tracking. A custom "Other" business keeps the plain feature set. The type itself can't be changed after setup — each business's specifics (like a fire hall) are changed inside that business's own Settings entry instead.`,
    steps: () => ["Tap the gear (Settings) beside the BIT title", "Open the business's entry to see its type and specifics"],
  },
  {
    id: "get-help",
    category: "getting-started",
    title: "Get help or report a problem",
    keywords: ["help", "support", "stuck", "problem", "report", "contact"],
    phrases: ["i need help", "something is wrong", "report a problem", "get support"],
    suggestion: "I'm stuck — how do I get help?",
    answer: () =>
      "Ask here first: this Help chat answers from a curated guide of BIT's real flows and gives the exact taps. If an answer doesn't solve it, tap Still stuck, then Send support report — that downloads one file with this conversation plus a diagnostics snapshot of the business. Send that file to the producer; they can see exactly where you got stuck and read the business's data without rebuilding the app.",
    steps: () => ["Ask your question in this Help chat", "If it doesn't solve it, tap Still stuck", "Tap Send support report and send the downloaded file to the producer"],
  },
  // ---- Dashboard --------------------------------------------------
  {
    id: "dashboard-overview",
    category: "dashboard",
    title: "What the Dashboard shows",
    keywords: ["dashboard", "today", "overview", "glance", "home"],
    phrases: ["what is the dashboard", "dashboard show", "day at a glance"],
    suggestion: "What does the Dashboard show?",
    answer: () =>
      "The Dashboard is the day at a glance: today's shifts in start order (call-ins and their named backups flagged, who's off today), the day's urgent items underneath, and a stats strip at the bottom with stock and check figures and the week's scheduled hours. Everything on it is read live from the other tabs — it keeps no copy of its own, and tapping an urgent row takes you to the tab that owns it.",
    steps: () => ["Open the Dashboard tab", "Tap any urgent row to jump to the tab that owns it"],
  },
  {
    id: "dashboard-urgent",
    category: "dashboard",
    title: "What the urgent flags mean",
    keywords: ["urgent", "flag", "alert", "warning", "attention", "red"],
    phrases: ["urgent items", "what does this flag mean", "needs attention"],
    suggestion: "What do the Dashboard's urgent flags mean?",
    answer: () =>
      "The urgent list collects what needs action today: a called-in shift with no backup named, open shifts today, expired or expiring certifications, out-of-stock and need-ordering items, expired or expiring stock, an outstanding requisition, and manifest scans waiting for review. Each row goes to the tab where you fix it — the Dashboard itself changes nothing.",
    steps: () => ["Open the Dashboard tab", "Find the urgent row", "Tap it to open the tab that owns the fix"],
  },
  {
    id: "dashboard-production",
    category: "dashboard",
    title: "The production snapshot (Ed's)",
    keywords: ["snapshot", "flavours", "flavors", "families", "standard flavours"],
    phrases: ["production snapshot", "flavours on", "standard flavours checklist"],
    suggestion: "Where is the flavours-on snapshot?",
    answer: () =>
      "For Ed's Real Scoop the Dashboard carries the production snapshot: which flavours are on, grouped by family, plus the always-on standard flavours checklist. The sales charts live in Analytics — production is dashboard content, charts are analytics content.",
    steps: () => ["Open the Dashboard tab", "Scroll to the production snapshot"],
    available: (ctx) => ctx.businessName.trim().toLowerCase() === "ed's real scoop",
  },
  // ---- Inventory Checks -------------------------------------------
  {
    id: "need-vs-par",
    category: "checks",
    title: "Need amounts vs par counting",
    keywords: ["need", "par", "needed", "amount needed", "counting model"],
    phrases: ["need amount", "what is need", "need vs par", "how does need work"],
    suggestion: "What's the difference between Need and par?",
    answer: (ctx) =>
      ctx.usesRequisition
        ? "This business counts by Need: during a check you enter, per item, the amount needed for the order — not what you have. Those Need amounts are what the requisition in Suppliers & Orders is built from. Par-based businesses instead count what they have, and the app works out what to order by comparing the count against each item's par."
        : "This business counts against par: during a check you enter what you actually have, and the app compares it with each item's par (the level to keep on hand). Items at or below par land on the order list in the Suppliers section of Inventory Checks. Requisition businesses count differently — they enter a Need amount per item instead.",
    steps: (ctx) => ["Open the Inventory Checks tab", ctx.usesRequisition ? "Enter the Need amount on each item to order" : "Enter the counted amount on each item"],
  },
  {
    id: "freezer-temps",
    category: "checks",
    title: "Enter freezer temperatures in a check",
    keywords: ["freezer", "temperature", "temp", "temps", "cold", "freezer check"],
    phrases: ["freezer temperature", "enter temperatures", "temp readings"],
    suggestion: "Where do I enter freezer temperatures?",
    answer: (ctx) =>
      ctx.hasFreezers
        ? "Businesses with freezers record temperature readings as part of the check: the Inventory Checks tab asks for each freezer's reading before the check finishes, and the readings are kept with that check's snapshot."
        : "This business has no freezers on record, so its checks don't ask for temperature readings. Freezers are part of the business's setup — a business with freezers gets the readings step in every check.",
    steps: (ctx) =>
      ctx.hasFreezers
        ? ["Open the Inventory Checks tab", "Count the items", "Enter each freezer's temperature reading when asked", "Tap Finish check"]
        : ["Open the Inventory Checks tab", "Count the items and tap Finish check"],
  },
  {
    id: "finish-check-effect",
    category: "checks",
    title: "What finishing a check does",
    keywords: ["finish", "finishing", "save check", "snapshot", "happens"],
    phrases: ["what happens when i finish", "finish the check", "does finishing save"],
    suggestion: "What happens when I finish a check?",
    answer: () =>
      "Finishing writes the counted values back as the new on-hand counts and stores a snapshot of the whole check — what was counted, when, and the freezer readings where they apply. Finish only when the count is complete: an unfinished item keeps its old count, and the data-health sweep flags active items that no finished check has ever counted.",
    steps: () => ["Open the Inventory Checks tab", "Count every item you can", "Tap Finish check"],
  },
  {
    id: "check-history",
    category: "checks",
    title: "See past checks",
    keywords: ["history", "past", "previous", "last check", "earlier", "snapshot"],
    phrases: ["past checks", "previous check", "check history", "last count"],
    suggestion: "Where can I see past checks?",
    answer: () =>
      "Every finished check is kept as a snapshot. Past checks are listed from the Inventory Checks side, each item keeps its own last-counted stamp from the newest snapshot that counted it, and the Diagnostics activity timeline (producer view) lists finished checks alongside batches, waste and requisitions.",
    steps: () => ["Open the Inventory Checks tab", "Look for the finished checks / history list", "An item's last-counted time shows on the item itself"],
  },
  {
    id: "cycle-counting",
    category: "checks",
    title: "Cycle counting — the weekly set (A / B / C)",
    keywords: ["cycle", "cycle counting", "weekly set", "due", "abc"],
    phrases: ["cycle counting", "weekly cycle count", "items due", "count this week"],
    suggestion: "What is cycle counting?",
    answer: () =>
      "Cycle counting spreads a big inventory across small weekly sets instead of one full count: busy or problem items (class A) are due weekly, items with some activity (B) every 4 weeks, and quiet items (C) every 12 weeks. The Inventory Checks tab works from the set that's due, so each week only the items in that set need counting.",
    steps: () => ["Open the Inventory Checks tab", "Count the items in this week's due set", "Tap Finish check"],
  },
  {
    id: "voice-checks",
    category: "checks",
    title: "Dictate counts and searches by voice",
    keywords: ["voice", "microphone", "mic", "dictate", "speak", "talk"],
    phrases: ["voice entry", "use my voice", "tap the microphone", "dictate a count", "counts by voice", "count by voice", "by voice"],
    suggestion: "Can I enter counts by voice?",
    answer: () =>
      "Yes — the microphone button is the small square at the right of the Scan a barcode row, spanning that row and the Total items row under it. Tap it to talk (tap again to stop): where speech recognition is available your words land in the search bar as text and the results narrow as you keep talking; in the in-app view, which has no speech recognition of its own, the tap raises the phone's keyboard with the search bar focused, so the keyboard's own microphone key starts dictation. Voice-entered changes are logged as “Voice entry” in Recent changes so they're easy to spot afterwards.",
    steps: () => ["Open the Inventory Checks tab", "Tap the microphone button at the right of the Scan a barcode row", "Speak the item name and pick it from the live results"],
  },
  {
    id: "recount-variance",
    category: "checks",
    title: "A count looks wrong — variance and recounts",
    keywords: ["variance", "recount", "wrong count", "difference", "mismatch"],
    phrases: ["count is wrong", "variance reason", "recount an item", "numbers don't match"],
    suggestion: "A count doesn't match — what do I do?",
    answer: () =>
      "When a finished count differs a lot from what was expected, the snapshot can carry a variance reason and the item can be recounted. If the count was simply typed wrong, Settings → Undo last action reverts the most recent count change exactly. The data-health sweep also lists snapshots and counts that don't reconcile, in Diagnostics (producer view).",
    steps: () => ["Check the item's counted amount against what you actually have", "Recount the item in a new check, or use Settings → Undo last action for a typing mistake"],
  },
  // ---- Inventory ----------------------------------------------------
  {
    id: "par-meaning",
    category: "inventory",
    title: "What par means",
    keywords: ["par", "level", "threshold", "reorder point", "keep on hand"],
    phrases: ["what is par", "par level", "what does par mean"],
    suggestion: "What is par?",
    answer: () =>
      "Par is the level to keep on hand for an item. When a count leaves an item at or below its par, the item lands on the order list in the Suppliers section of Inventory Checks. Set par to the amount you never want to drop below before the next delivery can arrive — supplier lead time is the thing to count backwards from.",
    steps: () => ["Open the Inventory tab", "Open the item", "Set its par to the level to keep on hand"],
    available: (ctx) => !ctx.usesRequisition,
  },
  {
    id: "edit-item",
    category: "inventory",
    title: "Edit an item's details",
    keywords: ["edit", "change", "rename", "unit", "pack", "pack size"],
    phrases: ["edit an item", "change an item", "rename an item", "change the unit"],
    suggestion: "How do I edit an item?",
    answer: () =>
      "Open the item in the Inventory tab to change its details — name, category, unit, pack size, par (or standing Need amount) and supplier. The on-hand count itself is not typed in here: counts change through a check, a batch, a waste entry or a POS sale, so every change has a reason on record.",
    steps: () => ["Open the Inventory tab", "Find and open the item", "Change the field and save"],
  },
  {
    id: "remove-item",
    category: "inventory",
    title: "Take an item off the active list",
    keywords: ["remove", "delete", "off the list", "archive", "manifest"],
    phrases: ["remove an item", "take an item off", "delete an item", "item off the list"],
    suggestion: "How do I take an item off the list?",
    answer: () =>
      "Items live in two places: the manifest (everything the business could stock) and the active list (what the sections and working lists show). Taking an item off the active list keeps it in the manifest, searchable and ready to add back with Add to list — it doesn't erase its history. Short list / All items in the Inventory tab switches between the working list and everything.",
    steps: () => ["Open the Inventory tab", "Open the item", "Take it off the active list — it stays in the manifest"],
  },
  {
    id: "categories-zones",
    category: "inventory",
    title: "Categories vs zones (or halls / areas)",
    keywords: ["category", "categories", "zone", "zones", "section", "sections", "organize", "hall", "area"],
    phrases: ["category or zone", "organize by", "add a section", "new category"],
    suggestion: "What's the difference between a category and a zone?",
    answer: () =>
      "A category says what an item is (Dairy, Cones & Wafers…); a zone says where it lives (Freezer, Dry storage — or a hall, for a fire department business). The Inventory tab groups items into sections — the groups the inventory is organised under — and each item carries its own category and zone. A new section starts empty: add items into it with Add item, or pick it in an inventory check.",
    steps: () => ["Open the Inventory tab to see the sections", "To add a section: tap the gear (Settings) beside the BIT title, then Add section under General — its panel opens on the Inventory tab"],
  },
  {
    id: "import-manifest",
    category: "inventory",
    title: "Import a manifest of items",
    keywords: ["import", "manifest", "bulk", "spreadsheet", "list of items", "scan sheet", "csv"],
    phrases: ["import manifest", "import items", "bulk add", "manifest import"],
    suggestion: "How do I import a list of items?",
    answer: () =>
      "Import manifest brings a whole item list in at once instead of adding items one by one. It lives in Settings (the gear beside the BIT title, under General): tapping it switches you to the Inventory tab and opens the import panel there. Imported items land in the manifest; Add to list from search puts the ones you actually stock onto the active list. Manifest imports are undoable like other actions (Settings → Undo last action), and scans waiting for review are flagged on the Dashboard.",
    steps: () => ["Tap the gear (Settings) beside the BIT title", "Tap Import manifest under General — the import panel opens on the Inventory tab", "Review what was imported, then Add to list the items you stock"],
  },
  {
    id: "expiry-dates",
    category: "inventory",
    title: "Expiry dates on items",
    keywords: ["expiry", "expire", "expires", "expiring", "best before", "date"],
    phrases: ["expiry date", "set an expiry", "item expiring", "best before"],
    suggestion: "How do expiry dates work?",
    answer: (ctx) =>
      ctx.hasExpiryTracking
        ? "This business tracks expiry dates: each item can carry an expiry date, set from the item's Expiry row in the Inventory tab. Expired and expiring stock is flagged on the Dashboard, and the data-health sweep flags expiry dates that aren't valid dates."
        : "This business's type doesn't include expiry tracking, so items don't carry expiry dates. Expiry tracking comes with the food-and-drink business types (Ice Cream Shop, Restaurant, Independent Restaurant, Bakery, Café, Food Truck).",
    steps: (ctx) =>
      ctx.hasExpiryTracking
        ? ["Open the Inventory tab", "Open the item and find its Expiry row", "Set or change the date"]
        : ["Expiry dates aren't part of this business's feature set"],
  },
  {
    id: "fractional-counting",
    category: "inventory",
    title: "Counting in tenths (part-used items)",
    keywords: ["tenth", "tenths", "fraction", "decimal", "half", "bottle", "keg", "fill"],
    phrases: ["count in tenths", "part used", "half a bottle", "fractional counting"],
    suggestion: "Can I count part-used bottles or kegs?",
    answer: () =>
      "Businesses whose type counts fractionally — Bar / Pub and Independent Restaurant — round counts to the nearest tenth, so an open bottle or keg is counted by fill level (0.7, 0.4…). Every other business type counts whole units only.",
    steps: () => ["Open the Inventory Checks tab", "Enter the count to the nearest tenth for a part-used item"],
  },
  {
    id: "recent-changes",
    category: "inventory",
    title: "See what changed and why — Recent changes",
    keywords: ["recent", "changes", "changed", "history", "who changed", "audit"],
    phrases: ["recent changes", "what changed", "who changed the count", "count history"],
    suggestion: "Where can I see what changed a count?",
    answer: () =>
      "Recent changes, at the bottom of the Inventory tab, is a dropdown with one grouped entry per counting action — checks, voice entries, batches, waste, POS sales — so you can see what moved a count and when. The Diagnostics activity timeline (producer view) carries the same story across the whole business.",
    steps: () => ["Open the Inventory tab", "Scroll to the bottom and open Recent changes"],
  },
  {
    id: "low-stock",
    category: "inventory",
    title: "Find what's low or out of stock",
    keywords: ["low", "out of stock", "empty", "running out", "short"],
    phrases: ["out of stock", "running low", "what needs ordering", "low stock"],
    suggestion: "How do I see what's low?",
    answer: (ctx) =>
      ctx.usesRequisition
        ? "Out-of-stock and need-ordering items are flagged on the Dashboard's urgent list, and the Inventory tab's Short list shows the products actually used — what needs ordering now plus the last check's order list."
        : "Items at or below par are the order list: see them in Suppliers & Orders, flagged on the Dashboard's urgent list, and gathered in the Inventory tab's Short list (what needs ordering now, plus the last check's order list). The Short list / All items row above the sections switches the view.",
    steps: () => ["Open the Inventory tab", "Tap Short list to see what needs ordering"],
  },
  // ---- Production & waste ------------------------------------------
  {
    id: "batch-cost",
    category: "production-waste",
    title: "What a batch cost does",
    keywords: ["cost", "price", "money", "per unit", "per tub", "ingredients"],
    phrases: ["batch cost", "cost per tub", "cost per unit", "why enter cost"],
    suggestion: "Why enter a batch cost?",
    answer: () =>
      "The batch cost is what the batch cost to make — ingredients and all. Divided by the yield it gives the cost per unit (per tub, for ice cream), which is the figure Analytics compares across flavours. A batch logged without a cost still adds its yield to stock, but its cost per unit can't be worked out.",
    steps: () => ["Open the Inventory Checks tab", "Scroll to the Production & batch log at the bottom", "Enter the batch cost on the batch entry"],
    available: (ctx) => ctx.hasProductionLog,
  },
  {
    id: "batch-undo",
    category: "production-waste",
    title: "Fix a wrong batch entry",
    keywords: ["wrong batch", "batch mistake", "delete batch", "batch undo"],
    phrases: ["wrong batch", "entered a batch wrong", "remove a batch"],
    suggestion: "I logged a batch wrong — how do I fix it?",
    answer: () =>
      "Settings → Undo last action reverts the most recent batch entry exactly — the yield it added comes back off the item's on-hand count. Undo works one action at a time, most recent first, so fix a wrong batch before logging more work on top of it. The data-health sweep flags batches whose yield doesn't match what was added to stock.",
    steps: () => ["Tap the gear (Settings) beside the BIT title", "Tap Undo last action", "Confirm it names the batch entry"],
    available: (ctx) => ctx.hasProductionLog,
  },
  {
    id: "waste-effect",
    category: "production-waste",
    title: "What a waste entry does to stock",
    keywords: ["deduct", "subtract", "stock", "on hand", "effect"],
    phrases: ["does waste change stock", "waste deduct", "waste effect on count"],
    suggestion: "Does logging waste change the count?",
    answer: () =>
      "Yes — the wasted quantity comes straight off that item's on-hand count at the moment you submit, never below zero, and the entry is kept in the waste history with its reason. Undo restores exactly what was deducted. Waste by reason is what the Analytics waste chart totals up.",
    steps: () => ["Open the Inventory tab", "Open the Waste log to see the entry in the waste history"],
    available: (ctx) => ctx.hasWasteLog,
  },
  // ---- Suppliers & Orders -------------------------------------------
  {
    id: "order-list",
    category: "ordering",
    title: "How the order list is built",
    keywords: ["order list", "below par", "what to order", "short list"],
    phrases: ["order list", "how is the order built", "what should i order"],
    suggestion: "How does the app decide what to order?",
    answer: (ctx) =>
      ctx.usesRequisition
        ? "The requisition is built from the Need amounts entered in the last finished check — one line per item with a Need above zero. Nothing is ordered from counts alone; if an item isn't on the requisition, it had no Need entered for it."
        : "The order list is the items a finished check left at or below their par. It's reviewed in the Suppliers section of the Inventory Checks tab and is what the order email is built from — so a stale count means a stale order list; a fresh check refreshes it.",
    steps: () => ["Finish a fresh inventory check", "Open the Inventory Checks tab and scroll to the Suppliers section", "Review the order list"],
  },
  {
    id: "supplier-prices",
    category: "ordering",
    title: "Supplier prices and price history",
    keywords: ["price", "prices", "cost", "cheaper", "deal", "sale"],
    phrases: ["supplier price", "price history", "cheapest supplier", "price changed"],
    suggestion: "Where do I see what a supplier charges?",
    answer: () =>
      "Supplier prices live with the supplier in Suppliers & Orders: each supplier's prices for the items they supply, with the price history kept as prices change. Recording the real price when it changes is what keeps order totals and Analytics costs honest.",
    steps: () => ["Open the Suppliers & Orders tab", "Open the supplier's profile", "See their items and prices"],
  },
  {
    id: "order-delivery",
    category: "ordering",
    title: "Record an order arriving",
    keywords: ["delivery", "delivered", "arrived", "received", "expected", "order status"],
    phrases: ["order arrived", "mark delivered", "record a delivery", "expected date"],
    suggestion: "How do I record that an order arrived?",
    answer: () =>
      "Orders are tracked in the Orders & deliveries section of Suppliers & Orders, with their order date, expected date and delivered date. When a delivery arrives, mark the order delivered there — the list then shows what was ordered, when it was expected and when it actually landed.",
    steps: () => ["Open the Suppliers & Orders tab", "Find the order in Orders & deliveries", "Mark it delivered"],
  },
  {
    id: "lead-time",
    category: "ordering",
    title: "Supplier lead times",
    keywords: ["lead", "lead time", "how long", "days to arrive", "delivery time"],
    phrases: ["lead time", "how long does delivery take", "set lead time"],
    suggestion: "What is a supplier's lead time for?",
    answer: () =>
      "Lead time is how long a supplier takes to deliver, recorded on the supplier's profile in the Suppliers & Orders tab. It's the number to count backwards from when setting pars: par should cover what you'll use during the lead time, plus a buffer.",
    steps: () => ["Open the Suppliers & Orders tab", "Open the supplier's profile", "Set their lead time"],
  },
  {
    id: "requisition-pdf",
    category: "ordering",
    title: "Download the requisition form (PDF)",
    keywords: ["pdf", "download", "print", "form", "document"],
    phrases: ["requisition pdf", "download the form", "print the requisition"],
    suggestion: "Can I download the requisition as a PDF?",
    answer: () =>
      "Yes — a sent requisition's filled form can be downloaded as a PDF from the requisition history in Suppliers & Orders. The form carries the items and Need amounts from the check it was built from, plus the preparer and approver names recorded on it.",
    steps: () => ["Open the Suppliers & Orders tab", "Open the requisition history", "Download the sent requisition's PDF"],
    available: (ctx) => ctx.usesRequisition,
  },
  {
    id: "requisition-approver",
    category: "ordering",
    title: "Preparer and approver rules",
    keywords: ["approver", "duty officer", "prepared", "approve", "sign"],
    phrases: ["who approves", "approver name", "duty officer", "same name"],
    suggestion: "Why won't it accept the approver name?",
    answer: () =>
      "A requisition records two names: the Duty Officer who prepared it and the approver — and the two must differ; the same name in both fields is refused. Record both before marking the requisition sent.",
    steps: () => ["Open the Suppliers & Orders tab", "Open the requisition", "Enter the preparer and a different approver, then mark it sent"],
    available: (ctx) => ctx.usesRequisition,
  },
  {
    id: "sog",
    category: "ordering",
    title: "The SOG document (F-SUPP)",
    keywords: ["sog", "guideline", "f-supp", "standard operating", "supplies and ordering"],
    phrases: ["sog document", "upload an sog", "view sog", "sog f-supp", "standard operating guideline"],
    suggestion: "Where is the SOG?",
    answer: () =>
      "The SOG is the hall's standard operating guideline — SOG F-SUPP, Supplies and Ordering — the document the requisition days and order sequence follow. The Inventory Checks calendar states the SOG code with a link: once an SOG is uploaded, that link opens the uploaded document; before that it goes to the SOG on the Resources page. Uploading or removing the document lives in the business's Specifics in Settings.",
    steps: () => ["Open the Inventory Checks tab — the calendar's SOG link opens the document", "To upload or remove it: tap the gear (Settings) beside the BIT title", "Open the business's Specifics and use Upload an SOG / Remove SOG"],
    available: (ctx) => ctx.usesRequisition,
  },
  {
    id: "made-in-house",
    category: "ordering",
    title: "Items marked “Made in-house”",
    keywords: ["in-house", "in house", "made", "homemade", "produced"],
    phrases: ["made in-house", "made in house", "no supplier"],
    suggestion: "What does “Made in-house” mean on an item?",
    answer: () =>
      "“Made in-house” is production, not a supplier: the item is made by the business rather than ordered, so it never gets a supplier profile and never appears on an order email. Its stock grows through the Production & batch log instead.",
    steps: () => ["Open the Inventory tab to see the item's Made in-house mark", "Restock it from the Production & batch log at the bottom of the Inventory Checks tab"],
  },
  // ---- Staff & Scheduling -------------------------------------------
  {
    id: "add-employee",
    category: "staff",
    title: "Add an employee",
    keywords: ["employee", "person", "add staff", "new hire", "team member"],
    phrases: ["add an employee", "add a person", "new staff member", "add someone"],
    suggestion: "How do I add an employee?",
    answer: () =>
      "People are added in the Staff tab with their roles, contact details, emergency contact, hire date and — if you keep it — wage. Roles and areas are your business's own words (nothing is baked in), and a person must exist here before they can be scheduled or given time off.",
    steps: () => ["Open the Staff tab", "Tap Add employee", "Enter their name, roles and details"],
  },
  {
    id: "schedule-shift",
    category: "staff",
    title: "Schedule a shift",
    keywords: ["shift", "schedule", "rota", "week", "calendar", "rotation"],
    phrases: ["schedule a shift", "add a shift", "weekly schedule", "rota"],
    suggestion: "How do I schedule a shift?",
    answer: () =>
      "Shifts are added from the Staff tab's schedule — week view or calendar view. Pick the day, the person, the role and the start and end times. The app warns (but doesn't block) when a shift clashes with the person's availability or time off, gives them a role they aren't listed for, or overlaps a certification problem — and the Dashboard shows today's shifts in start order.",
    steps: () => ["Open the Staff tab", "Open the schedule (week or calendar view)", "Add the shift: day, person, role, times"],
  },
  {
    id: "call-in",
    category: "staff",
    title: "Mark a call-in and find cover",
    keywords: ["sick", "call in", "called in", "cover", "backup", "absent"],
    phrases: ["called in sick", "mark a call-in", "find cover", "someone called in"],
    suggestion: "Someone called in sick — what do I do?",
    answer: () =>
      "Mark the shift Called in from the Staff tab. That flags it on the Dashboard's urgent list until a backup is named, and Find cover suggests who can take it: people available that day, not on time off, not already working then, and active — role matches first, then fewest hours already scheduled that week. A call-in can be undone from the same shift if it was marked by mistake.",
    steps: () => ["Open the Staff tab", "Open the shift and mark it Called in", "Use Find cover and name the backup"],
  },
  {
    id: "availability",
    category: "staff",
    title: "Set someone's availability",
    keywords: ["availability", "available", "days", "pattern", "can work"],
    phrases: ["set availability", "weekly availability", "days they can work"],
    suggestion: "How do I set when someone can work?",
    answer: () =>
      "Each person carries a weekly availability pattern — the days they can work and the hours within them — set on their entry in the Staff tab. Scheduling warns when a shift falls outside it, and Find cover only suggests people available that day.",
    steps: () => ["Open the Staff tab", "Open the person", "Set their available days and hours"],
  },
  {
    id: "time-off",
    category: "staff",
    title: "Record time off",
    keywords: ["time off", "vacation", "holiday", "away", "leave"],
    phrases: ["time off", "book vacation", "record leave", "holiday"],
    suggestion: "How do I record time off?",
    answer: () =>
      "Time off is recorded on the person in the Staff tab, with start and end dates. It feeds everything else: the Dashboard shows who's off today, scheduling warns about shifts inside someone's time off, and Find cover never suggests a person who is away.",
    steps: () => ["Open the Staff tab", "Open the person", "Add the time off with its dates"],
  },
  {
    id: "certifications",
    category: "staff",
    title: "Certifications and their expiry",
    keywords: ["certification", "certifications", "certificate", "licence", "license", "expiry", "food handler"],
    phrases: ["add a certification", "certification expiring", "cert expiry"],
    suggestion: "How do certifications work?",
    answer: () =>
      "Certifications are recorded on the person in the Staff tab, each with its expiry date. Expired certifications — and ones expiring within 30 days — are flagged in the Staff tab's “Certifications needing attention” list and on the Dashboard, and scheduling warns when a shift touches a certification problem.",
    steps: () => ["Open the Staff tab", "Open the person", "Add the certification and its expiry date"],
  },
  {
    id: "labour-cost",
    category: "staff",
    title: "Hours and labour cost for the week",
    keywords: ["hours", "labour", "labor", "cost", "wages", "pay"],
    phrases: ["labour cost", "hours this week", "wage cost", "how many hours"],
    suggestion: "Where are the week's hours and labour cost?",
    answer: () =>
      "The Staff tab totals each person's hours for the week shown, and the Dashboard's stats strip carries the week's scheduled hours and labour estimate. The labour estimate only counts wages actually on file — a person with no wage recorded contributes hours but no cost, so the estimate is a floor, not the full bill.",
    steps: () => ["Open the Staff tab", "The week view totals hours per person", "The Dashboard stats strip shows the week total and labour estimate"],
  },
  {
    id: "open-shift",
    category: "staff",
    title: "Open shifts (nobody assigned)",
    keywords: ["open shift", "unassigned", "nobody", "unfilled", "gap"],
    phrases: ["open shift", "unfilled shift", "nobody scheduled"],
    suggestion: "What is an open shift?",
    answer: () =>
      "An open shift is a shift with nobody assigned to it yet. Open shifts today appear on the Dashboard's urgent list; assign a person from the Staff schedule — Find cover's suggestions (available, not on time off, not already working) are the safest picks.",
    steps: () => ["Open the Staff tab", "Open the schedule and find the open shift", "Assign a person to it"],
  },
  // ---- Analytics & POS ----------------------------------------------
  {
    id: "analytics-charts",
    category: "analytics-pos",
    title: "What each Analytics chart shows",
    keywords: ["chart", "charts", "revenue", "transactions", "units", "inventory value", "stockout", "leaderboard", "days of cover", "cover"],
    phrases: ["each chart", "sales and profit chart", "revenue vs costs", "inventory value chart"],
    suggestion: "What does each Analytics chart show?",
    answer: () =>
      "Four charts, each switchable between month and week views: Sales & profit (sales against profit), Revenue vs costs (what came in against what went out), Transactions & units (how many sales and how much product moved), and Inventory value (what the stock on hand is worth, by week or at month end). Below them sits the waste by flavour & reason chart.",
    steps: () => ["Open the Analytics tab", "Use each chart's month / week switch", "Scroll for the waste chart"],
  },
  {
    id: "analytics-eds-only",
    category: "analytics-pos",
    title: "Why Analytics only shows for Ed's",
    keywords: ["eds", "only", "missing", "no analytics", "where is analytics"],
    phrases: ["why no analytics", "analytics missing", "only eds"],
    suggestion: "Why doesn't my business have Analytics?",
    answer: () =>
      "Analytics runs on a sales dataset, and in this build it belongs to Ed's Real Scoop only — every other business keeps the tab set without it. Other businesses still get their figures from the Dashboard stats strip and Recent changes; the sales charts arrive with a sales dataset for that business.",
    steps: () => ["Open the Dashboard tab for this business's headline figures"],
  },
  {
    id: "pos-unmatched",
    category: "analytics-pos",
    title: "A POS sale didn't match an item",
    keywords: ["unmatched", "match", "mapping", "didn't apply", "pos sale"],
    phrases: ["pos sale unmatched", "sale didn't match", "unmatched sale"],
    suggestion: "A POS sale didn't match — what happens?",
    answer: () =>
      "A sale line is matched by a remembered mapping first, then by SKU, then by exact item name. A matched line takes its quantity off the item's count (never below zero) and is recorded in the POS log. A line that matches nothing is recorded as unmatched and NOT applied — never guessed — and the data-health sweep lists unmatched sales so they can be resolved.",
    steps: () => ["Open the POS panel: gear (Settings) → Data & Backup → Connect to POS", "Review the unmatched sales", "Match the line to its item so the mapping is remembered"],
  },
  {
    id: "pos-sync",
    category: "analytics-pos",
    title: "Sync POS sales now",
    keywords: ["sync", "pull", "pos", "sales", "refresh sales", "daily", "till"],
    phrases: ["sync now", "pull sales", "pos sync", "sync the pos", "pull today"],
    suggestion: "How do I pull today's POS sales?",
    answer: () =>
      "With a POS connection saved as “Credentials saved — daily sync ready”, the app pulls the previous day's completed sales on its daily run, and the POS panel's Sync now runs the same pull on demand. Every run is recorded — orders seen, lines applied, unmatched and duplicates — and shown in the panel as the last pull. Duplicate orders are ignored by their order id, so overlapping pulls are safe.",
    steps: () => ["Open the POS panel: gear (Settings) → Data & Backup → Connect to POS", "Tap Sync now", "Check the last-pull summary for applied and unmatched lines"],
  },
  // ---- Settings, backups & data --------------------------------------
  {
    id: "roles",
    category: "settings-data",
    title: "Primary vs Connected accounts",
    keywords: ["role", "roles", "primary", "connected", "producer", "owner", "account"],
    phrases: ["primary or connected", "what is a connected account", "change my role"],
    suggestion: "What's the difference between Primary and Connected?",
    answer: () =>
      "Every copy of the app acts in one role. Primary is the producer/owner copy: it sees everything, including the Diagnostics tab. A Connected copy is a linked account (for example a pilot shop's own build): it works normally but the Diagnostics view stays hidden and its data isn't served to it. The role is changed in Settings → Appearance & Accessibility.",
    steps: () => ["Tap the gear (Settings)", "Open Appearance & Accessibility", "See or change the role this copy acts as"],
  },
  {
    id: "undo-policy",
    category: "settings-data",
    title: "Which actions can be undone",
    keywords: ["permanent", "reversible", "policy", "can't undo", "undo settings"],
    phrases: ["can't undo", "undo policy", "permanent action", "which actions undo"],
    suggestion: "Why can't I undo something?",
    answer: () =>
      "Undo is governed by a policy in the account settings: each kind of action (purchases, count changes, waste entries, batch entries, POS syncs and more) is either Reversible — the Settings Undo works on it — or Permanent, where no Undo is offered. Everything defaults to Reversible. A Connected account also can't undo an action the Primary user made.",
    steps: () => ["Tap the gear (Settings)", "Open Appearance & Accessibility — the account page with the role and undo policy", "Check whether that action type is set to Permanent"],
  },
  {
    id: "support-report",
    category: "settings-data",
    title: "Send a support report",
    keywords: ["report", "escalate", "send", "file", "producer"],
    phrases: ["send support report", "support report", "escalate"],
    suggestion: "How do I send a support report?",
    answer: () =>
      "Send support report, at the bottom of this Help panel, downloads one JSON file: this conversation plus a diagnostics snapshot of the business (headline counts, the latest health-check run, the recent activity log). Send that file to the producer — it holds everything they need to help, and never includes POS or cloud credentials or photo bytes.",
    steps: () => ["Ask your question here first", "Tap Send support report", "Send the downloaded file to the producer"],
  },
  {
    id: "pilot-tips",
    category: "settings-data",
    title: "Running the pilot well",
    keywords: ["pilot", "trial", "testing", "mark", "field test"],
    phrases: ["pilot tips", "running the pilot", "pilot week"],
    suggestion: "Any tips for the pilot weeks?",
    answer: () =>
      "Keep the pilot narrow: Inventory Checks, the production log, the waste log, Suppliers & Orders and reading Analytics. Export the diagnostics bundle weekly — it doubles as a full data snapshot, so the worst case for any bug is losing a few days, never the pilot. When something looks wrong: screenshot it, send a support report from Help, and keep working.",
    steps: () => ["Stick to the core tabs during the pilot", "Export the diagnostics bundle weekly from Diagnostics (producer) or via a support report", "Report problems with a screenshot plus a support report"],
  },
];

export const BIT_HELP_FALLBACK =
  "I don't have a curated answer for that yet — I'd rather say so than guess at a tap path that might be wrong. You can rephrase it, try one of the suggested questions, or tap Send support report: that packages this conversation with a diagnostics snapshot for the producer, who can help and add the answer for next time.";

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOPWORDS = new Set([
  "how", "do", "i", "the", "a", "an", "to", "of", "in", "on", "is", "it",
  "can", "me", "my", "where", "what", "when", "does", "did", "for",
  "and", "or", "with", "that", "this", "please",
]);

/** Light singularization so "counts" still points at the "count"
    topics and "reasons" at the "reason" ones — applied to BOTH
    the question's words and the topics' keywords / app terms, so
    plural phrasing matches singular wording and vice versa. */
function singularize(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  // Gerunds fold to their stem ("syncing" → "sync", "counting" →
  // "count", "logging" → "log") so a user describing something
  // happening still figures out the topic that names it.
  if (word.length > 5 && word.endsWith("ing")) {
    let base = word.slice(0, -3);
    if (base.length > 2 && base[base.length - 1] === base[base.length - 2]) base = base.slice(0, -1);
    return base;
  }
  return word;
}

function tokenSet(text: string): Set<string> {
  return new Set(
    normalize(text)
      .split(" ")
      .filter(Boolean)
      .map(singularize),
  );
}

/**
 * Everyday words users type instead of the app's own word, mapped
 * to the app word(s) they mean. Expansion is additive: the typed
 * word still matches on its own, and its app-word equivalents
 * match too — "rota" figures out "schedule", "stocktake" figures
 * out "count / check", "till" figures out "pos".
 */
const QUESTION_SYNONYMS: Record<string, string[]> = {
  rota: ["schedule", "shift"],
  roster: ["schedule", "shift"],
  timetable: ["schedule"],
  stocktake: ["count", "check"],
  till: ["pos"],
  coworker: ["employee", "staff"],
  colleague: ["employee", "staff"],
  sell: ["sale"],
};

/** The question's content words, singularized, with synonym
    equivalents folded in — the working set the query is figured
    out from. */
function expandedQuestionWords(question: string): Set<string> {
  const words = new Set<string>();
  for (const w of normalize(question).split(" ")) {
    if (!w || STOPWORDS.has(w)) continue;
    words.add(singularize(w));
    for (const syn of QUESTION_SYNONYMS[w] ?? QUESTION_SYNONYMS[singularize(w)] ?? []) {
      words.add(singularize(syn));
    }
  }
  return words;
}

/**
 * The app's own searchable vocabulary, read off BIT's screens:
 * tab names, section headings, button and field labels, chart
 * titles, settings entries and status words — the key words a
 * user may search by, each pointing at the topic(s) that answer
 * for that part of the app. A term already carried as one of the
 * topic's own keywords adds nothing in the matcher (no double
 * counting), so a bare generic word ("waste") still can't clear
 * the confidence threshold on its own.
 */
export const BIT_APP_SEARCH_TERMS: { term: string; topics: string[] }[] = [
  // Tabs, as labelled across the top of BIT.
  { term: "dashboard", topics: ["dashboard-overview", "navigate-tabs"] },
  { term: "inventory checks", topics: ["finish-check", "navigate-tabs"] },
  { term: "inventory", topics: ["navigate-tabs", "edit-item"] },
  { term: "suppliers & orders", topics: ["order-list", "supplier-profile"] },
  { term: "staff & scheduling", topics: ["staff", "schedule-shift"] },
  { term: "analytics", topics: ["analytics", "analytics-charts"] },
  { term: "diagnostics", topics: ["health-check", "export-bundle"] },
  // Inventory Checks tab: its labels and blocks.
  { term: "total items", topics: ["finish-check"] },
  { term: "scan a barcode", topics: ["barcode-scan"] },
  { term: "barcode", topics: ["barcode-scan"] },
  { term: "sku", topics: ["barcode-scan"] },
  { term: "material", topics: ["barcode-scan"] },
  { term: "counter's name", topics: ["finish-check"] },
  { term: "finish check", topics: ["finish-check", "finish-check-effect"] },
  { term: "start a new check", topics: ["finish-check"] },
  { term: "freezer check", topics: ["freezer-temps"] },
  { term: "freezer", topics: ["freezer-temps"] },
  { term: "cycle counting", topics: ["cycle-counting"] },
  { term: "weekly set", topics: ["cycle-counting"] },
  { term: "usage between checks", topics: ["check-history", "recount-variance"] },
  { term: "count history", topics: ["check-history", "recent-changes"] },
  { term: "recent inventory checks", topics: ["check-history"] },
  { term: "voice entry", topics: ["voice-checks"] },
  { term: "speak an item name", topics: ["voice-checks"] },
  { term: "microphone", topics: ["voice-checks"] },
  // Inventory tab: its labels and blocks.
  { term: "short list", topics: ["low-stock"] },
  { term: "all items", topics: ["remove-item", "low-stock"] },
  { term: "on the order list", topics: ["low-stock", "order-list"] },
  { term: "search inventory", topics: ["add-item"] },
  { term: "add item", topics: ["add-item"] },
  { term: "add to list", topics: ["add-item", "remove-item"] },
  { term: "import manifest", topics: ["import-manifest"] },
  { term: "upload a manifest", topics: ["import-manifest"] },
  { term: "manifest photo", topics: ["import-manifest"] },
  { term: "saved manifests", topics: ["import-manifest"] },
  { term: "recent imports", topics: ["import-manifest"] },
  { term: "recent changes", topics: ["recent-changes"] },
  { term: "par suggestions", topics: ["par-meaning"] },
  { term: "batch history", topics: ["log-batch"] },
  { term: "production and batch log", topics: ["log-batch"] },
  { term: "batch", topics: ["log-batch", "batch-cost"] },
  { term: "waste log", topics: ["log-waste"] },
  { term: "waste history", topics: ["waste-effect", "log-waste"] },
  { term: "waste reason", topics: ["waste-reasons"] },
  { term: "overproduction", topics: ["waste-reasons"] },
  { term: "past its best", topics: ["waste-reasons"] },
  { term: "freezer failure", topics: ["waste-reasons"] },
  { term: "expiry", topics: ["expiry-dates"] },
  // Suppliers & Orders tab: its labels and blocks.
  { term: "order email", topics: ["order-email"] },
  { term: "orders email", topics: ["order-email"] },
  { term: "supplier orders", topics: ["order-list", "order-delivery"] },
  { term: "orders & deliveries", topics: ["order-delivery"] },
  { term: "deliveries", topics: ["order-delivery"] },
  { term: "requisition", topics: ["requisition"] },
  { term: "requisition form", topics: ["requisition", "requisition-pdf"] },
  { term: "duty officer", topics: ["requisition", "requisition-approver"] },
  { term: "approver", topics: ["requisition-approver"] },
  { term: "sog", topics: ["sog"] },
  { term: "made in-house", topics: ["made-in-house"] },
  { term: "lead time", topics: ["lead-time"] },
  // Staff tab: its labels and blocks.
  { term: "shifts", topics: ["schedule-shift"] },
  { term: "shift rotation", topics: ["schedule-shift"] },
  { term: "team size", topics: ["staff", "add-employee"] },
  { term: "open shift", topics: ["open-shift"] },
  { term: "find cover", topics: ["call-in"] },
  { term: "called in", topics: ["call-in"] },
  { term: "time off", topics: ["time-off"] },
  { term: "certifications", topics: ["certifications"] },
  { term: "labour cost", topics: ["labour-cost"] },
  // Dashboard blocks.
  { term: "needs attention", topics: ["dashboard-urgent"] },
  { term: "running low", topics: ["low-stock", "dashboard-urgent"] },
  { term: "staffing today", topics: ["dashboard-overview"] },
  { term: "production snapshot", topics: ["dashboard-production"] },
  { term: "standard flavours", topics: ["dashboard-production"] },
  // Analytics: chart titles and sample words, as labelled.
  { term: "sales & profit", topics: ["analytics", "analytics-charts"] },
  { term: "revenue vs costs", topics: ["analytics-charts"] },
  { term: "transactions & units", topics: ["analytics-charts"] },
  { term: "inventory value", topics: ["analytics-charts"] },
  { term: "cost per tub", topics: ["analytics", "batch-cost"] },
  { term: "waste by flavour", topics: ["analytics", "waste-effect"] },
  { term: "days of cover", topics: ["analytics-charts"] },
  { term: "stockout", topics: ["analytics-charts", "low-stock"] },
  { term: "stockout log", topics: ["analytics-charts"] },
  { term: "flavour leaderboard", topics: ["analytics-charts"] },
  { term: "produced vs scooped", topics: ["analytics-charts"] },
  { term: "sales per labour hour", topics: ["analytics-charts", "labour-cost"] },
  { term: "seasonality", topics: ["analytics-charts"] },
  { term: "price fluctuations", topics: ["supplier-prices"] },
  { term: "budget breakdown", topics: ["analytics-charts"] },
  { term: "12-month sample", topics: ["analytics", "analytics-eds-only"] },
  { term: "sample", topics: ["analytics-eds-only"] },
  // POS panel: its labels and blocks.
  { term: "connect to pos", topics: ["pos"] },
  { term: "pos log", topics: ["pos-sync", "pos-unmatched"] },
  { term: "sale scans", topics: ["pos-sync"] },
  { term: "record a sale", topics: ["pos-sync"] },
  { term: "unmatched", topics: ["pos-unmatched"] },
  { term: "sync now", topics: ["pos-sync"] },
  { term: "test sale", topics: ["pos-sync"] },
  { term: "webhook", topics: ["pos"] },
  { term: "csv import", topics: ["import-manifest", "pos-sync"] },
  { term: "csv", topics: ["import-manifest"] },
  // Settings drawer and Data & Backup entries, as labelled.
  { term: "settings", topics: ["navigate-tabs", "roles"] },
  { term: "data & backup", topics: ["backup", "pos"] },
  { term: "backups & safeguards", topics: ["backup"] },
  { term: "connect cloud", topics: ["cloud-backup"] },
  { term: "cloud backup", topics: ["cloud-backup", "backup"] },
  { term: "cloud", topics: ["cloud-backup"] },
  { term: "appearance & accessibility", topics: ["roles", "undo-policy"] },
  { term: "undo last action", topics: ["undo", "undo-policy"] },
  { term: "business profiles", topics: ["switch-business", "business-types"] },
  { term: "change hall", topics: ["switch-business", "categories-zones"] },
  { term: "specifics", topics: ["business-types", "sog"] },
];

/** App terms indexed per topic id, pre-split into whole phrases
    and single words for the two scorers. */
const APP_TERMS_BY_TOPIC = new Map<string, { phrases: string[]; singles: Set<string> }>();
for (const entry of BIT_APP_SEARCH_TERMS) {
  const term = normalize(entry.term);
  for (const topicId of entry.topics) {
    let bucket = APP_TERMS_BY_TOPIC.get(topicId);
    if (!bucket) {
      bucket = { phrases: [], singles: new Set<string>() };
      APP_TERMS_BY_TOPIC.set(topicId, bucket);
    }
    if (term.includes(" ")) bucket.phrases.push(term);
    else bucket.singles.add(singularize(term));
  }
}

export interface BitHelpMatch {
  topic: BitHelpTopic | null;
  score: number;
  /** True when the best topic cleared the confidence threshold. */
  confident: boolean;
}

/**
 * Scores a question against the topics available in this context,
 * working off the question's focal words: whole-phrase hits are
 * decisive (score 10); topic keywords add 2 each (compared
 * singularized, with everyday synonyms expanded to the app's own
 * words); and the app's own searchable terms add 6 for a whole
 * label typed verbatim ("freezer check", "days of cover") or 2
 * for a distinctive single label word the topic doesn't already
 * carry as a keyword. Confidence needs score >= 3 — one strong
 * keyword alone ("waste") is not enough on its own unless a
 * second signal backs it, which keeps vague one-word questions
 * honest instead of confidently wrong.
 */
export function matchBitHelpQuestion(
  question: string,
  ctx: BitHelpContext,
): BitHelpMatch {
  const q = normalize(question);
  const words = expandedQuestionWords(question);
  let best: BitHelpTopic | null = null;
  let bestScore = 0;
  for (const topic of BIT_HELP_TOPICS) {
    if (topic.available && !topic.available(ctx)) continue;
    let score = 0;
    for (const phrase of topic.phrases) {
      if (q.includes(normalize(phrase))) score += 10;
    }
    const keywordSingles = new Set<string>();
    const scoredStems = new Set<string>();
    for (const kw of topic.keywords) {
      const nkw = normalize(kw);
      if (nkw.includes(" ")) {
        if (q.includes(nkw)) score += 4;
      } else {
        // Keywords that fold to the same stem ("count" and
        // "counting") are one signal, scored once.
        const stem = singularize(nkw);
        keywordSingles.add(stem);
        if (!scoredStems.has(stem) && words.has(stem)) {
          scoredStems.add(stem);
          score += 2;
        }
      }
    }
    const appTerms = APP_TERMS_BY_TOPIC.get(topic.id);
    if (appTerms) {
      for (const phrase of appTerms.phrases) {
        if (q.includes(phrase)) score += 6;
      }
      for (const single of appTerms.singles) {
        // A term the topic already carries as a keyword was
        // scored above — never double-count it.
        if (!keywordSingles.has(single) && words.has(single)) score += 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = topic;
    }
  }
  return { topic: bestScore > 0 ? best : null, score: bestScore, confident: bestScore >= 3 };
}

/** The topics offered as one-tap suggestions for this context. */
export function bitHelpSuggestions(ctx: BitHelpContext): BitHelpTopic[] {
  return BIT_HELP_TOPICS.filter((t) => !t.available || t.available(ctx));
}

/** One topic looked up by id, honouring this context's availability
    (a requisition-only topic is not reachable on an order-email
    business, a producer-only topic not on a Connected copy). */
export function bitHelpTopicForId(topicId: string, ctx: BitHelpContext): BitHelpTopic | null {
  const topic = BIT_HELP_TOPICS.find((t) => t.id === topicId) ?? null;
  if (!topic) return null;
  if (topic.available && !topic.available(ctx)) return null;
  return topic;
}

export interface BitHelpRelatedSuggestion {
  topic: BitHelpTopic;
  score: number;
  /** The question's own words (as typed, normalized) that pointed
      at this topic — the focal words the offer is built from. */
  matchedWords: string[];
}

/** Generic seek / filler verbs that carry no topic signal for
    related scoring: "find" in "where can i find my waste" is
    navigation filler — waste is the focal point — and left in it
    drags in any topic that happens to mention finding something
    (Find cover). The topics' own core words (need, count, cover…)
    are deliberately NOT in this list. */
const RELATED_STOPWORDS = new Set([
  "find", "get", "got", "show", "see", "look", "looking", "search",
  "searching", "use", "using", "make", "take", "give", "put",
  "know", "tell", "work", "works", "working",
]);

/**
 * Related FAQs for a question that has no confident curated
 * answer: the fallback shouldn't be a dead end when the user's
 * own words clearly point at an area of the app ("where can i
 * find my waste" — waste is the focal point). Topics are scored
 * on how the question's content words show up across a topic's
 * signals — its keywords, title, phrases and suggested question,
 * plus the app's own searchable terms for that topic — with
 * light plural handling and everyday synonyms expanded to the
 * app's words. A topic is offered only when at least two
 * different signal kinds corroborate the match and at least one
 * hit is a keyword, the title, or an app term, which keeps a
 * stray shared word (a weather question mentioning "today") from
 * dragging in an unrelated FAQ. Returns at most
 * `limit` topics, strongest first, in knowledge-base order on
 * ties. An empty result means the words point nowhere — the
 * caller keeps the plain honest fallback.
 */
export function bitHelpRelatedSuggestions(
  question: string,
  ctx: BitHelpContext,
  limit = 3,
): BitHelpRelatedSuggestion[] {
  const words = [
    ...new Set(
      normalize(question)
        .split(" ")
        .filter((w) => w && !STOPWORDS.has(w) && !RELATED_STOPWORDS.has(w)),
    ),
  ];
  if (words.length === 0) return [];
  const scored: BitHelpRelatedSuggestion[] = [];
  for (const topic of BIT_HELP_TOPICS) {
    if (topic.available && !topic.available(ctx)) continue;
    const keywordSingles = new Set<string>();
    const keywordPhraseWords = new Set<string>();
    for (const kw of topic.keywords) {
      const nkw = normalize(kw);
      if (nkw.includes(" ")) {
        for (const w of nkw.split(" ")) keywordPhraseWords.add(singularize(w));
      } else {
        keywordSingles.add(singularize(nkw));
      }
    }
    const titleWords = tokenSet(topic.title);
    const phraseWords = new Set<string>();
    for (const phrase of topic.phrases) {
      for (const w of tokenSet(phrase)) phraseWords.add(w);
    }
    const suggestionWords = tokenSet(topic.suggestion);
    // The app's own searchable terms for this topic. Only the
    // single-word terms count word-by-word here: a whole label
    // typed verbatim is scored as a phrase below, and folding a
    // label's everyday words ("today" out of "staffing today")
    // in as signals would let stray shared words corroborate
    // themselves.
    const appTerms = APP_TERMS_BY_TOPIC.get(topic.id);
    const appTermWords = new Set<string>();
    if (appTerms) {
      for (const s of appTerms.singles) appTermWords.add(s);
    }
    let score = 0;
    const matchedWords: string[] = [];
    const signalKinds = new Set<string>();
    let hasStrongSignal = false;
    // A whole app label typed verbatim is the strongest fallback
    // signal there is — the user is naming a place in the app.
    if (appTerms) {
      const qn = normalize(question);
      for (const phrase of appTerms.phrases) {
        if (qn.includes(phrase)) {
          score += 5;
          signalKinds.add("app-term");
          hasStrongSignal = true;
          for (const w of phrase.split(" ")) {
            if (words.includes(w) && !matchedWords.includes(w)) matchedWords.push(w);
          }
        }
      }
    }
    for (const word of words) {
      const sw = singularize(word);
      // The word's everyday synonyms count as the app words they
      // mean ("rota" figures out the schedule topics).
      const variants = new Set([sw]);
      for (const syn of QUESTION_SYNONYMS[word] ?? QUESTION_SYNONYMS[sw] ?? []) {
        variants.add(singularize(syn));
      }
      let wordScore = 0;
      for (const v of variants) {
        if (keywordSingles.has(v)) { wordScore += 6; signalKinds.add("keyword"); hasStrongSignal = true; }
        if (keywordPhraseWords.has(v)) { wordScore += 3; signalKinds.add("keyword-phrase"); }
        if (titleWords.has(v)) { wordScore += 4; signalKinds.add("title"); hasStrongSignal = true; }
        if (phraseWords.has(v)) { wordScore += 3; signalKinds.add("phrase"); }
        if (suggestionWords.has(v)) { wordScore += 2; signalKinds.add("suggestion"); }
        if (appTermWords.has(v)) { wordScore += 4; signalKinds.add("app-term"); hasStrongSignal = true; }
      }
      if (wordScore > 0) {
        score += wordScore;
        if (!matchedWords.includes(word)) matchedWords.push(word);
      }
    }
    if (score >= 4 && signalKinds.size >= 2 && hasStrongSignal && matchedWords.length > 0) {
      scored.push({ topic, score, matchedWords });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(0, limit));
}

export interface BitHelpCatalogEntry {
  topicId: string;
  category: BitHelpCategory;
  title: string;
  question: string;
  answer: string;
  steps: string[];
}

/**
 * The full FAQ database for this business context, in category
 * order — the browsable library behind the Help panel's Browse
 * FAQs view. Answers and steps are rendered for THIS business
 * (its name, type and feature set), so the library reads
 * correctly for the shop reading it.
 */
export function bitHelpCatalog(ctx: BitHelpContext): BitHelpCatalogEntry[] {
  const order = new Map(BIT_HELP_CATEGORIES.map((c, i) => [c.id, i] as const));
  return bitHelpSuggestions(ctx)
    .map((t) => ({
      topicId: t.id,
      category: t.category,
      title: t.title,
      question: t.suggestion,
      answer: t.answer(ctx),
      steps: t.steps(ctx),
    }))
    .sort((a, b) => (order.get(a.category) ?? 99) - (order.get(b.category) ?? 99));
}
