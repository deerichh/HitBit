// Calendar clash check for the Meal Planner: given the synced
// Google Calendar events (api.getCalendarState) and a day's meal
// picks, work out which picks a calendar plan would NEGATE — the
// reason Derek connected his calendar (2026-11-27): the planner
// should see plans that mean a planned meal won't happen.
//
// The rules are deliberately plain and every flag names the event
// that caused it, so the user can judge for themselves:
//   - Away: an all-day event — or a day an event covers whole,
//     like the middle day of a multi-day event — negates every
//     meal planned that day, whatever its title says: the day
//     is spoken for (Derek, 2026-11-28 — his all-day "Watchin
//     the girls" was expected to flag and didn't, because the
//     rule used to also require the title to read as being
//     away). A timed event of 8+ hours still needs a title that
//     reads as being away — vacation, a trip, a flight, a hotel
//     stay — to negate the whole day. A whole-day negation is
//     presented ONCE, as a day-level notice (awayNotice), not
//     as a flag per meal (Derek, 2026-11-28).
//   - Eating out: an event whose title reads as eating out
//     (restaurant, date night, dinner with…, brunch) negates the
//     meal it names, or the meal whose usual time it sits in.
//   - Overlap: any other timed event that overlaps a meal's usual
//     window by 45 minutes or more negates that meal — a plan
//     that covers dinner time means dinner at home is unlikely.
// Snack has no fixed window, so only away / eating-out events
// named for it can flag a snack pick. Nothing here changes a
// pick; the flags are a heads-up only.

import { api, type ApiResponse } from "./api";

export type CalendarState = ApiResponse<typeof api, "getCalendarState">;
export type CalEvent = CalendarState["events"][number];
export type MealTypeId = "breakfast" | "lunch" | "dinner" | "snack";

export interface CalendarFlag {
  /** The pick this flag is about; null for a day flag (a meal
      type negated before anything is picked for it). */
  pickId: number | null;
  /** The meal type negated; null only for a whole-day away flag
      on a day with no picks at all. */
  mealType: MealTypeId | null;
  mealName: string | null;
  eventTitle: string;
  /** "All day", "7:00 PM", or "7:00–9:30 PM". */
  timeLabel: string;
  reason: "away" | "eatout" | "overlap";
}

export interface DayCalendarFlags {
  pickFlags: CalendarFlag[];
  dayFlags: CalendarFlag[];
  /** One day-level notice for an event that covers the whole
      day (an all-day event, or a day an event spans whole):
      Derek (2026-11-28) — an all-day event is presented ONCE
      at the day level, not repeated per meal. It replaces
      that event's per-meal flags entirely; the day panel
      words it as an all-day event that conflicts every meal
      that day. */
  awayNotice: { eventTitle: string; timeLabel: string } | null;
}

/** Each meal's usual window, minutes from midnight. Snack has
    none — it can happen any time. */
const MEAL_WINDOWS: Record<
  Exclude<MealTypeId, "snack">,
  { start: number; end: number }
> = {
  breakfast: { start: 6 * 60, end: 9 * 60 + 30 },
  lunch: { start: 11 * 60, end: 13 * 60 + 30 },
  dinner: { start: 16 * 60 + 30, end: 20 * 60 + 30 },
};

const AWAY_WORDS = [
  "vacation",
  "holiday",
  "trip",
  "travel",
  "flight",
  "hotel",
  "away",
  "out of town",
  "camping",
  "cottage",
  "cruise",
  "visiting",
  "conference",
  "retreat",
  "overnight",
  "road trip",
  "airbnb",
  "resort",
  "getaway",
];

const EATOUT_WORDS = [
  "restaurant",
  "dinner out",
  "date night",
  "eating out",
  "eat out",
  "takeout",
  "take-out",
  "take out",
  "reservation",
  "brunch",
  "dinner with",
  "lunch with",
  "breakfast with",
  "supper with",
  "drinks with",
  "pizza night",
  "sushi",
];

function minutesOf(hhmm: string | null): number | null {
  if (!hhmm) return null;
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function formatClock(mins: number): string {
  const h24 = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** The event's time as shown on a flag for one day of it. */
export function eventTimeLabel(ev: CalEvent, dateKey: string): string {
  if (ev.allDay || ev.date !== ev.endDate) {
    if (ev.allDay) return "All day";
    // A timed event spanning days covers this whole day unless
    // this is its first or last day.
    if (dateKey !== ev.date && dateKey !== ev.endDate) return "All day";
  }
  const start = minutesOf(ev.startTime);
  const end = minutesOf(ev.endTime);
  if (start == null) return "All day";
  if (dateKey !== ev.date) return `until ${end != null ? formatClock(end) : ""}`.trim();
  if (dateKey !== ev.endDate && end != null)
    return `from ${formatClock(start)}`;
  if (end == null || end === start) return formatClock(start);
  return `${formatClock(start)}–${formatClock(end)}`;
}

/** The event's span on one day, in minutes from midnight, or
    null when the event covers the whole day (all-day event, or
    a middle day of a multi-day event). */
function spanOnDay(
  ev: CalEvent,
  dateKey: string,
): { start: number; end: number } | null {
  if (ev.allDay) return null;
  if (dateKey !== ev.date && dateKey !== ev.endDate) return null;
  const start = dateKey === ev.date ? (minutesOf(ev.startTime) ?? 0) : 0;
  let end = dateKey === ev.endDate ? (minutesOf(ev.endTime) ?? 24 * 60) : 24 * 60;
  if (dateKey === ev.endDate && end === 0) end = 24 * 60;
  return { start, end };
}

function mealTypeNamedIn(title: string): MealTypeId | null {
  if (title.includes("breakfast")) return "breakfast";
  if (title.includes("brunch") || title.includes("lunch")) return "lunch";
  if (
    title.includes("dinner") ||
    title.includes("supper") ||
    title.includes("date night")
  )
    return "dinner";
  if (title.includes("snack")) return "snack";
  return null;
}

/** The meal types one event negates on one day, with the reason. */
function negationsFor(
  ev: CalEvent,
  dateKey: string,
): { types: MealTypeId[] | "all"; reason: CalendarFlag["reason"] } | null {
  if (dateKey < ev.date || dateKey > ev.endDate) return null;
  const title = ev.title.toLowerCase();
  const span = spanOnDay(ev, dateKey);
  const wholeDay = span == null;
  const duration = span ? span.end - span.start : 24 * 60;

  // Away all day (Derek, 2026-11-28): an event that covers the
  // whole day — an all-day event, or a middle day of a
  // multi-day event — negates every meal that day on its own,
  // whatever its title says.
  if (wholeDay) return { types: "all", reason: "away" };
  if (AWAY_WORDS.some((w) => title.includes(w))) {
    if (duration >= 8 * 60) return { types: "all", reason: "away" };
  }
  if (EATOUT_WORDS.some((w) => title.includes(w))) {
    const named = mealTypeNamedIn(title);
    if (named) return { types: [named], reason: "eatout" };
    if (wholeDay) return { types: ["dinner"], reason: "eatout" };
    if (span) {
      for (const t of ["breakfast", "lunch", "dinner"] as const) {
        const w = MEAL_WINDOWS[t];
        if (span.start >= w.start - 30 && span.start < w.end)
          return { types: [t], reason: "eatout" };
      }
      return { types: ["dinner"], reason: "eatout" };
    }
    return { types: ["dinner"], reason: "eatout" };
  }
  if (span) {
    const types: MealTypeId[] = [];
    for (const t of ["breakfast", "lunch", "dinner"] as const) {
      const w = MEAL_WINDOWS[t];
      const overlap =
        Math.min(span.end, w.end) - Math.max(span.start, w.start);
      if (overlap >= 45) types.push(t);
    }
    if (types.length > 0) return { types, reason: "overlap" };
  }
  return null;
}

const REASON_ORDER: Record<CalendarFlag["reason"], number> = {
  away: 0,
  eatout: 1,
  overlap: 2,
};

/**
 * The flags for one day: one per pick a calendar plan would
 * negate (the strongest reason wins when several events hit the
 * same pick), plus day flags for meal types a plan negates
 * before anything is picked for them — so the day panel can warn
 * while planning, not only after.
 */
export function calendarFlagsForDay(
  events: CalEvent[],
  dateKey: string,
  picks: { id: number; mealType: MealTypeId; mealName: string }[],
): DayCalendarFlags {
  const pickFlags = new Map<number, CalendarFlag>();
  const dayFlags = new Map<string, CalendarFlag>();
  let awayNotice: DayCalendarFlags["awayNotice"] = null;
  for (const ev of events) {
    const neg = negationsFor(ev, dateKey);
    if (!neg) continue;
    const timeLabel = eventTimeLabel(ev, dateKey);
    // All-day condense (Derek, 2026-11-28): an event that
    // covers the whole day negates every meal at once, so it
    // is presented as ONE day-level notice instead of a flag
    // per meal — the first such event of the day names it.
    if (neg.types === "all" && spanOnDay(ev, dateKey) == null) {
      if (!awayNotice)
        awayNotice = { eventTitle: ev.title, timeLabel };
      continue;
    }
    const types: MealTypeId[] =
      neg.types === "all"
        ? ["breakfast", "lunch", "dinner", "snack"]
        : neg.types;
    for (const type of types) {
      const hit = picks.filter((p) => p.mealType === type);
      if (hit.length > 0) {
        for (const p of hit) {
          const flag: CalendarFlag = {
            pickId: p.id,
            mealType: type,
            mealName: p.mealName,
            eventTitle: ev.title,
            timeLabel,
            reason: neg.reason,
          };
          const prev = pickFlags.get(p.id);
          if (!prev || REASON_ORDER[flag.reason] < REASON_ORDER[prev.reason])
            pickFlags.set(p.id, flag);
        }
      } else {
        const flag: CalendarFlag = {
          pickId: null,
          mealType: type,
          mealName: null,
          eventTitle: ev.title,
          timeLabel,
          reason: neg.reason,
        };
        const prev = dayFlags.get(type);
        if (!prev || REASON_ORDER[flag.reason] < REASON_ORDER[prev.reason])
          dayFlags.set(type, flag);
      }
    }
    // An away day with nothing picked at all still gets one
    // whole-day flag, so the day panel can say why planning
    // looks different today. (Whole-day events never reach
    // here — they became the awayNotice above; this covers a
    // long timed away event.)
    if (
      neg.types === "all" &&
      picks.length === 0 &&
      dayFlags.size === 0 &&
      !awayNotice
    ) {
      dayFlags.set("all", {
        pickId: null,
        mealType: null,
        mealName: null,
        eventTitle: ev.title,
        timeLabel,
        reason: neg.reason,
      });
    }
  }
  return {
    pickFlags: [...pickFlags.values()],
    dayFlags: [...dayFlags.values()],
    awayNotice,
  };
}

/** The plain-words reason a flag reads with. */
export function flagReasonWord(reason: CalendarFlag["reason"]): string {
  if (reason === "away") return "you're away that day";
  if (reason === "eatout") return "you're eating out";
  return "it covers that meal's usual time";
}
