import { type ReactNode } from "react";
import { TopPopupShell } from "./TopPopup";

/**
 * Voice inventory updates (Derek's request): saying — or
 * typing — an item and an amount together in a search bar
 * ("gloves need six", "green box bags plus two") proposes
 * ONE inventory edit for the best-matching item, and NOTHING
 * is edited until the user confirms the proposal on the
 * confirmation card below. Cancelling, or editing the text,
 * drops the proposal; the ordinary search results keep
 * working underneath either way.
 *
 * The entry is logged the way it was actually made: text
 * that arrived through the microphone (speech recognition,
 * or the phone keyboard's dictation after the mic button
 * armed it) confirms as a VOICE entry; text typed by hand
 * confirms as a MANUAL entry. The surfaces pass that origin
 * through to the server, and the changes logs (HIT Activity,
 * BIT Recent changes, the check Finish summary) label each
 * entry "Voice entry" or "Manual entry" from it.
 */

export type VoiceUpdateMode = "add" | "subtract" | "set";

export interface VoiceUpdateParse {
  /** The item words left after the amount and mode words
      are taken out — matched against item names. */
  phrase: string;
  amount: number;
  mode: VoiceUpdateMode;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

/**
 * Number homophones (Derek's report, 2026-11-19): dictation
 * writes the word it HEARS, so a spoken number can arrive
 * spelled as a different word with the same sound — "four"
 * comes through as "for" ("green box bag top up four" →
 * "…top up for"), "two" as "to" / "too", "one" as "won",
 * "eight" as "ate". These spellings count as their number
 * ONLY in an amount position (see numberAt's caller rules
 * in parseVoiceUpdate): each is also an ordinary English
 * word — "for" and "to" are even filler words — so read as
 * a number everywhere, a plain search like "bags for the
 * kitchen" would grow a phantom amount. In an amount
 * position the reading is unambiguous, and the confirmation
 * card still words the resolved amount before anything is
 * written.
 */
const NUMBER_HOMOPHONES: Record<string, number> = {
  won: 1,
  to: 2,
  too: 2,
  for: 4,
  fore: 4,
  ate: 8,
};

/**
 * Mode words: the single tokens that say which operation an
 * amount performs. SET is its own small family ("set to",
 * "need", "count is" — an absolute value). ADD and MINUS
 * carry the full synonym families Derek asked for
 * (2026-11-19, from Merriam-Webster Thesaurus / WordHippo /
 * math-vocabulary lists), with their natural inflected
 * forms: many of these words can also appear in an item
 * name, which is why nothing applies without the
 * confirmation card wording the resolved operation plainly
 * (Add / Subtract / Set to, with the from → to line).
 * Two-word forms ("up by", "take away", …) live in
 * MODE_PHRASES below — they win over a single word at the
 * same spot, so "count in" is ADD even though "count"
 * alone is SET.
 */
const MODE_WORDS: Record<string, VoiceUpdateMode> = {
  need: "set",
  needs: "set",
  needed: "set",
  set: "set",
  sets: "set",
  setting: "set",
  count: "set",
  counts: "set",
  counted: "set",
  counting: "set",
  // ADD family.
  add: "add",
  adds: "add",
  added: "add",
  adding: "add",
  plus: "add",
  increase: "add",
  increases: "add",
  increased: "add",
  increasing: "add",
  augment: "add",
  augments: "add",
  augmented: "add",
  supplement: "add",
  supplements: "add",
  supplemented: "add",
  raise: "add",
  raises: "add",
  raised: "add",
  more: "add",
  another: "add",
  extra: "add",
  additional: "add",
  append: "add",
  appends: "add",
  appended: "add",
  attach: "add",
  attaches: "add",
  attached: "add",
  include: "add",
  includes: "add",
  included: "add",
  insert: "add",
  inserts: "add",
  inserted: "add",
  join: "add",
  joins: "add",
  joined: "add",
  combine: "add",
  combines: "add",
  combined: "add",
  sum: "add",
  sums: "add",
  summed: "add",
  total: "add",
  totals: "add",
  totaled: "add",
  totalled: "add",
  tally: "add",
  tallies: "add",
  tallied: "add",
  boost: "add",
  boosts: "add",
  boosted: "add",
  restock: "add",
  restocks: "add",
  restocked: "add",
  gain: "add",
  gains: "add",
  gained: "add",
  grow: "add",
  grows: "add",
  grew: "add",
  enlarge: "add",
  enlarges: "add",
  enlarged: "add",
  expand: "add",
  expands: "add",
  expanded: "add",
  extend: "add",
  extends: "add",
  extended: "add",
  amplify: "add",
  amplifies: "add",
  amplified: "add",
  altogether: "add",
  // MINUS family.
  minus: "subtract",
  subtract: "subtract",
  subtracts: "subtract",
  subtracted: "subtract",
  subtracting: "subtract",
  remove: "subtract",
  removes: "subtract",
  removed: "subtract",
  deduct: "subtract",
  deducts: "subtract",
  deducted: "subtract",
  decrease: "subtract",
  decreases: "subtract",
  decreased: "subtract",
  reduce: "subtract",
  reduces: "subtract",
  reduced: "subtract",
  less: "subtract",
  lower: "subtract",
  lowers: "subtract",
  lowered: "subtract",
  drop: "subtract",
  drops: "subtract",
  dropped: "subtract",
  cut: "subtract",
  cuts: "subtract",
  cutting: "subtract",
  dock: "subtract",
  docks: "subtract",
  docked: "subtract",
  withdraw: "subtract",
  withdraws: "subtract",
  withdrew: "subtract",
  withdrawn: "subtract",
  discount: "subtract",
  discounts: "subtract",
  discounted: "subtract",
  diminish: "subtract",
  diminishes: "subtract",
  diminished: "subtract",
  lessen: "subtract",
  lessens: "subtract",
  lessened: "subtract",
  deplete: "subtract",
  depletes: "subtract",
  depleted: "subtract",
  dwindle: "subtract",
  dwindles: "subtract",
  dwindled: "subtract",
  shrink: "subtract",
  shrinks: "subtract",
  shrank: "subtract",
  shrunk: "subtract",
  slash: "subtract",
  slashes: "subtract",
  slashed: "subtract",
  taper: "subtract",
  tapers: "subtract",
  tapered: "subtract",
  trim: "subtract",
  trims: "subtract",
  trimmed: "subtract",
  prune: "subtract",
  prunes: "subtract",
  pruned: "subtract",
  abate: "subtract",
  abates: "subtract",
  abated: "subtract",
  subduct: "subtract",
  subducts: "subtract",
  used: "subtract",
  difference: "subtract",
};

/** Two-word mode forms, keyed "first second": both tokens
    are mode words (both leave the item phrase), and the
    phrase's mode beats a single word at the same spot. */
const MODE_PHRASES: Record<string, VoiceUpdateMode> = {
  "up by": "add",
  "add on": "add",
  "add up": "add",
  "tack on": "add",
  "bump up": "add",
  "top up": "add",
  "stock up": "add",
  "put in": "add",
  "bring in": "add",
  "count in": "add",
  "grew by": "add",
  "grow by": "add",
  "put together": "add",
  "in all": "add",
  "tot up": "add",
  "take away": "subtract",
  "take off": "subtract",
  "take out": "subtract",
  "take from": "subtract",
  "down by": "subtract",
  "cut down": "subtract",
  "cut back": "subtract",
  "knock off": "subtract",
  "shave off": "subtract",
};

const FILLER_WORDS = new Set([
  "to",
  "the",
  "a",
  "an",
  "of",
  "for",
  "at",
  "by",
  "from",
  "please",
  "me",
  "i",
  "is",
  "we",
  "have",
  "has",
  "x",
]);

/** The number starting at token i (a digit token, or a
    number-word run like "twenty five"), and how many tokens
    it spans — or null when token i doesn't start a number.
    With `allowHomophones` (the caller has established that
    token i sits in an amount position), a homophone
    spelling also counts as its number — as the token itself
    ("top up for" → 4) and as the ones word of a tens run
    ("twenty for" → 24). */
/** The number word at token j (a plain number word, or a
    homophone spelling when allowed), or undefined. */
function numberWordAt(
  tokens: string[],
  j: number,
  allowHomophones: boolean,
): number | undefined {
  const t = tokens[j];
  if (t == null) return undefined;
  return (
    NUMBER_WORDS[t] ??
    (allowHomophones ? NUMBER_HOMOPHONES[t] : undefined)
  );
}

/** The single digit (0–9) at token j — a one-digit token, a
    ones word, or a homophone when allowed — for the digits
    spoken one at a time after "point". */
function digitAt(
  tokens: string[],
  j: number,
  allowHomophones: boolean,
): number | null {
  const t = tokens[j];
  if (t == null) return null;
  if (/^\d$/.test(t)) return Number(t);
  const w = numberWordAt(tokens, j, allowHomophones);
  return w != null && w >= 0 && w <= 9 ? w : null;
}

/** A compound number-word run starting at token i, parsed
    as ONE number (Derek, 2026-11-19: "if I say add 24 don't
    just stop at 20 — 20 can have a four afterwards"):
    "twenty four" = 24, "one hundred twenty three" = 123,
    "one hundred five" = 105, "two hundred" = 200, a bare
    "hundred" = 100. */
function wordNumberAt(
  tokens: string[],
  i: number,
  allowHomophones: boolean,
): { value: number; span: number } | null {
  const first = numberWordAt(tokens, i, allowHomophones);
  // A tens word can carry a ones word after it.
  const tensRun = (j: number): { value: number; span: number } | null => {
    const w = numberWordAt(tokens, j, allowHomophones);
    if (w == null) return null;
    if (w >= 20 && w % 10 === 0) {
      const ones = numberWordAt(tokens, j + 1, allowHomophones);
      if (ones != null && ones >= 1 && ones <= 9) {
        return { value: w + ones, span: 2 };
      }
      return { value: w, span: 1 };
    }
    // A ones/teens word on its own ("… hundred five",
    // "… hundred fifteen").
    if (w >= 1 && w <= 19) return { value: w, span: 1 };
    return null;
  };
  // "[ones] hundred …": the tail is a tens run or a lone
  // ones/teens word, or nothing.
  if (tokens[i] === "hundred" || (first != null && first >= 1 && first <= 9 && tokens[i + 1] === "hundred")) {
    const base = tokens[i] === "hundred" ? 100 : (first as number) * 100;
    const start = tokens[i] === "hundred" ? i + 1 : i + 2;
    const tail = tensRun(start);
    return tail != null
      ? { value: base + tail.value, span: start - i + tail.span }
      : { value: base, span: start - i };
  }
  if (first == null) return null;
  return tensRun(i) ?? { value: first, span: 1 };
}

function numberAt(
  tokens: string[],
  i: number,
  allowHomophones = false,
): { value: number; span: number } | null {
  const t = tokens[i];
  if (t == null) return null;
  const intPart = /^\d{1,6}$/.test(t)
    ? { value: Number(t), span: 1 }
    : wordNumberAt(tokens, i, allowHomophones);
  if (intPart == null) return null;
  // Spoken decimal (Derek, 2026-11-19): "two point five"
  // is 2.5, "one point five" is 1.5 — the word "point"
  // after the whole part, then single digits spoken one
  // at a time ("point two five" = .25). The full decimal
  // is parsed even for whole-number flows, so the
  // confirmation card shows 2.5 rather than stopping at 2.
  const pointIdx = i + intPart.span;
  if (tokens[pointIdx] === "point") {
    let frac = "";
    let j = pointIdx + 1;
    while (j < tokens.length && frac.length < 6) {
      const d = digitAt(tokens, j, allowHomophones);
      if (d == null) break;
      frac += String(d);
      j++;
    }
    if (frac.length > 0) {
      return {
        value: intPart.value + Number(`0.${frac}`),
        span: intPart.span + 1 + frac.length,
      };
    }
  }
  return intPart;
}

/**
 * Parse "item + amount" speech (or typing) into a proposed
 * update, or null when the text isn't one. A proposal needs
 * an amount AND at least one item word. Without a mode word
 * ("need", "plus", "minus", …) the amount must not be the
 * first word — a leading number is a size in a plain search
 * ("50 millimeter airway"), not an instruction — and the
 * mode defaults to "set" (each surface words that as its
 * own counter: HIT stock, a check's Need / Count, the BIT
 * Inventory tab's on-hand).
 *
 * Two dictation realities shape the mode rules (Derek's
 * phone reports, 2026-11-19):
 * - He often says the mode word twice — "add green box bag
 *   add four" — so EVERY mode word is stripped from the
 *   item phrase, not just the first; the leftover second
 *   "add" otherwise breaks the item match and the update
 *   never proposes. The first mode word still sets the
 *   mode, and an "add …" phrasing always means increase —
 *   never set.
 * - iPhone dictation renders his spoken "add" before the
 *   number as "at": "green box bags add two" arrives as
 *   "green box bags at two". A bare "at" directly before
 *   the amount, with no other set wording ("set", "need",
 *   "count", …) anywhere, is that mis-hearing, not an
 *   instruction to set the count to the amount — it parses
 *   as "add". (His earlier "add two" landed as a set to 2:
 *   at a stock of 1 the count rose by only 1.) The
 *   confirmation card words the result as an add with the
 *   from → to line, so a remaining mis-hearing is visible
 *   before anything is written.
 * - The mode vocabularies are the full synonym families in
 *   MODE_WORDS / MODE_PHRASES (Derek, 2026-11-19: "look up
 *   all synonyms to add and minus and add all of those"):
 *   "increase … by four", "another two", "four more",
 *   "take away two", "used two", "down by three" all parse
 *   to their operation, in every flow that uses this
 *   parser (HIT List, BIT Inventory, BIT Checks). SET
 *   stays separate: only its own wording ("set to",
 *   "need", "count is") sets an absolute value.
 * - Number homophones (Derek, 2026-11-19): dictation
 *   spells by sound, so "four" arrives as "for" — "green
 *   box bag top up four" became "…top up for", no amount
 *   was found, and the search fell back to the raw words
 *   and matched nothing. The fix is context-driven, the
 *   way he specified it: once an add / subtract / set
 *   synonym has been heard, the word in number position —
 *   right after the synonym, right before it, or trailing
 *   the item words at the end — is read as a number even
 *   when spelled as its homophone (for/fore → 4, to/too
 *   → 2, won → 1, ate → 8, including the ones word of a
 *   tens run: "twenty for" → 24). Dictation's "at" puts
 *   the next word in number position too. Outside number
 *   position those words keep their ordinary meaning, so
 *   a plain search ("bags for the kitchen") never grows a
 *   phantom amount.
 * - Compound numbers and spoken decimals (Derek,
 *   2026-11-19): a number-word run parses as ONE number —
 *   "twenty four" is 24, not a stop at 20, and "one
 *   hundred twenty three" is 123 — and "point" after the
 *   whole part starts a decimal whose digits are spoken
 *   one at a time: "two point five" is 2.5, "add one
 *   point five" adds 1.5. The full decimal is parsed even
 *   where a flow counts whole numbers only, so the
 *   confirmation card shows the amount as spoken rather
 *   than truncating it at the point.
 */
export function parseVoiceUpdate(text: string): VoiceUpdateParse | null {
  const tokens = text
    .toLowerCase()
    .replace(/[.,;:!?]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length < 2) return null;

  // Two-word mode forms first: each claims both of its
  // tokens, and its mode beats a single word at the same
  // spot ("count in" is ADD, not SET).
  const phraseModeAt = new Map<number, VoiceUpdateMode>();
  for (let i = 0; i + 1 < tokens.length; i++) {
    const a = tokens[i];
    const b = tokens[i + 1];
    if (a == null || b == null) continue;
    const m = MODE_PHRASES[`${a} ${b}`];
    if (m != null) {
      phraseModeAt.set(i, m);
      phraseModeAt.set(i + 1, m);
    }
  }

  let mode: VoiceUpdateMode | null = null;
  let sawSet = false;
  const modeIdxs = new Set<number>();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const m =
      phraseModeAt.get(i) ?? (t != null ? MODE_WORDS[t] : undefined);
    if (m != null) {
      modeIdxs.add(i);
      if (m === "set") sawSet = true;
      if (mode == null) mode = m;
    }
  }

  // Number position for homophone spellings (Derek's
  // mechanism, 2026-11-19): once an add / subtract / set
  // synonym has been heard, the word right after it — or
  // right before it, or trailing the item words at the end
  // of the utterance — is probably a number, so a homophone
  // there reads as its number ("top up for" → top up 4).
  // Dictation's "at" (its mis-hearing of a spoken "add",
  // handled below) puts the next word in number position
  // the same way, unless a real set word is present.
  // Anywhere else a homophone keeps its ordinary meaning,
  // so item-name searching is never corrupted by it.
  let lastContentIdx = -1;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t != null && !modeIdxs.has(i) && !FILLER_WORDS.has(t)) {
      lastContentIdx = i;
    }
  }
  const homophoneOkAt = (i: number): boolean =>
    modeIdxs.has(i - 1) ||
    modeIdxs.has(i + 1) ||
    // Trailing: nothing after token i but mode / filler
    // words ("top up … for", "increase bags by for").
    (mode != null && i >= lastContentIdx) ||
    (tokens[i - 1] === "at" && !sawSet);

  let amount: number | null = null;
  let amountStart = -1;
  let amountSpan = 0;
  for (let i = 0; i < tokens.length; i++) {
    // With no mode word, a number in first place is part of
    // the item's description (its size), never an amount.
    if (mode == null && i === 0) continue;
    const n = numberAt(tokens, i, homophoneOkAt(i));
    if (n) {
      // A filler word that reads as a number only through
      // its homophone is the operation's own wording, not
      // the amount, when a real amount follows it: in "set
      // to for" (dictation's spelling of "set to four") the
      // "to" belongs to "set to" and the amount is the
      // "for" after it.
      const t = tokens[i];
      if (
        t != null &&
        FILLER_WORDS.has(t) &&
        NUMBER_WORDS[t] == null &&
        numberAt(tokens, i + 1, homophoneOkAt(i + 1)) != null
      ) {
        continue;
      }
      amount = n.value;
      amountStart = i;
      amountSpan = n.span;
      break;
    }
  }
  if (amount == null || amountStart < 0) return null;
  if (mode == null) {
    // No mode word anywhere: dictation's "at" for a spoken
    // "add" directly before the amount means add-by-amount;
    // anything else keeps the counted-it default, "set".
    mode = tokens[amountStart - 1] === "at" ? "add" : "set";
  }
  // An add / subtract of nothing is no instruction at all;
  // a fractional amount ("add zero point five") is real.
  if (mode !== "set" && amount <= 0) return null;
  if (amount > 100000) return null;

  const phraseWords: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (i >= amountStart && i < amountStart + amountSpan) continue;
    if (modeIdxs.has(i)) continue;
    const t = tokens[i];
    if (t == null || FILLER_WORDS.has(t)) continue;
    phraseWords.push(t);
  }
  if (phraseWords.length === 0) return null;
  return { phrase: phraseWords.join(" "), amount, mode };
}

/**
 * Pick the ONE item a proposal applies to: the candidate
 * matching EVERY phrase word, strictly ahead of any other
 * candidate. A tie, a partial match, or no match returns
 * null — the proposal only appears when it is unambiguous,
 * and the user still confirms it before anything changes.
 * `score(phrase, item)` counts matched phrase words (a
 * full-phrase bonus of 1000+, as the BIT scorer adds, also
 * counts as a full match).
 */
export function bestVoiceMatch<T>(
  phrase: string,
  candidates: readonly T[],
  score: (phrase: string, item: T) => number,
): T | null {
  const wordCount = phrase.split(/\s+/).filter(Boolean).length;
  if (wordCount === 0) return null;
  let best: T | null = null;
  let bestScore = -1;
  let secondScore = -1;
  for (const item of candidates) {
    const s = score(phrase, item);
    if (s > bestScore) {
      secondScore = bestScore;
      bestScore = s;
      best = item;
    } else if (s > secondScore) {
      secondScore = s;
    }
  }
  if (best == null) return null;
  const full = bestScore >= 1000 || bestScore >= wordCount;
  if (!full || bestScore <= secondScore) return null;
  return best;
}

/** Word-match score for plain item names (the HIT List):
    how many of the phrase's words match a word of the name,
    tolerating prefixes either way ("bags" ↔ "bag"). */
export function wordMatchScore(phrase: string, name: string): number {
  const nameWords = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  let matched = 0;
  for (const w of phrase.split(/\s+/).filter(Boolean)) {
    if (
      nameWords.some(
        (nw) => nw === w || nw.startsWith(w) || w.startsWith(nw),
      )
    ) {
      matched++;
    }
  }
  return matched;
}

/**
 * The confirmation card every voice-update surface shows
 * before an edit: what will change, from what to what, and
 * Confirm / Cancel. The inventory is edited ONLY by the
 * Confirm tap — rendering this card changes nothing.
 */
export function VoiceUpdateConfirmCard({
  actionText,
  detailText,
  viaVoice,
  busy,
  error,
  confirmDisabled,
  onConfirm,
  onCancel,
}: {
  /** The exact edit proposed, e.g. "Set Gloves need to 6". */
  actionText: string;
  /** The from → to line, e.g. "Need now: 2 → 6". */
  detailText?: ReactNode;
  /** Whether the text arrived by voice: the card (and the
      log entry the confirm writes) says so. */
  viaVoice: boolean;
  busy?: boolean;
  error?: string | null;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="group"
      aria-label="Confirm the update before it is applied"
      className="rounded-xl border p-3"
      style={{
        borderColor: "var(--accent)",
        backgroundColor: "var(--accent-soft)",
      }}
    >
      <p className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">
        {viaVoice ? "Voice update" : "Update"} — confirm before it
        applies
      </p>
      <p className="mt-1 text-base font-bold text-[var(--text)]">
        {actionText}
      </p>
      {detailText != null && (
        <p className="mt-0.5 text-sm text-[var(--dim)]">{detailText}</p>
      )}
      {error && (
        <p role="alert" className="mt-1 text-sm font-semibold text-[var(--red)]">
          {error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          aria-label={`Confirm: ${actionText}`}
          disabled={busy || confirmDisabled}
          onClick={onConfirm}
          className="rounded-full px-4 py-2 text-sm font-bold disabled:opacity-40"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
        >
          {busy ? "Applying…" : "Confirm"}
        </button>
        <button
          type="button"
          aria-label="Cancel the update"
          disabled={busy}
          onClick={onCancel}
          className="rounded-full border px-4 py-2 text-sm font-bold disabled:opacity-40"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
            color: "var(--text)",
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * The top-of-screen shell every search-bar voice proposal
 * shows in — the confirmation card above and each surface's
 * "Did you mean…?" picker. Derek's phone reports shaped it
 * three times over:
 * 1. The proposal "came up under the drop down of the search
 *    bar" — on the HIT List it rendered in the flow beneath
 *    the bar, exactly where the results dropdown floats, and
 *    in BIT it sat inside the dropdown panel. His direction:
 *    put the pop-up above the search bar — the app's
 *    standing rule that pop-ups show at the top of the
 *    screen. The shell is fixed at the top of the screen,
 *    above the dropdown (z-30).
 * 2. With the on-screen keyboard open, the pop-up was cut
 *    off and the screen could not be scrolled, so its
 *    Confirm / Cancel sat out of reach: only the card
 *    scrolled, and only within 85dvh of the full layout
 *    viewport — a taller span than the area left visible
 *    above the keyboard. The shell itself is now the
 *    scroll container — the whole dim layer scrolls and the
 *    card keeps its natural height — so with the keyboard
 *    open the user can scroll the pop-up until its buttons
 *    are in view and tap them.
 * 3. Tapping away — to scroll, or to dismiss the keyboard —
 *    closed the pop-up and lost the proposal, leaving only
 *    the text in the search box. The backdrop no longer
 *    dismisses anything: only the card's own Confirm /
 *    Cancel buttons (and the picker's own Cancel) close it.
 * 4. With the keyboard open the pop-up sat too high — its
 *    top off the visible area, reachable only by scrolling:
 *    `fixed inset-0` anchors to the full layout viewport,
 *    but iOS pans the visual viewport when the keyboard
 *    opens, leaving the layout viewport's top above what
 *    is actually on screen. The shell is therefore pinned
 *    to the VISUAL viewport (TopPopupShell in TopPopup.tsx):
 *    its top/left/width/height track
 *    window.visualViewport live, so the shell always covers
 *    exactly the visible area and the card at its top is on
 *    screen with the keyboard up — no scrolling to reach
 *    it whenever the card fits the visible height. The
 *    shell still scrolls internally if a card is taller
 *    than the visible area.
 * 5. The pop-up appeared while the search bar behind it
 *    still held focus and voice capture was still live
 *    (Derek, 2026-11-28): dictation kept writing into the
 *    bar — re-searching, and bringing the pop-up straight
 *    back after Cancel dismissed it for the text as it
 *    stood that instant — and the phone kept the focused
 *    bar in view, fighting the shell's scrolling so the
 *    card never scrolled fully with the keyboard open.
 *    The fix is in the flows, not the shell: the moment a
 *    voice pop-up shows, the voice session pops off (the
 *    recognizer stops and the bar blurs, which ends
 *    keyboard dictation; the hook discards any dictation
 *    still in flight, so the bar's text freezes as it
 *    was), and Cancel / Confirm end the session the same
 *    way. With no focused bar behind it, the shell scrolls
 *    the visible screen freely and every button is
 *    reachable.
 */

/**
 * The pop-up shell itself is the app's shared one
 * (TopPopupShell in TopPopup.tsx): this pop-up's behaviour —
 * top of the screen, the dim layer as the one scroll
 * container, pinned to the visual viewport so it stays
 * reachable with the keyboard open, and no backdrop dismissal
 * (no onBackdropClick is passed) — is the pattern every
 * pop-up in the app now follows.
 */
export function VoiceUpdateTopPopup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <TopPopupShell label={label}>
      <div className="w-full max-w-sm">{children}</div>
    </TopPopupShell>
  );
}
