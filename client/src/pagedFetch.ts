// Page-walking fetchers (Audit Fix #32, 2026-12-16).
//
// The large list actions are paged server-side — no single
// response hauls an entire dataset — but the app's screens were
// built on complete lists (search searches everything, counts
// are exact). These helpers walk the pages and assemble the
// exact full result in the same shape the single-response
// actions used to return, so every screen behaves exactly as
// before while each network response stays one page.

import { api, type ApiResponse } from "./api";

type BitState = ApiResponse<typeof api, "getBitState">;
type HitList = ApiResponse<typeof api, "getHitList">;
type ReceiptFiles = ApiResponse<typeof api, "getReceiptFiles">;
type BitDiagnostics = ApiResponse<typeof api, "getBitDiagnostics">;
type BitHelpSupport = ApiResponse<typeof api, "getBitHelpSupport">;

const BIT_ITEM_PAGE = 100;
const HIT_PAGE = 100;
const RECEIPT_PAGE = 100;
const DIAG_EVENT_PAGE = 50;
const DIAG_TIMELINE_PAGE = 50;
const HEALTH_RUN_PAGE = 10;
const HELP_CONV_PAGE = 20;

/** The full BIT state for one business: getBitState's first
    item page, then getBitItemsPage for the rest, merged back
    into items / manifestItems in catalogue order. */
export async function fetchFullBitState(
  businessId: number | null,
): Promise<BitState> {
  const first = await api.getBitState({
    businessId,
    itemOffset: 0,
    itemLimit: BIT_ITEM_PAGE,
  });
  if (!first.itemsPage.hasMore) return first;
  const items = [...first.items];
  const manifestItems = [...first.manifestItems];
  let offset = first.itemsPage.nextOffset;
  while (offset != null) {
    const page = await api.getBitItemsPage({
      businessId,
      offset,
      limit: BIT_ITEM_PAGE,
    });
    for (const it of page.items) {
      if (it.onList) items.push(it);
      else manifestItems.push(it);
    }
    offset = page.page.nextOffset;
  }
  return { ...first, items, manifestItems };
}

/** The full HIT inventory: getHitList pages merged, totals and
    metadata from the (identical) server computation. */
export async function fetchFullHitList(): Promise<HitList> {
  const first = await api.getHitList({ offset: 0, limit: HIT_PAGE });
  if (!first.itemsPage.hasMore) return first;
  const items = [...first.items];
  let offset = first.itemsPage.nextOffset;
  while (offset != null) {
    const page = await api.getHitList({ offset, limit: HIT_PAGE });
    items.push(...page.items);
    offset = page.itemsPage.nextOffset;
  }
  return { ...first, items };
}

/** Every receipt file for the Receipt log: getReceiptFiles
    pages merged in newest-first order. */
export async function fetchFullReceiptFiles(): Promise<ReceiptFiles> {
  const first = await api.getReceiptFiles({
    offset: 0,
    limit: RECEIPT_PAGE,
  });
  if (!first.filesPage.hasMore) return first;
  const files = [...first.files];
  let offset = first.filesPage.nextOffset;
  while (offset != null) {
    const page = await api.getReceiptFiles({
      offset,
      limit: RECEIPT_PAGE,
    });
    files.push(...page.files);
    offset = page.filesPage.nextOffset;
  }
  return { ...first, files };
}

/** The full Diagnostics view: the first pages from
    getBitDiagnostics, then the dedicated page actions for the
    rest of the activity & error log, the derived timeline and
    the health-run history. A Connected copy gets the withheld
    (empty) first response and no walking happens. */
export async function fetchFullBitDiagnostics(
  businessId: number,
): Promise<BitDiagnostics> {
  const first = await api.getBitDiagnostics({
    businessId,
    eventsOffset: 0,
    eventsLimit: DIAG_EVENT_PAGE,
    timelineOffset: 0,
    timelineLimit: DIAG_TIMELINE_PAGE,
    healthRunsOffset: 0,
  });
  if (!first.isProducer) return first;
  const events = [...first.events];
  let eOffset = first.eventsPage.nextOffset;
  while (eOffset != null) {
    const page = await api.getBitDiagnosticEventsPage({
      businessId,
      offset: eOffset,
      limit: DIAG_EVENT_PAGE,
    });
    events.push(...page.events);
    eOffset = page.page.nextOffset;
  }
  const timeline = [...first.timeline];
  let tOffset = first.timelinePage.nextOffset;
  while (tOffset != null) {
    const page = await api.getBitDiagnosticsTimelinePage({
      businessId,
      offset: tOffset,
      limit: DIAG_TIMELINE_PAGE,
    });
    timeline.push(...page.timeline);
    tOffset = page.page.nextOffset;
  }
  const healthRuns = [...first.healthRuns];
  let hOffset = first.healthRunsPage.nextOffset;
  while (hOffset != null) {
    const page = await api.getBitHealthRunsPage({
      businessId,
      offset: hOffset,
      limit: HEALTH_RUN_PAGE,
    });
    healthRuns.push(...page.runs);
    hOffset = page.page.nextOffset;
  }
  return { ...first, events, timeline, healthRuns };
}

/** The full Help & support review: getBitHelpSupport
    conversation pages merged; stats already cover every
    conversation server-side. */
export async function fetchFullBitHelpSupport(
  businessId: number,
): Promise<BitHelpSupport> {
  const first = await api.getBitHelpSupport({
    businessId,
    convOffset: 0,
    convLimit: HELP_CONV_PAGE,
  });
  if (!first.conversationsPage.hasMore) return first;
  const conversations = [...first.conversations];
  let offset = first.conversationsPage.nextOffset;
  while (offset != null) {
    const page = await api.getBitHelpSupport({
      businessId,
      convOffset: offset,
      convLimit: HELP_CONV_PAGE,
    });
    conversations.push(...page.conversations);
    offset = page.conversationsPage.nextOffset;
  }
  return { ...first, conversations };
}
