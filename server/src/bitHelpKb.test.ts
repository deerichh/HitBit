import { describe, expect, test } from "bun:test";
import {
  BIT_APP_SEARCH_TERMS,
  BIT_HELP_CATEGORIES,
  BIT_HELP_FALLBACK,
  BIT_HELP_TOPICS,
  bitHelpCatalog,
  bitHelpRelatedSuggestions,
  bitHelpSuggestions,
  bitHelpTopicForId,
  matchBitHelpQuestion,
  type BitHelpContext,
} from "./bitHelpKb";

const eds: BitHelpContext = {
  businessName: "Ed's Real Scoop",
  businessType: "Ice Cream Shop",
  hasWasteLog: true,
  hasProductionLog: true,
  hasExpiryTracking: true,
  usesRequisition: false,
  isProducer: false,
  hasFreezers: true,
};

const tfs: BitHelpContext = {
  businessName: "TFS station 226 Inventory",
  businessType: "Other",
  hasWasteLog: false,
  hasProductionLog: false,
  hasExpiryTracking: false,
  usesRequisition: true,
  isProducer: true,
  hasFreezers: false,
};

describe("matchBitHelpQuestion", () => {
  test("matches the waste-log flow on Ed's", () => {
    const m = matchBitHelpQuestion("How do I log waste?", eds);
    expect(m.confident).toBe(true);
    expect(m.topic?.id).toBe("log-waste");
  });

  test("matches the batch flow by phrase", () => {
    const m = matchBitHelpQuestion("How do I log a batch I made?", eds);
    expect(m.confident).toBe(true);
    expect(m.topic?.id).toBe("log-batch");
  });

  test("matches the order email on a non-requisition business", () => {
    const m = matchBitHelpQuestion("How do I send the order email?", eds);
    expect(m.confident).toBe(true);
    expect(m.topic?.id).toBe("order-email");
  });

  test("on a requisition business the order question routes to requisition, not order email", () => {
    const m = matchBitHelpQuestion("How do I send a requisition?", tfs);
    expect(m.confident).toBe(true);
    expect(m.topic?.id).toBe("requisition");
  });

  test("an unrelated question is not confident — honest fallback territory", () => {
    const m = matchBitHelpQuestion("What is the weather like in Toronto today?", eds);
    expect(m.confident).toBe(false);
  });

  test("a vague one-word question does not clear the threshold on its own", () => {
    const m = matchBitHelpQuestion("waste", eds);
    expect(m.confident).toBe(false);
  });

  test("producer-only preflight topic is unavailable to a Connected context", () => {
    const ids = bitHelpSuggestions(eds).map((t) => t.id);
    expect(ids).not.toContain("preflight");
    const producerIds = bitHelpSuggestions({ ...eds, isProducer: true }).map((t) => t.id);
    expect(producerIds).toContain("preflight");
  });

  test("requisition-only topics are hidden on Ed's and vice versa", () => {
    expect(bitHelpSuggestions(eds).map((t) => t.id)).not.toContain("requisition");
    expect(bitHelpSuggestions(tfs).map((t) => t.id)).not.toContain("order-email");
  });

  test("waste answer differs by context: TFS has no waste log", () => {
    const m = matchBitHelpQuestion("How do I log waste?", tfs);
    expect(m.topic?.id).toBe("log-waste");
    expect(m.topic!.answer(tfs)).toContain("doesn't have the waste log");
    expect(m.topic!.answer(eds)).toContain("Waste log");
  });

  test("fallback text never invents a flow", () => {
    expect(BIT_HELP_FALLBACK).toContain("don't have a curated answer");
    expect(BIT_HELP_FALLBACK).toContain("Send support report");
  });
});

describe("bitHelpRelatedSuggestions — FAQs off the user's own words", () => {
  test("the reported miss: 'where can i find my waste' is not confident, but waste FAQs are offered", () => {
    const m = matchBitHelpQuestion("where can i find my waste", eds);
    expect(m.confident).toBe(false);
    const related = bitHelpRelatedSuggestions("where can i find my waste", eds);
    expect(related.length).toBeGreaterThanOrEqual(2);
    expect(related.length).toBeLessThanOrEqual(3);
    expect(related[0]?.topic.id).toBe("log-waste");
    expect(related.map((r) => r.topic.id)).toContain("waste-reasons");
    expect(related.map((r) => r.topic.id)).toContain("waste-effect");
    for (const r of related) expect(r.matchedWords).toContain("waste");
    // "find" is filler, not a focal word: Find cover (call-in)
    // must not ride in on it.
    expect(related.map((r) => r.topic.id)).not.toContain("call-in");
    for (const r of related) expect(r.matchedWords).not.toContain("find");
  });

  test("a bare focal word still offers its FAQs", () => {
    const related = bitHelpRelatedSuggestions("waste", eds);
    expect(related[0]?.topic.id).toBe("log-waste");
  });

  test("plurals point at their topics: 'counts' offers counting FAQs", () => {
    const related = bitHelpRelatedSuggestions("where are my counts kept", eds);
    expect(related.length).toBeGreaterThan(0);
    expect(related[0]?.matchedWords).toContain("counts");
  });

  test("words that point nowhere offer nothing — the plain fallback stands", () => {
    expect(bitHelpRelatedSuggestions("what is the capital of france", eds)).toEqual([]);
  });

  test("a stray shared word alone does not drag in an FAQ", () => {
    // "today" is a Dashboard keyword, but with no second signal
    // corroborating it the weather question offers no FAQs.
    expect(bitHelpRelatedSuggestions("what is the weather like today", eds)).toEqual([]);
  });

  test("related FAQs honour business availability", () => {
    const related = bitHelpRelatedSuggestions("where can i find my waste", tfs);
    expect(related.map((r) => r.topic.id)).not.toContain("waste-reasons");
    expect(related.map((r) => r.topic.id)).not.toContain("waste-effect");
  });

  test("a tapped FAQ resolves by topic id, honouring availability", () => {
    expect(bitHelpTopicForId("log-waste", eds)?.id).toBe("log-waste");
    expect(bitHelpTopicForId("waste-effect", eds)?.id).toBe("waste-effect");
    // Waste-reasons is switched off where there is no waste log.
    expect(bitHelpTopicForId("waste-reasons", tfs)).toBeNull();
    // Producer-only topics are unreachable from a Connected context.
    expect(bitHelpTopicForId("preflight", eds)).toBeNull();
    expect(bitHelpTopicForId("preflight", { ...eds, isProducer: true })?.id).toBe("preflight");
    expect(bitHelpTopicForId("no-such-topic", eds)).toBeNull();
  });
});

describe("the FAQ database", () => {
  test("covers every area of BIT with a deep bench of topics", () => {
    expect(BIT_HELP_TOPICS.length).toBeGreaterThanOrEqual(55);
    const cats = new Set(BIT_HELP_TOPICS.map((t) => t.category));
    for (const c of BIT_HELP_CATEGORIES) expect(cats.has(c.id)).toBe(true);
    for (const t of BIT_HELP_TOPICS) {
      expect(t.category).toBeTruthy();
      expect(t.suggestion.length).toBeGreaterThan(5);
      expect(t.answer(eds).length).toBeGreaterThan(40);
      expect(t.steps(eds).length).toBeGreaterThan(0);
    }
    const ids = BIT_HELP_TOPICS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("the catalog renders per-business answers in category order", () => {
    const catalog = bitHelpCatalog(eds);
    expect(catalog.length).toBeGreaterThanOrEqual(50);
    expect(catalog[0]?.category).toBe("getting-started");
    const waste = catalog.find((e) => e.topicId === "log-waste");
    expect(waste?.answer).toContain("Waste log");
    const tfsCatalog = bitHelpCatalog(tfs);
    expect(tfsCatalog.find((e) => e.topicId === "log-waste")?.answer).toContain(
      "doesn't have the waste log",
    );
    // Requisition-only FAQs never reach Ed's catalog, and vice versa.
    expect(catalog.map((e) => e.topicId)).not.toContain("requisition-pdf");
    expect(tfsCatalog.map((e) => e.topicId)).not.toContain("order-email");
  });

  test("new areas match: staff call-ins, POS sync, par, expiry", () => {
    expect(matchBitHelpQuestion("Someone called in sick — what do I do?", eds).topic?.id).toBe("call-in");
    expect(matchBitHelpQuestion("How do I pull today's POS sales?", eds).topic?.id).toBe("pos-sync");
    expect(matchBitHelpQuestion("What is par?", eds).topic?.id).toBe("par-meaning");
    expect(matchBitHelpQuestion("How do expiry dates work?", eds).topic?.id).toBe("expiry-dates");
    expect(matchBitHelpQuestion("How do I record time off?", eds).topic?.id).toBe("time-off");
    expect(matchBitHelpQuestion("What does each tab do?", eds).topic?.id).toBe("navigate-tabs");
  });
});

describe("app keyword layer — the query figured out from the app's own words", () => {
  test("the dictionary only points at real topics", () => {
    const ids = new Set(BIT_HELP_TOPICS.map((t) => t.id));
    expect(BIT_APP_SEARCH_TERMS.length).toBeGreaterThanOrEqual(60);
    for (const entry of BIT_APP_SEARCH_TERMS) {
      expect(entry.term.trim().length).toBeGreaterThan(0);
      expect(entry.topics.length).toBeGreaterThan(0);
      for (const id of entry.topics) expect(ids.has(id)).toBe(true);
    }
  });

  test("app labels typed verbatim land on their topic", () => {
    expect(matchBitHelpQuestion("where is the freezer check", eds).topic?.id).toBe("freezer-temps");
    expect(matchBitHelpQuestion("where are recent changes", eds).topic?.id).toBe("recent-changes");
    expect(matchBitHelpQuestion("what does days of cover mean", eds).topic?.id).toBe("analytics-charts");
    expect(matchBitHelpQuestion("how do i open the waste log", eds).topic?.id).toBe("log-waste");
    expect(matchBitHelpQuestion("where do i find orders & deliveries", eds).topic?.id).toBe("order-delivery");
  });

  test("plurals figure out their singular topics in the main matcher", () => {
    expect(matchBitHelpQuestion("how do i add a shift to the schedule", eds).topic?.id).toBe("schedule-shift");
    expect(matchBitHelpQuestion("how do i add a shift to the schedule", eds).confident).toBe(true);
    // A lone plural focal word still needs a second signal for a
    // confident answer — but it now resolves to its topic as the
    // best match and leads the related offers.
    expect(matchBitHelpQuestion("how do counts work", eds).topic?.id).toBe("finish-check");
    expect(bitHelpRelatedSuggestions("how do counts work", eds)[0]?.topic.id).toBe("finish-check");
    expect(bitHelpRelatedSuggestions("who are our suppliers", eds)[0]?.topic.id).toBe("supplier-profile");
  });

  test("everyday synonyms figure out the app's words", () => {
    expect(matchBitHelpQuestion("where is the rota", eds).topic?.id).toBe("schedule-shift");
    expect(matchBitHelpQuestion("how do i do a stocktake", eds).topic?.id).toBe("finish-check");
    expect(matchBitHelpQuestion("the till is not syncing", eds).topic?.id).toBe("pos-sync");
  });

  test("new topics: SOG (requisition only), cycle counting, cloud backup", () => {
    const sog = matchBitHelpQuestion("where is the sog document", tfs);
    expect(sog.confident).toBe(true);
    expect(sog.topic?.id).toBe("sog");
    // The bare acronym still surfaces the SOG FAQ as a related offer.
    expect(bitHelpRelatedSuggestions("where is the sog", tfs)[0]?.topic.id).toBe("sog");
    // The SOG topic never reaches a non-requisition business.
    expect(bitHelpSuggestions(eds).map((t) => t.id)).not.toContain("sog");
    expect(matchBitHelpQuestion("what is cycle counting", eds).topic?.id).toBe("cycle-counting");
    expect(matchBitHelpQuestion("how do i connect cloud backup", eds).topic?.id).toBe("cloud-backup");
    expect(matchBitHelpQuestion("can i back up to google drive", eds).topic?.id).toBe("cloud-backup");
  });

  test("the guards still hold with the keyword layer in place", () => {
    // A bare generic word still can't clear the threshold alone.
    expect(matchBitHelpQuestion("waste", eds).confident).toBe(false);
    expect(matchBitHelpQuestion("inventory", eds).confident).toBe(false);
    // Unrelated questions still fall honestly.
    expect(matchBitHelpQuestion("What is the weather like in Toronto today?", eds).confident).toBe(false);
    expect(bitHelpRelatedSuggestions("what is the weather like today", eds)).toEqual([]);
  });

  test("related suggestions also work off app words and synonyms", () => {
    const rota = bitHelpRelatedSuggestions("rota for next week", eds);
    expect(rota.map((r) => r.topic.id)).toContain("schedule-shift");
    const freezer = bitHelpRelatedSuggestions("freezer check readings", eds);
    expect(freezer[0]?.topic.id).toBe("freezer-temps");
  });
});
