import {
lazy,
Suspense,
useEffect,
useRef,
useState,
type CSSProperties,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { fetchFullHitList } from "./pagedFetch";
import { RingWheel } from "./RingWheel";
import {
InfoButton,
InfoListButton,
InfoListRow,
InfoText,
} from "./InfoButton";
import { appTimeZone, todayKeyInZone } from "./dateFormat";
import {
requestShoppingSection,
type ShoppingSectionTarget,
} from "./shoppingNav";

// Lazy loading (Audit #29, 2026-12-16): the Dashboard's
// shopping-trend chart — and with it the whole Recharts
// library — loads only when the trend section approaches the
// viewport on the real Dashboard (see DeferredTrendChart).
const HitDashboardTrendChart = lazy(
  () =>
    import("./HitDashboardTrendChart").then((m) => ({
      default: m.HitDashboardTrendChart,
    })),
);

/**
 * The trend chart's in-view gate: holds the chart's space
 * (same 140px box, so nothing shifts when the chart lands)
 * and mounts the lazy chart the first time the section comes
 * within 200px of the viewport. The chooser's doorway preview
 * and the walk-in fill overlay render this same Dashboard as
 * a picture — a preview never triggers the load; the real
 * Dashboard mounts its own gate when the walk lands.
 */
function DeferredTrendChart({
  trend,
}: {
  trend: { label: string; spentCents: number | null }[];
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || inView) return;
    if (el.closest(".doorway-preview, .entry-fill-overlay")) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [inView]);
  return (
    <div
      ref={ref}
      className="mt-2"
      style={{ height: 140 }}
      aria-label="Monthly grocery spend trend"
    >
      {inView && (
        <Suspense
          fallback={
            <p
              className="pt-3 text-sm font-semibold"
              style={{ color: "var(--dim)" }}
            >
              Drawing the trend…
            </p>
          }
        >
          <HitDashboardTrendChart trend={trend} />
        </Suspense>
      )}
    </div>
  );
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
function moneyWhole(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-CA")}`;
}
const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
function fmtDayShort(key: string): string {
  const [, m = 1, d = 1] = key.split("-").map(Number);
  return `${MONTH_SHORT[m - 1] ?? ""} ${d}`;
}

/**
 * The HIT Dashboard tab (Derek, 2026-11-27): the new first
 * tab of the household side, holding the SM Rubel task
 * dashboard's content — greeting, week strip, stocked ring,
 * and (from 2026-11-27, replacing the Today's tasks section
 * at Derek's ask) graphs pulled from Analytics: the budget
 * meter and the month's spending by category with its
 * shopping trend — condensed into a single phone-width
 * column, as approved in the hit-task-dashboard-previews
 * artifact and then implemented over the whole HIT side.
 * The Daily planner timeline section was removed later the
 * same day at Derek's ask, replaced by a third Analytics
 * pull in its place: Savings this month, the report's own
 * savedCents — what sales and lowest prices saved, paid
 * below each item's usual price on the month's receipts.
 * Every figure is REAL, read from the same queries the tabs
 * themselves use (["hit"], ["planner"], and the Analytics
 * live month report): the ring is the HIT List's own
 * in-stock share, the category tiles are the HIT List's
 * real categories in their own order, the week strip's dots
 * and the planned-days count are the planner's actual picks,
 * and the budget/spending/savings figures are the Analytics
 * report's own. Nothing here is sampled or illustrative.
 *
 * "Running low" on this tab: an item with exactly 1 on hand,
 * or — while Item Pars are on — an item below its par. Out
 * of stock is counted separately and never double-counted
 * as low.
 *
 * The three stock rows are interactive (Derek, 2026-11-28):
 * Out of stock lists first, then Running low, then Meals
 * planned, and each row carries an item-list ⓘ
 * (InfoListButton) naming exactly the items behind its
 * count — the popup shows ten rows and scrolls internally
 * for the rest, latched open so scrolling it never closes
 * or times it out. Each stock item also carries its state
 * as a coloured tag — "Low" in orange, "Out" in red — on
 * its popup row, beside its row's count, and in the Low
 * stock watch line, so no state is left to inference.
 * The category tiles follow the same rule: each tile
 * counts its low and out items separately and states
 * them apart — "2 Out", "3 Low", "1 Out · 2 Low" — in
 * the same red / orange, never a combined "low or out".
 *
 * The two stock rows are also navigation (Derek,
 * 2026-11-28): tapping Out of stock or Running low raises
 * a shoppingNav request for that section and switches to
 * the Shopping List tab, which lands expanded on its Out
 * of Stock / Low Stock section. Tapping the row's ⓘ only
 * opens its item popup — it never navigates.
 */

type GoTab = "dashboard" | "meals" | "shopping" | "hit";

/** A date key ("2026-11-27") shifted by whole days, in UTC
    arithmetic so the app's zone never skews the calendar. */
function shiftKey(key: string, days: number): string {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}

function weekdayShort(key: string): string {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-CA", {
    weekday: "short",
    timeZone: "UTC",
  });
}

function dayNumber(key: string): string {
  return String(Number(key.split("-")[2] ?? 1));
}

const cardStyle: CSSProperties = {
  backgroundColor: "var(--surface)",
  borderColor: "var(--border)",
  boxShadow: "0 1px 2px rgba(20,22,26,.05), 0 10px 28px rgba(20,22,26,.06)",
};

export function HitDashboard({
  onGoTab,
  onOpenAnalytics,
}: {
  onGoTab: (tab: GoTab) => void;
  onOpenAnalytics?: () => void;
}) {
  const hit = useQuery({
    queryKey: ["hit"],
    queryFn: () => fetchFullHitList(),
  });
  const planner = useQuery({
    queryKey: ["planner"],
    queryFn: () => api.getPlanner({}),
  });
  const archive = useQuery({
    queryKey: ["hitAnalyticsArchive"],
    queryFn: () => api.getHitAnalyticsArchive({}),
  });
  const currentMonth = archive.data?.currentMonth ?? null;
  const analytics = useQuery({
    queryKey: ["hitAnalyticsMonth", currentMonth],
    queryFn: () => api.getHitAnalyticsMonth({ month: currentMonth ?? "" }),
    enabled: currentMonth != null,
  });
  const report = analytics.data?.report ?? null;
  const budget = report?.budget ?? null;

  const today = todayKeyInZone();
  const now = new Date();
  const dateLine = now
    .toLocaleDateString("en-CA", {
      timeZone: appTimeZone(),
      weekday: "long",
      month: "long",
      day: "numeric",
    })
    .toUpperCase();
  const hour = Number(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: appTimeZone(),
      hour: "numeric",
      hourCycle: "h23",
    }).format(now),
  );
  const greeting =
    hour < 12
      ? "Good morning"
      : hour < 18
        ? "Good afternoon"
        : "Good evening";

  // Week strip: Monday..Sunday of the current week.
  const [ty = 1970, tm = 1, td = 1] = today.split("-").map(Number);
  const dow = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay(); // 0 Sun
  const monday = shiftKey(today, -((dow + 6) % 7));
  const weekKeys = Array.from({ length: 7 }, (_, i) => shiftKey(monday, i));

  const items = hit.data?.items ?? [];
  const total = hit.data?.totalItems ?? 0;
  const inStock = hit.data?.inStock ?? 0;
  const out = hit.data?.outOfStock ?? 0;
  const parsOn = hit.data?.parsEnabled ?? false;
  const low = items.filter(
    (i) => i.stock > 0 && (i.stock === 1 || (parsOn && i.belowPar)),
  ).length;
  const stockedPct = total > 0 ? Math.round((inStock / total) * 100) : 0;

  // Categories in the HIT List's own (first-appearance) order.
  // Low and out are counted SEPARATELY per category (Derek,
  // 2026-11-28): the tiles state each state with its own
  // count — "2 Out", "3 Low", or both — never a combined
  // "low or out" that leaves the reader guessing which.
  // Same definitions as the stock rows: out is stock 0;
  // low is the `low` filter (stock > 0 and stock 1, or
  // below par while pars are on).
  const categories: {
    name: string;
    total: number;
    stocked: number;
    low: number;
    out: number;
  }[] = [];
  for (const i of items) {
    let c = categories.find((x) => x.name === i.category);
    if (!c) {
      c = { name: i.category, total: 0, stocked: 0, low: 0, out: 0 };
      categories.push(c);
    }
    c.total += 1;
    if (i.stock > 0) c.stocked += 1;
    if (i.stock === 0) c.out += 1;
    else if (i.stock === 1 || (parsOn && i.belowPar)) c.low += 1;
  }

  const picks = planner.data?.picks ?? [];
  const plannedDays = weekKeys.filter((k) =>
    picks.some((p) => p.date === k),
  ).length;

  // The stock rows' item lists (Derek, 2026-11-28): each of
  // the Household stocked card's three rows carries an ⓘ
  // listing exactly the items behind its count — out of
  // stock first (its row also lists first), then running
  // low, then this week's planned meals in day order (meal
  // types in day order within a day). Same definitions as
  // the counts themselves: out is stock 0; low is the `low`
  // filter above.
  const outItems = items.filter((i) => i.stock === 0);
  const lowItems = items.filter(
    (i) => i.stock > 0 && (i.stock === 1 || (parsOn && i.belowPar)),
  );
  // State tags (Derek, 2026-11-28): every item the stock
  // rows name — in their ⓘ popups, and on the rows
  // themselves where they summarise item states — carries
  // its state as a coloured tag instead of leaving the
  // reader to infer it from the list it sits in: "Out" in
  // red, "Low" in orange.
  const OUT_TAG = {
    label: "Out",
    color: "var(--out-text)",
    backgroundColor: "var(--out-bg)",
  };
  const LOW_TAG = {
    label: "Low",
    color: "var(--amber)",
    backgroundColor: "var(--amber-soft)",
  };
  const MEAL_ORDER: Record<string, number> = {
    breakfast: 0,
    lunch: 1,
    dinner: 2,
    snack: 3,
  };
  const weekPicks = picks
    .filter((p) => weekKeys.includes(p.date))
    .slice()
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (MEAL_ORDER[a.mealType] ?? 9) - (MEAL_ORDER[b.mealType] ?? 9),
    );

  // Analytics graphs pulled onto the dashboard (Derek,
  // 2026-11-27 — replaces Today's tasks): the budget meter,
  // the month's spending, and (replacing the Daily planner
  // section) the month's savings, read from the SAME live
  // current-month report Analytics shows. No budget set or
  // no receipts yet shows the report's own honest empty
  // state, never an invented figure.
  const budgetCents = budget?.monthlyBudgetCents ?? null;
  const spentCents = report?.spentCents ?? null;
  const budgetPct =
    budgetCents != null && budgetCents > 0 && spentCents != null
      ? Math.round((spentCents / budgetCents) * 100)
      : null;
  const budgetOver =
    budgetCents != null && spentCents != null && spentCents > budgetCents;
  const budgetFrac =
    budgetCents != null && budgetCents > 0 && spentCents != null
      ? Math.min(1, spentCents / budgetCents)
      : 0;
  const spendCats = report?.categories ?? [];
  const maxCatCents = Math.max(1, ...spendCats.map((c) => c.cents));
  const trendPoints = (report?.trend ?? []).filter((x) => x.spentCents != null);

  const loading = hit.isPending || planner.isPending;

  return (
    <div className="pt-3">
      {/* Greeting */}
      <div>
        <div
          className="text-[13px] font-extrabold tracking-wide"
          style={{ color: "var(--dim)" }}
        >
          {dateLine}
        </div>
        <h2 className="mt-1 text-2xl font-extrabold leading-tight">
          {greeting}, Derek
        </h2>
        <p className="mt-0.5 text-sm font-semibold" style={{ color: "var(--dim)" }}>
          Your house at a glance — stocked, low, and what's for dinner.
        </p>
      </div>

      {/* Week strip */}
      <div className="mt-4 flex gap-1.5" role="group" aria-label="This week">
        {weekKeys.map((k) => {
          const isToday = k === today;
          const hasPicks = picks.some((p) => p.date === k);
          return (
            <button
              key={k}
              type="button"
              onClick={() => onGoTab("meals")}
              aria-label={`${weekdayShort(k)} ${dayNumber(k)}${isToday ? " (today)" : ""} — open Meal Planner`}
              className="flex min-w-0 flex-1 flex-col items-center rounded-2xl border px-1 py-2"
              style={
                isToday
                  ? {
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                      borderColor: "transparent",
                    }
                  : {
                      backgroundColor: "var(--surface)",
                      borderColor: "var(--border)",
                      color: "var(--text)",
                    }
              }
            >
              <span
                className="text-[13px] font-extrabold uppercase"
                style={isToday ? { opacity: 0.7 } : { color: "var(--dim)" }}
              >
                {weekdayShort(k)}
              </span>
              <span className="text-lg font-extrabold leading-tight">
                {dayNumber(k)}
              </span>
              <span
                className="mt-1 h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: hasPicks
                    ? "var(--dash-lime)"
                    : "var(--border)",
                }}
                aria-hidden
              />
            </button>
          );
        })}
      </div>

      {loading ? (
        <p className="pt-6 text-sm font-semibold" style={{ color: "var(--dim)" }}>
          Loading your house…
        </p>
      ) : (
        <>
          {/* Household stocked */}
          <section
            aria-label="Household stocked"
            className="mt-4 rounded-[22px] border p-4"
            style={cardStyle}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold">Household stocked</h3>
                <p className="text-[13px] font-semibold" style={{ color: "var(--dim)" }}>
                  Across all your HIT List categories
                </p>
              </div>
              <button
                type="button"
                onClick={() => onGoTab("hit")}
                className="shrink-0 px-1 text-[13px] font-extrabold underline underline-offset-4"
              >
                Open list
              </button>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <RingWheel
                frac={total > 0 ? inStock / total : 0}
                centerText={`${stockedPct}%`}
                ariaLabel={`${stockedPct}% of tracked items are in stock`}
                arcColor="var(--dash-lime)"
              />
              <div className="grid min-w-0 flex-1 gap-2">
                {(
                  [
                    {
                      label: "Out of stock",
                      value: `${out} item${out === 1 ? "" : "s"}`,
                      tag: OUT_TAG,
                      navTarget: "out",
                      navSection: "Out of Stock",
                      entries: outItems.map((i) => ({
                        key: `out-${i.item}`,
                        main: i.item,
                        detail: i.store || i.category,
                        tag: OUT_TAG,
                      })),
                    },
                    {
                      label: "Running low",
                      value: `${low} item${low === 1 ? "" : "s"}`,
                      tag: LOW_TAG,
                      navTarget: "low",
                      navSection: "Low Stock",
                      entries: lowItems.map((i) => ({
                        key: `low-${i.item}`,
                        main: i.item,
                        detail:
                          parsOn && i.belowPar
                            ? `${i.stock} left · below par`
                            : `${i.stock} left`,
                        tag: LOW_TAG,
                      })),
                    },
                    {
                      label: "Meals planned",
                      value: `${plannedDays} of 7 days`,
                      tag: undefined,
                      navTarget: undefined,
                      navSection: undefined,
                      entries: weekPicks.map((p) => ({
                        key: `meal-${p.id}`,
                        main: p.mealName,
                        detail: `${weekdayShort(p.date)} ${dayNumber(p.date)} · ${
                          p.mealType.charAt(0).toUpperCase() +
                          p.mealType.slice(1)
                        }`,
                        tag: undefined,
                      })),
                    },
                  ] as {
                    label: string;
                    value: string;
                    tag:
                      | { label: string; color: string; backgroundColor: string }
                      | undefined;
                    navTarget: ShoppingSectionTarget | undefined;
                    navSection: string | undefined;
                    entries: {
                      key: string;
                      main: string;
                      detail: string;
                      tag:
                        | {
                            label: string;
                            color: string;
                            backgroundColor: string;
                          }
                        | undefined;
                    }[];
                  }[]
                ).map((r) => {
                  const goShopping = r.navTarget
                    ? () => {
                        requestShoppingSection(
                          r.navTarget as ShoppingSectionTarget,
                        );
                        onGoTab("shopping");
                      }
                    : undefined;
                  return (
                  <div
                    key={r.label}
                    role={goShopping ? "button" : undefined}
                    tabIndex={goShopping ? 0 : undefined}
                    aria-label={
                      goShopping
                        ? `${r.label}: ${r.value} — open Shopping List, ${r.navSection} section`
                        : undefined
                    }
                    onClick={
                      goShopping
                        ? (e) => {
                            // The row's ⓘ opens its item popup
                            // only — a press inside it must
                            // never navigate away.
                            if (
                              e.target instanceof Element &&
                              e.target.closest("[data-list-info-root]")
                            )
                              return;
                            goShopping();
                          }
                        : undefined
                    }
                    onKeyDown={
                      goShopping
                        ? (e) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              goShopping();
                            }
                          }
                        : undefined
                    }
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2${goShopping ? " cursor-pointer" : ""}`}
                    style={{
                      backgroundColor: "var(--surface-alt)",
                      borderColor: "var(--border)",
                    }}
                  >
                    <span className="text-[13px] font-bold">{r.label}</span>
                    <span className="flex items-center gap-1.5">
                      {r.tag && (
                        <span
                          className="rounded-full px-1.5 py-px text-[11px] font-extrabold"
                          style={{
                            color: r.tag.color,
                            backgroundColor: r.tag.backgroundColor,
                          }}
                        >
                          {r.tag.label}
                        </span>
                      )}
                      <span className="whitespace-nowrap text-sm font-extrabold">
                        {r.value}
                      </span>
                      {goShopping && (
                        <span
                          aria-hidden="true"
                          className="text-sm font-extrabold"
                          style={{ color: "var(--dim)" }}
                        >
                          ›
                        </span>
                      )}
                      {r.entries.length > 0 && (
                        <InfoListButton
                          ariaLabel={`${r.label} — show the ${r.entries.length === 1 ? "item" : "items"}`}
                          heading={r.label}
                          count={r.entries.length}
                          align="right"
                        >
                          {r.entries.map((e) => (
                            <InfoListRow
                              key={e.key}
                              main={e.main}
                              detail={e.detail}
                              tag={e.tag}
                            />
                          ))}
                        </InfoListButton>
                      )}
                    </span>
                  </div>
                  );
                })}
              </div>
            </div>
            {categories.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {categories.map((c, idx) => {
                  const slot = (idx % 6) + 1;
                  const share = c.total > 0 ? c.stocked / c.total : 0;
                  return (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => onGoTab("hit")}
                      className="rounded-2xl p-3 text-left"
                      style={{
                        backgroundColor: `var(--cat-${slot}-bg)`,
                        color: `var(--cat-${slot}-fg)`,
                      }}
                      aria-label={`${c.name}: ${c.stocked} of ${c.total} stocked${
                        c.out > 0
                          ? `, ${c.out} out of stock`
                          : ""
                      }${c.low > 0 ? `, ${c.low} running low` : ""} — open HIT List`}
                    >
                      <span className="block truncate text-sm font-extrabold">
                        {c.name}
                      </span>
                      <span className="block text-[13px] font-bold opacity-80">
                        {c.out === 0 && c.low === 0 ? (
                          "Stocked"
                        ) : (
                          <>
                            {c.out > 0 && (
                              <span style={{ color: "var(--out-text)" }}>
                                {c.out} Out
                              </span>
                            )}
                            {c.out > 0 && c.low > 0 && " · "}
                            {c.low > 0 && (
                              <span style={{ color: "var(--amber)" }}>
                                {c.low} Low
                              </span>
                            )}
                          </>
                        )}
                      </span>
                      <span
                        className="mt-2 block h-[7px] overflow-hidden rounded-full"
                        style={{ backgroundColor: "rgba(120,120,110,.25)" }}
                        aria-hidden
                      >
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.round(share * 100)}%`,
                            backgroundColor: `var(--cat-${slot}-dot)`,
                          }}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Savings this month — from Analytics (Derek,
              2026-11-27, replacing the Daily planner section):
              the report's savedCents — receipt lines this month
              paid below each item's usual (median observed)
              price, i.e. what sales and lowest prices saved.
              Null until an item has both a price history and a
              receipt this month; the card then shows the
              report's own not-measurable-yet state. */}
          <section
            aria-label="Savings this month"
            className="mt-3 rounded-[22px] border p-4"
            style={cardStyle}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-1.5 text-base font-extrabold">
                  Savings this month
                  <InfoButton ariaLabel="What Savings this month means">
                    <InfoText>
                      Paid below your usual price on this month&apos;s
                      receipts, measured against each item&apos;s own
                      price history — what sales and lowest prices
                      saved you.
                    </InfoText>
                  </InfoButton>
                </h3>
                <p className="text-[13px] font-semibold" style={{ color: "var(--dim)" }}>
                  {report ? `${report.monthLabel} so far · from Analytics` : "From Analytics"}
                </p>
              </div>
              {onOpenAnalytics && (
                <button
                  type="button"
                  onClick={onOpenAnalytics}
                  className="shrink-0 px-1 text-[13px] font-extrabold underline underline-offset-4"
                >
                  Full analytics
                </button>
              )}
            </div>
            {analytics.isPending || archive.isPending ? (
              <p className="mt-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                Adding up the month…
              </p>
            ) : report?.savedCents != null ? (
              <>
                <p className="mt-3 text-3xl font-extrabold leading-tight">
                  {money(report.savedCents)}
                </p>
                <p className="mt-1 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                  saved buying on sale and at the lowest price this month
                </p>
              </>
            ) : (
              <p className="mt-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                Not measurable yet — an item needs both a price
                history and a receipt this month.
              </p>
            )}
          </section>

          {/* Budget meter — from Analytics (Derek, 2026-11-27) */}
          <section
            aria-label="This month's budget"
            className="mt-3 rounded-[22px] border p-4"
            style={cardStyle}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold">This month's budget</h3>
                <p className="text-[13px] font-semibold" style={{ color: "var(--dim)" }}>
                  {report ? `${report.monthLabel} so far · from Analytics` : "From Analytics"}
                </p>
              </div>
              {onOpenAnalytics && (
                <button
                  type="button"
                  onClick={onOpenAnalytics}
                  className="shrink-0 px-1 text-[13px] font-extrabold underline underline-offset-4"
                >
                  Full analytics
                </button>
              )}
            </div>
            {analytics.isPending || archive.isPending ? (
              <p className="mt-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                Adding up the month…
              </p>
            ) : budgetCents != null && spentCents != null ? (
              <>
                <div className="mt-3 flex items-center gap-3">
                  <RingWheel
                    frac={budgetFrac}
                    centerText={`${budgetPct ?? 0}%`}
                    ariaLabel={`Budget meter: ${budgetPct ?? 0}% of this month's budget used`}
                    arcColor={budgetOver ? "var(--red)" : "var(--accent)"}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold" style={{ color: "var(--dim)" }}>
                      <b style={{ color: "var(--text)" }}>{money(spentCents)}</b>{" "}
                      spent of {money(budgetCents)} this month
                    </p>
                    {budgetOver ? (
                      <p className="mt-1 text-sm font-bold" style={{ color: "var(--red)" }}>
                        Over budget by {money(spentCents - budgetCents)}
                      </p>
                    ) : (
                      <p className="mt-1 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                        {money(budgetCents - spentCents)} left this month
                      </p>
                    )}
                    {budget?.forecastCents != null && (
                      <p className="mt-1 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                        On pace for about <b style={{ color: "var(--text)" }}>{money(budget.forecastCents)}</b>
                      </p>
                    )}
                    {budget?.nextPayday != null && (
                      <p className="mt-1 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                        Next payday <b style={{ color: "var(--text)" }}>{fmtDayShort(budget.nextPayday)}</b>
                      </p>
                    )}
                  </div>
                </div>
                <div
                  className="mt-3 h-2.5 overflow-hidden rounded-full"
                  style={{ backgroundColor: "var(--surface-alt)" }}
                  aria-hidden
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, budgetPct ?? 0)}%`,
                      backgroundColor: budgetOver ? "var(--red)" : "var(--accent)",
                    }}
                  />
                </div>
              </>
            ) : (
              <p className="mt-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                No monthly budget is set yet. Set one in Analytics — Budget &amp; payday — and this meter will pace the month against it.
              </p>
            )}
          </section>

          {/* Spending graphs — from Analytics */}
          <section
            aria-label="Spending this month"
            className="mt-3 rounded-[22px] border p-4"
            style={cardStyle}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold">Spending this month</h3>
                <p className="text-[13px] font-semibold" style={{ color: "var(--dim)" }}>
                  By category, from this month's receipts
                </p>
              </div>
              {report && (
                <span className="shrink-0 text-sm font-extrabold">
                  {moneyWhole(report.spentCents)} total
                </span>
              )}
            </div>
            {analytics.isPending || archive.isPending ? (
              <p className="mt-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                Adding up the month…
              </p>
            ) : spendCats.length === 0 ? (
              <p className="mt-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                No priced receipt lines this month yet — scan and confirm a receipt and the breakdown appears here.
              </p>
            ) : (
              <div className="mt-3 flex flex-col gap-3">
                {spendCats.slice(0, 6).map((c, i) => (
                  <div
                    key={c.name}
                    className="grid items-center gap-2.5"
                    style={{ gridTemplateColumns: "92px 1fr 64px" }}
                  >
                    <span className="text-sm font-semibold leading-tight">{c.name}</span>
                    <span
                      className="h-3 overflow-hidden rounded-full"
                      style={{ backgroundColor: "var(--surface-alt)" }}
                      aria-hidden
                    >
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${Math.round((c.cents / maxCatCents) * 100)}%`,
                          backgroundColor: `var(--cat-${(i % 6) + 1}-dot)`,
                        }}
                      />
                    </span>
                    <span className="text-right text-sm font-extrabold">{money(c.cents)}</span>
                  </div>
                ))}
              </div>
            )}
            {trendPoints.length >= 2 && report && (
              <div className="mt-4 border-t pt-3" style={{ borderColor: "var(--border)" }}>
                <p className="text-[13px] font-extrabold" style={{ color: "var(--dim)" }}>
                  Shopping trend
                  {report.deltaPct != null
                    ? ` · ${report.deltaPct > 0 ? "+" : ""}${report.deltaPct}% this month`
                    : ""}
                </p>
                <DeferredTrendChart trend={report.trend} />
              </div>
            )}
          </section>

          {(low > 0 || out > 0) && (
            <p className="px-1 pt-3 text-[13px] font-semibold" style={{ color: "var(--dim)" }}>
              Low stock watch:{" "}
              <span style={{ color: "var(--amber)" }}>
                {low} running low
              </span>{" "}
              and{" "}
              <span style={{ color: "var(--out-text)" }}>
                {out} out
              </span>{" "}
              — they're already on your shopping list.
            </p>
          )}
        </>
      )}
    </div>
  );
}
