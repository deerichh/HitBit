// Meal Planner tab — a month calendar of meals, ported from the
// standalone Meal Planner app.
//
// The tab opens on the month calendar, which is display-only: no
// picking happens there. Tapping a day in the month calendar jumps
// to week view focused on that day; there, the day box opens with
// one consolidated first-step query — "Plan a…" with tappable
// Breakfast / Lunch / Dinner / Snack choices — and the day's picks
// below it. Choosing a type reveals that type's
// meal dropdown picking flow beneath the choices, and the
// chosen type defines a new pick's meal type. A
// day can hold up to 5 picks in any mix of types. Meals and their
// protein options are tinted by stock from this app's HIT List tab:
// green when the protein is in stock, red when it's out, sand when it
// hasn't been counted yet. Picking is suggestive only — it never
// changes inventory. Usage is logged from the calendar itself: in
// week view every pick shows a small "Eaten?" button beside its
// meal name (it becomes "Eaten ✓" once logged), and tapping it deducts the recipe's protein amount
// from inventory through the pending stock-adjustment queue — no
// popup, no confirmation step. Once logged, the button stays filled
// and disabled so a pick can't be logged twice. Month view stays
// clean — no buttons there at all and no meal names: each pick is a
// single colour-coded letter (B blue breakfast, L yellow lunch,
// D purple dinner, S red snack), with a small ✓ beside the letter
// once that pick has been marked eaten in week view. In the day
// panel each pick also carries a small red ✕ beside its meal type
// that removes just that one pick (the same clearPick the "Clear
// pick" button uses — removing a pick never touches inventory).
// The Week tab's day list always starts with the current day at
// the top. Every meal type's picking flow also offers a
// "Leftovers" option: selecting it plans leftovers for that meal
// (backed by a built-in system meal with no proteins or
// ingredients), so it never affects inventory counts — marking it
// eaten logs only the zero-deduction marker.
//
// Calendar clash check (Derek, 2026-11-27 — the reason he
// connected his calendar): the user's own Google Calendar
// (connected in HIT Settings → Connect) is synced into the app
// and read against the picks — a day where a plan would negate
// a meal plan (a trip away, eating out, an event covering a
// meal's usual time) gets a red "!" marker on its month cell
// and week header, and the day panel opens with a heads-up
// banner naming the event. The rules live in
// calendarConflicts.ts; flags never change a pick.

import {
Fragment,
lazy,
Suspense,
useEffect,
useMemo,
useRef,
useState,
type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fileToBase64 } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";
import { fetchFullHitList } from "./pagedFetch";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { buildEatenEntries } from "./UsageFlow";
import {
calendarFlagsForDay,
flagReasonWord,
type DayCalendarFlags,
} from "./calendarConflicts";
import { SourceDropdown } from "./SourceDropdown";
import { todayKeyInZone } from "./dateFormat";
import { TopPopupShell } from "./TopPopup";
import { INFO_BUTTON_STYLE, useHoldInfo } from "./popupHooks";
import { InfoButton, InfoText } from "./InfoButton";

const FIELDS = actionFields<typeof Actions>();

// Lazy loading (Audit #29, 2026-12-16): the recipe-swipe deck
// is a full overlay surface of its own (questionnaire, deck,
// web-search stages) that most planner visits never open — it
// was statically imported, so its module evaluated with the
// Meal Planner tab. It now loads behind this seam on the
// first "Suggest a meal" request, and stays mounted-ready for
// later requests in the same visit.
const RecipeSwipeOverlay = lazy(
  () =>
    import("./RecipeSwipe").then((m) => ({
      default: m.RecipeSwipeOverlay,
    })),
);

type Planner = ApiResponse<typeof api, "getPlanner">;
type Meal = Planner["meals"][number];
type ProteinOption = Meal["proteins"][number];
type Pick = Planner["picks"][number];
type Status = ProteinOption["status"];
type MealStatus = Meal["status"];
type MealType = Meal["mealType"];

/** The four meals of the day, in the order they're picked and shown. */
const MEAL_TYPES: { id: MealType; label: string }[] = [
  { id: "breakfast", label: "Breakfast" },
  { id: "lunch", label: "Lunch" },
  { id: "dinner", label: "Dinner" },
  { id: "snack", label: "Snack" },
];

function mealTypeLabel(type: MealType): string {
  return MEAL_TYPES.find((t) => t.id === type)?.label ?? type;
}

/** A day can hold at most this many picks (mirrors the server cap). */
const MAX_PICKS_PER_DAY = 5;

// Sunday-first (Derek, 2026-11-19): the week starts on
// Sunday, so the array is indexed directly by getDay()
// (0 = Sunday) and the Month grid's first column is Sunday.
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function toKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function parseKey(key: string): Date {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatLong(key: string): string {
  const d = parseKey(key);
  return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/**
 * Derek's workdays — Toronto Fire Services, A platoon, on a 28-day
 * rotation of 24-hour shifts (source: TPFFA 2026 shift calendar,
 * verified across three consecutive cycles). A platoon works on
 * cycle offsets {0, 2, 5, 8, 11, 17, 20} of a 28-day cycle anchored
 * at 2026-11-06; a date is a workday when its offset from the anchor
 * (mod 28) is in that set. A workday is the day the 24-hour shift
 * starts (07:00). Computed at render time — nothing is stored, so
 * the marker works for any month, past or future.
 */
const WORKDAY_ANCHOR_UTC = Date.UTC(2026, 10, 6);
const WORKDAY_OFFSETS: ReadonlySet<number> = new Set([0, 2, 5, 8, 11, 17, 20]);

function isWorkday(d: Date): boolean {
  const dayUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((dayUtc - WORKDAY_ANCHOR_UTC) / 86_400_000);
  const offset = ((days % 28) + 28) % 28;
  return WORKDAY_OFFSETS.has(offset);
}

/**
 * Paydays (Derek, 2026-11-22): every 14 days — a fortnight —
 * from the household's last pay date, the setting kept in the
 * HIT Analytics Budget & payday card (the single place it is
 * edited; this calendar only displays it). Computed at render
 * time like isWorkday, so the marker works for any month.
 * With no last pay date set, nothing is a payday and the
 * calendar shows nothing extra.
 */
function isPayday(d: Date, lastPayDate: string | null): boolean {
  if (!lastPayDate) return false;
  const [y = 1970, m = 1, day = 1] = lastPayDate.split("-").map(Number);
  const anchorUtc = Date.UTC(y, m - 1, day);
  const dayUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((dayUtc - anchorUtc) / 86_400_000);
  return ((days % 14) + 14) % 14 === 0;
}

/** The full-word "Payday" pill — shown in the EXPANDED day
    view, where there is room to spell markers out (Derek,
    2026-11-22: contracted markers in the small collapsed
    cells, full words in the expanded day). Amber, with the
    word always attached so colour is never the only signal. */
function PaydayMarker() {
  return (
    <span
      aria-hidden="true"
      title="Payday"
      className="shrink-0 rounded-full px-1.5 py-px text-[10px] font-extrabold uppercase leading-tight"
      style={{
        backgroundColor: "var(--amber-soft)",
        color: "var(--amber)",
        letterSpacing: "0.04em",
      }}
    >
      Payday
    </span>
  );
}

/** The contracted payday marker for COLLAPSED calendar
    cells: the letters "PD" in the same amber pill (Derek,
    2026-11-22 — the collapsed cell's top row reads, left to
    right: day number, PD, W; the full word "Payday" is
    spelled out only in the expanded day view). Kept as small
    and tight as it can be while staying legible — the day
    number never shrinks to make room for the markers, so
    the markers and their spacing give instead (Derek,
    2026-11-22: number + PD + W must fit the one top row at
    phone width, even on a day that is both payday and
    workday, and even when the number is today's circled
    one). */
function PaydayTag() {
  return (
    <span
      aria-hidden="true"
      title="Payday"
      className="shrink-0 rounded-full px-[3px] py-px text-[8px] font-extrabold uppercase leading-none"
      style={{
        backgroundColor: "var(--amber-soft)",
        color: "var(--amber)",
      }}
    >
      PD
    </span>
  );
}

function statusClasses(status: Status): string {
  if (status === "in") return "bg-[var(--ok-bg)] text-[var(--ok-text)]";
  if (status === "out") return "bg-[var(--out-bg)] text-[var(--out-text)]";
  return "bg-[var(--unknown-bg)] text-[var(--unknown-text)]";
}

function mealStatusClasses(status: MealStatus): string {
  if (status === "available")
    return "bg-[var(--ok-bg)] text-[var(--ok-text)]";
  if (status === "out") return "bg-[var(--out-bg)] text-[var(--out-text)]";
  return "bg-[var(--unknown-bg)] text-[var(--unknown-text)]";
}

function statusWord(status: Status, stock: number | null): string {
  if (status === "in") return `${stock} in stock`;
  if (status === "out") return "out of stock";
  return "not counted yet";
}

function mealStatusWord(meal: Meal): string {
  if (meal.status === "available") return "Protein in stock";
  if (meal.status === "out") return "Protein out of stock";
  return "Protein not counted yet";
}

function formatShort(key: string): string {
  const d = parseKey(key);
  return `${(MONTHS[d.getMonth()] ?? "").slice(0, 3)} ${d.getDate()}`;
}

/** The outstanding list's date format (Derek, 2026-11-28):
    mmm/dd/yy — "Nov/28/26". */
function formatPlannerDate(key: string): string {
  const d = parseKey(key);
  const mon = (MONTHS[d.getMonth()] ?? "").slice(0, 3);
  const day = String(d.getDate()).padStart(2, "0");
  const yr = String(d.getFullYear() % 100).padStart(2, "0");
  return `${mon}/${day}/${yr}`;
}

function lastEatenWord(meal: Meal): string {
  return meal.lastEaten
    ? `Last eaten ${formatShort(meal.lastEaten)}`
    : "Not eaten yet";
}

/**
 * Ingredient quantities are written for 2 people; scale by servings / 2
 * and format kitchen-style (½, ¼, ¾) where that lands cleanly.
 */
function scaledQuantity(quantity: number, servings: number): string {
  const v = (quantity * servings) / 2;
  const rounded = Math.round(v * 4) / 4;
  const whole = Math.floor(rounded);
  const frac = rounded - whole;
  const fracStr =
    frac === 0.25 ? "¼" : frac === 0.5 ? "½" : frac === 0.75 ? "¾" : "";
  if (fracStr) return whole > 0 ? `${whole}${fracStr}` : fracStr;
  if (Number.isInteger(rounded)) return String(rounded);
  return String(Math.round(v * 100) / 100);
}

/** "Longest since last eaten" ordering: never-eaten first, then oldest. */
function byLongestSinceEaten(a: Meal, b: Meal): number {
  if (a.lastEaten === null && b.lastEaten !== null) return -1;
  if (a.lastEaten !== null && b.lastEaten === null) return 1;
  if (a.lastEaten && b.lastEaten) return a.lastEaten.localeCompare(b.lastEaten);
  return a.id - b.id;
}

/** "Most picked" ordering: highest pick count first, ties broken by longest since eaten. */
function byMostPicked(a: Meal, b: Meal): number {
  if (b.pickCount !== a.pickCount) return b.pickCount - a.pickCount;
  return byLongestSinceEaten(a, b);
}

/**
 * Favourites are meals picked at least twice that sit at the top of
 * the most-picked ranking within their own meal type (breakfasts
 * compete with breakfasts, dinners with dinners). A single pick isn't
 * enough evidence yet, so with little history there may be no
 * favourites. Favourites show as a badge in the Meal List.
 */
function favouriteIdsOf(meals: Meal[]): Set<number> {
  const ids = new Set<number>();
  for (const type of MEAL_TYPES) {
    const candidates = meals
      .filter((m) => m.mealType === type.id && m.pickCount >= 2)
      .sort(byMostPicked);
    for (const m of candidates.slice(0, 2)) ids.add(m.id);
  }
  return ids;
}

function pickCountWord(meal: Meal): string {
  if (meal.pickCount === 0) return "";
  return meal.pickCount === 1 ? "Picked once" : `Picked ${meal.pickCount} times`;
}

/** Lowercase, punctuation-free, single-spaced name for comparisons. */
function normalizeMealName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Existing meals that might be the same dish as a name being typed: an
 * exact match ignoring case and punctuation, one name contained in the
 * other ("Chicken" vs "Chicken curry"), or a strong overlap in the words
 * used ("Chicken Caesar" vs "Caesar chicken salad"). Best matches first,
 * at most two.
 */
function possibleDuplicates(name: string, meals: Meal[]): Meal[] {
  const target = normalizeMealName(name);
  if (target.length < 3) return [];
  const targetWords = new Set(target.split(" "));
  const scored: { meal: Meal; score: number }[] = [];
  for (const meal of meals) {
    const other = normalizeMealName(meal.name);
    if (!other) continue;
    let score = 0;
    if (other === target) {
      score = 3;
    } else if (other.includes(target) || target.includes(other)) {
      score = 2;
    } else {
      const otherWords = new Set(other.split(" "));
      const shared = [...targetWords].filter((w) => otherWords.has(w)).length;
      const union = new Set([...targetWords, ...otherWords]).size;
      if (union > 0 && shared / union >= 0.5) score = 1;
    }
    if (score > 0) scored.push({ meal, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((s) => s.meal);
}

/** Groups of a meal's protein options, in group order. */
function groupsOf(meal: Meal): { groupIndex: number; options: ProteinOption[] }[] {
  const map = new Map<number, ProteinOption[]>();
  for (const p of meal.proteins) {
    const list = map.get(p.groupIndex) ?? [];
    list.push(p);
    map.set(p.groupIndex, list);
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([groupIndex, options]) => ({ groupIndex, options }));
}

/** The group the picker chooses from: the first group with >1 option. */
function choiceGroupOf(meal: Meal) {
  return groupsOf(meal).find((g) => g.options.length > 1) ?? null;
}

/**
 * Month view shows no meal names: each pick is a single
 * colour-coded letter — B blue for breakfast, L yellow for lunch,
 * D purple for dinner, S red for snack. The letter sits on a filled
 * chip of its colour with a contrasting glyph colour, so every
 * letter (the yellow especially) stays legible against the day-box
 * background in light and dark mode alike. (Dinner was orange
 * until 2026-11-28, when the passive calendar-plans "!" took
 * orange over so it stands out; dinner moved to purple so no
 * meal shares the mark's colour.)
 */
const MEAL_TYPE_LETTER: Record<
  MealType,
  { letter: string; bg: string; fg: string }
> = {
  breakfast: { letter: "B", bg: "#2563eb", fg: "#ffffff" },
  lunch: { letter: "L", bg: "#f5c518", fg: "#3d2e00" },
  dinner: { letter: "D", bg: "#7c3aed", fg: "#ffffff" },
  snack: { letter: "S", bg: "#c62f3b", fg: "#ffffff" },
};

/** Meal-of-day order for the month letters: B → L → D → S. */
function mealTypeOrder(type: MealType): number {
  return MEAL_TYPES.findIndex((t) => t.id === type);
}

/**
 * Month-letter size for the picks a collapsed month cell
 * SHOWS. Since the decongestion pass (Derek, 2026-11-22) a
 * cell shows at most its first two picks as letters — any
 * further picks collapse into a "+N" chip — so the shown
 * letters always get the full readable 12px and never shrink
 * to cram a crowded day into the locked box. (The step-down
 * sizes below are the pre-decongestion scale, kept for the
 * counts the helper still accepts; the cell now only ever
 * asks for one or two.)
 */
function monthLetterFontSize(count: number): number {
  if (count <= 2) return 12;
  if (count <= 4) return 8.5;
  return 7.5;
}

/**
 * Meals that ask for a serving style on top of the protein choice, and
 * the styles on offer. Matched by meal name (case-insensitively) so the
 * step survives the meal being removed and re-added from the Meal List.
 */
const MEAL_VARIANTS: { match: string; label: string; options: string[] }[] = [
  {
    match: "taco night",
    label: "Choose the style",
    options: ["Taco bowls", "Soft shell", "Hard shell", "Both"],
  },
];

function variantSpecOf(meal: Meal) {
  const name = meal.name.trim().toLowerCase();
  return MEAL_VARIANTS.find((v) => v.match === name) ?? null;
}

export function MealPlannerTab() {
  const queryClient = useQueryClient();
  const planner = useQuery({
    queryKey: ["planner"],
    queryFn: () => api.getPlanner({}),
  });
  // The household's last pay date (set in HIT Analytics' Budget
  // & payday card) drives the calendar's payday markers — the
  // fortnightly cycle is computed from it at render time. The
  // query ALWAYS refetches when the planner mounts (staleTime
  // 0, refetchOnMount "always"): the planner must read the
  // current stored setting every time it is shown, so clearing
  // the last pay date in Analytics removes every payday marker
  // here — a cached copy once kept the old markers on screen
  // after the date had been cleared (audit defect, 2026-11-22).
  const payCycle = useQuery({
    queryKey: ["hitBudgetSettings"],
    queryFn: () => api.getHitBudgetSettings({}),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const lastPayDate = payCycle.data?.lastPayDate ?? null;

  // The planner opens on the app zone's today (the one
  // app-wide clock): a Date whose calendar parts ARE that day,
  // so the cursor, selection, and week anchor all start there
  // whatever the device's own date is.
  const today = useMemo(() => {
    const [y = 1970, m = 1, d = 1] = todayKeyInZone().split("-").map(Number);
    return new Date(y, m - 1, d);
  }, []);
  const [cursor, setCursor] = useState(() => ({
    year: today.getFullYear(),
    month: today.getMonth(),
  }));
  const [selectedDate, setSelectedDate] = useState(() => toKey(today));
  const [view, setView] = useState<"month" | "week">("month");
  const [weekAnchor, setWeekAnchor] = useState(() => toKey(today));
  // Week view is an accordion: every day has a header row, the
  // selected day's header is expanded to show its day box, and
  // tapping the expanded day's header collapses it back to a slim
  // row (this flag). ALL days start COLLAPSED (Derek's review,
  // Nov 16, 2026): the Week tab opens with every day a slim header
  // row, and nothing — picking a day elsewhere, pressing Today, or
  // switching to Week view — expands one on its own. Only tapping
  // a day's header expands that day.
  const [weekDayCollapsed, setWeekDayCollapsed] = useState(true);
  // Month view enlarged day (Derek, 2026-11-22): tapping a day
  // in the month calendar expands that day to the size of the
  // calendar itself — the enlarged day replaces the grid while
  // open, showing the same shared day detail the week view
  // opens (renderDayPanel), and its "Return to calendar"
  // button — beside the first pick's Clear pick, its label on
  // one line (Derek, 2026-11-27; it was a square in the
  // date-heading row before that) — contracts it back to the
  // grid.
  const [monthDayOpen, setMonthDayOpen] = useState(false);
  // Meals outstanding dropdown (Derek, 2026-11-28): the
  // collapsible list under the month calendar's legend of
  // planned meals dated today or earlier that haven't been
  // marked eaten yet. Starts closed; the header carries the
  // outstanding count so the backlog is visible without
  // opening it.
  const [outstandingOpen, setOutstandingOpen] = useState(false);
  // The Meal List used to sit below the day panel as a
  // collapsible banner block (title, Add / Scan buttons, meal
  // count, dropdown of meals). Derek moved it into HIT Settings
  // on 2026-11-27: the whole block is gone from this tab, and
  // the Meal List now lives on its own page (MealListPage.tsx),
  // opened from the settings drawer's "Meal List" entry. The
  // MealIdeas list/form and the ScanRecipePanel below are
  // exported for that page. (The recipe generator lived in the
  // block too until 2026-11-27, when Derek moved it to the
  // Shopping List tab.)
  // Set when a pick lands on the same meal that slot already had
  // picked — the heart popup celebrates the match.
  const [heartMatch, setHeartMatch] = useState<{
    mealName: string;
    mealType: MealType;
    dateKey: string;
  } | null>(null);
  // "date|type|meal" key of the heart popup the user has closed this
  // session; the server copy is dismissed too, this just covers the
  // refetch gap.
  const [closedMatchKey, setClosedMatchKey] = useState<string | null>(null);
  // Recipe Swipe (Derek, 2026-11-27): the "Suggest a meal" button
  // beside a day view's "Choose a meal" dropdown opens the
  // full-screen swipe window for that day and meal type.
  const [swipeRequest, setSwipeRequest] = useState<{
    dateKey: string;
    mealType: MealType;
  } | null>(null);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["planner"] });

  const setPick = useMutation({
    mutationFn: async (args: {
      date: string;
      mealType: MealType;
      mealId: number;
      pickId: number | null;
      proteinId: number | null;
      servings?: number;
      variant?: string | null;
    }) => await api.setPick(args),
    onSuccess: invalidate,
  });
  // The "Leftovers" option: a pick that the user is eating
  // leftovers for that meal. Backed server-side by a built-in
  // system meal with no proteins or ingredients, so it never
  // affects inventory counts.
  const setLeftoversPick = useMutation({
    mutationFn: async (args: {
      date: string;
      mealType: MealType;
      pickId: number | null;
    }) => await api.setLeftoversPick(args),
    onSuccess: invalidate,
  });
  const clearPick = useMutation({
    mutationFn: async (pickId: number) => await api.clearPick({ pickId }),
    onSuccess: invalidate,
  });
  const dismissMatch = useMutation({
    mutationFn: async (args: { date: string; mealType: MealType }) =>
      await api.dismissMatch(args),
    onSuccess: invalidate,
  });
  const flagForShopping = useMutation({
    mutationFn: async (sheetName: string) =>
      await api.flagForShopping({ sheetName }),
    onSuccess: invalidate,
  });
  const unflagForShopping = useMutation({
    mutationFn: async (sheetName: string) =>
      await api.unflagForShopping({ sheetName }),
    onSuccess: invalidate,
  });

  // Eaten ✓ logging: the usage log's non-undone pick ids decide each
  // calendar button's state, and tapping a button logs that pick's
  // protein usage (recipe amounts, via buildEatenEntries) in one
  // logUsage call, through the pending-adjustment queue; the entries
  // show up in the HIT List tab's Usage log dropdown.
  const usageLog = useQuery({
    queryKey: ["usage"],
    queryFn: () => api.getUsageLog({}),
  });
  const eatenPickIds = useMemo(
    () => new Set(usageLog.data?.loggedPickIds ?? []),
    [usageLog.data],
  );
  // Picks that were marked eaten but had nothing tracked to deduct
  // (no protein chosen, or the proteins aren't on the HIT List)
  // still count as eaten — the button locks via eatenPickIds — and
  // the day box (which reads noDeductionPickIds itself) says plainly
  // that nothing was deducted.
  const [eatenError, setEatenError] = useState<string | null>(null);
  const markEaten = useMutation({
    mutationFn: async (args: { pick: Pick; meal: Meal }) => {
      const entries = buildEatenEntries({
        ingredients: args.meal.ingredients,
        proteins: args.meal.proteins,
        chosenProteinId: args.pick.proteinId,
        servings: args.pick.servings,
      });
      if (entries.length === 0) {
        // Nothing tracked to deduct — but the meal WAS eaten, so
        // record a zero-deduction marker entry: the pick lands in
        // loggedPickIds (button locks to "Eaten ✓", Month view shows
        // its ✓) and in noDeductionPickIds (the day box explains
        // that nothing was deducted). The marker's item is the
        // meal's first protein name, or the meal name when the meal
        // has no proteins at all.
        return await api.logUsage({
          entries: [
            {
              item: args.meal.proteins[0]?.sheetName ?? args.meal.name,
              deducted: 0,
              usedSome: true,
            },
          ],
          source: `${args.meal.name} · ${args.pick.date}`,
          mealId: args.meal.id,
          mealName: args.meal.name,
          pickId: args.pick.id,
          pickDate: args.pick.date,
        });
      }
      return await api.logUsage({
        entries,
        source: `${args.meal.name} · ${args.pick.date}`,
        mealId: args.meal.id,
        mealName: args.meal.name,
        pickId: args.pick.id,
        pickDate: args.pick.date,
      });
    },
    onSuccess: (res) => {
      if (res.ok) {
        setEatenError(null);
        queryClient.invalidateQueries({ queryKey: ["usage"] });
        queryClient.invalidateQueries({ queryKey: ["hit"] });
        queryClient.invalidateQueries({ queryKey: ["planner"] });
        queryClient.invalidateQueries({ queryKey: ["list"] });
      } else {
        setEatenError(res.error ?? "That usage couldn't be logged.");
      }
    },
    onError: () =>
      setEatenError("That usage couldn't be logged. Try again."),
  });
  const data = planner.data;
  // All of a day's picks (up to 5), already in meal-of-day order from
  // the server.
  const picksByDate = useMemo(() => {
    const map = new Map<string, Pick[]>();
    for (const pick of data?.picks ?? []) {
      const list = map.get(pick.date) ?? [];
      list.push(pick);
      map.set(pick.date, list);
    }
    return map;
  }, [data]);

  // Meals outstanding (Derek, 2026-11-28): every pick
  // dated today or earlier that hasn't been marked eaten yet —
  // the backlog the dropdown under the legend lists, oldest
  // first (the sort is stable, so the server's meal-of-day
  // order is kept within each date). Future picks aren't
  // outstanding — their day hasn't come.
  const outstandingPicks = useMemo(() => {
    const today = todayKeyInZone();
    return (data?.picks ?? [])
      .filter((p) => p.date <= today && !eatenPickIds.has(p.id))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }, [data, eatenPickIds]);

  // Sunday-first month grid: 6 rows of 7, padded with neighbour-month days.
  const cells = useMemo(() => {
    const first = new Date(cursor.year, cursor.month, 1);
    const lead = first.getDay();
    const start = new Date(cursor.year, cursor.month, 1 - lead);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return { key: toKey(d), date: d, inMonth: d.getMonth() === cursor.month };
    });
  }, [cursor]);

  const moveMonth = (delta: number) => {
    setCursor((c) => {
      const next = new Date(c.year, c.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  // Monday-first week containing the anchor date.
  const weekCells = useMemo(() => {
    const anchor = parseKey(weekAnchor);
    const monday = new Date(
      anchor.getFullYear(),
      anchor.getMonth(),
      anchor.getDate() - ((anchor.getDay() + 6) % 7),
    );
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(
        monday.getFullYear(),
        monday.getMonth(),
        monday.getDate() + i,
      );
      return { key: toKey(d), date: d };
    });
  }, [weekAnchor]);

  // Week view display order: the same 7 days, rotated so the list
  // always starts with the CURRENT day at the top (Derek's
  // request), then the proceeding days of the week in order,
  // wrapping around (today is Saturday → Sat, Sun, Mon, Tue, Wed,
  // Thu, Fri). The selection no longer re-anchors the list. When
  // the displayed week doesn't contain today (e.g. after paging
  // with the arrows to another week), the natural Monday-first
  // order stands.
  const weekCellsOrdered = useMemo(() => {
    const idx = weekCells.findIndex((c) => c.key === todayKeyInZone());
    if (idx < 0) return weekCells;
    const start = idx; // today heads the list
    return [...weekCells.slice(start), ...weekCells.slice(0, start)];
  }, [weekCells]);

  const moveWeek = (delta: number) => {
    const anchor = parseKey(weekAnchor);
    const next = new Date(
      anchor.getFullYear(),
      anchor.getMonth(),
      anchor.getDate() + delta * 7,
    );
    setWeekAnchor(toKey(next));
  };

  const goToday = () => {
    const now = new Date();
    setCursor({ year: now.getFullYear(), month: now.getMonth() });
    setWeekAnchor(toKey(now));
    setSelectedDate(toKey(now));
  };

  const flagSet = useMemo(
    () => new Set((data?.shoppingFlags ?? []).map((f) => f.sheetName)),
    [data],
  );

  const toggleFlag = (sheetName: string) => {
    if (flagSet.has(sheetName)) unflagForShopping.mutate(sheetName);
    else flagForShopping.mutate(sheetName);
  };

  // All of the selected day's picks; the day box shows them at its
  // top, grouped under their meal type, and manages which pick
  // (if any) is being changed internally.
  const dayPicks = picksByDate.get(selectedDate) ?? [];

  // Google Calendar clash check (Derek, 2026-11-27 — the reason
  // he connected his calendar): the synced events from the
  // user's own Google Calendar (connected in HIT Settings →
  // Connect), read against the picks so a day where a plan would
  // negate a meal plan is flagged — a "!" marker on the month
  // cell and the week header, and the full heads-up, naming the
  // event, in the day panel. The query polls while a sync is
  // running so the flags land on their own.
  const calendar = useQuery({
    queryKey: ["calendarState"],
    queryFn: () => api.getCalendarState({}),
    refetchInterval: (q) =>
      q.state.data?.status === "syncing" ? 3000 : false,
  });
  const calendarSync = useMutation({
    mutationFn: async () => await api.requestCalendarSync({}),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ["calendarState"] }),
  });
  const calendarSyncMutate = calendarSync.mutate;
  // One automatic check per planner open: when the calendar has
  // never been checked, or the last check is over 6 hours old, a
  // fresh sync starts on its own (the server action itself
  // refuses to restart one finished in the last 15 minutes). A
  // failed check ("error") also retries once per open — that is
  // the recovery path for a sync whose background task never
  // reported back: getCalendarState fails a sync stuck at
  // "syncing" for over ten minutes into "error", and without
  // this the planner would wait on the dead check forever
  // (Derek's failed phone check, 2026-11-28: no events had ever
  // landed, so no clash could ever flag).
  const calendarAutoSyncRef = useRef(false);
  useEffect(() => {
    if (calendarAutoSyncRef.current || !calendar.data) return;
    const s = calendar.data;
    const stale =
      !s.lastSyncedAt ||
      Date.now() - new Date(s.lastSyncedAt).getTime() > 6 * 3_600_000;
    if (
      s.status === "never" ||
      s.status === "error" ||
      (s.status === "connected" && stale)
    ) {
      calendarAutoSyncRef.current = true;
      calendarSyncMutate();
    }
  }, [calendar.data, calendarSyncMutate]);
  const calEvents = useMemo(
    () => calendar.data?.events ?? [],
    [calendar.data],
  );
  // Clash flags per day that holds picks (the month cells and
  // week headers read these), plus the selected day's full flag
  // set for the day panel — which also warns about meal types a
  // plan negates before anything is picked for them.
  const flagsByDate = useMemo(() => {
    const map = new Map<string, DayCalendarFlags>();
    if (calEvents.length === 0) return map;
    for (const [key, picks] of picksByDate) {
      map.set(key, calendarFlagsForDay(calEvents, key, picks));
    }
    return map;
  }, [calEvents, picksByDate]);
  const selectedFlags = useMemo(
    () => calendarFlagsForDay(calEvents, selectedDate, dayPicks),
    [calEvents, selectedDate, dayPicks],
  );
  // Days the calendar holds ANY plan on (Derek, 2026-11-28):
  // a day with plans but no clashing meal pick gets a passive,
  // neutral "!" — it simply says "you have plans this day".
  // Only a clash with a planned meal turns the mark red (the
  // pickFlags above); the clash strip and banners stay tied
  // to the red state alone. An event marks every day it spans.
  const eventDays = useMemo(() => {
    const set = new Set<string>();
    for (const ev of calEvents) {
      let cur = ev.date;
      let guard = 0;
      while (cur <= ev.endDate && guard < 93) {
        set.add(cur);
        const d = new Date(`${cur}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() + 1);
        cur = d.toISOString().slice(0, 10);
        guard++;
      }
    }
    return set;
  }, [calEvents]);
  const clashCount = useMemo(() => {
    let n = 0;
    for (const [key, f] of flagsByDate) {
      n += f.pickFlags.length;
      // An all-day event's day-level notice conflicts every
      // pick that day, so those picks count here too.
      if (f.awayNotice) n += picksByDate.get(key)?.length ?? 0;
    }
    return n;
  }, [flagsByDate, picksByDate]);

  // The heart popup to show: a match just made in this session, or the
  // newest match the server recorded earlier that hasn't been
  // dismissed yet.
  const pendingMatch = data?.matches[data.matches.length - 1] ?? null;
  const activeMatch =
    heartMatch ??
    (pendingMatch
      ? {
          mealName: pendingMatch.mealName,
          mealType: pendingMatch.mealType,
          dateKey: pendingMatch.date,
        }
      : null);
  const activeMatchKey = activeMatch
    ? `${activeMatch.dateKey}|${activeMatch.mealType}|${activeMatch.mealName}`
    : null;
  const closeHeartPopup = () => {
    if (activeMatchKey) setClosedMatchKey(activeMatchKey);
    if (activeMatch) {
      dismissMatch.mutate({
        date: activeMatch.dateKey,
        mealType: activeMatch.mealType,
      });
    }
    setHeartMatch(null);
  };

  // The day box for the selected date — ONE shared day-detail
  // presentation (renderDayPanel / DayPanel) for both calendar
  // views, so they never drift apart (Derek, 2026-11-22). In
  // week view it opens under the chosen day's header row when
  // that day is expanded (every day starts collapsed; tapping
  // the day's header expands it, tapping again collapses it),
  // falling back to below the calendar only when the selected
  // date isn't in the week on screen (e.g. after paging with
  // the arrows, which move the period without moving the
  // selection). In month view, tapping a day expands that day
  // to the size of the calendar itself — the enlarged day
  // replaces the grid while open — with the same day box
  // inside it and a "Return to calendar" button beside the
  // first pick's Clear pick to contract back.
  const selectedInWeek = weekCells.some((c) => c.key === selectedDate);

  // Tapping a day in the month calendar: select that date and
  // expand it in place (see monthDayOpen above).
  const openDayInMonth = (key: string) => {
    setSelectedDate(key);
    setMonthDayOpen(true);
  };

  // The Eaten? / Eaten ✓ button for one pick, rendered beside its
  // meal name in week view (the only view that can mark a pick eaten).
  const renderEatenButton = (p: Pick) => {
    const found = data?.meals.find((x) => x.id === p.mealId) ?? null;
    // A Leftovers pick's backing meal is a system row that
    // getPlanner never lists; stand in a protein- and
    // ingredient-free meal so marking it eaten logs only the
    // zero-deduction marker — Leftovers never deducts inventory.
    const m: Meal | null =
      found ??
      (p.leftovers
        ? {
            id: p.mealId,
            name: p.mealName,
            mealType: p.mealType,
            note: null,
            status: "unknown",
            proteins: [],
            ingredients: [],
            lastEaten: null,
            pickCount: 0,
          }
        : null);
    if (!m) return null;
    // Attribution (audit #5): the pick's Eaten tap carries its
    // actor, shown beside the "Eaten ✓". (No Undo here since
    // Beta 0.15 — the app's one Undo is in Settings.)
    const pickUndo = usageLog.data?.pickUndo.find((u) => u.pickId === p.id);
    return (
      <EatenButton
        mealName={p.mealName}
        eaten={eatenPickIds.has(p.id)}
        actor={pickUndo?.actor ?? null}
        pending={
          markEaten.isPending && markEaten.variables?.pick.id === p.id
        }
        onMarkEaten={() => {
          setEatenError(null);
          markEaten.mutate({ pick: p, meal: m });
        }}
      />
    );
  };

  const renderDayPanel = (embedded: boolean, clearPickAction?: ReactNode) => (
    <DayPanel
      key={selectedDate}
      embedded={embedded}
      clearPickAction={clearPickAction}
      dateKey={selectedDate}
      meals={data?.meals ?? []}
      dayPicks={dayPicks}
      calendarFlags={selectedFlags}
      flags={flagSet}
      saving={
        setPick.isPending || clearPick.isPending || setLeftoversPick.isPending
      }
      onSave={(mealType, mealId, proteinId, servings, variant, pickId) =>
        setPick.mutate({
          date: selectedDate,
          mealType,
          mealId,
          pickId,
          proteinId,
          servings,
          variant,
        })
      }
      onSaveLeftovers={(mealType, pickId) =>
        setLeftoversPick.mutate({ date: selectedDate, mealType, pickId })
      }
      onClear={(pickId) => clearPick.mutate(pickId)}
      onToggleFlag={toggleFlag}
      onSameMealMatch={(meal, mealType) =>
        setHeartMatch({
          mealName: meal.name,
          mealType,
          dateKey: selectedDate,
        })
      }
      onSuggestMeal={(type) =>
        setSwipeRequest({ dateKey: selectedDate, mealType: type })
      }
      renderEatenButton={renderEatenButton}
    />
  );

  return (
    <div>
      {/* Month / week navigation — ONE row (Derek, 2026-11-22):
          in both views the paging arrows sit on either side of
          the title ([‹] November 2026 [›] / [‹] Nov 9 – 15, 2026
          [›]) and the Month/Week toggle and the Today button
          share that same row, sized to fit at phone width: the
          arrows keep a 48px tap area through the .hit24 overlay
          on a narrower visible box, the title steps down from
          its old 24px, and the toggle and Today buttons take
          narrower padding and type. The protein / in-stock /
          out-of-stock / not-counted-yet legend that sat under
          this header is removed (Derek, 2026-11-22) — the
          markers on the days and meals themselves are unchanged.
          Adding meals lives in the Meal List, in Settings
          (moved out of this tab 2026-11-27).
          Widened (Derek, 2026-11-22): the Month/Week toggle now
          flexes to fill the row's remaining space (each half
          flexing equally), and Today keeps its height but takes
          wider horizontal padding — everything still on the
          one row at phone width. */}
      <div className="flex items-center gap-2 pt-2">
      {view === "month" ? (
        <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => moveMonth(-1)}
              className="hit24 flex h-12 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xl leading-none text-[var(--text)]"
            >
              ‹
            </button>
            <h2 className="whitespace-nowrap text-[28px] font-bold leading-none text-[var(--text)]">
              {/* Calendar title format (Derek, 2026-11-22):
                  three-letter month in capitals, slash,
                  two-digit year — "NOV/26". This short format
                  is HIT's title on the shared calendar
                  template; the BIT Checks calendar keeps the
                  full month name and year on the same
                  template (Derek's correction — there is room
                  for the full word there). The short title is
                  set LARGE (28px): at that size "NOV/26" fills
                  about the same width "November 2026" took at
                  the old 15px, so the title fills the space
                  between the scroll arrows and the arrows keep
                  their positions. */}
              {`${(MONTHS[cursor.month] ?? "").slice(0, 3).toUpperCase()}/${String(cursor.year).slice(2)}`}
            </h2>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => moveMonth(1)}
              className="hit24 flex h-12 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xl leading-none text-[var(--text)]"
            >
              ›
            </button>
        </div>
      ) : (
        <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous week"
              onClick={() => moveWeek(-1)}
              className="hit24 flex h-12 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xl leading-none text-[var(--text)]"
            >
              ‹
            </button>
            <h2 className="whitespace-nowrap text-[13px] font-bold leading-tight text-[var(--text)]">
              {weekCells[0] && weekCells[6]
                ? weekCells[0].date.getMonth() === weekCells[6].date.getMonth()
                  ? `${formatShort(weekCells[0].key)} – ${weekCells[6].date.getDate()}, ${weekCells[6].date.getFullYear()}`
                  : `${formatShort(weekCells[0].key)} – ${formatShort(weekCells[6].key)}, ${weekCells[6].date.getFullYear()}`
                : ""}
            </h2>
            <button
              type="button"
              aria-label="Next week"
              onClick={() => moveWeek(1)}
              className="hit24 flex h-12 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xl leading-none text-[var(--text)]"
            >
              ›
            </button>
        </div>
      )}
        <div
          role="group"
          aria-label="Calendar view"
          className="flex min-w-0 flex-1 overflow-hidden rounded-lg border border-[var(--border)]"
        >
          <button
            type="button"
            aria-pressed={view === "month"}
            onClick={() => setView("month")}
            className={`flex-1 px-1.5 py-1.5 text-center text-[13px] font-medium ${
              view === "month"
                ? "bg-[var(--accent)] text-[var(--accent-text)]"
                : "bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            Month
          </button>
          <button
            type="button"
            aria-pressed={view === "week"}
            onClick={() => {
              setWeekAnchor(selectedDate);
              setView("week");
            }}
            className={`flex-1 px-1.5 py-1.5 text-center text-[13px] font-medium ${
              view === "week"
                ? "bg-[var(--accent)] text-[var(--accent-text)]"
                : "bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            Week
          </button>
        </div>
        <button
          type="button"
          onClick={goToday}
          className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 text-[13px] font-medium text-[var(--text)]"
        >
          Today
        </button>
      </div>

      {eatenError && (
        <p
          className="mt-2 text-sm"
          style={{ color: "var(--red)" }}
          role="alert"
        >
          {eatenError}
        </p>
      )}

      {/* Calendar clash-check strip (Derek, 2026-11-27): one
          slim row under the calendar header saying whether meal
          plans are being checked against the user's Google
          Calendar, and — once connected — how many planned meals
          clash. The manual Refresh that used to sit here moved
          to HIT Settings → Refresh (Derek, 2026-11-28 — the
          Calendar refresh item there re-runs this same sync,
          and its error state offers the retry); this strip keeps
          only the status: the last-checked stamp and the clash
          count. When the calendar isn't connected it says so and
          offers the connect path (the full Connect page also
          lives in HIT Settings → Connect); when Google has
          offered a connect link, the link itself is the button. */}
      {calendar.data && (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--dim)]">
          {calendar.data.status === "connected" ? (
            <span>
              Calendar checked
              {calendar.data.lastSyncedAt
                ? ` ${new Date(calendar.data.lastSyncedAt).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                : ""}
              {clashCount > 0
                ? ` — ${clashCount} planned ${clashCount === 1 ? "meal clashes" : "meals clash"} with a calendar plan (marked ! on the calendar).`
                : " — no planned meal clashes with a calendar plan."}
            </span>
          ) : calendar.data.status === "syncing" ? (
            <span role="status">Checking your calendar for plans that clash with meals…</span>
          ) : calendar.data.status === "error" ? (
            <span>
              {calendar.data.note ??
                "Your calendar couldn't be checked."}
            </span>
          ) : calendar.data.connectUrl ? (
            <>
              <span>
                Meal plans aren&apos;t checked against your calendar
                yet.
              </span>
              <a
                href={calendar.data.connectUrl}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[var(--accent)]"
              >
                Connect Google Calendar
              </a>
              <button
                type="button"
                disabled={calendarSync.isPending}
                onClick={() => calendarSync.mutate()}
                className="font-semibold text-[var(--accent)] disabled:opacity-50"
              >
                I&apos;ve connected — check again
              </button>
            </>
          ) : (
            <>
              <span>
                Meal plans aren&apos;t checked against your calendar
                yet.
              </span>
              <button
                type="button"
                disabled={calendarSync.isPending}
                onClick={() => calendarSync.mutate()}
                className="font-semibold text-[var(--accent)] disabled:opacity-50"
              >
                {calendarSync.isPending
                  ? "Starting…"
                  : "Connect Calendar"}
              </button>
            </>
          )}
        </div>
      )}

      {planner.isPending && (
        <p className="py-16 text-center text-[var(--dim)]">
          Loading the calendar…
        </p>
      )}
      {planner.error && (
        <p className="py-16 text-center text-[var(--out-text)]">
          The planner couldn&apos;t load. Check your connection and reopen it.
        </p>
      )}

      {data && data.meals.length === 0 && (
        <div className="py-12 text-center">
          <p className="text-base font-semibold text-[var(--text)]">
            No meals yet
          </p>
          <p className="mx-auto mt-2 max-w-xs text-sm text-[var(--dim)]">
            Add your first meal from the Meal List in Settings
            and it will show up in the picker here.
          </p>
        </div>
      )}

      {data && data.meals.length > 0 && (
        <>
          {/* Calendar grid. Month view is the calendar grid —
              tapping a day expands that day to the size of the
              calendar itself (the enlarged day below replaces
              the grid while open, its "Return to calendar"
              button beside the first pick's Clear pick
              contracts back). In week
              view the days form an
              accordion — every day keeps a header row and ALL days
              start collapsed (slim header rows only); tapping a
              day's header expands its box under the header, and
              tapping the expanded day's header collapses it away
              again. The box is the meal picker when no
              meal is chosen yet, and the meal / protein / last-eaten /
              ingredients view when one is. Both views open the
              SAME day box (renderDayPanel), so they never drift. */}
          {view === "month" ? (
            monthDayOpen ? (
              <div className="relative mt-2 min-h-[430px] sm:min-h-[550px]">
                {/* Enlarged day (Derek, 2026-11-22): the tapped
                    month day expanded to the size of the
                    calendar itself — it takes over the
                    calendar's full area, replacing the grid
                    while open (the min-height matches the
                    weekday header row plus the six grid rows it
                    stands in for). Markers are spelled out in
                    full here — "Payday", "Workday" — where the
                    collapsed cells use the contracted PD / W.
                    The body is the same shared day detail the
                    week view opens (renderDayPanel). The
                    "Return to calendar" button renders beside
                    the first pick's Clear pick inside the day
                    panel and contracts the day back to the grid
                    (it was a plain ✕ until Derek asked for the
                    labelled button later the same day, then a
                    pill floating in this corner, then a square
                    in the date's row, until he asked for it
                    beside Clear pick with its text on one
                    line, 2026-11-27). */}
                {(isPayday(parseKey(selectedDate), lastPayDate) ||
                  isWorkday(parseKey(selectedDate))) && (
                  <div className="mb-2 flex items-center gap-2">
                    {isPayday(parseKey(selectedDate), lastPayDate) && (
                      <PaydayMarker />
                    )}
                    {isWorkday(parseKey(selectedDate)) && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--dim)]">
                        <span
                          aria-hidden="true"
                          className="font-bold"
                          style={{ color: "var(--red)" }}
                        >
                          W
                        </span>
                        Workday
                      </span>
                    )}
                  </div>
                )}
                {renderDayPanel(
                  true,
                  // "Return to calendar" (Derek, 2026-11-22):
                  // the labelled button that replaced the plain
                  // ✕, with the same job — contracts the
                  // enlarged day back to the grid. It renders
                  // inside the day panel beside the first
                  // pick's Clear pick (as its clearPickAction),
                  // with its label on ONE line (Derek,
                  // 2026-11-27 — it was a 54×54 square in the
                  // date-heading row, its label wrapped over
                  // three lines, before that). Same label, same
                  // aria-label, same tap behaviour, and still
                  // FILLED: solid accent with the accent's
                  // contrasting text colour, sized like the
                  // Change meal button it now sits beside, its
                  // text kept to one line by whitespace-nowrap.
                  <button
                    type="button"
                    aria-label={`Close ${formatLong(selectedDate)} and return to the calendar`}
                    onClick={() => setMonthDayOpen(false)}
                    className="shrink-0 rounded-lg bg-[var(--accent)] px-4 py-2 font-medium whitespace-nowrap text-[var(--accent-text)]"
                  >
                    Return to calendar
                  </button>,
                )}
              </div>
            ) : (
            <>
              <div className="mt-2 grid grid-cols-7 gap-1 text-center text-xs font-medium text-[var(--dim)]">
                {WEEKDAYS.map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>
              <div className="flex flex-col gap-1">
                {Array.from({ length: 6 }, (_, r) =>
                  cells.slice(r * 7, r * 7 + 7),
                ).map((row, ri) => (
                  <div key={ri} className="grid grid-cols-7 gap-1">
                      {row.map((cell) => {
                        const cellPicks = picksByDate.get(cell.key) ?? [];
                        const isToday = cell.key === todayKeyInZone();
                        const isSelected = cell.key === selectedDate;
                        const payday = isPayday(cell.date, lastPayDate);
                        // Calendar clash (Derek, 2026-11-27): a
                        // "!" badge in the cell's top row when a
                        // Google Calendar plan would negate one
                        // of the day's meal picks; the day panel
                        // names the event behind it.
                        const clashFlags =
                          flagsByDate.get(cell.key)?.pickFlags ?? [];
                        // An all-day event conflicts every pick
                        // that day through its one day-level
                        // notice, so the red badge also answers
                        // to it when the day holds picks.
                        const hasClash =
                          clashFlags.length > 0 ||
                          (flagsByDate.get(cell.key)?.awayNotice !=
                            null &&
                            cellPicks.length > 0);
                        return (
                          // ONE interactive element per cell: the
                          // whole cell is the button (no nested
                          // clickable date button inside a clickable
                          // wrapper).
                          <button
                            key={cell.key}
                            type="button"
                            aria-label={`${formatLong(cell.key)}${payday ? ", payday" : ""}${cellPicks.length > 0 ? `: ${cellPicks.map((p) => `${mealTypeLabel(p.mealType)}: ${p.mealName}`).join(", ")}` : ""}${hasClash ? `. Heads up: ${clashFlags.length > 0 ? clashFlags.map((f) => `${mealTypeLabel(f.mealType ?? "dinner")} may clash with "${f.eventTitle}"`).join("; ") : `all meals may clash with the all-day event "${flagsByDate.get(cell.key)?.awayNotice?.eventTitle}"`}` : eventDays.has(cell.key) ? ". You have calendar plans this day." : ""}`}
                            aria-pressed={isSelected}
                            onClick={() => openDayInMonth(cell.key)}
                            className={`flex h-[64px] flex-col items-stretch overflow-hidden rounded-[var(--radius)] border px-0.5 py-1 text-left text-[var(--text)] sm:h-[84px] sm:p-1.5 ${
                              isSelected
                                ? "border-[var(--accent)] ring-2 ring-[var(--accent)]"
                                : "border-[var(--border)]"
                            } ${cellPicks.length > 0 ? "bg-[var(--ok-bg)]" : "bg-[var(--surface)]"} ${
                              cell.inMonth ? "" : "opacity-45"
                            }`}
                          >
                            {/* Collapsed cell, top row (Derek,
                                2026-11-22): left to right — the
                                day number, then the contracted
                                PD payday tag (paydays only), then
                                the W workday marker (workdays
                                only), all in this one row. The
                                full words ("Payday", "Workday")
                                are spelled out only in the
                                expanded day view. The number
                                keeps its full size in every case
                                — today's circle included, on
                                paydays too — and the row fits
                                the narrow phone-width cell
                                because the PD / W markers and
                                the gaps between them are kept
                                small and tight instead (the cell
                                also gives the row a little more
                                width with slimmer side padding
                                at phone size). */}
                            <span className="flex flex-nowrap items-center gap-px">
                              <span
                                className={
                                  isToday
                                    ? "flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-medium text-[var(--accent-text)]"
                                    : "shrink-0 text-sm font-medium"
                                }
                              >
                                {cell.date.getDate()}
                              </span>
                              {payday && <PaydayTag />}
                              {isWorkday(cell.date) && (
                                <span
                                  aria-hidden="true"
                                  title="Workday"
                                  className="shrink-0 text-[9px] font-bold leading-none"
                                  style={{ color: "var(--red)" }}
                                >
                                  W
                                </span>
                              )}
                              {hasClash && (
                                <span
                                  aria-hidden="true"
                                  title={`Calendar clash: ${clashFlags.length > 0 ? clashFlags.map((f) => `"${f.eventTitle}"`).join(", ") : `"${flagsByDate.get(cell.key)?.awayNotice?.eventTitle}" (all day)`}`}
                                  className="flex shrink-0 items-center justify-center rounded-full font-extrabold leading-none"
                                  style={{
                                    backgroundColor: "var(--red)",
                                    color: "#ffffff",
                                    width: 11,
                                    height: 11,
                                    fontSize: 8,
                                  }}
                                >
                                  !
                                </span>
                              )}
                              {/* Passive plans mark (Derek,
                                  2026-11-28): plans on the day
                                  but nothing planned to eat
                                  clashes — a neutral "!" that
                                  only says the day has plans; it
                                  is not a warning. Its look
                                  (Derek, 2026-11-28): an ORANGE
                                  filled circle with a WHITE "!"
                                  inside, so it stands out on the
                                  calendar (it was a black circle
                                  earlier the same day; dinner
                                  gave up orange for purple so no
                                  meal chip shares this colour);
                                  the red clash badge stays as
                                  it is. */}
                              {clashFlags.length === 0 &&
                                !hasClash &&
                                eventDays.has(cell.key) && (
                                  <span
                                    aria-hidden="true"
                                    title="You have calendar plans this day"
                                    className="flex shrink-0 items-center justify-center rounded-full font-bold leading-none"
                                    style={{
                                      backgroundColor: "#e86a17",
                                      color: "#ffffff",
                                      width: 11,
                                      height: 11,
                                      fontSize: 8,
                                    }}
                                  >
                                    !
                                  </span>
                                )}
                            </span>
                            {/* The collapsed cell shows the
                                day's food and nothing else
                                (Derek, 2026-11-22 —
                                decongestion): picks as
                                colour-coded letters only, no meal
                                names in the month box. At most the
                                first TWO picks (ordered
                                B → L → D → S) get a letter chip,
                                at the full readable size; any
                                further picks collapse into a
                                single "+N" chip instead of
                                shrinking the letters to fit them
                                all. The full detail — every pick,
                                its name, its actions — lives
                                behind the tap, in the expanded
                                day. The day box is a LOCKED size
                                (fixed height, overflow hidden):
                                adding or removing picks never
                                grows, shrinks, or shifts it. No
                                Eaten button here — marking eaten
                                happens in the day view only; a
                                pick marked eaten gets a small ✓
                                beside its letter as a passive
                                marker. */}
                            {cellPicks.length > 0 && (
                              <>
                              {/* Bottom-up fill (Derek, 2026-11-22):
                                  the picks anchor to the BOTTOM of
                                  the date square and stack upward as
                                  more are added, leaving the top row
                                  (number / PD / W) clear at the top.
                                  The flexible spacer above the picks
                                  row is what pushes them down; the
                                  row itself wraps in reverse, so when
                                  the chips need a second line it
                                  grows upward — the first picks stay
                                  on the bottom line and the "+N"
                                  overflow chip lands on the line
                                  above them. */}
                              <span aria-hidden="true" className="min-h-1 flex-1" />
                              <span className="flex flex-wrap-reverse items-center gap-0.5">
                                {[...cellPicks]
                                  .sort(
                                    (a, b) =>
                                      mealTypeOrder(a.mealType) -
                                      mealTypeOrder(b.mealType),
                                  )
                                  .slice(0, 2)
                                  .map((p) => {
                                    const spec = MEAL_TYPE_LETTER[p.mealType];
                                    const eaten = eatenPickIds.has(p.id);
                                    const fontSize = monthLetterFontSize(
                                      Math.min(cellPicks.length, 2),
                                    );
                                    return (
                                      <span
                                        key={p.id}
                                        role="img"
                                        aria-label={`${mealTypeLabel(p.mealType)}: ${p.mealName}${eaten ? " — eaten, usage logged" : ""}`}
                                        title={`${mealTypeLabel(p.mealType)}: ${p.mealName}${eaten ? " — eaten" : ""}`}
                                        className="flex shrink-0 items-center justify-center rounded leading-none font-extrabold"
                                        style={{
                                          backgroundColor: spec.bg,
                                          color: spec.fg,
                                          fontSize,
                                          minWidth: fontSize + 3,
                                          height: fontSize + 3,
                                          padding: "0 1px",
                                        }}
                                      >
                                        {spec.letter}
                                        {eaten && (
                                          <span
                                            aria-hidden="true"
                                            style={{
                                              fontSize: Math.max(
                                                4.5,
                                                fontSize - 3,
                                              ),
                                              marginLeft: 0.5,
                                            }}
                                          >
                                            ✓
                                          </span>
                                        )}
                                      </span>
                                    );
                                  })}
                                {cellPicks.length > 2 && (
                                  <span
                                    aria-hidden="true"
                                    title={[...cellPicks]
                                      .sort(
                                        (a, b) =>
                                          mealTypeOrder(a.mealType) -
                                          mealTypeOrder(b.mealType),
                                      )
                                      .slice(2)
                                      .map(
                                        (p) =>
                                          `${mealTypeLabel(p.mealType)}: ${p.mealName}`,
                                      )
                                      .join(", ")}
                                    className="flex shrink-0 items-center justify-center rounded leading-none font-extrabold"
                                    style={{
                                      backgroundColor: "var(--surface-alt)",
                                      color: "var(--text)",
                                      fontSize: 12,
                                      minWidth: 15,
                                      height: 15,
                                      padding: "0 1px",
                                    }}
                                  >
                                    +{cellPicks.length - 2}
                                  </span>
                                )}
                              </span>
                              </>
                            )}
                          </button>
                        );
                      })}
                  </div>
                ))}
              </div>
              {/* Meal colour legend (Derek, 2026-11-22): a
                  swatch per meal type under the month grid, in
                  the same style as the BIT Checks calendar's
                  shift legend, so the colour-coded letters on
                  the calendar days read at a glance. Each
                  swatch is the day markers' own filled letter
                  chip — the same MEAL_TYPE_LETTER bg/fg pairing
                  the collapsed cells and the expanded day's
                  pick titles use — with the meal type's full
                  name beside it, so colour is never the only
                  signal. A hyphen sits between each marker and
                  its name (Derek, 2026-11-28: "B - Breakfast"),
                  in this row and the Labels row under it. */}
              <div
                className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1"
                role="group"
                aria-label="Meal colour legend"
              >
                <span className="text-xs font-bold text-[var(--text)] underline">
                  Meals:
                </span>
                {MEAL_TYPES.map((t) => {
                  const spec = MEAL_TYPE_LETTER[t.id];
                  return (
                    <span key={t.id} className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="flex shrink-0 items-center justify-center rounded leading-none font-extrabold"
                        style={{
                          backgroundColor: spec.bg,
                          color: spec.fg,
                          fontSize: 10,
                          width: 15,
                          height: 15,
                        }}
                      >
                        {spec.letter}
                      </span>
                      <span className="text-xs font-bold text-[var(--dim)]">- {t.label}</span>
                    </span>
                  );
                })}
              </div>
              {/* Labels legend row (Derek, 2026-11-28): every
                  OTHER marker the calendar days carry, in the
                  same row style as the Meals row above — the
                  contracted PD payday pill itself and the red W
                  workday letter — each with its meaning beside
                  it, so no calendar marker goes unexplained.
                  The "!" plan marks live in the Attention row
                  below (Derek, 2026-11-28). */}
              <div
                className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-1"
                role="group"
                aria-label="Calendar labels legend"
              >
                <span className="text-xs font-bold text-[var(--text)] underline">
                  Labels:
                </span>
                <span className="flex items-center gap-1.5">
                  <PaydayTag />
                  <span className="text-xs font-bold text-[var(--dim)]">- Payday</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="font-bold leading-none"
                    style={{ color: "var(--red)", fontSize: 11 }}
                  >
                    W
                  </span>
                  <span className="text-xs font-bold text-[var(--dim)]">- Workday</span>
                </span>
              </div>
              {/* Attention legend row (Derek, 2026-11-28): the
                  exclamation notifications get their own row
                  under Labels — orange "!" = plans that day,
                  red "!" = a plan may clash with a meal — in
                  the same row style as the rows above, header
                  black and underlined, entries in the softer
                  colour, hyphen between marker and word. */}
              <div
                className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-1"
                role="group"
                aria-label="Attention legend"
              >
                <span className="text-xs font-bold text-[var(--text)] underline">
                  Attention:
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="flex shrink-0 items-center justify-center rounded-full font-bold leading-none"
                    style={{
                      backgroundColor: "#e86a17",
                      color: "#ffffff",
                      width: 15,
                      height: 15,
                      fontSize: 10,
                    }}
                  >
                    !
                  </span>
                  <span className="text-xs font-bold text-[var(--dim)]">- Plans that day</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="flex shrink-0 items-center justify-center rounded-full font-extrabold leading-none"
                    style={{
                      backgroundColor: "var(--red)",
                      color: "#ffffff",
                      width: 15,
                      height: 15,
                      fontSize: 10,
                    }}
                  >
                    !
                  </span>
                  <span className="text-xs font-bold text-[var(--dim)]">
                    - Plan clash
                  </span>
                </span>
              </div>
              {/* Meals outstanding dropdown (built as "Meals
                  eaten outstanding", renamed and underlined by
                  Derek, 2026-11-28): directly under the legend, a
                  collapsible list of every planned meal dated
                  today or earlier that hasn't been marked eaten
                  yet (outstandingPicks). Each row reads date
                  (mmm/dd/yy) - meal - Eaten?, and the Eaten? is
                  the calendar's own button (renderEatenButton),
                  so tapping it here logs the pick's usage
                  exactly like tapping it in the day box — and
                  once logged, the pick leaves this list. The
                  header carries the outstanding count so the
                  backlog shows without opening the dropdown. */}
              <div className="mt-2 px-1">
                <button
                  type="button"
                  aria-expanded={outstandingOpen}
                  onClick={() => setOutstandingOpen((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-left text-[var(--text)]"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <span className="underline">Meals outstanding</span>
                    {outstandingPicks.length > 0 && (
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-xs font-bold"
                        style={{
                          backgroundColor: "var(--amber-soft)",
                          color: "var(--amber)",
                        }}
                      >
                        {outstandingPicks.length}
                      </span>
                    )}
                  </span>
                  <span aria-hidden="true" className="text-[var(--dim)]">
                    {outstandingOpen ? "▾" : "▸"}
                  </span>
                </button>
                {outstandingOpen &&
                  (outstandingPicks.length === 0 ? (
                    <p className="mt-1.5 text-sm text-[var(--dim)]">
                      Nothing outstanding — every planned meal up to
                      today is marked eaten.
                    </p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {outstandingPicks.map((p) => (
                        <li
                          key={p.id}
                          className="flex items-center gap-2 py-2 text-sm text-[var(--text)]"
                        >
                          <span className="shrink-0 font-medium">
                            {formatPlannerDate(p.date)}
                          </span>
                          <span
                            aria-hidden="true"
                            className="text-[var(--dim)]"
                          >
                            -
                          </span>
                          <span className="min-w-0 flex-1 truncate">
                            {mealTypeLabel(p.mealType)}: {p.mealName}
                          </span>
                          {renderEatenButton(p)}
                        </li>
                      ))}
                    </ul>
                  ))}
              </div>
            </>
            )
          ) : (
            <>
              <ul className="mt-2 space-y-1.5">
                {weekCellsOrdered.map((cell, cellIndex) => {
                  const cellPicks = picksByDate.get(cell.key) ?? [];
                  const isToday = cell.key === todayKeyInZone();
                  const isSelected = cell.key === selectedDate;
                  const payday = isPayday(cell.date, lastPayDate);
                  // Accordion: every day starts collapsed; the
                  // selected day is expanded only once its header
                  // has been tapped, and every other day is a slim
                  // collapsed header row. Tapping a collapsed day
                  // expands it (and selects it); tapping the expanded
                  // day's header collapses it back to a slim row.
                  const isExpanded = isSelected && !weekDayCollapsed;
                  // The top square is where we're looking (the list
                  // starts with the current day): its border stays
                  // highlighted whether it is expanded or collapsed.
                  const isTop = cellIndex === 0;
                  const toggleDay = () => {
                    if (isExpanded) {
                      setWeekDayCollapsed(true);
                    } else {
                      setSelectedDate(cell.key);
                      setWeekDayCollapsed(false);
                    }
                  };
                  // Week-boundary seam: when the rotated list wraps
                  // from a Sunday box straight into a Monday box, a
                  // slim "New week" divider sits between them so the
                  // week change is visible. In natural Monday-first
                  // order no Sunday→Monday adjacency occurs inside
                  // the list, so no divider appears.
                  const prevCell =
                    cellIndex > 0
                      ? weekCellsOrdered[cellIndex - 1]
                      : undefined;
                  const weekBoundary =
                    prevCell != null &&
                    prevCell.date.getDay() === 0 &&
                    cell.date.getDay() === 1;
                  return (
                    <Fragment key={cell.key}>
                      {weekBoundary && (
                        <li
                          aria-hidden="true"
                          className="flex items-center gap-2 px-1"
                        >
                          <span className="h-px flex-1 bg-[var(--border)]" />
                          <span className="text-[13px] font-medium text-[var(--dim)]">
                            New week
                          </span>
                          <span className="h-px flex-1 bg-[var(--border)]" />
                        </li>
                      )}
                      <li>
                      <div
                        onClick={toggleDay}
                        aria-current={isTop ? "date" : undefined}
                        className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--radius)] border bg-[var(--surface)] px-3 text-left text-[var(--text)] ${
                          isTop || isExpanded
                            ? "border-2 border-[var(--accent)] ring-2 ring-[var(--accent)]"
                            : "border-[var(--border)]"
                        } ${selectedInWeek && !weekDayCollapsed ? "py-1.5" : "py-2.5"}`}
                      >
                        <button
                          type="button"
                          aria-label={`${formatLong(cell.key)}${payday ? ", payday" : ""}${cellPicks.length > 0 ? `: ${cellPicks.map((p) => `${mealTypeLabel(p.mealType)}: ${p.mealName}`).join(", ")}` : ""}${(flagsByDate.get(cell.key)?.pickFlags ?? []).length > 0 ? `. Heads up: ${(flagsByDate.get(cell.key)?.pickFlags ?? []).map((f) => `${mealTypeLabel(f.mealType ?? "dinner")} may clash with "${f.eventTitle}"`).join("; ")}` : flagsByDate.get(cell.key)?.awayNotice != null && cellPicks.length > 0 ? `. Heads up: all meals may clash with the all-day event "${flagsByDate.get(cell.key)?.awayNotice?.eventTitle}".` : eventDays.has(cell.key) ? ". You have calendar plans this day." : ""}`}
                          aria-expanded={isExpanded}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleDay();
                          }}
                          className="flex shrink-0 items-baseline gap-2"
                        >
                          <span className="w-9 text-sm font-semibold">
                            {WEEKDAYS[cell.date.getDay()]}
                          </span>
                          <span
                            className={
                              isToday
                                ? "flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-medium text-[var(--accent-text)]"
                                : "text-sm font-medium"
                            }
                          >
                            {cell.date.getDate()}
                          </span>
                          {/* Collapsed header row (Derek,
                              2026-11-22): the contracted PD
                              payday tag and the W workday marker
                              sit right beside the day number in
                              this one row — the same top-row
                              order as the month cells (number,
                              PD, W). The full words are spelled
                              out only in the expanded day. */}
                          {payday && <PaydayTag />}
                          {isWorkday(cell.date) && (
                            <span
                              aria-hidden="true"
                              title="Workday"
                              className="text-xs font-bold"
                              style={{ color: "var(--red)" }}
                            >
                              W
                            </span>
                          )}
                          {((flagsByDate.get(cell.key)?.pickFlags ?? [])
                            .length > 0 ||
                            (flagsByDate.get(cell.key)?.awayNotice !=
                              null &&
                              cellPicks.length > 0)) && (
                            <span
                              aria-hidden="true"
                              title="A calendar plan may clash with a meal planned this day"
                              className="flex shrink-0 items-center justify-center self-center rounded-full font-extrabold leading-none"
                              style={{
                                backgroundColor: "var(--red)",
                                color: "#ffffff",
                                width: 14,
                                height: 14,
                                fontSize: 10,
                              }}
                            >
                              !
                            </span>
                          )}
                          {/* Passive plans mark, week header
                              (Derek, 2026-11-28): same neutral
                              "!" as the month cells — plans on
                              the day, no clashing meal pick;
                              same orange filled circle with a
                              white "!" inside. */}
                          {(flagsByDate.get(cell.key)?.pickFlags ?? [])
                            .length === 0 &&
                            !(
                              flagsByDate.get(cell.key)?.awayNotice !=
                                null && cellPicks.length > 0
                            ) &&
                            eventDays.has(cell.key) && (
                              <span
                                aria-hidden="true"
                                title="You have calendar plans this day"
                                className="flex shrink-0 items-center justify-center self-center rounded-full font-bold leading-none"
                                style={{
                                  backgroundColor: "#e86a17",
                                  color: "#ffffff",
                                  width: 14,
                                  height: 14,
                                  fontSize: 10,
                                }}
                              >
                                !
                              </span>
                            )}
                        </button>
                        <span className="flex min-w-0 items-center gap-2">
                          {cellPicks.length > 0 ? (
                            <span className="flex min-w-0 flex-wrap items-center justify-end gap-1">
                              {cellPicks.map((p) => {
                                // The meal's title is colour-coded
                                // with its meal type's Month-view
                                // colour (Breakfast blue, Lunch
                                // yellow, Dinner purple, Snack red) —
                                // the same filled-chip pairing the
                                // Month letters use, so the title
                                // stays legible on its colour.
                                const spec = MEAL_TYPE_LETTER[p.mealType];
                                return (
                                <span
                                  key={p.id}
                                  // min-w-0 lets this pick wrapper
                                  // actually shrink inside the
                                  // right-aligned picks row, so a
                                  // long meal name truncates inside
                                  // its chip instead of the wrapper
                                  // overflowing left over the day
                                  // number (seen on the Nov 16 row:
                                  // "Chicken caesar salad" covered
                                  // the 16).
                                  className="flex min-w-0 items-center gap-1"
                                >
                                  <span
                                    className="truncate rounded-md px-2 py-1 text-sm font-semibold"
                                    style={{
                                      backgroundColor: spec.bg,
                                      color: spec.fg,
                                    }}
                                  >
                                    {p.mealName}
                                  </span>
                                  {renderEatenButton(p)}
                                </span>
                                );
                              })}
                            </span>
                          ) : (
                            <span className="text-sm text-[var(--dim)]">
                              Nothing picked yet
                            </span>
                          )}
                          <button
                            type="button"
                            aria-label={
                              isExpanded
                                ? `Collapse ${formatLong(cell.key)}`
                                : `Expand ${formatLong(cell.key)}`
                            }
                            aria-expanded={isExpanded}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleDay();
                            }}
                            className="min-h-0 shrink-0 px-1 text-sm text-[var(--dim)]"
                          >
                            {isExpanded ? "▾" : "▸"}
                          </button>
                        </span>
                      </div>
                      {isExpanded && (
                        <div className="mt-1.5">{renderDayPanel(true)}</div>
                      )}
                      </li>
                    </Fragment>
                  );
                })}
              </ul>
              {!selectedInWeek && renderDayPanel(false)}
            </>
          )}
        </>
      )}

      {activeMatch && activeMatchKey !== closedMatchKey && (
        <HeartMatchPopup
          mealName={activeMatch.mealName}
          mealType={activeMatch.mealType}
          dateKey={activeMatch.dateKey}
          onClose={closeHeartPopup}
        />
      )}

      {swipeRequest && (
        <Suspense
          fallback={
            <p className="py-12 text-center text-sm text-[var(--dim)]">
              Loading recipe suggestions…
            </p>
          }
        >
          <RecipeSwipeOverlay
            dateKey={swipeRequest.dateKey}
            mealType={swipeRequest.mealType}
            onClose={() => setSwipeRequest(null)}
            onPickAdded={invalidate}
          />
        </Suspense>
      )}
    </div>
  );
}

/**
 * The heart popup: it appears when a pick lands on a slot whose
 * existing pick is the same meal — both planners picked the same meal
 * for the same slot on the same day. Matches are recorded server-side
 * when the matching pick is saved, so the popup also appears on the
 * next open if the match landed while the app was closed; closing it
 * dismisses the record. The message sits inside a big heart; tapping
 * anywhere (backdrop, heart, or the button) or pressing Escape closes
 * it.
 */
function HeartMatchPopup({
  mealName,
  mealType,
  dateKey,
  onClose,
}: {
  mealName: string;
  mealType: MealType;
  dateKey: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <TopPopupShell onBackdropClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`You both picked ${mealName}`}
        className="heart-pop w-[330px] max-w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative">
          <svg
            viewBox="0 0 100 92"
            aria-hidden="true"
            className="block w-full drop-shadow-2xl"
          >
            <path
              d="M50 86C28 68 8 50 8 29 8 15 18 6 30 6c8.5 0 16.5 4.8 20 12.6C53.5 10.8 61.5 6 70 6c12 0 22 9 22 23 0 21-20 39-42 57z"
              fill="var(--heart)"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center px-14 pt-1 text-center text-[var(--heart-text)]">
            <p className="text-2xl leading-tight font-semibold">
              Great minds think alike!
            </p>
            <p className="mt-2 text-sm leading-snug">
              You both picked <strong>{mealName}</strong> for{" "}
              {mealTypeLabel(mealType).toLowerCase()} on{" "}
              {formatLong(dateKey)}.
            </p>
          </div>
        </div>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="mx-auto mt-3 block rounded-full bg-[var(--surface)] px-6 py-2 font-medium text-[var(--text)] shadow-lg"
        >
          Sweet!
        </button>
      </div>
    </TopPopupShell>
  );
}

/**
 * The small "Eaten?" button shown beside a pick's meal name in
 * week view — the only place a pick can be marked eaten. Before it
 * is tapped it reads "Eaten?" with no checkmark; once the pick has
 * usage logged it reads "Eaten ✓". Tapping it
 * logs the meal's protein usage immediately — no popup. Once the
 * pick has usage logged it renders filled and disabled, so the
 * same pick can't be logged twice. Month view has no
 * button: it shows a plain ✓ beside the meal name of a pick that
 * has been marked eaten here.
 */
function EatenButton({
  mealName,
  eaten,
  actor,
  pending,
  onMarkEaten,
}: {
  mealName: string;
  eaten: boolean;
  /** Attribution (audit #5): the role whose Eaten tap logged
      this pick's usage; null until the usage log reports it. */
  actor: "primary" | "connected" | null;
  pending: boolean;
  onMarkEaten: () => void;
}) {
  if (eaten) {
    return (
      <span className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          disabled
          aria-label={`${mealName} eaten — protein usage logged`}
          // min-h-6 box (audit #10) with a .hit48 overlay
          // (Alpha 0.24 sizing pass): the visible pill stays
          // compact inside the planner's pick rows while its
          // tappable area meets the 48px standard.
          className="hit48 min-h-6 shrink-0 rounded-full px-2 py-0.5 text-xs font-bold"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
        >
          Eaten ✓
        </button>
        {actor && (
          <span className="text-xs text-[var(--dim)]">
            {actor === "connected" ? "Connected account" : "Primary"}
          </span>
        )}
      </span>
    );
  }
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`Mark ${mealName} as eaten and log its protein usage`}
      onClick={(e) => {
        e.stopPropagation();
        onMarkEaten();
      }}
      className="hit48 min-h-6 shrink-0 rounded-full border px-2 py-0.5 text-xs font-bold disabled:opacity-50"
      style={{
        borderColor: "var(--ok-text)",
        color: "var(--ok-text)",
        backgroundColor: "var(--surface)",
      }}
    >
      {pending ? "Logging…" : "Eaten?"}
    </button>
  );
}

/**
 * The day box (week view). Section order: the date, then the
 * "Plan a…" section, then the day's chosen meals (Derek's review,
 * Nov 16, 2026). A single first-step query asks "Plan a…" with four
 * tappable choices — Breakfast, Lunch, Dinner, Snack. Below it the
 * day's existing picks display, grouped by meal of the day, each
 * with its full display — protein, servings, Eaten button,
 * Change / Clear. Choosing one of the "Plan a…" choices reveals
 * that meal type's picking flow beneath the choices: the
 * choose-meal dropdown filtered to that type, then the protein /
 * style / servings flow once a meal is chosen — the same picking
 * system as before, revealed for one type at a time instead of
 * four always-visible sections. The type
 * chosen in the "Plan a…" step defines a new pick's meal type —
 * there is no separate "which meal is this?" step. "Change meal" on
 * a pick jumps the picker to that pick's type, pre-filled with the
 * pick; saving updates the pick in place. A type with no meals on
 * the list yet shows the same empty dropdown and note after being
 * chosen. A day still holds at most MAX_PICKS_PER_DAY picks across
 * all four types combined.
 */
function DayPanel({
  dateKey,
  meals,
  dayPicks,
  calendarFlags,
  embedded,
  clearPickAction,
  flags,
  saving,
  onSave,
  onSaveLeftovers,
  onClear,
  onToggleFlag,
  onSameMealMatch,
  onSuggestMeal,
  renderEatenButton,
}: {
  dateKey: string;
  meals: Meal[];
  /** All of the day's picks (up to 5), in meal-of-day order. */
  dayPicks: Pick[];
  /** Google Calendar clash flags for this day (Derek,
      2026-11-27): picks a calendar plan would negate, plus
      meal types a plan negates before anything is picked.
      Rendered as the heads-up banner under the date heading. */
  calendarFlags?: DayCalendarFlags;
  embedded?: boolean;
  /** Optional control rendered beside the FIRST pick's Clear
      pick button — the month view's enlarged day passes its
      one-line "Return to calendar" button here (Derek,
      2026-11-27). When the day has no picks there is no Clear
      pick to sit beside, so the panel renders it in the date
      heading's row instead, keeping the way back to the grid
      on screen. Other placements render nothing. */
  clearPickAction?: ReactNode;
  flags: Set<string>;
  saving: boolean;
  onSave: (
    mealType: MealType,
    mealId: number,
    proteinId: number | null,
    servings: number,
    variant: string | null,
    pickId: number | null,
  ) => void;
  /** Picks (or changes the pick being changed to) the built-in
      "Leftovers" option for a meal type. */
  onSaveLeftovers: (mealType: MealType, pickId: number | null) => void;
  onClear: (pickId: number) => void;
  onToggleFlag: (sheetName: string) => void;
  onSameMealMatch: (meal: Meal, mealType: MealType) => void;
  /** Opens the Recipe Swipe window ("Suggest a meal") for a
      meal type of this day (Derek, 2026-11-27). */
  onSuggestMeal: (mealType: MealType) => void;
  renderEatenButton: (pick: Pick) => ReactNode;
}) {
  const atCap = dayPicks.length >= MAX_PICKS_PER_DAY;

  // The "Plan a…" step: which meal of the day is being planned.
  // Null until one of the four choices is tapped (or a pick's
  // Change button jumps straight to that pick's type).
  const [activeType, setActiveType] = useState<MealType | null>(null);
  // The pick being changed through the picker, with a sequence
  // number so asking to change the same pick again re-opens the
  // picker pre-filled even after a previous change was finished.
  const [changeRequest, setChangeRequest] = useState<{
    pick: Pick;
    seq: number;
  } | null>(null);
  const changeSeqRef = useRef(0);
  // Anchor on the picker, and a flag set by "Change meal": the
  // picker opens at the top of the day box, under "Plan a…", while
  // the pick being changed displays further down — on a phone the
  // tap looked dead because the picker opened off-screen above.
  // startChange flags a scroll and the effect below brings the
  // picker into view once it has (re)mounted for the change.
  const pickerAnchorRef = useRef<HTMLDivElement | null>(null);
  const scrollToPickerRef = useRef(false);

  // Usage markers for the day's picks: which have been marked
  // eaten, and which of those deducted nothing.
  const usageLog = useQuery({
    queryKey: ["usage"],
    queryFn: () => api.getUsageLog({}),
  });
  const loggedPickIds = usageLog.data?.loggedPickIds ?? [];
  const noDeductionPickIds = usageLog.data?.noDeductionPickIds ?? [];

  const startChange = (p: Pick) => {
    changeSeqRef.current += 1;
    setChangeRequest({ pick: p, seq: changeSeqRef.current });
    setActiveType(p.mealType);
    scrollToPickerRef.current = true;
  };

  // After a "Change meal" tap, bring the picker into view: it
  // renders at the top of the day box, well above the pick the
  // user tapped, so without this the tap appears to do nothing
  // (the reported Leftovers bug — the pick could not be entered
  // to change its meal). Runs once the picker has mounted for
  // the new change request; smooth unless the user prefers
  // reduced motion, where it jumps straight there.
  useEffect(() => {
    if (!scrollToPickerRef.current) return;
    scrollToPickerRef.current = false;
    const el = pickerAnchorRef.current;
    if (!el) return;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    el.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
  }, [changeRequest, activeType]);

  const chooseType = (t: MealType) => {
    setChangeRequest(null);
    setActiveType((cur) => (cur === t ? null : t));
  };

  const changingPick =
    changeRequest && changeRequest.pick.mealType === activeType
      ? changeRequest.pick
      : null;

  // The pick beside whose Clear pick the clearPickAction
  // ("Return to calendar") renders: the first pick in the
  // panel's display order (meal-of-day groups, Breakfast →
  // Snack) — one button per panel, not one per pick.
  const firstRenderedPickId = MEAL_TYPES.flatMap((t) =>
    dayPicks.filter((p) => p.mealType === t.id),
  )[0]?.id;

  return (
    <section
      aria-label={`Meals for ${formatLong(dateKey)}`}
      className={`${embedded ? "" : "mt-2 "}rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--text)]`}
    >
      {/* Date heading row: the date at the left. The month
          view's enlarged day normally carries its "Return to
          calendar" button beside the first pick's Clear pick
          below (Derek, 2026-11-27); only when the day has no
          picks — no Clear pick to sit beside — does the button
          render here at the row's right end instead, so the way
          back to the grid is always on screen. */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{formatLong(dateKey)}</h2>
        {dayPicks.length === 0 ? clearPickAction : null}
      </div>
      {/* Calendar clash heads-up (Derek, 2026-11-27): when a
          Google Calendar plan would negate a meal planned this
          day — or a meal type not yet picked — the day box says
          so up front, naming the event, its time, and why it
          clashes, so the plan can be changed before the day
          arrives. Flags only: nothing is removed or changed.
          The window's colour (Derek, 2026-11-28): ORANGE, not
          red — the --attn-* tokens carry the same orange as
          the passive calendar "!" mark, so every calendar
          attention cue in the planner speaks one colour. */}
      {calendarFlags &&
        (calendarFlags.pickFlags.length > 0 ||
          calendarFlags.dayFlags.length > 0 ||
          calendarFlags.awayNotice != null) && (
          <div
            className="mt-2 rounded-[var(--radius)] border px-3 py-2"
            style={{
              borderColor: "var(--attn-border)",
              backgroundColor: "var(--attn-bg)",
            }}
            role="note"
            aria-label="Calendar clash heads-up"
          >
            <p
              className="text-sm font-bold"
              style={{ color: "var(--attn-text)" }}
            >
              Heads up — your calendar may change these plans:
            </p>
            <ul className="mt-1 flex flex-col gap-1">
              {/* All-day condense (Derek, 2026-11-28): an
                  all-day event is named ONCE, at the day
                  level — not repeated for every meal. */}
              {calendarFlags.awayNotice && (
                <li
                  key="away-notice"
                  className="text-sm text-[var(--text)]"
                >
                  <strong>All day</strong> — &ldquo;
                  {calendarFlags.awayNotice.eventTitle}&rdquo; is
                  an all-day event, so all meals this day would
                  be conflicted.
                </li>
              )}
              {calendarFlags.pickFlags.map((f) => (
                <li
                  key={`pick-${f.pickId}`}
                  className="text-sm text-[var(--text)]"
                >
                  <strong>
                    {mealTypeLabel(f.mealType ?? "dinner")}
                    {f.mealName ? ` — ${f.mealName}` : ""}
                  </strong>{" "}
                  may not happen: &ldquo;{f.eventTitle}&rdquo; (
                  {f.timeLabel}) — {flagReasonWord(f.reason)}.
                </li>
              ))}
              {calendarFlags.dayFlags.map((f) => (
                <li
                  key={`day-${f.mealType ?? "all"}-${f.eventTitle}`}
                  className="text-sm text-[var(--text)]"
                >
                  {f.mealType ? (
                    <>
                      <strong>{mealTypeLabel(f.mealType)}</strong>{" "}
                      looks unlikely: &ldquo;{f.eventTitle}&rdquo; (
                      {f.timeLabel}) — {flagReasonWord(f.reason)}.
                    </>
                  ) : (
                    <>
                      You&apos;re away this day: &ldquo;
                      {f.eventTitle}&rdquo; ({f.timeLabel}) — meal
                      plans may not be needed.
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      {atCap && (
        <p className="mt-1 text-sm text-[var(--dim)]">
          That&apos;s {MAX_PICKS_PER_DAY} meals — the most a day holds.
          Clear a pick below to make room for another.
        </p>
      )}

      {/* Section order in the day box (Derek's review, Nov 16,
          2026): the date first, then the "Plan a…" section, then
          the chosen meals. Step 1 of picking: the "Plan a…" query.
          Tapping a choice reveals that type's picking flow beneath
          it; tapping the chosen type again folds the flow away.
          Once the day is full the query hides — a pick can still be
          changed from its display below, which re-opens the picker
          on its own. */}
      {!atCap && (
        <div className="mt-4 border-t border-[var(--border)] pt-3">
          <p className="text-lg font-semibold">Plan a…</p>
          <div
            className="mt-2 flex flex-wrap gap-2"
            role="group"
            aria-label="Which meal are you planning?"
          >
            {MEAL_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={activeType === t.id}
                onClick={() => chooseType(t.id)}
                className={`rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium ${
                  activeType === t.id
                    ? "ring-2 ring-[var(--accent)]"
                    : ""
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* The chosen type's picking flow, directly beneath the
          "Plan a…" choices. Keyed by type and change request so
          switching types — or starting a change — opens it fresh,
          pre-filled when a pick is being changed. */}
      {activeType && (!atCap || changingPick) && (
        <div ref={pickerAnchorRef} style={{ scrollMarginTop: 12 }}>
        <MealTypePicker
          key={`${activeType}|${changeRequest ? changeRequest.seq : "new"}`}
          type={activeType}
          meals={meals}
          typePicks={dayPicks.filter((p) => p.mealType === activeType)}
          flags={flags}
          saving={saving}
          changingPick={changingPick}
          onSave={onSave}
          onSaveLeftovers={onSaveLeftovers}
          onToggleFlag={onToggleFlag}
          onSameMealMatch={onSameMealMatch}
          onSuggestMeal={onSuggestMeal}
          onFinishChange={() => setChangeRequest(null)}
        />
        </div>
      )}

      {/* The day's chosen meals, below the "Plan a…" section,
          grouped by meal of the day in Breakfast → Snack order,
          each with its full display. */}
      {MEAL_TYPES.map((t) => {
        const picks = dayPicks.filter((p) => p.mealType === t.id);
        if (picks.length === 0) return null;
        return (
          <div
            key={t.id}
            className="mt-4 border-t border-[var(--border)] pt-3"
          >
            <h3 className="text-lg font-semibold">{t.label}</h3>
            {picks.map((p) => (
              <DayPick
                key={p.id}
                pick={p}
                meal={meals.find((m) => m.id === p.mealId) ?? null}
                dateKey={dateKey}
                flags={flags}
                saving={saving}
                usageLogged={loggedPickIds.includes(p.id)}
                noDeduction={noDeductionPickIds.includes(p.id)}
                clearPickAction={
                  p.id === firstRenderedPickId ? clearPickAction : undefined
                }
                onStartChange={startChange}
                onClear={onClear}
                onSave={onSave}
                onToggleFlag={onToggleFlag}
                renderEatenButton={renderEatenButton}
              />
            ))}
          </div>
        );
      })}
    </section>
  );
}

/**
 * One of the day's existing picks, displayed in the day box's
 * chosen-meals section (below "Plan a…") under its meal type: meal
 * name with protein and style, the
 * Eaten button, the stock status, the style and servings
 * quick-editors, ingredients, notes, and Change / Clear. "Change
 * meal" hands the pick to the day box's picker below the "Plan a…"
 * choices, pre-filled with it; saving there updates it in place.
 * The day box scrolls that picker into view on the tap — it opens
 * above the pick, off-screen on a phone, so without the scroll
 * the tap reads as dead (the Leftovers change bug).
 */
function DayPick({
  pick: p,
  meal: pMeal,
  dateKey,
  flags,
  saving,
  usageLogged,
  noDeduction,
  clearPickAction,
  onStartChange,
  onClear,
  onSave,
  onToggleFlag,
  renderEatenButton,
}: {
  pick: Pick;
  meal: Meal | null;
  dateKey: string;
  flags: Set<string>;
  saving: boolean;
  usageLogged: boolean;
  noDeduction: boolean;
  /** Optional control rendered in this pick's button row,
      beside its Clear pick — the day panel passes the month
      view's one-line "Return to calendar" button to the first
      pick only (Derek, 2026-11-27). */
  clearPickAction?: ReactNode;
  onStartChange: (p: Pick) => void;
  onClear: (pickId: number) => void;
  onSave: (
    mealType: MealType,
    mealId: number,
    proteinId: number | null,
    servings: number,
    variant: string | null,
    pickId: number | null,
  ) => void;
  onToggleFlag: (sheetName: string) => void;
  renderEatenButton: (pick: Pick) => ReactNode;
}) {
  const noProteinChosen =
    pMeal != null &&
    p.proteinId == null &&
    (pMeal.proteins.length === 0 || choiceGroupOf(pMeal) != null);
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-lg font-medium">
          {/* The meal's title is colour-coded with its meal type's
              Month-view colour (Breakfast blue, Lunch yellow,
              Dinner purple, Snack red) — the same filled-chip
              pairing the Month letters use, so the title stays
              legible on its colour in both modes. */}
          <span
            className="rounded-md px-2 py-0.5 font-semibold"
            style={{
              backgroundColor: MEAL_TYPE_LETTER[p.mealType].bg,
              color: MEAL_TYPE_LETTER[p.mealType].fg,
            }}
          >
            {p.mealName}
          </span>
          {p.proteinLabel && (
            <span className="text-[var(--dim)]">
              {" "}
              · {p.proteinLabel}
            </span>
          )}
          {p.variant && (
            <span className="text-[var(--dim)]"> · {p.variant}</span>
          )}
        </p>
        {renderEatenButton(p)}
        {/* Small red ✕ beside the pick (under its meal-type
            heading): removes just this one pick from the day.
            Removing a pick never changes inventory — only the
            Eaten confirmation deducts stock. */}
        <button
          type="button"
          aria-label={`Remove ${mealTypeLabel(p.mealType)} pick: ${p.mealName}`}
          title={`Remove this ${mealTypeLabel(p.mealType).toLowerCase()} pick`}
          disabled={saving}
          onClick={() => onClear(p.id)}
          className="flex min-h-0 shrink-0 items-center justify-center rounded-full leading-none font-extrabold disabled:opacity-40"
          style={{
            width: 24,
            height: 24,
            backgroundColor: "var(--red)",
            color: "#ffffff",
            fontSize: 13,
          }}
        >
          ✕
        </button>
      </div>
      {pMeal ? (
        <>
          <p
            className={`mt-1 text-sm ${mealStatusClasses(pMeal.status)} inline-block rounded-full px-2 py-0.5`}
          >
            {mealStatusWord(pMeal)}
          </p>
          {pMeal.lastEaten && pMeal.lastEaten !== dateKey && (
            <p className="mt-1 text-sm text-[var(--dim)]">
              {lastEatenWord(pMeal)}
            </p>
          )}
          {(() => {
            const spec = variantSpecOf(pMeal);
            if (!spec) return null;
            return (
              <div className="mt-3">
                <p className="text-sm font-medium text-[var(--dim)]">
                  {spec.label}
                  {p.variant == null && (
                    <span className="font-normal">
                      {" "}
                      — not chosen yet
                    </span>
                  )}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {spec.options.map((option) => (
                    <button
                      key={option}
                      type="button"
                      disabled={saving}
                      aria-pressed={p.variant === option}
                      onClick={() =>
                        onSave(
                          p.mealType,
                          p.mealId,
                          p.proteinId,
                          p.servings,
                          option,
                          p.id,
                        )
                      }
                      className={`rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium disabled:opacity-40 ${
                        p.variant === option
                          ? "ring-2 ring-[var(--accent)]"
                          : ""
                      }`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
          <div className="mt-3 flex items-center gap-3">
            <span className="text-sm font-medium text-[var(--dim)]">
              Cooking for
            </span>
            <ServingsStepper
              value={p.servings}
              disabled={saving}
              onChange={(n) =>
                onSave(
                  p.mealType,
                  p.mealId,
                  p.proteinId,
                  n,
                  p.variant,
                  p.id,
                )
              }
            />
          </div>
          <IngredientSection meal={pMeal} servings={p.servings} />
          <NoteEditor meal={pMeal} />
          <OutProteinFlags
            meal={pMeal}
            flags={flags}
            onToggleFlag={onToggleFlag}
          />
          {usageLogged && (
            <p className="mt-3">
              <span
                className="rounded-full px-2.5 py-1 text-xs font-bold"
                style={{
                  backgroundColor: "var(--ok-bg)",
                  color: "var(--ok-text)",
                }}
              >
                Usage logged ✓
              </span>
            </p>
          )}
          {noDeduction && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              {noProteinChosen
                ? "No protein chosen — nothing tracked to deduct"
                : "Eaten — nothing tracked to deduct"}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onStartChange(p)}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 font-medium text-[var(--accent-text)]"
            >
              Change meal
            </button>
            <button
              type="button"
              onClick={() => onClear(p.id)}
              disabled={saving}
              className="rounded-lg border border-[var(--border)] px-4 py-2 font-medium"
            >
              Clear pick
            </button>
            {clearPickAction}
          </div>
        </>
      ) : p.leftovers ? (
        <>
          {/* A Leftovers pick: no meal behind it, no protein, no
              ingredients — eating leftovers, so nothing is ever
              taken from inventory. It still gets the Eaten button
              (rendered beside the name above; marking it eaten
              logs only the zero-deduction marker), Change meal
              (which re-opens the picker, where Leftovers can be
              swapped for a real meal or kept), and Clear pick. */}
          <p className="mt-1 text-sm text-[var(--dim)]">
            Leftovers — nothing is taken from inventory for this{" "}
            {mealTypeLabel(p.mealType).toLowerCase()}.
          </p>
          {usageLogged && (
            <p className="mt-3">
              <span
                className="rounded-full px-2.5 py-1 text-xs font-bold"
                style={{
                  backgroundColor: "var(--ok-bg)",
                  color: "var(--ok-text)",
                }}
              >
                Usage logged ✓
              </span>
            </p>
          )}
          {noDeduction && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              Eaten — nothing was taken from inventory
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onStartChange(p)}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 font-medium text-[var(--accent-text)]"
            >
              Change meal
            </button>
            <button
              type="button"
              onClick={() => onClear(p.id)}
              disabled={saving}
              className="rounded-lg border border-[var(--border)] px-4 py-2 font-medium"
            >
              Clear pick
            </button>
            {clearPickAction}
          </div>
        </>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onClear(p.id)}
            disabled={saving}
            className="rounded-lg border border-[var(--border)] px-4 py-2 font-medium"
          >
            Clear pick
          </button>
          {clearPickAction}
        </div>
      )}
    </div>
  );
}

/**
 * The picking flow for one meal of the day, revealed in the day box
 * beneath the "Plan a…" choices once that type is chosen — or
 * opened pre-filled by a pick's "Change meal" button: the type's
 * meal dropdown, then the chosen meal's protein choice (with the
 * style variant where a meal has one), servings, and ingredients.
 * Saving with a pick pre-filled updates that pick in place;
 * otherwise the save adds a new pick of this type.
 */
function MealTypePicker({
  type,
  meals,
  typePicks,
  flags,
  saving,
  changingPick,
  onSave,
  onSaveLeftovers,
  onToggleFlag,
  onSameMealMatch,
  onSuggestMeal,
  onFinishChange,
}: {
  type: MealType;
  meals: Meal[];
  /** This day's picks of this meal type. */
  typePicks: Pick[];
  flags: Set<string>;
  saving: boolean;
  /** The pick being changed, pre-filled into the picker; null
      while the picker is adding a new pick of this type. */
  changingPick: Pick | null;
  onSave: (
    mealType: MealType,
    mealId: number,
    proteinId: number | null,
    servings: number,
    variant: string | null,
    pickId: number | null,
  ) => void;
  /** Picks (or changes the pick being changed to) the built-in
      "Leftovers" option for this type. */
  onSaveLeftovers: (mealType: MealType, pickId: number | null) => void;
  onToggleFlag: (sheetName: string) => void;
  onSameMealMatch: (meal: Meal, mealType: MealType) => void;
  /** Opens the Recipe Swipe window for this picker's meal type
      (the "Suggest a meal" button beside the dropdown). */
  onSuggestMeal: (mealType: MealType) => void;
  /** Leaves change mode after a changed pick is saved or kept. */
  onFinishChange: () => void;
}) {
  const typeLower = mealTypeLabel(type).toLowerCase();
  const isChanging = changingPick != null;
  // The pick being changed is already the Leftovers option: its
  // backing meal is a system row that never appears in `meals`,
  // so no dropdown meal is chosen for it.
  const changingIsLeftovers = changingPick?.leftovers === true;
  // In add mode (not changing a specific pick), what a Leftovers
  // tap does depends on what this type already has picked that
  // day — the server converts the type's only pick in place
  // rather than adding Leftovers as a second choice, and changes
  // nothing when a Leftovers pick of this type already stands.
  // The caption under the button says which case applies.
  const addModeHasLeftovers =
    !isChanging && typePicks.some((p) => p.leftovers);
  const addModeSinglePick =
    !isChanging && typePicks.length === 1 ? typePicks[0] : undefined;

  const [chosenMealId, setChosenMealId] = useState<number | null>(
    changingPick?.mealId ?? null,
  );
  const [chosenProteinId, setChosenProteinId] = useState<number | null>(
    changingPick?.proteinId ?? null,
  );
  const [chosenServings, setChosenServings] = useState<number>(
    changingPick?.servings ?? 2,
  );
  const [chosenVariant, setChosenVariant] = useState<string | null>(
    changingPick?.variant ?? null,
  );

  // The heart popup fires at most once per meal while this picker
  // is open, so re-choosing the same meal doesn't spam it.
  const celebratedRef = useRef<Set<number>>(new Set());

  // Meals of this type — the dropdown only ever offers these.
  const typeMeals = useMemo(
    () => meals.filter((m) => m.mealType === type),
    [meals, type],
  );

  const chosenMeal = meals.find((m) => m.id === chosenMealId) ?? null;
  const choiceGroup = chosenMeal ? choiceGroupOf(chosenMeal) : null;
  const needsProteinChoice = choiceGroup != null;
  const variantSpec = chosenMeal ? variantSpecOf(chosenMeal) : null;
  const needsVariantChoice = variantSpec != null;
  const canSave =
    chosenMeal != null &&
    (!needsProteinChoice || chosenProteinId != null) &&
    (!needsVariantChoice || chosenVariant != null);

  const resetPicker = () => {
    setChosenMealId(null);
    setChosenProteinId(null);
    setChosenServings(2);
    setChosenVariant(null);
  };

  const selectMeal = (m: Meal) => {
    setChosenMealId(m.id);
    // Keep the pick's style when re-picking its own meal while
    // changing it; otherwise the style step starts unanswered.
    setChosenVariant(
      changingPick && changingPick.mealId === m.id
        ? (changingPick.variant ?? null)
        : null,
    );
    const group = choiceGroupOf(m);
    if (!group) {
      setChosenProteinId(null);
      return;
    }
    // Preselect the pick's protein when changing to the same meal,
    // else the first in-stock option.
    if (
      changingPick &&
      changingPick.mealId === m.id &&
      changingPick.proteinId != null
    ) {
      setChosenProteinId(changingPick.proteinId);
    } else {
      const firstIn = group.options.find((o) => o.status === "in");
      setChosenProteinId(firstIn?.id ?? null);
    }
  };

  /** "Suggest a meal" (Derek, 2026-11-27): the prominent
      button beside the "Choose a meal" dropdown — in both of
      the dropdown's states — opening the Recipe Swipe window
      for this meal type and day. */
  const suggestButton = (
    <button
      type="button"
      onClick={() => onSuggestMeal(type)}
      className="shrink-0 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-text)]"
      style={{ minHeight: "2.5rem" }}
    >
      Suggest a meal
    </button>
  );

  /** The dropdown + chosen-meal flow for this type. */
  const picker = (
    <div>
      {typeMeals.length === 0 ? (
        <>
          {/* No meals of this type yet: the section still shows its
              dropdown (empty) and says so plainly. The dropdown
              sizes to its content — the length of the chosen
              meal's box — not the full panel width (Derek,
              2026-11-19: the Week rows' dropdowns were too
              lengthy). */}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <div className="relative inline-block max-w-full">
              <select
                id={`meal-dropdown-${type}`}
                aria-label={`Pick a ${typeLower}`}
                value=""
                disabled
                style={{ minHeight: "1rem" }}
                className="w-auto max-w-full appearance-none rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 pr-[22px] text-[13px] leading-[18px] text-[var(--text)] disabled:opacity-60"
              >
                <option value="">Choose a {typeLower}…</option>
              </select>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[13px] text-[var(--dim)]"
              >
                ▾
              </span>
            </div>
            {suggestButton}
          </div>
          <p className="mt-2 text-sm text-[var(--dim)]">
            No {typeLower} meals on the list yet — add one from the
            Meal List in Settings and it will show up here.
          </p>
        </>
      ) : (
        <>
          {/* Week-view choices once rendered at half size; the
              touch-target audit (Beta 0.01, audit #10) raised
              them to the app's floors instead: the dropdown text
              sits at the 13px text floor. Its length is its
              content's — the chosen meal's box length — not the
              panel's full width (Derek, 2026-11-19). */}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <div className="relative inline-block max-w-full">
              <select
                id={`meal-dropdown-${type}`}
                aria-label={`Pick a ${typeLower}`}
                value={chosenMeal ? chosenMeal.id : ""}
                onChange={(e) => {
                  const m = meals.find(
                    (x) => x.id === Number(e.target.value),
                  );
                  if (m) selectMeal(m);
                }}
                style={{ minHeight: "1rem" }}
                className="w-auto max-w-full appearance-none rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 pr-[22px] text-[13px] leading-[18px] text-[var(--text)]"
              >
                <option value="" disabled>
                  Choose a {typeLower}…
                </option>
                {typeMeals.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} — {mealStatusWord(m).toLowerCase()}
                  </option>
                ))}
              </select>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[13px] text-[var(--dim)]"
              >
                ▾
              </span>
            </div>
            {suggestButton}
          </div>

        </>
      )}

      {/* The "Leftovers" option (Derek's request): always offered
          for every meal type, even one with no meals on the list
          yet. Selecting it plans leftovers for that meal — it
          saves straight away (or converts the pick being
          changed), and because the backing system meal has no
          proteins or ingredients, it never affects inventory
          counts. In add mode it likewise replaces this type's
          only existing pick instead of doubling it (the server
          converts it), and does nothing when a Leftovers pick
          of this type already stands. While changing a pick
          that already is Leftovers it shows as the current
          choice. */}
      <div className="mt-3 border-t border-[var(--border)] pt-3">
        <button
          type="button"
          aria-pressed={changingIsLeftovers}
          disabled={saving}
          onClick={() => {
            onSaveLeftovers(type, changingPick ? changingPick.id : null);
            if (isChanging) {
              onFinishChange();
            } else {
              resetPicker();
            }
          }}
          className={`rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium disabled:opacity-40 ${
            changingIsLeftovers ? "ring-2 ring-[var(--accent)]" : ""
          }`}
        >
          {changingIsLeftovers ? "Leftovers ✓" : "Leftovers"}
        </button>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {changingIsLeftovers
            ? "This pick is leftovers — nothing is taken from inventory."
            : addModeHasLeftovers
              ? `Leftovers is already picked for this ${typeLower} — nothing is taken from inventory.`
              : addModeSinglePick && !addModeSinglePick.leftovers
                ? `…or eat leftovers for this ${typeLower} instead — this replaces the ${typeLower} already picked, and nothing is taken from inventory.`
                : `…or eat leftovers for this ${typeLower} — nothing is taken from inventory.`}
        </p>
        {isChanging && !changingIsLeftovers && !chosenMeal && (
          <button
            type="button"
            onClick={onFinishChange}
            className="mt-2 rounded-lg border border-[var(--border)] px-4 py-2 font-medium"
          >
            Keep current pick
          </button>
        )}
      </div>

      {chosenMeal && (
        <div className="mt-4">
          {groupsOf(chosenMeal).map((group) => {
            const isChoice = choiceGroup?.groupIndex === group.groupIndex;
            return (
              <div key={group.groupIndex} className="mt-2">
                <p className="text-sm font-medium text-[var(--dim)]">
                  {chosenMeal.proteins.length > 1
                    ? isChoice
                      ? "Choose the protein"
                      : groupsOf(chosenMeal).length > 1
                        ? "Also needs"
                        : "Protein"
                    : "Protein"}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {group.options.map((option) =>
                    isChoice ? (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={chosenProteinId === option.id}
                        onClick={() => setChosenProteinId(option.id)}
                        className={`rounded-full px-3 py-2 text-sm font-medium ${statusClasses(option.status)} ${
                          chosenProteinId === option.id
                            ? "ring-2 ring-[var(--accent)]"
                            : ""
                        }`}
                      >
                        {option.label} ·{" "}
                        {statusWord(option.status, option.stock)}
                      </button>
                    ) : (
                      <span
                        key={option.id}
                        className={`rounded-full px-3 py-2 text-sm font-medium ${statusClasses(option.status)}`}
                      >
                        {option.label} ·{" "}
                        {statusWord(option.status, option.stock)}
                      </span>
                    ),
                  )}
                </div>
              </div>
            );
          })}

          {variantSpec && (
            <div className="mt-2">
              <p className="text-sm font-medium text-[var(--dim)]">
                {variantSpec.label}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {variantSpec.options.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={chosenVariant === option}
                    onClick={() => setChosenVariant(option)}
                    className={`rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium ${
                      chosenVariant === option
                        ? "ring-2 ring-[var(--accent)]"
                        : ""
                    }`}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
          )}

          <OutProteinFlags
            meal={chosenMeal}
            flags={flags}
            onToggleFlag={onToggleFlag}
          />

          <div className="mt-4 flex items-center gap-3">
            <span className="text-sm font-medium text-[var(--dim)]">
              Cooking for
            </span>
            <ServingsStepper
              value={chosenServings}
              onChange={setChosenServings}
            />
          </div>

          <IngredientSection
            key={chosenMeal.id}
            meal={chosenMeal}
            servings={chosenServings}
          />

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              disabled={!canSave || saving}
              onClick={() => {
                if (!chosenMeal) return;
                // The heart popup celebrates a genuinely NEW pick
                // that lands on the same meal a pick from a separate
                // save already chose for this type — never an
                // in-place edit or re-save of an existing pick (the
                // server records the match on the same rule).
                if (
                  !isChanging &&
                  typePicks.some((p) => p.mealId === chosenMeal.id) &&
                  !celebratedRef.current.has(chosenMeal.id)
                ) {
                  celebratedRef.current.add(chosenMeal.id);
                  onSameMealMatch(chosenMeal, type);
                }
                onSave(
                  type,
                  chosenMeal.id,
                  needsProteinChoice ? chosenProteinId : null,
                  chosenServings,
                  needsVariantChoice ? chosenVariant : null,
                  changingPick ? changingPick.id : null,
                );
                if (isChanging) {
                  onFinishChange();
                } else {
                  resetPicker();
                }
              }}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 font-medium text-[var(--accent-text)] disabled:opacity-40"
            >
              {isChanging ? "Save new pick" : `Pick this ${typeLower}`}
            </button>
            {isChanging && (
              <button
                type="button"
                onClick={onFinishChange}
                className="rounded-lg border border-[var(--border)] px-4 py-2 font-medium"
              >
                Keep current pick
              </button>
            )}
          </div>
          {needsProteinChoice && chosenProteinId == null && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              Choose a protein above first — it decides what needs
              defrosting or buying.
            </p>
          )}
          {needsVariantChoice && chosenVariant == null && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              Choose a style above too — bowls, soft shell, hard shell,
              or both.
            </p>
          )}
        </div>
      )}
    </div>
  );

  return <div className="mt-3">{picker}</div>;
}

function ServingsStepper({
  value,
  onChange,
  disabled,
}: {
  value: number;
  onChange: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        aria-label="One fewer person"
        disabled={disabled || value <= 1}
        onClick={() => onChange(value - 1)}
        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 font-medium disabled:opacity-40"
      >
        −
      </button>
      <span className="min-w-20 text-center text-sm font-medium">
        {value} {value === 1 ? "person" : "people"}
      </span>
      <button
        type="button"
        aria-label="One more person"
        disabled={disabled || value >= 12}
        onClick={() => onChange(value + 1)}
        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 font-medium disabled:opacity-40"
      >
        +
      </button>
    </span>
  );
}

/** Flag-for-shopping rows for a meal's out-of-stock protein options. */
function OutProteinFlags({
  meal,
  flags,
  onToggleFlag,
}: {
  meal: Meal;
  flags: Set<string>;
  onToggleFlag: (sheetName: string) => void;
}) {
  const seen = new Map<string, ProteinOption>();
  for (const o of meal.proteins) {
    if (o.status === "out" && !seen.has(o.sheetName)) seen.set(o.sheetName, o);
  }
  if (seen.size === 0) return null;
  return (
    <div className="mt-3 space-y-1.5">
      {[...seen.values()].map((o) => {
        const flagged = flags.has(o.sheetName);
        return (
          <div
            key={o.sheetName}
            className="flex items-center justify-between gap-2 rounded-lg bg-[var(--out-bg)] px-3 py-2"
          >
            <span className="text-sm font-medium text-[var(--out-text)]">
              {o.label} is out of stock
              {flagged ? " — flagged for shopping" : ""}
            </span>
            <button
              type="button"
              onClick={() => onToggleFlag(o.sheetName)}
              className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-sm font-medium text-[var(--text)]"
            >
              {flagged ? "Unflag" : "Flag for shopping"}
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ---- Ingredient coverage -------------------------------------------
// A recipe's ingredients cross-referenced with the HIT List: the
// server works out, per ingredient, whether a matching inventory
// item covers it, is short of the recipe's amount, or is missing /
// out of stock (getRecipeNeeds for saved meals, getIngredientCoverage
// for drafts like a freshly scanned recipe or a generated recipe).
// These two presenters are shared by every surface that shows it.

type RecipeNeedsData = ApiResponse<typeof api, "getRecipeNeeds">;
type SavedCoverageEntry = RecipeNeedsData["meals"][number]["entries"][number];

type CoverageMark = {
  status: "covered" | "short" | "missing";
  matchedItem: string | null;
  have: number | null;
  need: number | null;
  shortfall: number | null;
  unit: string | null;
};

/** The headline fraction: "You have 7 of 10 ingredients". */
function CoverageFraction({
  covered,
  total,
}: {
  covered: number;
  total: number;
}) {
  if (total <= 0) return null;
  return (
    <p
      className="text-base font-bold"
      style={{
        color: covered === total ? "var(--ok-text)" : "var(--text)",
      }}
    >
      You have {covered} of {total} ingredients
      {covered < total && (
        <span style={{ color: "var(--red)" }}>
          {" "}
          · {total - covered} still needed
        </span>
      )}
    </p>
  );
}

/** One ingredient's on-hand mark, beside its name in a list.
    Missing ingredients (not in the inventory, or matched but out
    of stock) get no mark at all — the list shows every ingredient,
    and only what's on hand (or short) is labelled. */
function CoverageChip({ mark }: { mark: CoverageMark }) {
  if (mark.status === "missing") return null;
  if (mark.status === "covered") {
    return (
      <span
        className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold"
        style={{
          backgroundColor: "var(--ok-bg)",
          color: "var(--ok-text)",
        }}
      >
        ✓ On hand
      </span>
    );
  }
  if (mark.status === "short") {
    return (
      <span
        className="min-w-0 rounded-full px-2 py-0.5 text-[13px] font-bold"
        style={{
          backgroundColor: "var(--amber-soft)",
          color: "var(--amber)",
        }}
      >
        Short — have {mark.have ?? 0}, need {mark.need ?? "?"}
        {mark.unit ? ` ${mark.unit}` : ""}
        {mark.matchedItem ? ` of ${mark.matchedItem}` : ""}
      </span>
    );
  }
  return null;
}

type IngredientDraft = { name: string; quantity: string; unit: string };

/**
 * A meal's ingredient list, shown in a collapsible dropdown named
 * "Ingredient list" whenever a meal is selected. Stored quantities are
 * for 2 people; the list shown scales them to `servings`. The editor
 * always edits the 2-person base amounts. `defaultExpanded` opens the
 * dropdown on first render (used by the Meal List, where the Edit button
 * already acts as the toggle).
 */
function IngredientSection({
  meal,
  servings,
  defaultExpanded = false,
}: {
  meal: Meal;
  servings: number;
  defaultExpanded?: boolean;
}) {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<IngredientDraft[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Ingredient coverage: this meal's ingredients cross-referenced
  // with the HIT List (the same getRecipeNeeds the Shopping List's
  // Recipe Needs sections are built from). Entries line up with
  // meal.ingredients by position; the name check guards the join.
  const needsQuery = useQuery({
    queryKey: ["recipe-needs"],
    queryFn: () => api.getRecipeNeeds({}),
  });
  const coverageMeal =
    needsQuery.data?.meals.find((m) => m.mealId === meal.id) ?? null;
  const markFor = (
    ing: Meal["ingredients"][number],
    idx: number,
  ): SavedCoverageEntry | null => {
    if (!coverageMeal) return null;
    const byIndex = coverageMeal.entries[idx];
    if (
      byIndex &&
      byIndex.name.trim().toLowerCase() === ing.name.trim().toLowerCase()
    ) {
      return byIndex;
    }
    return (
      coverageMeal.entries.find(
        (e) =>
          e.name.trim().toLowerCase() === ing.name.trim().toLowerCase(),
      ) ?? null
    );
  };

  // Recipe-link import: paste a recipe URL and a draft ingredient
  // list (for 2 people) is read from the page for review here.
  // Nothing is saved until "Save ingredients" is tapped, which goes
  // through the same setMealIngredients as manual edits.
  const [importUrl, setImportUrl] = useState("");
  const [importId, setImportId] = useState<number | null>(null);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [uncertainIdx, setUncertainIdx] = useState<Set<number>>(
    new Set(),
  );

  const startImport = useMutation({
    mutationFn: async (url: string) =>
      await api.previewRecipeImport({ url }),
    onSuccess: (res) => {
      if (res.started && res.importId != null) {
        setImportId(res.importId);
        setImportError(null);
        setImportNote(null);
      } else {
        setImportError(
          res.error ?? "The import couldn't start. Check the link.",
        );
      }
    },
    onError: () =>
      setImportError("The import couldn't start. Check the link."),
  });

  const importResult = useQuery({
    queryKey: ["recipe-import", importId],
    queryFn: () => api.getRecipeImport({ importId: importId ?? 0 }),
    enabled: importId != null,
    refetchInterval: (q) =>
      q.state.data?.status === "pending" ? 3000 : false,
  });

  useEffect(() => {
    if (importId == null || !importResult.data) return;
    const d = importResult.data;
    if (d.status === "done") {
      setDrafts(
        d.ingredients.map((i) => ({
          name: i.name,
          quantity: i.quantity != null ? String(i.quantity) : "",
          unit: i.unit ?? "",
        })),
      );
      setUncertainIdx(
        new Set(
          d.ingredients
            .map((ing, idx) => (ing.uncertain ? idx : -1))
            .filter((idx) => idx >= 0),
        ),
      );
      setImportNote(
        d.note
          ? `Imported from the page — ${d.note} Check the amounts over, then save.`
          : "Imported from the page — check the amounts over, then save.",
      );
      setImportId(null);
    } else if (d.status === "failed") {
      setImportError(
        d.note
          ? `That recipe page couldn't be read (${d.note}) Your ingredient list is unchanged.`
          : "That recipe page couldn't be read — your ingredient list is unchanged.",
      );
      setImportId(null);
    }
  }, [importId, importResult.data]);

  const save = useMutation({
    mutationFn: async (
      ingredients: {
        name: string;
        quantity: number | null;
        unit: string | null;
      }[],
    ) => await api.setMealIngredients({ mealId: meal.id, ingredients }),
    onSuccess: () => {
      setEditing(false);
      setError(null);
      queryClient.invalidateQueries({ queryKey: ["planner"] });
      queryClient.invalidateQueries({ queryKey: ["recipe-needs"] });
    },
    onError: () =>
      setError("Those ingredients couldn't be saved. Try again."),
  });

  const startEditing = () => {
    setDrafts(
      meal.ingredients.length > 0
        ? meal.ingredients.map((i) => ({
            name: i.name,
            quantity: i.quantity != null ? String(i.quantity) : "",
            unit: i.unit ?? "",
          }))
        : [{ name: "", quantity: "", unit: "" }],
    );
    setError(null);
    setImportUrl("");
    setImportId(null);
    setImportNote(null);
    setImportError(null);
    setUncertainIdx(new Set());
    setEditing(true);
  };

  const submit = () => {
    const parsed: {
      name: string;
      quantity: number | null;
      unit: string | null;
    }[] = [];
    for (const d of drafts) {
      const name = d.name.trim();
      if (!name) continue;
      const qText = d.quantity.trim();
      const quantity = qText === "" ? null : Number(qText);
      if (quantity != null && (Number.isNaN(quantity) || quantity <= 0)) {
        setError(
          `"${name}" needs a number for its amount — or leave the amount blank.`,
        );
        return;
      }
      parsed.push({
        name,
        quantity,
        unit: d.unit.trim() === "" ? null : d.unit.trim(),
      });
    }
    save.mutate(parsed);
  };

  const setDraft = (index: number, patch: Partial<IngredientDraft>) =>
    setDrafts((prev) =>
      prev.map((d, i) => (i === index ? { ...d, ...patch } : d)),
    );

  if (!editing) {
    return (
      <div className="mt-3 rounded-lg bg-[var(--surface-alt)] p-3">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-between gap-2 text-left text-[var(--text)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="text-sm font-semibold">
              Ingredient list · for {servings}{" "}
              {servings === 1 ? "person" : "people"}
            </span>
            {coverageMeal && coverageMeal.totalCount > 0 && (
              <span
                className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold"
                style={
                  coverageMeal.coveredCount === coverageMeal.totalCount
                    ? {
                        backgroundColor: "var(--ok-bg)",
                        color: "var(--ok-text)",
                      }
                    : {
                        backgroundColor: "var(--amber-soft)",
                        color: "var(--amber)",
                      }
                }
              >
                {coverageMeal.coveredCount}/{coverageMeal.totalCount} on
                hand
              </span>
            )}
          </span>
          <span aria-hidden="true" className="text-[var(--dim)]">
            {expanded ? "▾" : "▸"}
          </span>
        </button>
        {expanded && (
          <div className="mt-2">
            {meal.ingredients.length > 0 ? (
              <>
                {coverageMeal && (
                  <div className="mb-2">
                    <CoverageFraction
                      covered={coverageMeal.coveredCount}
                      total={coverageMeal.totalCount}
                    />
                  </div>
                )}
                <ul className="space-y-1 text-sm text-[var(--text)]">
                  {meal.ingredients.map((ing, idx) => {
                    const mark = markFor(ing, idx);
                    return (
                      <li
                        key={ing.id}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <span className="w-24 shrink-0 font-medium">
                          {ing.quantity != null
                            ? `${scaledQuantity(ing.quantity, servings)}${ing.unit ? ` ${ing.unit}` : ""}`
                            : (ing.unit ?? "")}
                        </span>
                        <span className="min-w-0 flex-1">{ing.name}</span>
                        {mark && <CoverageChip mark={mark} />}
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-xs text-[var(--dim)]">
                  Amounts are written for 2 people
                  {servings !== 2
                    ? ` and scaled up for ${servings} here.`
                    : "."}
                </p>
              </>
            ) : (
              <p className="text-sm text-[var(--dim)]">
                No ingredient list yet — add one with amounts for 2 people
                and they&apos;ll scale automatically when you cook for
                more.
              </p>
            )}
            <button
              type="button"
              onClick={startEditing}
              className="mt-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-sm font-medium text-[var(--text)]"
            >
              {meal.ingredients.length > 0
                ? "Edit ingredients"
                : "Add ingredients"}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg bg-[var(--surface-alt)] p-3 text-[var(--text)]">
      <h3 className="text-sm font-semibold">
        Ingredients for {meal.name} — amounts for 2 people
      </h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Leave the amount blank for things like &quot;to taste&quot;.
      </p>
      <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
        <label
          htmlFor={`recipe-import-${meal.id}`}
          className="text-sm font-semibold"
        >
          Import ingredients from a recipe link
        </label>
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            {...FIELDS.previewRecipeImport.url}
            id={`recipe-import-${meal.id}`}
            type="url"
            inputMode="url"
            value={importUrl}
            onChange={(e) => setImportUrl(e.target.value)}
            placeholder="Paste a recipe URL"
            className="min-w-40 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
          />
          <button
            type="button"
            disabled={
              !importUrl.trim() || startImport.isPending || importId != null
            }
            onClick={() => startImport.mutate(importUrl.trim())}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-text)] disabled:opacity-40"
          >
            {importId != null ? "Reading…" : "Import"}
          </button>
        </div>
        {importId != null && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Reading the recipe page — the draft list will appear here
            for you to check before saving.
          </p>
        )}
        {importNote && (
          <p className="mt-2 text-sm text-[var(--ok-text)]">{importNote}</p>
        )}
        {importError && (
          <p className="mt-2 text-sm text-[var(--out-text)]">
            {importError}
          </p>
        )}
      </div>
      {drafts.map((draft, i) => (
        <div key={i} className="mt-2 flex flex-wrap gap-2">
          <input
            {...FIELDS.setMealIngredients.ingredients.quantity}
            aria-label={`Ingredient ${i + 1} amount`}
            value={draft.quantity}
            onChange={(e) => setDraft(i, { quantity: e.target.value })}
            placeholder="Amount"
            inputMode="decimal"
            className="w-24 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
          />
          <input
            {...FIELDS.setMealIngredients.ingredients.unit}
            aria-label={`Ingredient ${i + 1} unit`}
            value={draft.unit}
            onChange={(e) => setDraft(i, { unit: e.target.value })}
            placeholder="Unit (cups, tbsp…)"
            className="w-32 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
          />
          <input
            {...FIELDS.setMealIngredients.ingredients.name}
            aria-label={`Ingredient ${i + 1} name`}
            value={draft.name}
            onChange={(e) => setDraft(i, { name: e.target.value })}
            placeholder="Ingredient"
            className="min-w-40 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
          />
          <button
            type="button"
            aria-label={`Remove ingredient ${i + 1}`}
            onClick={() =>
              setDrafts((prev) => prev.filter((_, j) => j !== i))
            }
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 font-medium text-[var(--dim)]"
          >
            ✕
          </button>
          {uncertainIdx.has(i) && (
            <span className="w-full text-xs font-medium text-[var(--amber)]">
              Amount couldn&rsquo;t be determined from the page — check
              it before saving.
            </span>
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          setDrafts((prev) => [...prev, { name: "", quantity: "", unit: "" }])
        }
        className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium text-[var(--text)]"
      >
        Add another ingredient
      </button>
      {error && <p className="mt-2 text-sm text-[var(--out-text)]">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={save.isPending}
          onClick={submit}
          className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-text)] disabled:opacity-40"
        >
          Save ingredients
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function NoteEditor({ meal }: { meal: Meal }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(meal.note ?? "");
  const save = useMutation({
    mutationFn: async () =>
      await api.updateMealNote({ mealId: meal.id, note: draft }),
    onSuccess: () => {
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ["planner"] });
    },
  });

  if (!editing) {
    return (
      <div className="mt-3 rounded-lg bg-[var(--surface-alt)] p-3 text-[var(--text)]">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Recipe note</h3>
          <button
            type="button"
            onClick={() => {
              setDraft(meal.note ?? "");
              setEditing(true);
            }}
            className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-sm font-medium"
          >
            {meal.note ? "Edit note" : "Add note"}
          </button>
        </div>
        {meal.note ? (
          <p className="mt-1 text-sm whitespace-pre-wrap">{meal.note}</p>
        ) : (
          <p className="mt-1 text-sm text-[var(--dim)]">No notes yet</p>
        )}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg bg-[var(--surface-alt)] p-3 text-[var(--text)]">
      <label htmlFor={`note-${meal.id}`} className="text-sm font-semibold">
        Recipe note for {meal.name}
      </label>
      <textarea
        {...FIELDS.updateMealNote.note}
        id={`note-${meal.id}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={5}
        placeholder="Ingredients, quantities, anything to grab at the store…"
        className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-sm text-[var(--text)]"
      />
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => save.mutate()}
          className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-text)] disabled:opacity-40"
        >
          Save note
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * The boiling-pot loading indicator shown while an uploaded recipe
 * file is being scanned for ingredients: an SVG pot with three
 * steam wisps looping up and fading (staggered via pot-steam-2/3)
 * and a lid that rattles in a short bounce loop. Pure CSS animation
 * (theme.css: pot-steam / pot-lid), switched off under
 * prefers-reduced-motion.
 */
function BoilingPot() {
  return (
    <span
      role="img"
      aria-label="A pot boiling"
      className="inline-block shrink-0"
    >
      <svg width="76" height="72" viewBox="0 0 76 72" aria-hidden="true">
        {/* steam wisps */}
        <g
          fill="none"
          stroke="var(--dim)"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.8"
        >
          <path
            className="pot-steam"
            d="M26 26c-2.5-3 2.5-4.5 0-7.5"
          />
          <path
            className="pot-steam pot-steam-2"
            d="M38 27c-2.5-3 2.5-4.5 0-7.5"
          />
          <path
            className="pot-steam pot-steam-3"
            d="M50 26c-2.5-3 2.5-4.5 0-7.5"
          />
        </g>
        {/* lid (handle + dome) — bounces as the pot boils */}
        <g className="pot-lid">
          <circle cx="38" cy="26" r="2.6" fill="var(--dim)" />
          <path
            d="M18 33a20 7 0 0 1 40 0z"
            fill="var(--surface-alt)"
            stroke="var(--dim)"
            strokeWidth="2"
          />
        </g>
        {/* pot body + side handles */}
        <path
          d="M10 36h6M60 36h6"
          stroke="var(--dim)"
          strokeWidth="3.4"
          strokeLinecap="round"
        />
        <path
          d="M16 35h44l-3.4 27a6 6 0 0 1-6 5.2H25.4a6 6 0 0 1-6-5.2z"
          fill="var(--accent-soft)"
          stroke="var(--accent)"
          strokeWidth="2.4"
        />
        <path
          d="M21 45h34"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.45"
        />
      </svg>
    </span>
  );
}

/**
 * The stages of a link-recipe read, with the share of the bar
 * each stage fills. The read itself (a background task opening
 * the page and extracting the recipe) reports no progress
 * events — the poll only ever says pending / done / failed — so
 * the bar advances through the pipeline's stages by elapsed
 * time and holds below full until the read actually lands; the
 * recipe itself then replaces the bar.
 */
function recipeReadStage(elapsedMs: number): {
  pct: number;
  stage: string;
} {
  const s = elapsedMs / 1000;
  if (s < 5) {
    return {
      pct: Math.round(4 + (s / 5) * 26),
      stage: "Opening the recipe page…",
    };
  }
  if (s < 15) {
    return {
      pct: Math.round(30 + ((s - 5) / 10) * 32),
      stage: "Reading the ingredients…",
    };
  }
  if (s < 40) {
    return {
      pct: Math.round(62 + ((s - 15) / 25) * 26),
      stage: "Reading the method…",
    };
  }
  return {
    pct: Math.min(95, 88 + Math.floor((s - 40) / 5)),
    stage: "Still reading — this page is taking a little longer…",
  };
}

/**
 * The ONLY thing shown while a recipe from a link is being
 * read: a progress bar filling through the read's stages, with
 * the current stage named under it. No recipe content — real or
 * placeholder — appears alongside it; the read recipe replaces
 * it whole when the read lands. Used by the Scan recipe link
 * intake and the Recipe generator's web recipe load.
 */
function RecipeReadProgress({ heading }: { heading: string }) {
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(
      () => setElapsedMs(Date.now() - started),
      250,
    );
    return () => clearInterval(timer);
  }, []);
  const { pct, stage } = recipeReadStage(elapsedMs);
  return (
    <div
      role="status"
      className="mt-4 rounded-lg bg-[var(--surface-alt)] p-4"
    >
      <p className="text-sm font-medium text-[var(--text)]">
        {heading}
      </p>
      <div
        role="progressbar"
        aria-label="Recipe reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="mt-3 h-2.5 w-full overflow-hidden rounded-full"
        style={{ backgroundColor: "var(--surface)" }}
      >
        <div
          className="recipe-read-fill h-full rounded-full"
          style={{
            width: `${pct}%`,
            backgroundColor: "var(--accent)",
          }}
        />
      </div>
      <p className="mt-2 text-sm text-[var(--dim)]">{stage}</p>
    </div>
  );
}

/** File types the recipe file scan can read. */
const RECIPE_FILE_ACCEPT =
  "image/jpeg,image/png,application/pdf,text/plain,.jpg,.jpeg,.png,.pdf,.txt";

/**
 * Prepare an uploaded recipe file for the scan: photos are
 * downscaled to a ~2000px long edge and re-encoded as JPEG (phone
 * photos are several megabytes; the reader needs the writing
 * legible, not the pixels), PDFs and text files go as-is. Falls
 * back to the original file whenever the resize fails.
 */
async function prepareRecipeFile(
  file: File,
): Promise<{ dataBase64: string; mimeType: string }> {
  if (!file.type.startsWith("image/")) {
    return await fileToBase64(file);
  }
  try {
    const bitmap = await createImageBitmap(file);
    const MAX_EDGE = 2000;
    const scale = Math.min(
      1,
      MAX_EDGE / Math.max(bitmap.width, bitmap.height),
    );
    if (scale >= 1 && file.type === "image/jpeg") {
      bitmap.close();
      return await fileToBase64(file);
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) throw new Error("no 2d context");
    ctx2d.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob) throw new Error("encode failed");
    return await fileToBase64(blob);
  } catch {
    return await fileToBase64(file);
  }
}

/**
 * Scan recipe: two intakes into the same review. (a) Paste a recipe
 * link — the page's ingredient list is read by the same background
 * import the ingredient editor uses (previewRecipeImport →
 * saveRecipeImport); while the link is being read, the only
 * thing shown is a progress bar filling through the read's
 * stages (RecipeReadProgress) — no recipe content appears
 * until the read lands. (b) Upload a file — a photo of a recipe or a
 * recipe document (PDF / text) — startRecipeFileImport stores it
 * and a background reader extracts the ingredients from the file
 * itself, handing back through the same saveRecipeImport; while
 * the file is being scanned a boiling-pot indicator stands in for
 * a spinner, and a file that can't be read (or holds no recipe)
 * gets a modal pop-up rather than a quiet note. Either way the
 * draft is shown here for review — nothing is saved until "Save
 * to Meal List" is tapped. While the
 * draft is reviewed, its ingredients are cross-referenced with the
 * HIT List live (getIngredientCoverage): the fraction of ingredients
 * on hand, and a covered / short / missing mark per row. Saving
 * goes through addRecipeToMealTypes, which never doubles a name
 * already filed under the same meal type; the saved meal's still-needed
 * ingredients then appear on the Shopping List in the "Recipe
 * Needs" section under the meal's name, like any other meal's.
 */
export function ScanRecipePanel({ onSaved }: { onSaved: () => void }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  // "link" = paste a recipe URL (the original intake); "file" =
  // upload a recipe photo / document to be scanned.
  const [mode, setMode] = useState<"link" | "file">("link");
  // Where the import currently being polled came from — a failed
  // FILE scan gets the pop-up; a failed link keeps its inline note.
  const [importSource, setImportSource] = useState<"link" | "file">(
    "link",
  );
  const [importId, setImportId] = useState<number | null>(null);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  // Unreadable-file pop-up: the plain-words message, or null.
  const [filePopup, setFilePopup] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileBusy, setFileBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [drafts, setDrafts] = useState<IngredientDraft[] | null>(null);
  const [uncertainIdx, setUncertainIdx] = useState<Set<number>>(
    new Set(),
  );
  const [name, setName] = useState("");
  // Scanned recipes save with no protein groups (their ingredients
  // carry the recipe) and can now be filed under several meal
  // types at once via "Add to multiple meals".
  const [mealTypes, setMealTypes] = useState<MealType[]>(["dinner"]);
  const [multiMeal, setMultiMeal] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);

  const startImport = useMutation({
    mutationFn: async (u: string) => await api.previewRecipeImport({ url: u }),
    onSuccess: (res) => {
      if (res.started && res.importId != null) {
        setImportSource("link");
        setImportId(res.importId);
        setImportError(null);
        setImportNote(null);
        setSavedName(null);
      } else {
        setImportError(
          res.error ?? "The import couldn't start. Check the link.",
        );
      }
    },
    onError: () =>
      setImportError("The import couldn't start. Check the link."),
  });

  const startFileScan = useMutation({
    mutationFn: async (file: File) => {
      const prepared = await prepareRecipeFile(file);
      return await api.startRecipeFileImport({
        file: { ...prepared, fileName: file.name },
      });
    },
    onSuccess: (res, file) => {
      setFileBusy(false);
      if (res.started && res.importId != null) {
        setImportSource("file");
        setImportId(res.importId);
        setImportError(null);
        setImportNote(null);
        setSavedName(null);
      } else {
        // Rejected up front (unsupported type, empty, unreadable
        // bytes) — the pop-up, in plain words.
        setFilePopup(
          res.error ??
            `“${file.name}” couldn't be read. Try a clearer photo of the recipe, or a PDF or text file.`,
        );
        setFileName(null);
      }
    },
    onError: (_err, file) => {
      setFileBusy(false);
      setFilePopup(
        `“${file.name}” couldn't be read. Try a clearer photo of the recipe, or a PDF or text file.`,
      );
      setFileName(null);
    },
  });

  const onFileChosen = (file: File | null) => {
    if (!file) return;
    setFileName(file.name);
    setFilePopup(null);
    setFileBusy(true);
    startFileScan.mutate(file);
  };

  const importResult = useQuery({
    queryKey: ["recipe-import", importId],
    queryFn: () => api.getRecipeImport({ importId: importId ?? 0 }),
    enabled: importId != null,
    refetchInterval: (q) =>
      q.state.data?.status === "pending" ? 3000 : false,
  });

  useEffect(() => {
    if (importId == null || !importResult.data) return;
    const d = importResult.data;
    const fromFile = importSource === "file";
    if (d.status === "done" && !(fromFile && d.ingredients.length === 0)) {
      setDrafts(
        d.ingredients.map((i) => ({
          name: i.name,
          quantity: i.quantity != null ? String(i.quantity) : "",
          unit: i.unit ?? "",
        })),
      );
      setUncertainIdx(
        new Set(
          d.ingredients
            .map((ing, idx) => (ing.uncertain ? idx : -1))
            .filter((idx) => idx >= 0),
        ),
      );
      setImportNote(
        fromFile
          ? d.note
            ? `Read from your file — ${d.note} Check the list over, name the recipe, then save it.`
            : "Read from your file — check the list over, name the recipe, then save it."
          : d.note
            ? `Read from the page — ${d.note} Check the list over, name the recipe, then save it.`
            : "Read from the page — check the list over, name the recipe, then save it.",
      );
      setImportId(null);
    } else if (d.status === "done" || d.status === "failed") {
      // A finished file scan with nothing in it is a failed read,
      // same as an outright failure: the pop-up explains, in plain
      // words, and offers another try. Link failures keep the
      // panel's inline note.
      if (fromFile) {
        setFilePopup(
          d.status === "done"
            ? "No recipe ingredients were found in that file. If it's a photo, try a clearer, straight-on shot of the recipe; otherwise try a PDF or text file of the recipe instead."
            : d.note
              ? `That file couldn't be read — ${d.note} Try a clearer photo of the recipe, or a PDF or text file.`
              : "That file couldn't be read. Try a clearer photo of the recipe, or a PDF or text file.",
        );
        setFileName(null);
      } else {
        setImportError(
          d.note
            ? `That recipe page couldn't be read (${d.note})`
            : "That recipe page couldn't be read.",
        );
      }
      setImportId(null);
    }
  }, [importId, importResult.data, importSource]);

  // Draft rows with a name, parsed for coverage and saving; each
  // keeps its draft-row index so coverage marks line up with the
  // editor rows (blank rows in between are skipped).
  const parsed = (drafts ?? [])
    .map((d, draftIndex) => {
      const qText = d.quantity.trim();
      const q = qText === "" ? null : Number(qText);
      return {
        draftIndex,
        name: d.name.trim(),
        quantity:
          q != null && !Number.isNaN(q) && q > 0 ? q : null,
        unit: d.unit.trim() === "" ? null : d.unit.trim(),
      };
    })
    .filter((d) => d.name.length > 0);
  const parsedKey = JSON.stringify(
    parsed.map(({ name: n, quantity, unit }) => ({
      name: n,
      quantity,
      unit,
    })),
  );
  const coverage = useQuery({
    queryKey: ["ingredient-coverage", parsedKey],
    queryFn: () =>
      api.getIngredientCoverage({
        ingredients: parsed.map(({ name: n, quantity, unit }) => ({
          name: n,
          quantity,
          unit,
        })),
      }),
    enabled: parsed.length > 0,
  });
  const markByDraftIndex = new Map<number, CoverageMark>();
  coverage.data?.entries.forEach((entry, i) => {
    const p = parsed[i];
    if (p) markByDraftIndex.set(p.draftIndex, entry);
  });

  const saveMeal = useMutation({
    mutationFn: async () =>
      await api.addRecipeToMealTypes({
        name: name.trim(),
        mealTypes,
        groups: [],
        ingredients: parsed.map(({ name: n, quantity, unit }) => ({
          name: n,
          quantity,
          unit,
        })),
      }),
    onSuccess: (res) => {
      if (res.ids.length === 0) {
        setSaveError(
          "That recipe is already on your Meal List for the meal(s) you picked — nothing new was saved.",
        );
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["planner"] });
      queryClient.invalidateQueries({ queryKey: ["recipe-needs"] });
      setSavedName(name.trim());
      setDrafts(null);
      setName("");
      setMealTypes(["dinner"]);
      setMultiMeal(false);
      setUrl("");
      setFileName(null);
      setImportNote(null);
      setSaveError(null);
      onSaved();
    },
    onError: () =>
      setSaveError("That recipe couldn't be saved. Try again."),
  });

  const toggleScannedMealType = (t: MealType) => {
    if (!multiMeal) {
      setMealTypes([t]);
      return;
    }
    setMealTypes((prev) =>
      prev.includes(t)
        ? prev.length > 1
          ? prev.filter((x) => x !== t)
          : prev
        : [...prev, t],
    );
  };

  const submitSave = () => {
    for (const d of drafts ?? []) {
      if (!d.name.trim()) continue;
      const qText = d.quantity.trim();
      if (qText === "") continue;
      const q = Number(qText);
      if (Number.isNaN(q) || q <= 0) {
        setSaveError(
          `"${d.name.trim()}" needs a number for its amount — or leave the amount blank.`,
        );
        return;
      }
    }
    setSaveError(null);
    saveMeal.mutate();
  };

  const setDraft = (index: number, patch: Partial<IngredientDraft>) =>
    setDrafts((prev) =>
      prev
        ? prev.map((d, i) => (i === index ? { ...d, ...patch } : d))
        : prev,
    );

  return (
    <section
      aria-label="Scan recipe"
      className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--text)]"
    >
      <h2 className="flex items-center gap-1.5 text-xl font-semibold">
        Scan recipe
        <InfoButton ariaLabel="About scanning a recipe">
          <InfoText>
            Paste a link to a recipe, or upload a file — a
            photo of a recipe card or cookbook page, or a
            recipe document. Its ingredients are read and
            checked against the HIT List as you review them.
            When you save the recipe, anything still needed
            shows up on the Shopping List in the Recipe Needs
            section, under the recipe&rsquo;s name, with prices
            checked for you.
          </InfoText>
        </InfoButton>
      </h2>
      <div
        role="group"
        aria-label="Recipe source"
        className="mt-3 flex rounded-full p-1"
        style={{ backgroundColor: "var(--surface-alt)" }}
      >
        {(
          [
            { id: "link", label: "Paste a link" },
            { id: "file", label: "Upload a file" },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={mode === m.id}
            onClick={() => setMode(m.id)}
            className="min-w-0 flex-1 rounded-full px-2 py-1.5 text-sm font-bold"
            style={
              mode === m.id
                ? {
                    backgroundColor: "var(--accent)",
                    color: "var(--accent-text)",
                  }
                : { color: "var(--dim)" }
            }
          >
            {m.label}
          </button>
        ))}
      </div>
      {mode === "link" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            {...FIELDS.previewRecipeImport.url}
            type="url"
            inputMode="url"
            aria-label="Recipe link"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Paste a recipe URL"
            className="min-w-40 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
          />
          <button
            type="button"
            disabled={!url.trim() || startImport.isPending || importId != null}
            onClick={() => startImport.mutate(url.trim())}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-text)] disabled:opacity-40"
          >
            {importId != null && importSource === "link"
              ? "Reading…"
              : "Read recipe"}
          </button>
        </div>
      )}
      {mode === "file" && (
        <div className="mt-3">
          <input
            ref={fileInputRef}
            type="file"
            accept={RECIPE_FILE_ACCEPT}
            aria-label="Recipe file"
            className="hidden"
            onChange={(e) => {
              onFileChosen(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={fileBusy || importId != null}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-text)] disabled:opacity-40"
            >
              {fileName ? "Choose a different file" : "Choose a file"}
            </button>
            {fileName && (
              <span className="min-w-0 truncate text-sm text-[var(--dim)]">
                {fileName}
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-[var(--dim)]">
            A photo of the recipe (JPEG or PNG), a PDF, or a plain
            text file.
          </p>
        </div>
      )}
      {importId != null && importSource === "link" && (
        <RecipeReadProgress
          key={importId}
          heading="Reading the recipe page…"
        />
      )}
      {(fileBusy || (importId != null && importSource === "file")) && (
        <div
          role="status"
          className="mt-3 flex items-center gap-3"
        >
          <BoilingPot />
          <p className="text-sm text-[var(--dim)]">
            Scanning {fileName ? `“${fileName}”` : "your file"} for
            ingredients — the list will appear here for you to check
            before anything is saved.
          </p>
        </div>
      )}
      {filePopup != null && (
        <TopPopupShell onBackdropClick={() => setFilePopup(null)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="recipe-file-popup-title"
            aria-describedby="recipe-file-popup-body"
            className="w-full max-w-sm rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--text)] shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="recipe-file-popup-title"
              className="text-lg font-semibold"
            >
              That file couldn&rsquo;t be read
            </h3>
            <p
              id="recipe-file-popup-body"
              className="mt-1.5 text-sm text-[var(--dim)]"
            >
              {filePopup}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setFilePopup(null);
                  fileInputRef.current?.click();
                }}
                className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-text)]"
              >
                Try another file
              </button>
              <button
                type="button"
                onClick={() => setFilePopup(null)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
              >
                Dismiss
              </button>
            </div>
          </div>
        </TopPopupShell>
      )}
      {importNote && (
        <p className="mt-2 text-sm text-[var(--ok-text)]">{importNote}</p>
      )}
      {importError && (
        <p className="mt-2 text-sm text-[var(--out-text)]">{importError}</p>
      )}
      {savedName && (
        <p className="mt-2 text-sm text-[var(--ok-text)]">
          “{savedName}” is on the Meal List now — pick it any day.
          Anything it still needs is on the Shopping List in the
          Recipe Needs section, under “{savedName}”.
        </p>
      )}
      {drafts && (
        <div className="mt-3">
          {coverage.data ? (
            <CoverageFraction
              covered={coverage.data.coveredCount}
              total={coverage.data.totalCount}
            />
          ) : (
            parsed.length > 0 && (
              <p className="text-sm text-[var(--dim)]">
                Checking these against the HIT List…
              </p>
            )
          )}
          <p className="mt-1 text-xs text-[var(--dim)]">
            Amounts are for 2 people, the planner&rsquo;s convention.
          </p>
          {drafts.map((draft, i) => {
            const mark = markByDraftIndex.get(i) ?? null;
            return (
              <div key={i} className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  {...FIELDS.addMealWithIngredients.ingredients.quantity}
                  aria-label={`Scanned ingredient ${i + 1} amount`}
                  value={draft.quantity}
                  onChange={(e) => setDraft(i, { quantity: e.target.value })}
                  placeholder="Amount"
                  inputMode="decimal"
                  className="w-24 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
                />
                <input
                  {...FIELDS.addMealWithIngredients.ingredients.unit}
                  aria-label={`Scanned ingredient ${i + 1} unit`}
                  value={draft.unit}
                  onChange={(e) => setDraft(i, { unit: e.target.value })}
                  placeholder="Unit (cups, tbsp…)"
                  className="w-32 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
                />
                <input
                  {...FIELDS.addMealWithIngredients.ingredients.name}
                  aria-label={`Scanned ingredient ${i + 1} name`}
                  value={draft.name}
                  onChange={(e) => setDraft(i, { name: e.target.value })}
                  placeholder="Ingredient"
                  className="min-w-40 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
                />
                <button
                  type="button"
                  aria-label={`Remove scanned ingredient ${i + 1}`}
                  onClick={() =>
                    setDrafts((prev) =>
                      prev ? prev.filter((_, j) => j !== i) : prev,
                    )
                  }
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 font-medium text-[var(--dim)]"
                >
                  ✕
                </button>
                {mark && <CoverageChip mark={mark} />}
                {uncertainIdx.has(i) && (
                  <span className="w-full text-xs font-medium text-[var(--amber)]">
                    Amount couldn&rsquo;t be determined from the page —
                    check it before saving.
                  </span>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() =>
              setDrafts((prev) =>
                prev
                  ? [...prev, { name: "", quantity: "", unit: "" }]
                  : prev,
              )
            }
            className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium text-[var(--text)]"
          >
            Add another ingredient
          </button>
          <div className="mt-4">
            <label
              htmlFor="scan-recipe-name"
              className="text-sm font-semibold"
            >
              Recipe name
            </label>
            <input
              {...FIELDS.addMealWithIngredients.name}
              id="scan-recipe-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Chicken tikka masala"
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
            />
          </div>
          <p className="mt-3 text-sm font-medium text-[var(--dim)]">
            Which meal is this?
          </p>
          {multiMeal && (
            <p className="text-sm text-[var(--dim)]">
              Tap every meal this recipe belongs to — it will be saved
              to each one.
            </p>
          )}
          <div
            role="group"
            aria-label="Scanned recipe meal type"
            className="mt-1.5 flex flex-wrap gap-2"
          >
            {MEAL_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={mealTypes.includes(t.id)}
                onClick={() => toggleScannedMealType(t.id)}
                className={`rounded-full px-4 py-2 text-sm font-medium ${
                  mealTypes.includes(t.id)
                    ? "bg-[var(--accent)] text-[var(--accent-text)]"
                    : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={multiMeal}
            onClick={() => {
              setMultiMeal((on) => {
                if (on && mealTypes.length > 1) {
                  setMealTypes((prev) =>
                    prev.length > 0 ? [prev[0]!] : ["dinner"],
                  );
                }
                return !on;
              });
            }}
            className={`mt-2 rounded-lg px-3 py-1.5 text-sm font-medium ${
              multiMeal
                ? "bg-[var(--accent)] text-[var(--accent-text)]"
                : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            Add to multiple meals
          </button>
          {multiMeal && mealTypes.length > 1 && (
            <p className="mt-1.5 text-sm text-[var(--dim)]">
              This recipe will be saved to{" "}
              {mealTypes.map((t) => mealTypeLabel(t).toLowerCase()).join(" and ")}
              .
            </p>
          )}
          {saveError && (
            <p className="mt-2 text-sm text-[var(--out-text)]">
              {saveError}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={
                !name.trim() || parsed.length === 0 || saveMeal.isPending
              }
              onClick={submitSave}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-text)] disabled:opacity-40"
            >
              {saveMeal.isPending
                ? "Saving…"
                : mealTypes.length > 1
                  ? `Save to ${mealTypes.length} meals`
                  : "Save to Meal List"}
            </button>
            <button
              type="button"
              onClick={() => {
                setDrafts(null);
                setImportNote(null);
                setSaveError(null);
              }}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
            >
              Discard
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Recipe generator: pick how many people and which meal, then
 * generate from the reserve library (RecipeLibrarySearch below).
 * The panel's Generate button serves from the held reserve —
 * 5 recipes per meal type × protein, plus the vegetarian pools
 * and the fixed Ground Bison web reserve — round-robin: a
 * recipe added to the Meal List leaves the generator
 * completely, generating past one sends it to the back of the
 * rotation, and a second pass removes it for good.
 *
 * This panel used to run a second generator of its own on top
 * of the reserve: the curated link-recipe table behind
 * generateRecipe (2 recipes per protein — RecipeTin Eats /
 * BBC Good Food / Allrecipes) with an inventory-built template
 * recipe underneath. That was the button Derek pressed, and it
 * cycled the same two recipes per protein forever — for Ground
 * Bison, Grilled Bison Burgers ↔ Bison and Brown Rice Stuffed
 * Peppers — and never consulted the Meal List, so recipes
 * already saved (the Chicken Adobo, the Stuffed Peppers) kept
 * coming back, while the reserve underneath was never served
 * from at all (Derek's report, 2026-11-26; fix 2026-11-27).
 * The panel now holds ONE generator: the reserve. The
 * generateRecipe action and its table stay on the server as
 * seed data only — nothing in the panel calls them anymore.
 *
 * Since 2026-11-27 the panel lives on the Shopping List tab
 * (Derek): the Generate recipe button beside the By section /
 * By store sorter there opens it. (The Meal List itself moved
 * to HIT Settings the same day, keeping its Add and Scan
 * buttons there.) The component stays defined here
 * with the reserve machinery it shares (RecipeLibrarySearch
 * and the food classifier below) and is exported for
 * ShoppingTab to render.
 */
export function RecipeGenerator({
  onMealSaved,
}: {
  onMealSaved: () => void;
}) {
  const [mealType, setMealType] = useState<MealType>("dinner");
  const [servings, setServings] = useState(2);

  return (
    <section
      aria-label="Recipe generator"
      className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--text)]"
    >
      <h2 className="flex items-center gap-1.5 text-xl font-semibold">
        Recipe generator
        <InfoButton ariaLabel="About the recipe generator">
          <InfoText>
            Pick how many people you&rsquo;re cooking for and
            which meal it is, then generate — the recipe comes
            from the reserve the generator holds for that
            protein, and never one that&rsquo;s already on your
            Meal List.
          </InfoText>
        </InfoButton>
      </h2>

      <div className="mt-4 flex items-center gap-3">
        <span className="text-sm font-medium text-[var(--dim)]">
          Cooking for
        </span>
        <ServingsStepper value={servings} onChange={setServings} />
      </div>

      <p className="mt-4 text-sm font-medium text-[var(--dim)]">
        Which meal is this?
      </p>
      <div
        role="group"
        aria-label="Generator meal type"
        className="mt-1.5 flex flex-wrap gap-2"
      >
        {MEAL_TYPES.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={mealType === t.id}
            onClick={() => setMealType(t.id)}
            className={`rounded-full px-4 py-2 text-sm font-medium ${
              mealType === t.id
                ? "bg-[var(--accent)] text-[var(--accent-text)]"
                : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <RecipeLibrarySearch
        mealType={mealType}
        servings={servings}
        onMealSaved={onMealSaved}
      />
    </section>
  );
}

// ---- Food vs non-food inventory (quick picks) ---------------------
//
// The library's inventory side offers FOOD only — a Swiffer pad
// is not an ingredient (Derek, 2026-11-25). Whether an item is
// food is decided from its HIT List category, with the item's own
// name as the tiebreak, and the benefit of the doubt always goes
// against food: a category that plainly names a non-food area
// (cleaning, laundry, pet supplies, bathroom / personal care,
// outdoors, …) excludes everything in it; a category that plainly
// names a food area (pantry, freezer, produce, cooking, …)
// includes its items, unless the item's own name plainly names a
// supply or tool (bags, foil, wrap, filters, soap, …); and a
// category that says neither (Misc., Other) is decided by the
// item's name alone — a plainly food name counts, anything
// genuinely unclear is left out. Free text entry is NOT filtered:
// the user can still type any item they want. The server carries
// the same rule for coverage matching (hitItemIsFood in
// server/src/actions.ts) — keep the two in step.

const NON_FOOD_CATEGORY_RE =
  /clean|laundry|detergent|household supplies|\bpets?\b|bath|personal care|hygiene|toiletr|beauty|cosmetic|outdoor|garden|yard|hardware|automotive|office supplies/;
const FOOD_CATEGORY_RE =
  /food|grocer|pantry|freezer|frozen|fridge|refrigerat|dairy|produce|fruit|vegetab|\bveg\b|meat|seafood|protein|bakery|baking|bread|cooking|spice|herb|condiment|sauce|snack|beverage|drink|canned|breakfast|cereal|deli/;
const NON_FOOD_ITEM_RE =
  /swiffer|cleaner|cleaning|detergent|disinfect|bleach|\bsoap\b|garbage|trash|\bbags?\b|\bfoil\b|saran|cling|parchment|paper towel|toilet paper|napkin|tissue|sponge|scrub|dishwasher|\bfilters?\b|batter(?:y|ies)|\bbulb\b|poop|litter|\bpee pads?\b|deodor|shampoo|toothpaste|toothbrush|mouth ?wash|lotion|sunscreen|air freshener|wallflower/;
const FOOD_ITEM_RE =
  /chicken|beef|pork|lamb|turkey|bacon|sausage|\bham\b|fish|salmon|tuna|shrimp|\beggs?\b|milk|cheese|butter|cream|yogurt|rice|pasta|noodle|bread|flour|sugar|\bsalt\b|pepper|\boil\b|sauce|fruit|apple|banana|potato|onion|garlic|tomato|carrot|\bbeans?\b|lentil|oat|cereal|coffee|\btea\b|juice|honey|\bjam\b|peanut|almond|walnut|dumpling|bison|hemp|protein powder/;

/** True when a HIT List item counts as food for recipe purposes. */
function hitItemIsFood(category: string, item: string): boolean {
  const cat = category.trim().toLowerCase();
  const name = item.trim().toLowerCase();
  if (NON_FOOD_CATEGORY_RE.test(cat)) return false;
  if (NON_FOOD_ITEM_RE.test(name)) return false;
  if (FOOD_CATEGORY_RE.test(cat)) return true;
  return FOOD_ITEM_RE.test(name);
}

type LibraryRecipe =
  ApiResponse<typeof api, "serveReserveRecipe">["recipe"];
type ReservePool =
  ApiResponse<typeof api, "getRecipeReserves">["pools"][number];
type FoodRestriction = "none" | "dairy-free" | "vegetarian" | "vegan";

const FOOD_RESTRICTION_OPTIONS: { id: FoodRestriction; label: string }[] = [
  { id: "none", label: "None" },
  { id: "dairy-free", label: "Dairy-free" },
  { id: "vegetarian", label: "Vegetarian" },
  { id: "vegan", label: "Vegan" },
];

/**
 * Recipe library (TheMealDB) — the reserve model (Derek,
 * 2026-11-25). The generator holds a mini library: a reserve of
 * 5 recipes for each meal type × each protein option in the
 * inventory, plus 5 vegetarian recipes per meal type, built and
 * topped up automatically server-side (ensureRecipeReserves runs
 * when this panel mounts). Generate serves ONE recipe from the
 * chosen meal type + protein's reserve, round-robin. Adding it
 * to the Meal List removes it from the generator completely —
 * the save records the library's own recipe id on the meal and
 * pickReserveRecipe clears it from every reserve — and the pool
 * tops back up to 5 with a fresh recipe. Generating past a
 * served recipe sends it to the back of the rotation for one
 * more round; served and passed a second time, it's removed
 * for good and replaced. A recipe already on the Meal List is
 * never served or held (id match, with a normalised name match
 * as the backstop for copies saved another way).
 *
 * Food restrictions & allergies (also Derek, 2026-11-25): the
 * household's restriction (None / Dairy-free / Vegetarian /
 * Vegan) and free-text allergies are set here and persisted
 * (setRecipePreferences). The server checks every served
 * recipe's ingredient list against them: reserve recipes that
 * violate them are skipped, a vegetarian / vegan restriction
 * serves from the vegetarian reserve, and when nothing held
 * fits the generator searches the library with the same
 * limitations. Both are optional — with nothing chosen,
 * generation runs exactly as before.
 */
/**
 * The ⓘ beside the "Recipe library" heading (Derek, 2026-11-27):
 * all the explanatory text that used to sit under the heading —
 * how the reserve works, and the note that the food
 * restrictions and allergies are optional — lives in this
 * popup now, so the panel shows just the heading and the
 * controls. The text runs well past two rows, so under the
 * app-wide row rule (popupHooks.ts) it is hold-to-show.
 */
function RecipeLibraryInfoButton() {
  const hold = useHoldInfo();
  return (
    <span
      data-hold-info-root=""
      className="relative inline-flex shrink-0 items-center"
    >
      {hold.visible && (
        <span
          ref={hold.popupRef}
          role="tooltip"
          className="info-popover pointer-events-none absolute bottom-full left-0 z-50 mb-1 w-72 max-w-[calc(100vw-2rem)] rounded-lg border px-2.5 py-1.5 text-left shadow-lg"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            borderColor: "var(--border)",
            fontSize: 13,
            boxShadow: "var(--popup-shadow)",
            opacity: hold.fading ? 0 : 1,
            transition: "opacity 0.7s ease",
          }}
        >
          <span className="block">
            The generator keeps a reserve of 5 recipes for each
            meal and protein, ready to serve from. Pick a
            protein — or several together, like bacon with
            chicken breast and eggs — tap Generate, and one
            recipe comes up: with several picked, the recipe
            uses them all. Add it to your Meal List and it
            leaves the generator for good; generate past it
            twice and it&rsquo;s out too.
          </span>
          <span className="mt-1.5 block">
            The food restrictions and allergies are both
            optional — with nothing chosen, the generator serves
            any recipe in the reserve.
          </span>
        </span>
      )}
      <button
        type="button"
        aria-label="About the recipe library"
        {...hold.buttonProps}
        className="hit24 inline-flex shrink-0 items-center justify-center rounded-full leading-none"
        style={{
          width: 18,
          height: 18,
          // Overrides the global 3rem button minimum in
          // theme.css so the button stays small and quiet
          // beside the heading; the .hit24 overlay grows the
          // tappable area to 48×48 without changing the layout.
          minHeight: 18,
          padding: 0,
          fontSize: 13,
          color: "var(--dim)",
          backgroundColor: "transparent",
          ...INFO_BUTTON_STYLE,
        }}
      >
        ⓘ
      </button>
    </span>
  );
}

function RecipeLibrarySearch({
  mealType,
  servings,
  onMealSaved,
}: {
  mealType: MealType;
  servings: number;
  onMealSaved: () => void;
}) {
  const queryClient = useQueryClient();
  // The picked proteins (Derek, 2026-11-27): any number can be
  // picked together — bacon plus chicken breast plus eggs —
  // and Generate serves a recipe that uses them all. One pick
  // is the single-protein serve the generator has always done.
  const [items, setItems] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [served, setServed] = useState<LibraryRecipe>(null);
  const [servedFor, setServedFor] = useState<{
    mealType: MealType;
    item: string;
    items: string[];
  } | null>(null);
  const [serveNote, setServeNote] = useState<string | null>(null);
  // A web-sourced reserve recipe (Ground Bison) whose source
  // page is still being read: the serve reports "reading" with
  // the load to poll, and the panel re-serves when the read
  // lands — no recipe body shows meanwhile, only the reading
  // progress, exactly like the generator's other web recipes.
  const [reading, setReading] = useState<{
    loadId: number;
    heading: string;
    mealType: MealType;
    item: string;
    items: string[];
  } | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, number>>({});
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  // Cooking video for the recipe on screen (carried over from
  // the retired generator flow, 2026-11-27): requested from the
  // served card, and linked to the saved meal when the recipe
  // is added to the Meal List after the request.
  const [videoStatus, setVideoStatus] = useState<
    "none" | "requested" | "ready"
  >("none");
  const videoRequestedFor = useRef<string | null>(null);

  // Quick picks come from the WHOLE HIT List (the same ["hit"]
  // query the rest of this tab already runs) — any FOOD item in
  // stock, not just the proteins the Meal List references.
  // Cleaning, household, pet, and other non-food items are never
  // offered as ingredients (hitItemIsFood above).
  const hit = useQuery({
    queryKey: ["hit"],
    queryFn: () => fetchFullHitList(),
  });
  const hitItems = hit.data?.items ?? [];
  const foodItems = hitItems.filter((i) => hitItemIsFood(i.category, i.item));
  const inStock = foodItems.filter((i) => i.stock > 0);

  // The reserve snapshot: pools per meal type × protein, plus
  // the vegetarian pools. The panel shows the pool for the
  // chosen meal type + item.
  const reserves = useQuery({
    queryKey: ["recipe-reserves"],
    queryFn: () => api.getRecipeReserves({}),
  });
  const pools: ReservePool[] = reserves.data?.pools ?? [];

  // Build / top up every reserve when the panel mounts: a
  // protein newly added to the inventory gets its reserves
  // here, and pools that dropped below 5 are refilled.
  const ensuredRef = useRef(false);
  const ensure = useMutation({
    mutationFn: async () => await api.ensureRecipeReserves({}),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["recipe-reserves"] }),
  });
  useEffect(() => {
    if (ensuredRef.current) return;
    ensuredRef.current = true;
    ensure.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Food restrictions & allergies: persisted household settings,
  // shared with the rest of the app through ["account-settings"].
  const settings = useQuery({
    queryKey: ["account-settings"],
    queryFn: () => api.getAccountSettings({}),
  });
  const savedRestriction: FoodRestriction =
    settings.data?.foodRestriction ?? "none";
  const savedAllergies = settings.data?.allergies ?? "";
  const [restrictionDraft, setRestrictionDraft] =
    useState<FoodRestriction | null>(null);
  const [allergiesDraft, setAllergiesDraft] = useState<string | null>(null);
  const restriction = restrictionDraft ?? savedRestriction;
  const allergies = allergiesDraft ?? savedAllergies;
  const prefsDirty =
    restriction !== savedRestriction || allergies !== savedAllergies;
  const [prefsMessage, setPrefsMessage] = useState<string | null>(null);
  const savePrefs = useMutation({
    mutationFn: async () =>
      await api.setRecipePreferences({
        foodRestriction: restriction,
        allergies: allergies.trim(),
      }),
    onSuccess: () => {
      setRestrictionDraft(null);
      setAllergiesDraft(null);
      setPrefsMessage("Saved — the generator will serve to these from now on.");
      queryClient.invalidateQueries({ queryKey: ["account-settings"] });
    },
    onError: (error) =>
      setPrefsMessage(
        error.message
          ? error.message
          : "Those preferences couldn't be saved just now.",
      ),
  });

  // Serving follows the SAVED restriction (the server's own
  // rule): an unsaved dropdown change doesn't switch pools
  // until Save preferences lands it.
  const vegMode = savedRestriction === "vegetarian" || savedRestriction === "vegan";
  // The combination's identity, derived exactly as the server
  // derives it (comboPoolFor in actions.ts): names normalised,
  // sorted, joined — so the same picks in any order name the
  // one pool, and the label matches the server's own.
  const normName = (n: string) => n.trim().toLowerCase().replace(/\s+/g, " ");
  const comboLabel = (names: string[]) =>
    [...names]
      .sort((a, b) => (normName(a) < normName(b) ? -1 : 1))
      .map((n) => n.trim())
      .join(" + ");
  const comboKey = (names: string[]) =>
    `__combo__:${[...names]
      .map(normName)
      .sort()
      .join("+")}`;
  const selectionLabel =
    items.length >= 2 ? comboLabel(items) : (items[0] ?? null);
  const poolFor = (mt: MealType, name: string | null) =>
    pools.find(
      (p) =>
        p.mealType === mt &&
        (vegMode
          ? p.proteinKey === "__vegetarian__"
          : p.proteinKey ===
            (name ?? "").trim().toLowerCase().replace(/\s+/g, " ")),
    ) ?? null;
  const currentPool = vegMode
    ? poolFor(mealType, "Vegetarian")
    : items.length >= 2
      ? (pools.find(
          (p) => p.mealType === mealType && p.proteinKey === comboKey(items),
        ) ?? null)
      : poolFor(mealType, items[0] ?? null);

  const serve = useMutation({
    mutationFn: async (args: {
      mealType: MealType;
      item: string;
      items: string[];
      pass: {
        mealType: MealType;
        item: string;
        items: string[];
        recipeId: string;
      } | null;
    }) => await api.serveReserveRecipe(args),
    onSuccess: (res, vars) => {
      setSaveMessage(null);
      setVideoStatus("none");
      videoRequestedFor.current = null;
      if (res.status === "ok") {
        setReading(null);
        setServed(res.recipe);
        setServedFor({
          mealType: res.mealType as MealType,
          item: res.protein,
          items: vars.items,
        });
        setServeNote(
          res.fromReserve
            ? null
            : "Nothing in the reserve fits your food restrictions and allergies, so this one came from a library search with those limitations applied.",
        );
      } else if (res.status === "reading" && res.webLoadId != null) {
        setServed(null);
        setServedFor(null);
        setServeNote(null);
        setReading({
          loadId: res.webLoadId,
          heading: res.note ?? "Reading the recipe from its page…",
          mealType: res.mealType as MealType,
          item: res.protein,
          items: vars.items,
        });
      } else {
        setReading(null);
        setServed(null);
        setServedFor(null);
        setServeNote(res.note);
      }
      queryClient.invalidateQueries({ queryKey: ["recipe-reserves"] });
    },
    onError: (error) => {
      setServed(null);
      setServedFor(null);
      setServeNote(
        error.message
          ? error.message
          : "The recipe library couldn't be reached just now.",
      );
    },
  });

  // Poll the page read a "reading" serve is waiting on; when
  // it lands, serve again (no pass — the recipe was never
  // shown) and the same recipe comes up with its ingredients
  // and method from the page.
  const readingLoad = useQuery({
    queryKey: ["web-recipe-load", reading?.loadId],
    queryFn: () => api.getWebRecipeLoad({ loadId: reading?.loadId ?? 0 }),
    enabled: reading != null,
    refetchInterval: (q) =>
      q.state.data?.status === "pending" ? 3000 : false,
  });

  useEffect(() => {
    if (!reading || !readingLoad.data) return;
    const d = readingLoad.data;
    if (d.status === "done" && d.recipe) {
      const again = {
        mealType: reading.mealType,
        item: reading.items[0] ?? reading.item,
        items: reading.items,
      };
      setReading(null);
      serve.mutate({ ...again, pass: null });
    } else if (d.status === "failed" || d.status === "none") {
      setReading(null);
      setServeNote(
        "That recipe's page couldn't be read just now — Generate again and the next one in the reserve comes up.",
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading, readingLoad.data]);

  const runGenerate = () => {
    const targetItems = vegMode ? ["Vegetarian"] : items;
    const target = vegMode ? "Vegetarian" : selectionLabel;
    if (!target) return;
    // Generating past the recipe on screen — for the same meal
    // type and pick (one protein, or the same combination), and
    // not one already saved — records a pass on it server-side:
    // back of the rotation once, out for good the second time.
    const pass =
      served &&
      servedFor &&
      savedIds[served.id] == null &&
      servedFor.mealType === mealType &&
      servedFor.item.trim().toLowerCase() === target.trim().toLowerCase()
        ? {
            mealType: servedFor.mealType,
            item: servedFor.item,
            items: servedFor.items,
            recipeId: served.id,
          }
        : null;
    serve.mutate({
      mealType,
      item: targetItems[0] ?? target,
      items: targetItems,
      pass,
    });
  };

  const pick = useMutation({
    mutationFn: async (recipeId: string) =>
      await api.pickReserveRecipe({ recipeId }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["recipe-reserves"] }),
  });

  // The requestRecipeVideo payload for a served reserve
  // recipe, shared by the request itself and the link call
  // that ties the request to the meal once it's saved.
  const videoArgsFor = (
    r: NonNullable<LibraryRecipe>,
    mealId: number | null,
  ) => ({
    recipeName: r.name,
    mealType,
    protein: servedFor?.item ?? null,
    servings,
    ingredients: r.ingredients.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      unit: i.unit,
    })),
    steps: r.steps,
    mealId,
    mealName: mealId != null ? r.name : null,
    sourceName: r.name,
    sourceSite: r.sourceSite ?? null,
    sourceUrl: r.sourceUrl ?? null,
  });

  const requestVideo = useMutation({
    mutationFn: async (r: NonNullable<LibraryRecipe>) =>
      await api.requestRecipeVideo(videoArgsFor(r, savedIds[r.id] ?? null)),
    onSuccess: (res, r) => {
      videoRequestedFor.current = r.id;
      setVideoStatus(res.status);
      setSaveMessage(
        res.status === "ready"
          ? "That recipe's video is ready — watch it in Recipe videos, in Settings."
          : "Video requested — Muse will make the cooking video and it'll show up in Recipe videos, in Settings.",
      );
      queryClient.invalidateQueries({ queryKey: ["videos"] });
    },
    onError: () => setSaveMessage("The video request couldn't be saved."),
  });

  const linkVideoToMeal = useMutation({
    mutationFn: async (args: {
      recipe: NonNullable<LibraryRecipe>;
      mealId: number;
    }) => await api.requestRecipeVideo(videoArgsFor(args.recipe, args.mealId)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["videos"] }),
  });

  const saveToMealList = useMutation({
    mutationFn: async (r: NonNullable<LibraryRecipe>) => {
      // The meal's protein groups are the items this recipe
      // was served for — one group per picked protein, so a
      // combination serve saves as a meal that uses them all —
      // for each one that is a HIT List FOOD item; a recipe
      // found from free-typed items only saves as a No protein
      // recipe.
      const servedNames = servedFor?.items ?? [];
      const groups = servedNames
        .map((n) =>
          foodItems.find(
            (i) => i.item.trim().toLowerCase() === n.trim().toLowerCase(),
          ),
        )
        .filter((m): m is NonNullable<typeof m> => m != null)
        .map((m) => [{ label: m.item, sheetName: m.item }]);
      const added = await api.addMeal({
        name: r.name,
        mealType,
        // The library recipe's own id rides on the saved meal:
        // the generator excludes it by id from then on, so it
        // can never be served or held in a reserve again.
        libraryRecipeId: r.id,
        groups,
      });
      // The library states no servings, so its amounts are taken
      // to be for the headcount chosen above and re-based to 2
      // people here — the same convention the generator's web
      // recipes use when a page states no servings.
      const factor = servings > 0 ? 2 / servings : 1;
      await api.setMealIngredients({
        mealId: added.id,
        ingredients: r.ingredients.map((i) => ({
          name: i.name,
          quantity:
            i.quantity != null
              ? Math.round(i.quantity * factor * 100) / 100
              : null,
          unit: i.unit,
        })),
      });
      if (r.sourceUrl) {
        await api.setMealSource({
          mealId: added.id,
          sourceName: r.name,
          sourceSite: r.sourceSite ?? "TheMealDB",
          sourceUrl: r.sourceUrl,
        });
      }
      return added.id;
    },
    onSuccess: (mealId, r) => {
      // Out of the generator completely: cleared from every
      // reserve, recorded as removed for good, pools topped
      // back up to 5 with fresh recipes.
      pick.mutate(r.id);
      // If a video was already requested for this recipe, link
      // the request to the saved meal (matched by name
      // server-side).
      if (videoRequestedFor.current === r.id) {
        linkVideoToMeal.mutate({ recipe: r, mealId });
      }
      setSavedIds((prev) => ({ ...prev, [r.id]: mealId }));
      setSaveMessage(
        `“${r.name}” is on the Meal List now — anything it still needs shows under Recipe Needs, like any other meal. It's out of the generator for good.`,
      );
      queryClient.invalidateQueries({ queryKey: ["planner"] });
      queryClient.invalidateQueries({ queryKey: ["recipe-needs"] });
      onMealSaved();
    },
    onError: (error) =>
      // A refused double (same name, same meal type) comes back
      // with the server's own "already on your Meal List" wording.
      setSaveMessage(
        error.message
          ? error.message
          : "That recipe couldn't be added to the Meal List.",
      ),
  });

  return (
    <div className="mt-6 border-t border-[var(--border)] pt-5">
      <h3 className="flex items-center gap-1.5 text-lg font-semibold">
        Recipe library
        <RecipeLibraryInfoButton />
      </h3>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="food-restrictions"
            className="block text-sm font-medium text-[var(--dim)]"
          >
            Food restrictions
          </label>
          <div className="relative mt-1">
            <select
              id="food-restrictions"
              value={restriction}
              onChange={(e) => {
                setRestrictionDraft(e.target.value as FoodRestriction);
                setPrefsMessage(null);
              }}
              className="w-full appearance-none rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 pr-11 text-base text-[var(--text)]"
            >
              {FOOD_RESTRICTION_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-[var(--dim)]"
            >
              ▾
            </span>
          </div>
        </div>
        <div>
          <label
            htmlFor="allergies"
            className="block text-sm font-medium text-[var(--dim)]"
          >
            Allergies
          </label>
          <input
            id="allergies"
            type="text"
            {...FIELDS.setRecipePreferences.allergies}
            value={allergies}
            onChange={(e) => {
              setAllergiesDraft(e.target.value);
              setPrefsMessage(null);
            }}
            placeholder="e.g. peanuts, shellfish"
            className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--text)]"
          />
        </div>
      </div>
      {(prefsDirty || prefsMessage) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {prefsDirty && (
            <button
              type="button"
              disabled={savePrefs.isPending}
              onClick={() => savePrefs.mutate()}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-text)] disabled:opacity-40"
            >
              {savePrefs.isPending ? "Saving…" : "Save preferences"}
            </button>
          )}
          {prefsMessage && (
            <p className="text-sm text-[var(--dim)]">{prefsMessage}</p>
          )}
        </div>
      )}
      {vegMode ? (
        <p className="mt-4 rounded-lg bg-[var(--accent-soft)] px-3.5 py-2.5 text-sm">
          Food restrictions are set to{" "}
          {savedRestriction === "vegan" ? "Vegan" : "Vegetarian"} — Generate
          serves from the vegetarian reserve for{" "}
          {mealTypeLabel(mealType).toLowerCase()}.
        </p>
      ) : (
        <>
          {items.length > 0 && (
            <div
              className="mt-4 flex flex-wrap gap-2"
              aria-label="Proteins to use"
            >
              {items.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-label={`Remove ${name} from the proteins to use`}
                  onClick={() =>
                    setItems((prev) => prev.filter((n) => n !== name))
                  }
                  className="rounded-full bg-[var(--accent-soft)] px-3.5 py-2 text-sm font-medium text-[var(--text)]"
                >
                  {name} ✕
                </button>
              ))}
            </div>
          )}

          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const clean = draft.trim();
              if (
                clean &&
                !items.some(
                  (n) => n.toLowerCase() === clean.toLowerCase(),
                )
              ) {
                setItems((prev) => [...prev, clean]);
              }
              setDraft("");
            }}
          >
            <input
              type="text"
              {...FIELDS.serveReserveRecipe.item}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label="Protein to add"
              placeholder="Type a protein — chicken, salmon, eggs…"
              className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--text)]"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 font-medium disabled:opacity-40"
            >
              Add
            </button>
          </form>

          {inStock.length > 0 && (
            <>
              <p className="mt-3 text-sm font-medium text-[var(--dim)]">
                In stock — tap to pick; pick as many as you like,
                tap again to take one back out
              </p>
              <div className="mt-1.5 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">
                {inStock.map((entry) => {
                  const isPicked = items.some(
                    (n) => n.toLowerCase() === entry.item.toLowerCase(),
                  );
                  return (
                    <button
                      key={entry.item}
                      type="button"
                      aria-pressed={isPicked}
                      onClick={() =>
                        setItems((prev) =>
                          isPicked
                            ? prev.filter(
                                (n) =>
                                  n.toLowerCase() !==
                                  entry.item.toLowerCase(),
                              )
                            : [...prev, entry.item],
                        )
                      }
                      className={`rounded-full px-3 py-1.5 text-sm ${
                        isPicked
                          ? "bg-[var(--accent)] font-medium text-[var(--accent-text)]"
                          : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                      }`}
                    >
                      {entry.item}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {(vegMode || items.length > 0) && currentPool && (
        <div className="mt-4 rounded-lg bg-[var(--surface-alt)] px-3.5 py-2.5">
          <p className="text-sm font-medium">
            Reserve for {currentPool.protein} · {mealTypeLabel(mealType)}:{" "}
            {currentPool.recipes.length}{" "}
            {currentPool.recipes.length === 1 ? "recipe" : "recipes"} held
          </p>
          {currentPool.recipes.length > 0 && (
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              {currentPool.recipes.map((r) => r.name).join(" · ")}
            </p>
          )}
        </div>
      )}

      <button
        type="button"
        disabled={
          (!vegMode && items.length === 0) || serve.isPending || reading != null
        }
        onClick={runGenerate}
        className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 font-medium text-[var(--accent-text)] disabled:opacity-40"
      >
        {serve.isPending ? "Generating…" : "Generate a recipe"}
      </button>

      {serveNote && (
        <p className="mt-3 text-sm" style={{ color: "var(--out-text)" }}>
          {serveNote}
        </p>
      )}

      {reading && <RecipeReadProgress heading={reading.heading} />}

      {served && (
        <div className="mt-4 rounded-lg bg-[var(--surface-alt)] p-4">
          {served.imageUrl && (
            <img
              src={served.imageUrl}
              alt={`Photo of ${served.name}`}
              loading="lazy"
              decoding="async"
              className="h-44 w-full rounded-lg object-cover"
            />
          )}
          <h4 className="mt-3 text-lg font-semibold">{served.name}</h4>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {[served.category, served.area].filter(Boolean).join(" · ")}
            {served.matchedItems.length > 0 &&
              ` · Uses ${served.matchedItems.join(", ")}`}{" "}
            · Saved as {mealTypeLabel(mealType)} if you add it
          </p>

          <h5 className="mt-4 text-sm font-semibold">
            Ingredients · as listed by {served.sourceSite ?? "TheMealDB"}
          </h5>
          <ul className="mt-1.5 space-y-1 text-sm">
            {served.ingredients.map((ing, i) => {
              const mark = served.coverage.entries[i] ?? null;
              return (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <span className="w-24 shrink-0 font-medium">
                    {ing.measure}
                  </span>
                  <span className="min-w-0 flex-1">{ing.name}</span>
                  {mark && <CoverageChip mark={mark} />}
                </li>
              );
            })}
          </ul>
          <div className="mt-2">
            <CoverageFraction
              covered={served.coverage.coveredCount}
              total={served.coverage.totalCount}
            />
          </div>
          {served.coverage.entries.some((e) => e.status !== "covered") && (
            <p className="mt-1.5 text-sm text-[var(--dim)]">
              Still needed:{" "}
              {served.coverage.entries
                .filter((e) => e.status !== "covered")
                .map((e) => e.name)
                .join(", ")}
              . Save this recipe and they&rsquo;ll show under Recipe
              Needs, like any other meal&rsquo;s.
            </p>
          )}

          <h5 className="mt-4 text-sm font-semibold">Method</h5>
          <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-sm">
            {served.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>

          {served.sourceUrl && (
            <div className="mt-4">
              <SourceDropdown
                name={served.name}
                headingBefore="Recipe from"
                siteName={served.sourceSite ?? "TheMealDB"}
                url={served.sourceUrl}
                itemLabel={served.name}
              />
            </div>
          )}

          {saveMessage && (
            <p className="mt-3 text-sm text-[var(--dim)]">{saveMessage}</p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {savedIds[served.id] == null ? (
              <button
                type="button"
                disabled={saveToMealList.isPending}
                onClick={() => saveToMealList.mutate(served)}
                className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-text)] disabled:opacity-40"
              >
                {saveToMealList.isPending ? "Adding…" : "Add to meal list"}
              </button>
            ) : (
              <span className="rounded-lg bg-[var(--ok-bg)] px-4 py-2 text-sm font-medium text-[var(--ok-text)]">
                On the Meal List ✓
              </span>
            )}
            <button
              type="button"
              disabled={serve.isPending}
              onClick={runGenerate}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium disabled:opacity-40"
            >
              Generate another
            </button>
            {videoStatus === "none" ? (
              <button
                type="button"
                disabled={requestVideo.isPending}
                onClick={() => requestVideo.mutate(served)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium disabled:opacity-40"
              >
                {requestVideo.isPending
                  ? "Requesting…"
                  : "Make the cooking video"}
              </button>
            ) : (
              <span className="rounded-lg bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--dim)]">
                {videoStatus === "ready"
                  ? "Video ready — see Recipe videos in Settings"
                  : "Video requested — see Recipe videos in Settings"}
              </span>
            )}
          </div>
          {savedIds[served.id] == null && (
            <p className="mt-2">
              <InfoButton ariaLabel="About generating another recipe">
                <InfoText>
                  Generating another sends this one to the back
                  of the reserve — if it comes up and is passed
                  over a second time, it leaves the reserve for
                  good.
                </InfoText>
              </InfoButton>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

type OptionDraft = { label: string; sheetName: string };

/**
 * The Meal List body — the meals list and the add-meal form.
 * Since 2026-11-27 it renders on the Meal List page in HIT
 * Settings (MealListPage.tsx), which keeps the list open at the
 * top and carries the Add and Scan buttons above it; the list
 * holds only meals, and the add form renders under the list
 * when open.
 */
export function MealIdeas({
  meals,
  knownItems,
  listOpen,
  formOpen,
  onFormOpenChange,
  onListOpenChange,
}: {
  meals: Meal[];
  knownItems: string[];
  listOpen: boolean;
  formOpen: boolean;
  onFormOpenChange: (open: boolean) => void;
  onListOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["planner"] });

  const [name, setName] = useState("");
  // One recipe can now go under several meal types at once (e.g.
  // a soup that is both lunch and dinner). Single-meal adding is
  // the default; "Add to multiple meals" turns the meal-type
  // picker into a multi-select.
  const [selectedMealTypes, setSelectedMealTypes] = useState<MealType[]>([
    "dinner",
  ]);
  const [multiMeal, setMultiMeal] = useState(false);
  // No protein: recipes like French onion soup have no protein to
  // track. Ticking this makes the protein section optional — the
  // meal saves with no protein groups, stays available, and
  // deducts nothing when eaten.
  const [noProtein, setNoProtein] = useState(false);
  const [options, setOptions] = useState<OptionDraft[]>([
    { label: "", sheetName: "" },
  ]);
  const [alsoNeeds, setAlsoNeeds] = useState<OptionDraft | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [openIngredientsId, setOpenIngredientsId] = useState<number | null>(
    null,
  );
  const favouriteIds = favouriteIdsOf(meals);

  // Cooking videos for saved meals: the request snapshot carries the
  // meal's name, type, protein, and ingredients (for 2 people, the
  // planner's convention); Muse makes the video externally and it
  // lands in the Recipe videos section in Settings.
  const videos = useQuery({
    queryKey: ["videos"],
    queryFn: () => api.getRecipeVideos({}),
  });
  const videoByMealName = useMemo(
    () =>
      new Map(
        (videos.data?.videos ?? []).map((v) => [
          v.recipeName.trim().toLowerCase(),
          v,
        ]),
      ),
    [videos.data],
  );
  const requestMealVideo = useMutation({
    mutationFn: async (meal: Meal) =>
      await api.requestRecipeVideo({
        recipeName: meal.name,
        mealType: meal.mealType,
        protein: meal.proteins[0]?.label ?? null,
        servings: 2,
        ingredients: meal.ingredients.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
        })),
        steps: meal.note
          ? meal.note
              .split(/\n+/)
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
        mealId: meal.id,
        mealName: meal.name,
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["videos"] }),
  });

  const addMeal = useMutation({
    mutationFn: async () =>
      await api.addRecipeToMealTypes({
        name: name.trim(),
        mealTypes: selectedMealTypes,
        groups: noProtein
          ? []
          : [
              options
                .filter((o) => o.label.trim() && o.sheetName.trim())
                .map((o) => ({
                  label: o.label.trim(),
                  sheetName: o.sheetName.trim(),
                })),
              ...(alsoNeeds &&
              alsoNeeds.label.trim() &&
              alsoNeeds.sheetName.trim()
                ? [
                    [
                      {
                        label: alsoNeeds.label.trim(),
                        sheetName: alsoNeeds.sheetName.trim(),
                      },
                    ],
                  ]
                : []),
            ].filter((g) => g.length > 0),
        ingredients: [],
      }),
    onSuccess: (res) => {
      if (res.ids.length === 0) {
        setAddError(
          "That meal is already on your list for the meal(s) you picked — nothing new was added.",
        );
        return;
      }
      setAddError(null);
      onFormOpenChange(false);
      onListOpenChange(true);
      setName("");
      setSelectedMealTypes(["dinner"]);
      setMultiMeal(false);
      setNoProtein(false);
      setOptions([{ label: "", sheetName: "" }]);
      setAlsoNeeds(null);
      invalidate();
    },
    onError: (error) => setAddError(error.message),
  });

  const deleteMeal = useMutation({
    mutationFn: async (mealId: number) => await api.deleteMeal({ mealId }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      invalidate();
    },
  });

  const validOptions = options.filter(
    (o) => o.label.trim() && o.sheetName.trim(),
  );
  const canAdd =
    name.trim().length > 0 &&
    selectedMealTypes.length > 0 &&
    (noProtein || validOptions.length > 0);

  // Possible doubles for the name being typed, so the user can compare
  // before adding a meal that's already on the list. Only meals of a
  // type being added count — a breakfast "Pancakes" doesn't clash with
  // a dinner of the same name.
  const dupes = useMemo(
    () =>
      possibleDuplicates(
        name,
        meals.filter((m) => selectedMealTypes.includes(m.mealType)),
      ),
    [name, meals, selectedMealTypes],
  );

  const toggleMealType = (t: MealType) => {
    if (!multiMeal) {
      setSelectedMealTypes([t]);
      return;
    }
    setSelectedMealTypes((prev) =>
      prev.includes(t)
        ? prev.length > 1
          ? prev.filter((x) => x !== t)
          : prev
        : [...prev, t],
    );
  };

  const setOption = (index: number, patch: Partial<OptionDraft>) =>
    setOptions((prev) =>
      prev.map((o, i) => (i === index ? { ...o, ...patch } : o)),
    );

  if (!listOpen && !formOpen) return null;

  return (
    <section aria-label="Meal list" className="mt-2 text-[var(--text)]">
      {listOpen && (
      <ul id="meal-list" className="space-y-1.5">
        {meals.map((meal) => (
          <li
            key={meal.id}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
          >
            <div className="flex items-center justify-between gap-2">
            <div>
              <span className="font-medium">{meal.name}</span>
              <span className="ml-2 rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-semibold text-[var(--dim)]">
                {mealTypeLabel(meal.mealType)}
              </span>
              {favouriteIds.has(meal.id) && (
                <span className="ml-2 rounded-full bg-[var(--ok-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--ok-text)]">
                  ★ Favourite
                </span>
              )}
              <span className="block text-sm text-[var(--dim)]">
                {meal.proteins.length === 0
                  ? "No protein"
                  : groupsOf(meal)
                      .map((g) => g.options.map((o) => o.label).join(" or "))
                      .join(" + ")}
              </span>
              {variantSpecOf(meal) && (
                <span className="block text-sm text-[var(--dim)]">
                  Style: {variantSpecOf(meal)?.options.join(", ")}
                </span>
              )}
              <span className="block text-sm text-[var(--dim)]">
                {pickCountWord(meal)
                  ? `${pickCountWord(meal)} · ${lastEatenWord(meal)}`
                  : lastEatenWord(meal)}
              </span>
            </div>
            {confirmDeleteId === meal.id ? (
              <span className="flex shrink-0 gap-1">
                <button
                  type="button"
                  disabled={deleteMeal.isPending}
                  onClick={() => deleteMeal.mutate(meal.id)}
                  className="rounded-md px-3 py-1.5 text-sm font-medium text-white"
                  style={{ backgroundColor: "var(--red)" }}
                >
                  Remove it
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium"
                >
                  Keep
                </button>
              </span>
            ) : (
              <span className="flex shrink-0 gap-1">
                <button
                  type="button"
                  aria-expanded={openIngredientsId === meal.id}
                  aria-label={`Edit ${meal.name}`}
                  onClick={() =>
                    setOpenIngredientsId((id) =>
                      id === meal.id ? null : meal.id,
                    )
                  }
                  className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-[var(--dim)]"
                >
                  Edit
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${meal.name}`}
                  onClick={() => setConfirmDeleteId(meal.id)}
                  className="rounded-md border border-[var(--border)] px-3 py-1.5 text-base font-medium text-[var(--dim)]"
                >
                  ✕
                </button>
              </span>
            )}
            </div>
            <div className="mt-2">
              {(() => {
                const video = videoByMealName.get(
                  meal.name.trim().toLowerCase(),
                );
                if (video?.status === "ready") {
                  return (
                    <span className="text-sm font-medium text-[var(--ok-text)]">
                      Cooking video ready — watch it in Recipe videos, in Settings
                    </span>
                  );
                }
                if (video?.status === "requested") {
                  return (
                    <span className="text-sm font-medium text-[var(--dim)]">
                      Cooking video requested — Muse is making it
                    </span>
                  );
                }
                return (
                  <button
                    type="button"
                    aria-label={`Make the cooking video for ${meal.name}`}
                    disabled={requestMealVideo.isPending}
                    onClick={() => requestMealVideo.mutate(meal)}
                    className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-[var(--text)] disabled:opacity-40"
                  >
                    Make the cooking video
                  </button>
                );
              })()}
            </div>
            {openIngredientsId === meal.id && (
              <IngredientSection meal={meal} servings={2} defaultExpanded />
            )}
          </li>
        ))}
      </ul>
      )}

      {formOpen && (
        <form
          className={`${listOpen ? "mt-2 " : ""}rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4`}
          onSubmit={(e) => {
            e.preventDefault();
            if (canAdd) addMeal.mutate();
          }}
        >
          <label htmlFor="new-meal-name" className="text-sm font-semibold">
            Meal name
          </label>
          <input
            {...FIELDS.addMeal.name}
            id="new-meal-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Taco night"
            className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
          />

          <p className="mt-4 text-sm font-semibold">
            Which meal is it?
          </p>
          {multiMeal && (
            <p className="text-sm text-[var(--dim)]">
              Tap every meal this recipe belongs to — it will be added
              to each one.
            </p>
          )}
          <div
            role="group"
            aria-label="New meal type"
            className="mt-1.5 flex flex-wrap gap-2"
          >
            {MEAL_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={selectedMealTypes.includes(t.id)}
                onClick={() => toggleMealType(t.id)}
                className={`rounded-full px-4 py-2 text-sm font-medium ${
                  selectedMealTypes.includes(t.id)
                    ? "bg-[var(--accent)] text-[var(--accent-text)]"
                    : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={multiMeal}
            onClick={() => {
              setMultiMeal((on) => {
                if (on && selectedMealTypes.length > 1) {
                  setSelectedMealTypes((prev) =>
                    prev.length > 0 ? [prev[0]!] : ["dinner"],
                  );
                }
                return !on;
              });
            }}
            className={`mt-2 rounded-lg px-3 py-1.5 text-sm font-medium ${
              multiMeal
                ? "bg-[var(--accent)] text-[var(--accent-text)]"
                : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            Add to multiple meals
          </button>
          {multiMeal && selectedMealTypes.length > 1 && (
            <p className="mt-1.5 text-sm text-[var(--dim)]">
              This recipe will be added to{" "}
              {selectedMealTypes
                .map((t) => mealTypeLabel(t).toLowerCase())
                .join(" and ")}
              .
            </p>
          )}

          {dupes.length > 0 && (
            <div
              role="alert"
              className="mt-3 rounded-lg bg-[var(--unknown-bg)] p-3 text-[var(--unknown-text)]"
            >
              <p className="text-sm font-semibold">
                {dupes.length === 1
                  ? "This might already be on your list — is it the same meal?"
                  : "These might already be on your list — are any of them the same meal?"}
              </p>
              <ul className="mt-2 space-y-1.5">
                {dupes.map((dupe) => (
                  <li
                    key={dupe.id}
                    className="rounded-md bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
                  >
                    <span className="font-medium">{dupe.name}</span>
                    {favouriteIds.has(dupe.id) && (
                      <span className="ml-2 rounded-full bg-[var(--ok-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--ok-text)]">
                        ★ Favourite
                      </span>
                    )}
                    <span className="block text-sm text-[var(--dim)]">
                      {dupe.proteins.length === 0
                        ? "No protein"
                        : groupsOf(dupe)
                            .map((g) =>
                              g.options.map((o) => o.label).join(" or "),
                            )
                            .join(" + ")}
                    </span>
                    <span className="block text-sm text-[var(--dim)]">
                      {pickCountWord(dupe)
                        ? `${pickCountWord(dupe)} · ${lastEatenWord(dupe)}`
                        : lastEatenWord(dupe)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm">
                If it&apos;s a different meal, add it anyway below. If it&apos;s the
                same, close the form — it&apos;s already there.
              </p>
            </div>
          )}

          <p className="mt-4 flex items-center gap-1.5 text-sm font-semibold">
            {noProtein ? "Protein" : "Protein — needs one of these"}
            {!noProtein && (
              <InfoButton ariaLabel="About the protein fields">
                <InfoText>
                  The HIT List item is the exact name in the
                  inventory sheet, so the stock count lines up
                  (sausages are just &quot;Sausages&quot; there).
                </InfoText>
              </InfoButton>
            )}
          </p>
          <label className="mt-2 flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
            <input
              type="checkbox"
              checked={noProtein}
              onChange={(e) => setNoProtein(e.target.checked)}
              aria-label="No protein — this recipe doesn't need one"
              className="h-5 w-5 shrink-0"
            />
            <span>
              <span className="block text-sm font-semibold">
                No protein — this recipe doesn&rsquo;t need one
              </span>
              <span className="block text-sm text-[var(--dim)]">
                For soups, salads, sides and other recipes with no
                protein to track. You can add it without filling in a
                protein below.
              </span>
            </span>
          </label>
          {noProtein ? (
            <p className="mt-2">
              <InfoButton ariaLabel="About saving with no protein">
                <InfoText>
                  No protein will be tracked for this recipe — it
                  stays available and marking it eaten deducts
                  nothing. Its ingredients can be added
                  afterwards with Edit on the meal.
                </InfoText>
              </InfoButton>
            </p>
          ) : (
            <>
          <datalist id="hit-items">
            {knownItems.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          {options.map((option, i) => (
            <div key={i} className="mt-2 flex flex-wrap gap-2">
              <input
                {...FIELDS.addMeal.groups.label}
                aria-label={`Protein option ${i + 1} name`}
                value={option.label}
                onChange={(e) => setOption(i, { label: e.target.value })}
                placeholder="Name, e.g. Mild Italian sausage"
                className="min-w-40 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
              />
              <input
                {...FIELDS.addMeal.groups.sheetName}
                aria-label={`Protein option ${i + 1} HIT List item`}
                value={option.sheetName}
                onChange={(e) => setOption(i, { sheetName: e.target.value })}
                placeholder="HIT List item, e.g. Sausages"
                list="hit-items"
                className="min-w-40 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
              />
              {options.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove protein option ${i + 1}`}
                  onClick={() =>
                    setOptions((prev) => prev.filter((_, j) => j !== i))
                  }
                  className="rounded-lg border border-[var(--border)] px-3 font-medium text-[var(--dim)]"
                >
                  ✕
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setOptions((prev) => [...prev, { label: "", sheetName: "" }])
            }
            className="mt-2 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-medium"
          >
            Add another option
          </button>

          <div className="mt-4">
            {alsoNeeds == null ? (
              <button
                type="button"
                onClick={() => setAlsoNeeds({ label: "", sheetName: "" })}
                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-medium"
              >
                It also needs a second protein (like eggs with bacon)
              </button>
            ) : (
              <div>
                <p className="text-sm font-semibold">Also needs</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    {...FIELDS.addMeal.groups.label}
                    aria-label="Second required protein name"
                    value={alsoNeeds.label}
                    onChange={(e) =>
                      setAlsoNeeds({ ...alsoNeeds, label: e.target.value })
                    }
                    placeholder="Name, e.g. Eggs"
                    className="min-w-40 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
                  />
                  <input
                    {...FIELDS.addMeal.groups.sheetName}
                    aria-label="Second required protein HIT List item"
                    value={alsoNeeds.sheetName}
                    onChange={(e) =>
                      setAlsoNeeds({ ...alsoNeeds, sheetName: e.target.value })
                    }
                    placeholder="HIT List item, e.g. Eggs"
                    list="hit-items"
                    className="min-w-40 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]"
                  />
                  <button
                    type="button"
                    aria-label="Remove second required protein"
                    onClick={() => setAlsoNeeds(null)}
                    className="rounded-lg border border-[var(--border)] px-3 font-medium text-[var(--dim)]"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}
          </div>
            </>
          )}

          {addError && (
            <p className="mt-2 text-sm text-[var(--out-text)]">{addError}</p>
          )}
          <button
            type="submit"
            disabled={!canAdd || addMeal.isPending}
            className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 font-medium text-[var(--accent-text)] disabled:opacity-40"
          >
            {dupes.length > 0
              ? "Add anyway — it's different"
              : selectedMealTypes.length > 1
                ? `Add to ${selectedMealTypes.length} meals`
                : "Add meal"}
          </button>
          {!canAdd && !noProtein && name.trim().length > 0 && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              Add a protein above — or tick &ldquo;No protein&rdquo; if
              this recipe doesn&rsquo;t have one.
            </p>
          )}
        </form>
      )}
    </section>
  );
}
