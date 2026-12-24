// HitBit end-to-end suite (Audit check 36, gate N2).
//
// Seven flows that walk the real app the way a user does — entry
// doors, HIT list, a BIT count round, Diagnostics, the help chat,
// sample Analytics, and the account-deletion path (stopping
// before the final confirm) — in a real browser at a phone
// viewport, against the app's real server actions.
//
// Rules the suite lives by:
//  - Deterministic and date-independent: "today" is whatever the
//    app says it is at runtime; no calendar date or weekday is
//    ever hard-coded, and no calendar cell is ever selected by
//    name. (The December attempt at this suite died on exactly
//    that: a hard-coded calendar-day selector.)
//  - Selectors are roles / labels / text the app actually ships.
//  - Waits are on UI state (Playwright auto-waiting), not sleeps,
//    except brief settles after the door walk-in animation.
//  - Data hygiene: the count round runs ONLY on a throwaway
//    sample business the suite creates ("The Daily Scoop" — the
//    app's own sample name, removed afterwards through the app's
//    own removeDailyScoopBusiness action, the shipped removal
//    path for that business). Never on TFS or Ed's: finishing a
//    count round writes counts back as on-hand with no undo.
//    The HIT test item is deleted by its own flow. Before and
//    after the run, the account summary (the same read the
//    Delete account screen uses) must show Derek's live data
//    exactly as it started: 2 businesses, 531 BIT items
//    (TFS 485 + Ed's 46), 75 HIT items, role Primary.
//
// Run:  bun run test:e2e        (from the artifact root)
// Writes e2e/last-run.json and e2e/LAST-RUN.md on every run.

import type { Browser, Page } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  BASE_URL,
  Flow,
  accountSummary,
  launchBrowser,
  newPage,
  openApp,
  removeSampleBusiness,
  useSocketTransport,
  type AccountSummary,
} from "./harness";

const HIT_TEST_ITEM = "E2E Probe Item";
const SAMPLE_BUSINESS = "The Daily Scoop";
const COUNT_ITEMS: Array<{ name: string; count: number }> = [
  { name: "E2E Count Apples", count: 5 },
  { name: "E2E Count Bread", count: 3 },
  { name: "E2E Count Milk", count: 2 },
];
const EXPECTED: AccountSummary = {
  backups: 6,
  bitBusinesses: 2,
  bitItems: 531,
  hitItems: 75,
  meals: 34,
  receiptScans: 8,
  role: "primary",
};

// ---- Shared navigation ------------------------------------------

async function enterHit(page: Page): Promise<void> {
  await openApp(page);
  await page
    .getByRole("button", { name: "HIT — Household Inventory Tracker" })
    .click();
  // The door walk-in animation plays, then the HIT tab bar lands.
  await page
    .getByRole("button", { name: "Dashboard", exact: true })
    .waitFor({ state: "visible", timeout: 30_000 });
}

async function enterBit(page: Page, businessName: RegExp): Promise<void> {
  await openApp(page);
  await page
    .getByRole("button", { name: "BIT — Business Inventory Tracker" })
    .click();
  // With more than one business on file, BIT opens on the
  // business chooser; tap the business the flow works on.
  await page
    .getByRole("button", { name: businessName })
    .waitFor({ state: "visible", timeout: 30_000 });
  await page.getByRole("button", { name: businessName }).click();
  await page
    .getByRole("button", { name: "Dashboard", exact: true })
    .waitFor({ state: "visible", timeout: 30_000 });
}

/** Deletes the HIT test item through the UI if it exists (a
    leftover from an interrupted earlier run). Tolerant of its
    absence. Used by the setup pre-clean and by flow 2 itself. */
async function deleteHitTestItemIfPresent(page: Page): Promise<boolean> {
  await page
    .getByRole("button", { name: "HIT List", exact: true })
    .click();
  const search = page.getByRole("searchbox", {
    name: "Search the inventory",
  });
  await search.waitFor({ state: "visible", timeout: 30_000 });
  await search.fill(HIT_TEST_ITEM);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const edit = page
    .getByRole("button", { name: `Edit ${HIT_TEST_ITEM}` })
    .first();
  const present = await edit
    .waitFor({ state: "visible", timeout: 6_000 })
    .then(() => true)
    .catch(() => false);
  if (!present) return false;
  await edit.click();
  await page.getByRole("button", { name: "Delete item" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await dialog.waitFor({ state: "hidden", timeout: 15_000 });
  return true;
}

// ---- The seven flows ----------------------------------------------

async function flow1EntryToHitDashboard(page: Page, f: Flow): Promise<void> {
  await openApp(page);
  await f.visible(
    "entry chooser shows the HIT door",
    page.getByRole("button", { name: "HIT — Household Inventory Tracker" }),
  );
  await f.visible(
    "entry chooser shows the BIT door",
    page.getByRole("button", { name: "BIT — Business Inventory Tracker" }),
  );
  await page
    .getByRole("button", { name: "HIT — Household Inventory Tracker" })
    .click();
  const dashTab = page.getByRole("button", {
    name: "Dashboard",
    exact: true,
  });
  await f.visible("HIT tab bar lands after entering", dashTab);
  // The selected tab carries aria-pressed once the side settles.
  let pressed = false;
  for (let i = 0; i < 30 && !pressed; i++) {
    pressed = (await dashTab.getAttribute("aria-pressed")) === "true";
    if (!pressed) await page.waitForTimeout(500);
  }
  f.check("HIT Dashboard tab is selected after entering", pressed);
  await f.textMatches(
    "Dashboard greets the user (time-of-day greeting, derived at runtime)",
    page.getByRole("heading", { level: 2 }),
    /Good (morning|afternoon|evening)/,
  );
  await f.visible(
    "Dashboard 'Household stocked' section renders",
    page.getByRole("region", { name: "Household stocked" }),
  );
  await f.visible(
    "Dashboard week strip renders",
    page.getByRole("group", { name: "This week" }),
  );
}

async function flow2HitAddItemEmptyBarcode(
  page: Page,
  f: Flow,
  summary: () => Promise<AccountSummary>,
): Promise<void> {
  const before = await summary();
  await enterHit(page);
  // Self-heal: clear any leftover test item from an interrupted run.
  await deleteHitTestItemIfPresent(page);
  const settled = await summary();
  f.check(
    "pre-clean leaves the HIT count at the run baseline",
    settled.hitItems === before.hitItems,
    `baseline ${before.hitItems}, after pre-clean ${settled.hitItems}`,
  );

  await page
    .getByRole("button", { name: "Add a new item to the HIT List" })
    .click();
  await f.visible(
    "add-item form opens",
    page.getByRole("heading", { name: "Add an item" }),
  );
  const barcode = page.getByRole("textbox", { name: "Barcode or UPC code" });
  await barcode.waitFor({ state: "visible", timeout: 15_000 });
  f.check(
    "barcode field starts empty (the flow never fills it — a barcode is optional)",
    (await barcode.inputValue()) === "",
  );
  await page
    .getByRole("textbox", { name: "Item name", exact: true })
    .fill(HIT_TEST_ITEM);
  const addBtn = page.getByRole("button", { name: "Add to HIT List" });
  f.check(
    "Add button enables with a name and an EMPTY barcode",
    await addBtn.isEnabled(),
  );
  await addBtn.click();
  await page
    .getByRole("heading", { name: "Add an item" })
    .waitFor({ state: "hidden", timeout: 15_000 });
  f.check("add-item form closes after the save", true);

  const search = page.getByRole("searchbox", {
    name: "Search the inventory",
  });
  await search.fill(HIT_TEST_ITEM);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await f.textMatches(
    "search reports exactly 1 match for the new item",
    page.getByRole("status"),
    /1 item matches/,
  );
  await f.visible(
    "the new item's row is on the list",
    page.getByRole("button", { name: `Edit ${HIT_TEST_ITEM}` }),
  );
  const afterAdd = await summary();
  f.check(
    "account summary shows the HIT count up by one",
    afterAdd.hitItems === settled.hitItems + 1,
    `was ${settled.hitItems}, now ${afterAdd.hitItems}`,
  );

  // Cleanup: the flow removes its own test item, through the UI.
  const removed = await deleteHitTestItemIfPresent(page);
  f.check("cleanup deletes the test item through the UI", removed);
  const afterClean = await summary();
  f.check(
    "account summary is back at the baseline HIT count",
    afterClean.hitItems === settled.hitItems,
    `baseline ${settled.hitItems}, after cleanup ${afterClean.hitItems}`,
  );
}

async function flow3BitCountRoundSample(page: Page, f: Flow): Promise<void> {
  // Create the throwaway sample business through the Quick
  // Intake (Settings → Business → Business profiles).
  await openApp(page);
  await page
    .getByRole("button", { name: "BIT — Business Inventory Tracker" })
    .click();
  await page
    .getByRole("heading", { name: "Choose your business" })
    .waitFor({ state: "visible", timeout: 30_000 });
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "General", exact: true }).click();
  await page.getByRole("button", { name: /Business:/ }).click();
  await page.getByRole("tab", { name: "Business profiles" }).click();
  await page.getByRole("button", { name: "Start the quick intake" }).click();
  await page.getByLabel(/1 · Business name/).fill(SAMPLE_BUSINESS);
  const essential = page.getByLabel("An item they always need");
  for (const item of COUNT_ITEMS) {
    await essential.fill(item.name);
    await essential.press("Enter");
  }
  await page
    .getByRole("button", { name: "Create the sample business" })
    .click();
  await f.textMatches(
    "intake confirms the sample business was created",
    page.getByText(/Sample created:/),
    new RegExp(`Sample created: ${SAMPLE_BUSINESS}`),
  );
  await page
    .getByRole("button", { name: "Open the sample business" })
    .click();
  await page
    .getByRole("button", { name: new RegExp(SAMPLE_BUSINESS) })
    .waitFor({ state: "visible", timeout: 30_000 });
  await page
    .getByRole("button", { name: new RegExp(SAMPLE_BUSINESS) })
    .click();
  await f.visible(
    "sample banner marks the business as a sample",
    page.getByText(/Sample business — built from a quick intake/),
  );
  await f.visible(
    "sample Dashboard shows the 3 seeded items tracked",
    page.getByRole("button", { name: /Tracked items: 3/ }),
  );

  // The count round itself: Inventory Checks → This week's count.
  await page.getByRole("button", { name: "Inventory Checks" }).click();
  await page.getByRole("button", { name: /This week's count/ }).click();
  await page
    .getByRole("textbox", { name: "Who's counting?" })
    .fill("E2E Counter");
  for (const [index, item] of COUNT_ITEMS.entries()) {
    // A counted item leaves the search results for the
    // "In this check" panel, so each item is searched fresh.
    // The check panel re-renders as a count lands and can clear
    // a search typed into that moment, so the search repeats
    // until the item's count button is actually on screen —
    // the wait is on the button, not on a timer.
    const enterBtn = page.getByRole("button", {
      name: `Enter count for ${item.name}`,
    });
    let surfaced = false;
    for (let attempt = 0; attempt < 5 && !surfaced; attempt++) {
      await page
        .getByRole("searchbox", { name: "Search items in this check" })
        .fill(item.name);
      await page.getByRole("button", { name: "Search", exact: true }).click();
      surfaced = await enterBtn
        .waitFor({ state: "visible", timeout: 4_000 })
        .then(() => true)
        .catch(() => false);
    }
    if (!surfaced) {
      throw new Error(`search never surfaced ${item.name} in the check`);
    }
    await enterBtn.click();
    const spin = page.getByRole("spinbutton", {
      name: `Exact count for ${item.name}`,
    });
    await spin.waitFor({ state: "visible", timeout: 15_000 });
    await spin.fill(String(item.count));
    await spin.press("Enter");
    // Wait until the count has actually landed in the check
    // (the panel's item count increments) before searching for
    // the next item — searching mid-commit races the re-render.
    await page
      .getByRole("heading", {
        name: new RegExp(`In this check \\(${index + 1}\\)`),
      })
      .waitFor({ state: "visible", timeout: 15_000 });
  }
  await f.visible(
    "all 3 items are in the check before finishing",
    page.getByRole("heading", {
      name: `In this check (${COUNT_ITEMS.length})`,
    }),
  );
  const finish = page.getByRole("button", { name: "Finish check" });
  f.check(
    "Finish check enables once a counter name and counts exist",
    await finish.isEnabled(),
  );
  await finish.click();
  await f.visible(
    "finish confirmation renders",
    page.getByRole("heading", { name: "Inventory check finished" }),
  );
  await f.visible(
    "finish summary says the counts were written back",
    page.getByText(
      `Counted ${COUNT_ITEMS.length} of ${COUNT_ITEMS.length} · counts written back to the inventory.`,
    ),
  );
  for (const item of COUNT_ITEMS) {
    await f.visible(
      `variance line: ${item.name} book 0 → counted ${item.count}`,
      page.getByText(`book 0 → counted ${item.count} (+${item.count})`),
    );
  }
  await f.visible(
    "checks-on-record count is now 1",
    page.getByRole("button", { name: /Checks on record: 1/ }),
  );

  // The counts landed as on-hand: the Inventory tab's Waste log
  // item picker names each item's on-hand count.
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  const wasteItem = page.getByRole("combobox", { name: "Waste item" });
  await wasteItem.waitFor({ state: "visible", timeout: 30_000 });
  const options = await wasteItem.locator("option").allTextContents();
  for (const item of COUNT_ITEMS) {
    f.check(
      `on-hand for ${item.name} is ${item.count} after the round`,
      options.some((o) =>
        o.includes(`${item.name} (${item.count} units on hand)`),
      ),
      `options were: ${options.join(" | ")}`,
    );
  }
}

async function flow4BitDiagnostics(page: Page, f: Flow): Promise<void> {
  await enterBit(page, new RegExp(SAMPLE_BUSINESS));
  await page.getByRole("button", { name: "Diagnostics" }).click();
  const region = page.getByRole("region", {
    name: "Diagnostics and data health",
  });
  await f.visible("Diagnostics section renders", region);
  // The section shell renders before its data lands — wait for
  // the headline tiles before reading any counts.
  await f.textMatches(
    "headline count tiles render",
    region,
    /Tracked items/,
  );
  const text = (await region.innerText()).replace(/\s+/g, " ");
  f.check(
    "headline counts render (tracked items for the sample)",
    /3\s+Tracked items/.test(text),
    text.slice(0, 160),
  );
  f.check(
    "headline counts render (the finished check is on record)",
    /1\s+Checks on record/.test(text),
    text.slice(0, 160),
  );
  await f.visible(
    "Data health section is present",
    region.getByRole("heading", { name: /Data health/ }),
  );
  await region
    .getByRole("button", { name: "Run data-health checks" })
    .click();
  await f.textMatches(
    "running the data-health sweep reports a result line",
    region,
    /Last run .* — \d+ passed/,
    60_000,
  );
}

async function flow5BitHelpChat(page: Page, f: Flow): Promise<void> {
  await enterBit(page, new RegExp(SAMPLE_BUSINESS));
  await page.getByRole("button", { name: "Open help chat" }).click();
  const dialog = page.getByRole("dialog", { name: /Help chat for/ });
  await f.visible("help chat opens for the business", dialog);
  await dialog
    .getByRole("textbox", { name: "Ask the help bot a question" })
    .fill("How do I log waste?");
  await dialog
    .getByRole("button", { name: "Send your help question" })
    .click();
  await f.textMatches(
    "the curated waste-log answer renders",
    dialog,
    /Waste is logged in the Inventory tab's Waste log/,
  );
  await f.visible(
    "the answer's steps render (find the Waste log section)",
    dialog.getByText("Find the Waste log section"),
  );
}

async function flow6BitAnalyticsSample(page: Page, f: Flow): Promise<void> {
  await enterBit(page, /Ed's Real Scoop/);
  await page.getByRole("button", { name: "Analytics" }).click();
  await f.visible(
    "Analytics opens on live data with the sample toggle offered",
    page.getByRole("button", { name: "View 12-month sample" }),
  );
  await page.getByRole("button", { name: "View 12-month sample" }).click();
  await f.visible(
    "sample mode banner shows",
    page.getByText("Showing the 12-month sample"),
  );
  await f.visible(
    "the sample dataset is labelled as simulated",
    page.getByText(/Simulated sample — 12-month forward test/),
  );
  await f.visible(
    "sample charts render (Sales & profit by month)",
    page.getByRole("heading", { name: /Sales & profit by month/ }),
  );
  await page.getByRole("button", { name: "Show live data" }).click();
  await f.visible(
    "toggling back returns to live data",
    page.getByRole("button", { name: "View 12-month sample" }),
  );
}

async function flow7DeleteAccountReachable(
  page: Page,
  f: Flow,
): Promise<void> {
  await enterHit(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "App", exact: true }).click();
  await page
    .getByRole("button", { name: "Delete account", exact: true })
    .click();
  await f.visible(
    "Delete account page opens from Settings → App",
    page.getByRole("heading", { name: "Delete account" }),
  );
  await f.visible(
    "explanation lists what will be deleted",
    page.getByRole("heading", { name: "What will be deleted" }),
  );
  await f.visible(
    "explanation shows the account's real counts",
    page.getByText(/Right now this account holds:/),
  );
  await f.visible(
    "explanation states deletion is permanent",
    page.getByText(/Deleting is permanent and cannot be undone/),
  );
  await page.getByRole("button", { name: "Continue to delete" }).click();
  await f.visible(
    "the type-DELETE confirm step renders",
    page.getByRole("heading", {
      name: /Confirm — type DELETE to delete the account/,
    }),
  );
  const input = page.getByLabel("Type DELETE to confirm");
  await input.fill("DELET");
  const finalBtn = page.getByRole("button", {
    name: "Delete account permanently",
  });
  f.check(
    "final button stays disabled on a partial DELETE",
    await finalBtn.isDisabled(),
  );
  // STOP. The flow never types the full word and never taps the
  // final button — it backs out through Cancel instead.
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await f.visible(
    "Cancel returns to the explanation step (nothing was deleted)",
    page.getByRole("button", { name: "Continue to delete" }),
  );
}

// ---- Runner --------------------------------------------------------

interface FlowResult {
  id: string;
  title: string;
  status: "pass" | "fail";
  durationMs: number;
  assertions: Flow["assertions"];
  error?: string;
}

async function runFlow(
  browser: Browser,
  id: string,
  title: string,
  fn: (page: Page, f: Flow) => Promise<void>,
): Promise<FlowResult> {
  const f = new Flow(id, title);
  const started = Date.now();
  let page: Page | null = null;
  try {
    page = await newPage(browser);
    await fn(page, f);
    return {
      id,
      title,
      status: f.passed ? "pass" : "fail",
      durationMs: Date.now() - started,
      assertions: f.assertions,
    };
  } catch (e) {
    if (page) {
      const dir = join(import.meta.dir, "failures");
      await mkdir(dir, { recursive: true }).catch(() => {});
      await page
        .screenshot({ path: join(dir, `${id}.png`) })
        .catch(() => {});
    }
    return {
      id,
      title,
      status: "fail",
      durationMs: Date.now() - started,
      assertions: f.assertions,
      error: e instanceof Error ? e.message : String(e),
    };
  } finally {
    await page?.context().close().catch(() => {});
  }
}

function sameSummary(a: AccountSummary, b: AccountSummary): boolean {
  return (
    a.backups === b.backups &&
    a.bitBusinesses === b.bitBusinesses &&
    a.bitItems === b.bitItems &&
    a.hitItems === b.hitItems &&
    a.meals === b.meals &&
    a.receiptScans === b.receiptScans &&
    a.role === b.role
  );
}

async function main(): Promise<void> {
  const runStarted = new Date();
  console.log(
    `HitBit E2E suite — transport: ${
      useSocketTransport ? "Muse sandbox socket" : `hosted ${BASE_URL}`
    }`,
  );

  // Setup pre-clean: no sample business and no HIT test item may
  // survive from an earlier interrupted run.
  const preCleanSample = await removeSampleBusiness();
  console.log(
    `pre-clean: sample business ${preCleanSample.removed ? "removed" : "absent"}`,
  );

  const browser = await launchBrowser();
  let baseline: AccountSummary;
  const results: FlowResult[] = [];
  let sampleTeardown: { removed: boolean } | null = null;
  let finalSummary: AccountSummary | null = null;
  try {
    {
      const page = await newPage(browser);
      await enterHit(page);
      const removedItem = await deleteHitTestItemIfPresent(page);
      console.log(
        `pre-clean: HIT test item ${removedItem ? "removed" : "absent"}`,
      );
      await page.context().close();
    }
    baseline = await accountSummary();
    console.log(
      `baseline: ${baseline.bitBusinesses} businesses, ${baseline.bitItems} BIT items, ${baseline.hitItems} HIT items, role ${baseline.role}`,
    );

    results.push(
      await runFlow(browser, "flow-1", "Entry chooser → HIT → Dashboard renders", flow1EntryToHitDashboard),
    );
    results.push(
      await runFlow(browser, "flow-2", "HIT: add a List item with an EMPTY barcode, then remove it", (p, f) =>
        flow2HitAddItemEmptyBarcode(p, f, accountSummary),
      ),
    );
    results.push(
      await runFlow(browser, "flow-3", "BIT: count round on the throwaway sample business", flow3BitCountRoundSample),
    );
    results.push(
      await runFlow(browser, "flow-4", "BIT: Diagnostics tab renders with data health", flow4BitDiagnostics),
    );
    results.push(
      await runFlow(browser, "flow-5", "BIT: help chat answers from the curated KB", flow5BitHelpChat),
    );
  } finally {
    // Teardown: the sample business goes away through the app's
    // own removal action whatever happened above, so no residue
    // is left in Derek's businesses.
    sampleTeardown = await removeSampleBusiness().catch(() => null);
    await browser.close().catch(() => {});
  }
  console.log(
    `teardown: sample business ${sampleTeardown?.removed ? "removed" : "absent"}`,
  );

  const browser2 = await launchBrowser();
  try {
    results.push(
      await runFlow(browser2, "flow-6", "BIT: Analytics SAMPLE mode renders (Ed's)", flow6BitAnalyticsSample),
    );
    results.push(
      await runFlow(browser2, "flow-7", "Account deletion is reachable (stops before confirming)", flow7DeleteAccountReachable),
    );
  } finally {
    await browser2.close().catch(() => {});
  }

  finalSummary = await accountSummary();
  const hygiene = {
    baseline,
    final: finalSummary,
    expected: EXPECTED,
    matchesBaseline: sameSummary(baseline, finalSummary),
    matchesExpected: sameSummary(EXPECTED, finalSummary),
    sampleBusinessRemoved: sampleTeardown?.removed ?? false,
  };
  const flowsPassed = results.filter((r) => r.status === "pass").length;
  const allOk =
    flowsPassed === results.length &&
    hygiene.matchesBaseline &&
    hygiene.matchesExpected;

  const record = {
    suite: "HitBit E2E (Audit check 36)",
    startedAt: runStarted.toISOString(),
    finishedAt: new Date().toISOString(),
    transport: useSocketTransport ? "sandbox-socket" : "hosted",
    baseUrl: useSocketTransport ? "spaces/v2/hitbit (via daemon socket)" : BASE_URL,
    viewport: "390x844 (phone, touch)",
    flows: results,
    flowsPassed,
    flowsTotal: results.length,
    hygiene,
    verdict: allOk ? "PASS" : "FAIL",
  };
  await writeFile(
    join(import.meta.dir, "last-run.json"),
    JSON.stringify(record, null, 2) + "\n",
  );

  const lines: string[] = [
    "# HitBit E2E — last run",
    "",
    `Run: ${record.startedAt} → ${record.finishedAt}`,
    `Transport: ${record.transport} · Viewport: ${record.viewport}`,
    `Verdict: **${record.verdict}** — ${flowsPassed}/${results.length} flows passed`,
    "",
    "| Flow | Result | Assertions |",
    "| --- | --- | --- |",
    ...results.map(
      (r) =>
        `| ${r.id} — ${r.title} | ${r.status.toUpperCase()} | ${r.assertions.filter((a) => a.pass).length}/${r.assertions.length} |`,
    ),
    "",
    "## Data hygiene",
    "",
    `- Baseline: ${baseline.bitBusinesses} businesses · ${baseline.bitItems} BIT items · ${baseline.hitItems} HIT items · role ${baseline.role}`,
    `- Final: ${finalSummary.bitBusinesses} businesses · ${finalSummary.bitItems} BIT items · ${finalSummary.hitItems} HIT items · role ${finalSummary.role}`,
    `- Final matches baseline: ${hygiene.matchesBaseline ? "yes" : "NO"}`,
    `- Final matches expected live data (2 businesses, 531 BIT items, 75 HIT items, Primary): ${hygiene.matchesExpected ? "yes" : "NO"}`,
    `- Throwaway sample business removed after the run: ${hygiene.sampleBusinessRemoved ? "yes" : "NO"}`,
    "",
  ];
  for (const r of results) {
    lines.push(`## ${r.id} — ${r.title}: ${r.status.toUpperCase()}`, "");
    for (const a of r.assertions) {
      lines.push(`- [${a.pass ? "x" : " "}] ${a.label}${a.detail ? ` — ${a.detail}` : ""}`);
    }
    if (r.error) lines.push(`- ERROR: ${r.error}`);
    lines.push("");
  }
  await writeFile(join(import.meta.dir, "LAST-RUN.md"), lines.join("\n"));

  for (const r of results) {
    console.log(
      `${r.status === "pass" ? "PASS" : "FAIL"}  ${r.id}  ${r.title} (${r.assertions.filter((a) => a.pass).length}/${r.assertions.length} assertions, ${Math.round(r.durationMs / 100) / 10}s)${r.error ? ` — ${r.error}` : ""}`,
    );
  }
  console.log(
    `hygiene: final ${hygiene.matchesExpected ? "matches" : "DOES NOT match"} expected live data; sample removed: ${hygiene.sampleBusinessRemoved}`,
  );
  console.log(`verdict: ${record.verdict}`);
  process.exit(allOk ? 0 : 1);
}

await main();
