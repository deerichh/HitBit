// BIT Analytics (Audit #27 code-splitting, 2026-12-16): the
// sales & budget analytics, the servings panel, the Ed's manager
// charts and the count-history trends view, split out of
// BitApp.tsx into their own lazily-loaded chunk — including the
// Recharts chart library, which only this chunk (and the HIT
// analytics/dashboard chunks) needs. The BIT shell loads this
// module on demand when the Analytics tab opens (or when the
// Ed's production snapshot renders on the Dashboard).
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { EDS_REAL_SCOOP_PROFILE } from "./bitPacks";
import { TopPopupShell } from "./TopPopup";
import {
  BitIconChip,
  BitInfoTextButton,
  EDS_MADE_IN_HOUSE_CATEGORIES,
  EDS_STANDARD_FLAVOURS,
  formatExpiryDate,
  fmtCount,
  fmtMoney,
  fmtMoneyShort,
  isEdsRealScoop,
  roundDate,
  type BitAnalytics,
  type BitAnalyticsMonth,
  type BitBusiness,
  type BitGlyphKind,
  type BitItem,
  type BitTint,
  type BitTrends,
} from "./bitShared";

const FIELDS = actionFields<typeof Actions>();

// ---- Analytics: count history (Alpha 0.79 as Trends; renamed
// Analytics and moved to its own header tab, Derek, 2026-12-07)
// Everything shown comes from getBitTrends: the per-item
// snapshots finishBitRound has written since Alpha 0.79 plus the
// stock events logged outside checks. Until the first check is
// finished there is no history, and the view says so honestly —
// nothing is backfilled. This is the stock-trends half of
// the Analytics tab; the sales & budget half (businesses with a
// stored monthly dataset) renders above it in AnalyticsHubTab.



/** One item's count history as a bare line chart (Derek,
    2026-12-08): the counted line across its finished checks
    and nothing else on the plot — the variance / below-par
    reading that used to print as text under the series lives
    in the ⓘ beside the item's name. */
function TrendCountItem({
  it,
  showCategory,
}: {
  it: BitTrends["items"][number];
  showCategory: boolean;
}) {
  const points = it.checks.map((c) => ({
    label: roundDate(c.at),
    counted: c.counted,
  }));
  const varianceText =
    (it.varianceCount > 0
      ? `Varied from book in ${it.varianceCount} of ${it.checks.length} check${it.checks.length === 1 ? "" : "s"}.`
      : "Matched book every check.") +
    (it.belowParCount > 0
      ? ` At or below par in ${it.belowParCount} check${it.belowParCount === 1 ? "" : "s"}.`
      : "");
  return (
    <div
      className="border-b py-2 last:border-b-0"
      style={{ borderColor: "var(--border)" }}
    >
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <span className="min-w-0">
          {it.name}
          <span className="font-normal text-[var(--dim)]">
            {" "}
            · {showCategory ? `${it.category} · ` : ""}par{" "}
            {it.currentPar}
          </span>
        </span>
        <BitInfoTextButton
          ariaLabel={`About counts for ${it.name}`}
          text={varianceText}
        />
      </p>
      {points.length > 0 && (
        <div style={{ width: "100%", height: 76 }}>
          <ResponsiveContainer>
            <LineChart
              data={points}
              margin={{ top: 6, right: 6, bottom: 0, left: 6 }}
            >
              <CartesianGrid
                stroke="var(--border)"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: "var(--dim)" }}
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
                interval="preserveStartEnd"
              />
              <YAxis hide domain={["auto", "auto"]} />
              <Tooltip
                formatter={(v) => [
                  fmtCount(typeof v === "number" ? v : 0),
                  "Counted",
                ]}
              />
              <Line
                type="monotone"
                dataKey="counted"
                name="Counted"
                stroke="var(--accent)"
                strokeWidth={2}
                dot={points.length < 3}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function TrendsView({
  business,
  onBack,
  sampleMode = false,
}: {
  business: BitBusiness;
  onBack?: () => void;
  sampleMode?: boolean;
}) {
  const trends = useQuery({
    queryKey: ["bit-trends", business.id],
    queryFn: async () =>
      await api.getBitTrends({ businessId: business.id }),
  });
  // Ed's Real Scoop curation (Derek, 2026-12-07): on Ed's the
  // history reads in the shop's own terms — flavours and tubs
  // first, grouped by the profile's made-in-house categories,
  // with tub usage (what was scooped) split from ingredient
  // usage (what went into making). Every other business keeps
  // the generic wording and flat lists exactly as they were.
  const eds = isEdsRealScoop(business);
  const data: BitTrends | undefined = trends.data;
  const withUsage = (data?.items ?? []).filter((i) => i.intervals > 0);
  const suggestions = (data?.items ?? []).filter(
    (i) => i.suggestedPar != null && i.suggestedPar !== i.currentPar,
  );
  // Running low watchlist (Alpha 0.84): every item getBitTrends
  // could honestly forecast, soonest run-out first.
  const runningLow = (data?.items ?? [])
    .flatMap((i) => (i.forecast ? [{ name: i.name, ...i.forecast }] : []))
    .sort((a, b) => a.daysOfCover - b.daysOfCover);

  return (
    <div className="flex flex-col gap-2 pt-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-bold">
          {eds ? "Flavour & stock history" : "Count history"}
        </h3>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
          >
            ← Back to checks
          </button>
        )}
      </div>

      {sampleMode && (
        <>
          <section
            aria-label="Sample count history"
            className="rounded-3xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            <h4 className="flex items-center gap-1.5 text-base font-bold">
              Running low — sample year
              <BitInfoTextButton
                ariaLabel="About the sample running-low list"
                text="From the simulated 12-month sample: the flavours with the tightest typical days of cover, sampled weekly the way BIT derives it (on-hand ÷ average daily usage, pars at 2 tubs). Everything else in the sample year ran heavier — the full cover table is in Days of cover above."
              />
            </h4>
            <ul className="mt-1 flex flex-col gap-1 text-sm">
              {[...EDS_SAMPLE_COVER]
                .sort((a, b) => a.cover - b.cover)
                .slice(0, 6)
                .map((f) => (
                  <li
                    key={f.name}
                    className="flex items-baseline justify-between gap-2"
                  >
                    <span className="min-w-0">{f.name}</span>
                    <span className="shrink-0 font-semibold">
                      {f.cover.toFixed(1)} days of cover
                    </span>
                  </li>
                ))}
            </ul>
          </section>
          <section
            aria-label="Sample tubs scooped by month"
            className="rounded-3xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            <h4 className="text-base font-bold">
              Tubs scooped by month — sample year
            </h4>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              874 tubs scooped across the sample year, counted weekly
              in the test the way finished checks count them here.
            </p>
            <EdsSampleLine
              label="Line chart: sample tubs scooped per month — July highest at 114"
              points={EDS_SAMPLE_MONTHLY.map((m) => ({
                label: m.label,
                scooped: m.scooped,
              }))}
              series={[
                { key: "scooped", name: "Tubs scooped", stroke: "var(--accent)" },
              ]}
              format={(v) => fmtCount(v)}
            />
          </section>
        </>
      )}

      {!sampleMode && trends.isPending && (
        <p className="py-4 text-center text-sm text-[var(--dim)]">
          Loading analytics…
        </p>
      )}
      {!sampleMode && trends.isError && (
        <p role="alert" className="text-sm font-semibold text-[var(--red)]">
          Analytics couldn&rsquo;t load. Please try again.
        </p>
      )}
      {!sampleMode && data && !data.hasHistory && (
        <div
          className="rounded-3xl border p-4 text-center"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <p className="flex items-center justify-center gap-1.5 text-base font-bold">
            No count history yet
            <BitInfoTextButton
              ariaLabel="About count history"
              text={
                eds
                  ? "Analytics build from your finished inventory checks — finish a check and tub counts over time, what was scooped between checks, what went into making, and running-low forecasts for flavours and base ingredients start appearing here. For the stock on hand right now — flavours on and the standard list — see the Dashboard."
                  : "Analytics build from your finished inventory checks — finish a check and counts over time, usage between checks, and running-low forecasts start appearing here."
              }
            />
          </p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Finish a check and the count charts start appearing
            here.
          </p>
        </div>
      )}

      {!sampleMode && data && data.hasHistory && (
        <>
          {(runningLow.length > 0 || data.notEnoughHistory > 0) && (
            <section
              aria-label="Running low"
              className="rounded-3xl border p-4"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
            >
              <h4 className="flex items-center gap-1.5 text-base font-bold">
                Running low
                <BitInfoTextButton
                  ariaLabel="About Running low"
                  text={
                    eds
                      ? "Stockout forecasts from your count history: on-hand ÷ average daily usage between checks. For a made-in-house tub this is when to schedule the next batch, not when to order — the base ingredients below it are what need ordering in time."
                      : "Stockout forecasts from your count history: on-hand ÷ average daily usage between checks."
                  }
                />
              </h4>
              {runningLow.length > 0 && (
                <ul className="mt-1 flex flex-col gap-1 text-sm">
                  {runningLow.map((r) => (
                    <li
                      key={r.name}
                      className="flex items-baseline justify-between gap-2"
                    >
                      <span className="min-w-0">{r.name}</span>
                      <span className="shrink-0 text-right">
                        <span className="font-semibold">
                          {r.daysOfCover.toFixed(1)} days of cover
                        </span>
                        <span className="block text-xs font-normal text-[var(--dim)]">
                          {fmtCount(r.onHand)} on hand ·{" "}
                          {fmtCount(r.avgDailyUsage)}/day · runs out{" "}
                          {formatExpiryDate(r.runOutDate)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {data.notEnoughHistory > 0 && (
                <p className="mt-1 text-xs text-[var(--dim)]">
                  {data.notEnoughHistory} item
                  {data.notEnoughHistory === 1
                    ? " doesn't"
                    : "s don't"}{" "}
                  have enough count history yet to forecast.
                </p>
              )}
            </section>
          )}

          <section
            aria-label="Counts over time"
            className="rounded-3xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
          >
            <h4 className="text-base font-bold">
              {eds ? "Tub & stock counts over time" : "Counts over time"}
            </h4>
            {eds ? (
              // Ed's: the same per-item history, grouped under
              // the profile's categories in profile order —
              // made-in-house tubs first, then what goes into
              // making them, then cones, take-home and counter.
              <div className="mt-1 flex flex-col">
                {[
                  ...EDS_REAL_SCOOP_PROFILE.categories
                    .map((cat) => ({
                      cat,
                      items: data.items.filter((i) => i.category === cat),
                    }))
                    .filter((g) => g.items.length > 0),
                  ...[...new Set(data.items.map((i) => i.category))]
                    .filter(
                      (cat) =>
                        !EDS_REAL_SCOOP_PROFILE.categories.includes(cat),
                    )
                    .map((cat) => ({
                      cat,
                      items: data.items.filter((i) => i.category === cat),
                    })),
                ].map((g) => (
                  <div key={g.cat} className="mt-2 first:mt-0">
                    <p className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">
                      {g.cat}
                    </p>
                    {g.items.map((it) => (
                      <TrendCountItem
                        key={it.name}
                        it={it}
                        showCategory={false}
                      />
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-1 flex flex-col">
                {data.items.map((it) => (
                  <TrendCountItem key={it.name} it={it} showCategory />
                ))}
              </div>
            )}
          </section>

          {withUsage.length > 0 && (
            <section
              aria-label="Usage between checks"
              className="rounded-3xl border p-4"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
            >
              <h4 className="flex items-center gap-1.5 text-base font-bold">
                Usage between checks
                <BitInfoTextButton
                  ariaLabel="About Usage between checks"
                  text={
                    eds
                      ? "Previous count + stock received − next count, from the checks and receipts on record. On Ed's the tubs read as what was scooped and served; the ingredients read as what went into making — the two sides of a production shop."
                      : "Previous count + stock received − next count, from the checks and receipts on record."
                  }
                />
              </h4>
              {eds ? (
                <>
                  {[
                    {
                      label: "Tubs — scooped & served",
                      rows: withUsage.filter((i) =>
                        EDS_MADE_IN_HOUSE_CATEGORIES.includes(i.category),
                      ),
                    },
                    {
                      label: "Ingredients & supplies — used in making & serving",
                      rows: withUsage.filter(
                        (i) => !EDS_MADE_IN_HOUSE_CATEGORIES.includes(i.category),
                      ),
                    },
                  ]
                    .filter((g) => g.rows.length > 0)
                    .map((g) => (
                      <div key={g.label} className="mt-2 first:mt-1">
                        <p className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">
                          {g.label}
                        </p>
                        <ul className="mt-1 flex flex-col gap-0.5 text-sm">
                          {g.rows.map((it) => (
                            <li
                              key={it.name}
                              className="flex justify-between gap-2"
                            >
                              <span className="min-w-0">{it.name}</span>
                              <span className="shrink-0 font-semibold">
                                {fmtCount(it.usageTotal)} used over{" "}
                                {it.intervals} interval
                                {it.intervals === 1 ? "" : "s"}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                </>
              ) : (
                <ul className="mt-1 flex flex-col gap-0.5 text-sm">
                  {withUsage.map((it) => (
                    <li key={it.name} className="flex justify-between gap-2">
                      <span className="min-w-0">{it.name}</span>
                      <span className="shrink-0 font-semibold">
                        {fmtCount(it.usageTotal)} used over {it.intervals}{" "}
                        interval{it.intervals === 1 ? "" : "s"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {data.repeatVariances.length > 0 && (
            <section
              aria-label="Repeated variances"
              className="rounded-3xl border p-4"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
            >
              <h4 className="text-base font-bold">Repeated variances</h4>
              <ul className="mt-1 flex flex-col gap-0.5 text-sm">
                {data.repeatVariances.map((r) => (
                  <li key={r.name}>
                    <div className="flex justify-between gap-2">
                      <span className="min-w-0">{r.name}</span>
                      <span className="shrink-0 font-semibold">
                        differed from book {r.varianceCount} times
                      </span>
                    </div>
                    {r.reasons.length > 0 && (
                      <p className="text-xs text-[var(--dim)]">
                        Reasons recorded:{" "}
                        {r.reasons
                          .map(
                            (x) =>
                              `${x.reason}${x.count > 1 ? ` ×${x.count}` : ""}`,
                          )
                          .join(", ")}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.mostBelowPar.length > 0 && (
            <section
              aria-label="Most often at or below par"
              className="rounded-3xl border p-4"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
            >
              <h4 className="text-base font-bold">
                Most often at or below par
              </h4>
              <ul className="mt-1 flex flex-col gap-0.5 text-sm">
                {data.mostBelowPar.map((r) => (
                  <li key={r.name} className="flex justify-between gap-2">
                    <span className="min-w-0">{r.name}</span>
                    <span className="shrink-0 font-semibold">
                      at/below par in {r.belowParCount} check
                      {r.belowParCount === 1 ? "" : "s"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {suggestions.length > 0 && (
            <section
              aria-label="Par suggestions"
              className="rounded-3xl border p-4"
              style={{
                borderColor: "var(--amber)",
                backgroundColor: "var(--surface)",
              }}
            >
              <h4 className="flex items-center gap-1.5 text-base font-bold">
                {eds
                  ? "Batch & par suggestions — suggestions only"
                  : "Par suggestions — suggestions only"}
                <BitInfoTextButton
                  ariaLabel="About par suggestions"
                  text={
                    eds
                      ? "Based on the heaviest usage seen between two checks. For a made-in-house tub the par is a batch trigger — when the count falls to it, the next batch goes on — so a suggestion here is a suggestion for when to make, not when to order. Nothing is changed automatically."
                      : "Based on the heaviest usage seen between two checks. Nothing is changed automatically — set a par from a check's Finish summary or the Inventory tab when a suggestion looks right."
                  }
                />
              </h4>
              <ul className="mt-1 flex flex-col gap-0.5 text-sm">
                {suggestions.map((it) => (
                  <li key={it.name} className="flex justify-between gap-2">
                    <span className="min-w-0">{it.name}</span>
                    <span className="shrink-0 font-semibold">
                      suggested par {it.suggestedPar} (currently{" "}
                      {it.currentPar})
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

// ---- Swipe-to-delete row (Inventory Checks) -----------------------
// A row in a check's populated list: sliding it to the left
// exposes a red Delete box on the right; tapping Delete removes
// the item from the day's list (Derek's request). The WHOLE item
// box slides as one piece — the box's background and corners
// live on the sliding layer itself, not on the content inside
// it — and the sliding box carries NO outline / border (Derek's
// follow-up: it doesn't need to be outlined). The red box it
// reveals is an 88px target exactly as tall as the item box
// (inset-y-0, so it tracks the row's compact height as the row
// content decides it), showing just a small lowercase "x"
// (Derek's wording; the button's accessible name still says
// Delete) centred in the middle of the red box, both ways: the
// button's min-height is zeroed so the global 48px button floor
// can't stretch it past the box's height and push the "x"
// off-centre.
// The drag works with touch and mouse alike (pointer events),
// snaps open past the halfway point, and a tap on the row while
// it is open — or a slide back to the right — closes it without
// deleting. The Delete box is a real button with its own
// accessible name, so it can also be reached and used without
// the gesture; focusing it slides the row open so it is
// visible. A drag suppresses the click that would otherwise
// land on the control the finger or mouse lets go over, so a
// swipe never taps a stepper.

// ---- Analytics screen (Alpha 0.77) ----------------------------------
// The sales & budget half of the Analytics tab (Derek,
// 2026-12-07: Analytics is the charts page — sales and trends
// charted, plus the budget breakdown; the production snapshot
// that used to lead the tab is Dashboard content and lives
// there now). Driven by the business's stored monthly dataset
// (getBitAnalytics), or — in the hub's sample mode — by the
// simulated Ed's 12-month dataset (EDS_SAMPLE_ANALYTICS); with
// no dataset on file the section says so and
// names the charts that will appear. A timeframe showcase:
// exactly one timeframe is selected at a time, and every
// statistic, chart, budget figure, observation and suggestion
// is computed live from the stored monthly rows for that
// timeframe's months (the menu chart is the dataset's annual
// results and is labelled with its period); nothing is
// hard-coded copy. Bare-charts pass (Derek, 2026-12-08):
// every chart on the tab is a bare line chart, and panel
// explanations live in ⓘ info buttons beside the headings
// instead of printed on the tab. The observations and
// suggestions write-ups lead the tab instead (Derek,
// 2026-12-08): a prominent button at the top opens them as
// a bullet-pointed pop-up.

function AnalyticsPanel({
  title,
  info,
  headerAction,
  children,
}: {
  title: string;
  /** Explanatory prose for the panel, carried by the ⓘ
      beside the title instead of printed on the tab
      (Derek, 2026-12-08: bare charts on the tab, extensive
      text in an info button). */
  info?: string;
  /** A control sitting in the title row, at its right end —
      the per-chart By month / By week toggle (Derek,
      2026-12-08). */
  headerAction?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className="rounded-3xl p-4"
      style={{
        backgroundColor: "var(--surface)",
      }}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <h3 className="flex min-w-0 items-center gap-1.5 text-base font-bold">
          {title}
          {info && (
            <BitInfoTextButton ariaLabel={`About ${title}`} text={info} />
          )}
        </h3>
        {headerAction && <div className="ml-auto">{headerAction}</div>}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** Horizontal scroller for a chart in week view (Derek,
    2026-12-08): the panel shows only about 3 months of
    weeks at a time and the rest is reached by scrolling /
    swiping sideways. `widthPct` is the inner chart's width
    as a percentage of the visible panel — 100% means no
    scrolling (month view, or a timeframe of 3 months or
    fewer in week view); e.g. a 12-month timeframe in week
    view is 400%, so exactly a quarter (3 months) is visible
    at once. The outer box scrolls; the inner box carries
    the fixed chart height Recharts needs. */
function WeekChartScroller({
  widthPct,
  height,
  label,
  children,
}: {
  widthPct: number;
  height: number;
  /** Accessible name for the scroll region. */
  label: string;
  children: ReactNode;
}) {
  const scrollable = widthPct > 100;
  return (
    <div
      role={scrollable ? "region" : undefined}
      aria-label={scrollable ? label : undefined}
      tabIndex={scrollable ? 0 : undefined}
      style={{
        width: "100%",
        overflowX: scrollable ? "auto" : "visible",
        overflowY: "hidden",
        WebkitOverflowScrolling: "touch",
      }}
    >
      <div style={{ width: `${widthPct}%`, minWidth: "100%", height }}>
        {children}
      </div>
    </div>
  );
}

/** One chart's own By month / By week toggle (Derek,
    2026-12-08): sits in the chart's title row so each time
    chart switches on its own — Month and Week as compact
    segments, the active one filled with the accent. */
function ChartGranularityToggle({
  chartLabel,
  value,
  onChange,
}: {
  /** The chart's name, for the toggle's accessible label. */
  chartLabel: string;
  value: BitGranularity;
  onChange: (g: BitGranularity) => void;
}) {
  return (
    <div
      className="flex items-center gap-0.5 rounded-full p-0.5"
      role="group"
      aria-label={`View ${chartLabel} by month or by week`}
      style={{ backgroundColor: "var(--surface-alt)" }}
    >
      {(
        [
          { id: "month", label: "Month" },
          { id: "week", label: "Week" },
        ] as { id: BitGranularity; label: string }[]
      ).map((g) => {
        const selected = value === g.id;
        return (
          <button
            key={g.id}
            type="button"
            aria-pressed={selected}
            aria-label={`View ${chartLabel} by ${g.id}`}
            onClick={() => onChange(g.id)}
            className="rounded-full px-3 py-1 text-xs font-bold"
            style={
              selected
                ? {
                    backgroundColor: "var(--accent)",
                    color: "var(--on-accent)",
                  }
                : { color: "var(--dim)" }
            }
          >
            {g.label}
          </button>
        );
      })}
    </div>
  );
}

type BitTimeframe = "quarter" | "firstHalf" | "secondHalf" | "year";

/** "Dec 2025" -> "Dec". */
function monthShortName(label: string): string {
  return label.split(" ")[0] ?? label;
}

/** A month range for picker sublabels: "Sep – Nov 2026" when the
    months share a year, "Dec 2025 – Nov 2026" when they don't. */
function monthRangeLabel(months: BitAnalyticsMonth[]): string {
  const first = months[0];
  const last = months[months.length - 1];
  if (!first || !last) return "";
  if (first.monthKey === last.monthKey) return first.label;
  const sameYear = first.monthKey.slice(0, 4) === last.monthKey.slice(0, 4);
  return sameYear
    ? `${monthShortName(first.label)} – ${last.label}`
    : `${first.label} – ${last.label}`;
}

// ---- Sales chart colours & the weekly view (Derek, 2026-12-08) --
// Fixed series colours for the sales & budget charts. They are
// deliberately NOT the theme accent: in the BIT skin the accent
// IS the teal (#2ec4a6) that Net profit already used, so Revenue
// (drawn in the accent) and Net profit rendered in the exact
// same colour and the Sales & profit chart read as one line.
// Every series now owns a colour, the same in every chart it
// appears in: Revenue blue, Gross profit purple, Net profit
// teal — red-orange in any period that ran at a loss — Cost of
// goods orange, Waste pink, Operating & other yellow.
const REVENUE_COLOR = "#7db1ff";
const GROSS_PROFIT_COLOR = "#b18cff";
const NET_PROFIT_COLOR = "#2ec4a6";
const LOSS_COLOR = "#f2764f";
const COGS_COLOR = "#ff9f68";
const WASTE_COLOR = "#f0839d";
const OPERATING_COLOR = "#eec95e";

type BitGranularity = "month" | "week";

/** The time charts that each carry their own Month / Week
    toggle in their title row (Derek, 2026-12-08). */
type BitChartKey = "salesProfit" | "revenueCosts" | "transactions" | "inventory";

/** The calendar weeks (Monday-start) a month splits into, each
    with its share of the month: the days that fall in that week
    over the days in the month. The weekly chart view splits
    every monthly flow figure (revenue, profit, costs,
    transactions, units) by these shares, so the weeks of a
    month always add back to that month's stored total — the
    dataset on file is monthly, and the weekly view is that
    same data at a finer grain, never new figures. */
function monthWeekSplits(m: BitAnalyticsMonth): {
  axis: string;
  full: string;
  share: number;
}[] {
  const [y = 1970, mo = 1] = m.monthKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const firstDow = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
  const offset = (firstDow + 6) % 7;
  const short = monthShortName(m.label);
  const splits: { axis: string; full: string; share: number }[] = [];
  for (let w = 0; ; w += 1) {
    const rawStart = w * 7 - offset + 1;
    const startDay = Math.max(1, rawStart);
    if (startDay > daysInMonth) break;
    const endDay = Math.min(rawStart + 6, daysInMonth);
    splits.push({
      axis: `${short} W${w + 1}`,
      full: `${m.label} — week ${w + 1} (${short} ${startDay}–${endDay})`,
      share: (endDay - startDay + 1) / daysInMonth,
    });
  }
  return splits;
}

// ---- Ed's 12-month sample (Derek, 2026-12-08) -------------------
// The simulated forward-test dataset behind the Analytics
// tab's "View 12-month sample" toggle: the figures from the
// Ed's Real Scoop 12-month test report (Dec 2025 – Nov 2026,
// prepared for Mark) — NOT the business's live data, never
// written to the server. Monthly sales rows reconcile to the
// report's headlines exactly: revenue $352,873 across 29,447
// transactions and 43,382 units; COGS $91,704 (batch ingredient
// spend $72,296 + packaging/cones $19,408 — the flavour cost
// table below sums to that $72,296); waste $4,211; monthly
// labour hours derived from the report's revenue ÷ sales-per-
// labour-hour (8,068 hours for the year), costed at $20/hr
// plus $4,500/month fixed operating costs to reach net profit.
// The report's gross margin (74.0%) is before waste; the
// monthly dataset deducts waste from gross, so its gross reads
// 72.8% after waste.
const EDS_SAMPLE_ANALYTICS: BitAnalytics = {
  available: true,
  label: "Simulated sample — 12-month forward test",
  periodLabel: "Dec 2025 – Nov 2026",
  months: [
    { monthKey: "2025-12", label: "Dec 2025", daysOpen: 27, transactions: 1916, unitsSold: 2823, revenue: 23757, cogs: 6174, wasteCost: 380, grossProfit: 17203, netProfit: -97, ordersPlaced: 5, stockoutEvents: 0, endingInventoryValue: 3400 },
    { monthKey: "2026-01", label: "Jan 2026", daysOpen: 27, transactions: 1232, unitsSold: 1815, revenue: 14168, cogs: 3682, wasteCost: 420, grossProfit: 10066, netProfit: -2754, ordersPlaced: 4, stockoutEvents: 0, endingInventoryValue: 3100 },
    { monthKey: "2026-02", label: "Feb 2026", daysOpen: 24, transactions: 1164, unitsSold: 1714, revenue: 13272, cogs: 3449, wasteCost: 410, grossProfit: 9413, netProfit: -3247, ordersPlaced: 4, stockoutEvents: 0, endingInventoryValue: 2950 },
    { monthKey: "2026-03", label: "Mar 2026", daysOpen: 27, transactions: 1630, unitsSold: 2401, revenue: 18906, cogs: 4913, wasteCost: 360, grossProfit: 13633, netProfit: -2667, ordersPlaced: 5, stockoutEvents: 0, endingInventoryValue: 3200 },
    { monthKey: "2026-04", label: "Apr 2026", daysOpen: 26, transactions: 2101, unitsSold: 3095, revenue: 24999, cogs: 6497, wasteCost: 300, grossProfit: 18202, netProfit: 2662, ordersPlaced: 5, stockoutEvents: 0, endingInventoryValue: 3350 },
    { monthKey: "2026-05", label: "May 2026", daysOpen: 27, transactions: 2763, unitsSold: 4070, revenue: 32877, cogs: 8544, wasteCost: 320, grossProfit: 24013, netProfit: 6073, ordersPlaced: 6, stockoutEvents: 0, endingInventoryValue: 3600 },
    { monthKey: "2026-06", label: "Jun 2026", daysOpen: 26, transactions: 3574, unitsSold: 5265, revenue: 42891, cogs: 11146, wasteCost: 340, grossProfit: 31405, netProfit: 7705, ordersPlaced: 6, stockoutEvents: 1, endingInventoryValue: 3900 },
    { monthKey: "2026-07", label: "Jul 2026", daysOpen: 27, transactions: 4217, unitsSold: 6212, revenue: 51453, cogs: 13372, wasteCost: 380, grossProfit: 37701, netProfit: 15761, ordersPlaced: 6, stockoutEvents: 6, endingInventoryValue: 3400 },
    { monthKey: "2026-08", label: "Aug 2026", daysOpen: 27, transactions: 4004, unitsSold: 5898, revenue: 48845, cogs: 12694, wasteCost: 360, grossProfit: 35791, netProfit: 10091, ordersPlaced: 6, stockoutEvents: 20, endingInventoryValue: 3300 },
    { monthKey: "2026-09", label: "Sep 2026", daysOpen: 26, transactions: 3000, unitsSold: 4419, revenue: 36001, cogs: 9356, wasteCost: 320, grossProfit: 26325, netProfit: 7745, ordersPlaced: 5, stockoutEvents: 1, endingInventoryValue: 3550 },
    { monthKey: "2026-10", label: "Oct 2026", daysOpen: 27, transactions: 2163, unitsSold: 3186, revenue: 25734, cogs: 6688, wasteCost: 300, grossProfit: 18746, netProfit: 2566, ordersPlaced: 5, stockoutEvents: 0, endingInventoryValue: 3300 },
    { monthKey: "2026-11", label: "Nov 2026", daysOpen: 26, transactions: 1683, unitsSold: 2484, revenue: 19970, cogs: 5189, wasteCost: 321, grossProfit: 14460, netProfit: -2240, ordersPlaced: 5, stockoutEvents: 0, endingInventoryValue: 3450 },
  ],
  // The report's sales mix by product line (units split so the
  // lines sum to the year's 43,382 units sold).
  menu: [
    { name: "Scoops", units: 31471, revenue: 211746 },
    { name: "Pints", units: 4445, revenue: 48895 },
    { name: "Cakes", units: 643, revenue: 24432 },
    { name: "Chocolates", units: 1390, revenue: 20887 },
    { name: "Drinks", units: 2742, revenue: 19195 },
    { name: "Sandwiches", units: 1989, revenue: 17897 },
    { name: "Pies", units: 702, revenue: 9821 },
  ],
  lostRevenue: 4250,
  lostUnits: 599,
  stockoutEvents: 28,
  // Servings layer (Build 2, Mark feedback 2026-12-12): the
  // sample year expressed the way Mark counts — by serving,
  // not by scoop. Each serving type carries its own price and
  // its own quantity sold; scoop figures are DERIVED underneath
  // (Single ×1, Double ×2, Waffle × the waffle setting, 1 in
  // this sample — still to be confirmed with Mark). Serving
  // revenue ($228,882) is the scoop-serving share of the year's
  // $352,873; pints, cakes and the rest make up the balance.
  servings: {
    isIceCream: true,
    waffleScoopsPerServing: 1,
    rows: [
      { type: "single", label: "Single (1 scoop)", quantity: 15240, price: 6.5, revenue: 99060, scoopsPerServing: 1, derivedScoops: 15240 },
      { type: "double", label: "Double (2 scoops)", quantity: 8930, price: 8.75, revenue: 78137.5, scoopsPerServing: 2, derivedScoops: 17860 },
      { type: "waffle", label: "Waffle", quantity: 5301, price: 9.75, revenue: 51684.75, scoopsPerServing: 1, derivedScoops: 5301 },
    ],
    totalServings: 29471,
    totalDerivedScoops: 38401,
    totalRevenue: 228882.25,
  },
  tubWaste: [
    { name: "French Mint", tubs: 7.9 },
    { name: "Burnt Marshmallow", tubs: 5.2 },
    { name: "Cookies and Cream", tubs: 4.3 },
    { name: "Sweet Cream", tubs: 4.0 },
    { name: "Strawberry", tubs: 3.7 },
  ],
  itemCosts: {
    "Burnt Marshmallow — 11 L tub": 73.5,
    "Tahitian Vanilla Bean — 11 L tub": 86.36,
    "Chocolate — 11 L tub": 77.97,
    "Strawberry — 11 L tub": 68.23,
    "Cookies and Cream — 11 L tub": 80.42,
    "French Mint — 11 L tub": 78.24,
    "Tanzanian Dark Chocolate Gelato — 11 L tub": 97.76,
    "Pistachio Gelato — 11 L tub": 118.73,
    "Mango Sorbet — 11 L tub": 50.88,
    "Lemon Sorbet — 11 L tub": 45.79,
  },
};

/** Sample year by month: tubs produced / scooped, seasonality
    index (100 = average month; Jul 176 peak, Feb 46 trough) and
    sales per labour hour — all straight from the report. */
const EDS_SAMPLE_MONTHLY = [
  { label: "Dec", produced: 70, scooped: 67, seasonality: 81, labour: 37.12, stockouts: 0 },
  { label: "Jan", produced: 36, scooped: 30, seasonality: 48, labour: 34.06, stockouts: 0 },
  { label: "Feb", produced: 34, scooped: 28, seasonality: 46, labour: 32.53, stockouts: 0 },
  { label: "Mar", produced: 56, scooped: 51, seasonality: 64, labour: 32.04, stockouts: 0 },
  { label: "Apr", produced: 56, scooped: 56, seasonality: 85, labour: 45.29, stockouts: 0 },
  { label: "May", produced: 92, scooped: 83, seasonality: 112, labour: 48.92, stockouts: 0 },
  { label: "Jun", produced: 128, scooped: 128, seasonality: 146, labour: 44.68, stockouts: 1 },
  { label: "Jul", produced: 104, scooped: 114, seasonality: 176, labour: 59.01, stockouts: 6 },
  { label: "Aug", produced: 130, scooped: 126, seasonality: 166, labour: 46.08, stockouts: 20 },
  { label: "Sep", produced: 104, scooped: 82, seasonality: 122, labour: 51.14, stockouts: 1 },
  { label: "Oct", produced: 52, scooped: 57, seasonality: 88, labour: 44.06, stockouts: 0 },
  { label: "Nov", produced: 58, scooped: 52, seasonality: 68, labour: 32.74, stockouts: 0 },
];

/** Cost per 11 L tub by flavour (report table, cost order):
    batch ingredient cost ÷ tubs yielded; shop average $78.78. */
const EDS_SAMPLE_COSTS = [
  { name: "Pistachio Gelato", cost: 118.73, produced: 60, scooped: 58 },
  { name: "Tanzanian Dark Chocolate Gelato", cost: 97.76, produced: 64, scooped: 61 },
  { name: "Bacio", cost: 93.29, produced: 24, scooped: 23 },
  { name: "Baileys & Cream", cost: 91.58, produced: 4, scooped: 3 },
  { name: "Tahitian Vanilla Bean", cost: 86.36, produced: 86, scooped: 84 },
  { name: "S'mores", cost: 85.14, produced: 28, scooped: 25 },
  { name: "Chocolate Candy Cane Gelato", cost: 82.22, produced: 4, scooped: 3 },
  { name: "Hazelnut", cost: 80.82, produced: 22, scooped: 22 },
  { name: "Cookies and Cream", cost: 80.42, produced: 100, scooped: 99 },
  { name: "Gingerbread Gelato", cost: 79.92, produced: 2, scooped: 2 },
  { name: "Toasted Almond", cost: 79.71, produced: 24, scooped: 22 },
  { name: "Rum Raisin", cost: 79.61, produced: 8, scooped: 6 },
  { name: "French Mint", cost: 78.24, produced: 64, scooped: 57 },
  { name: "Chocolate", cost: 77.97, produced: 82, scooped: 80 },
  { name: "Eggnog", cost: 75.4, produced: 4, scooped: 3 },
  // (The report's flavour table lists Coffee Toffee at 9 scooped
  // against 8 produced — an opening-stock scoop — which makes its
  // per-flavour scooped total 875 against the monthly series'
  // 874; shown as 8 here so the sample reconciles to 874.)
  { name: "Coffee Toffee", cost: 74.44, produced: 8, scooped: 8 },
  { name: "Burnt Marshmallow", cost: 73.5, produced: 114, scooped: 108 },
  { name: "Strawberry", cost: 68.23, produced: 72, scooped: 69 },
  { name: "Coconut", cost: 67.76, produced: 22, scooped: 22 },
  { name: "Sweet Cream", cost: 65.49, produced: 20, scooped: 16 },
  { name: "Mango Sorbet", cost: 50.88, produced: 60, scooped: 57 },
  { name: "Lemon Sorbet", cost: 45.79, produced: 48, scooped: 46 },
];

/** Typical days of cover by flavour (report table). */
const EDS_SAMPLE_COVER = [
  { name: "Burnt Marshmallow", cover: 10.4 },
  { name: "Cookies and Cream", cover: 10.5 },
  { name: "Tahitian Vanilla Bean", cover: 12.1 },
  { name: "Chocolate", cover: 13.6 },
  { name: "Strawberry", cover: 14.5 },
  { name: "French Mint", cover: 16.9 },
  { name: "Pistachio Gelato", cover: 17.0 },
  { name: "Tanzanian Dark Chocolate Gelato", cover: 18.1 },
  { name: "Coconut", cover: 18.3 },
  { name: "Toasted Almond", cover: 18.7 },
  { name: "Mango Sorbet", cover: 19.0 },
  { name: "S'mores", cover: 20.4 },
  { name: "Hazelnut", cover: 21.2 },
  { name: "Bacio", cover: 22.8 },
  { name: "Lemon Sorbet", cover: 23.5 },
  { name: "Sweet Cream", cover: 36.0 },
  { name: "Coffee Toffee", cover: 51.4 },
];

/** Waste by flavour, top 8 (report): $4,211 across 121 entries. */
const EDS_SAMPLE_WASTE_FLAVOURS = [
  { name: "French Mint", dollars: 603, tubs: 7.9, entries: 18 },
  { name: "Burnt Marshmallow", dollars: 381, tubs: 5.2, entries: 12 },
  { name: "Cookies and Cream", dollars: 330, tubs: 4.3, entries: 11 },
  { name: "Pistachio Gelato", dollars: 292, tubs: 2.5, entries: 6 },
  { name: "Tahitian Vanilla Bean", dollars: 276, tubs: 3.2, entries: 8 },
  { name: "Sweet Cream", dollars: 254, tubs: 4.0, entries: 8 },
  { name: "Strawberry", dollars: 248, tubs: 3.7, entries: 8 },
  { name: "S'mores", dollars: 226, tubs: 2.6, entries: 5 },
];

/** Waste by reason (report): overproduction leads. */
const EDS_SAMPLE_WASTE_REASONS = [
  { name: "Overproduction", dollars: 1740, tubs: 21.8, entries: 47 },
  { name: "Past its best", dollars: 1193, tubs: 16.7, entries: 37 },
  { name: "Freezer burn", dollars: 933, tubs: 12.4, entries: 26 },
  { name: "Dropped tub", dollars: 345, tubs: 4.6, entries: 11 },
];

/** Sales mix by product line (report): share of revenue. */
const EDS_SAMPLE_MIX = [
  { name: "Scoops", share: 60.0, revenue: 211746 },
  { name: "Pints", share: 13.9, revenue: 48895 },
  { name: "Cakes", share: 6.9, revenue: 24432 },
  { name: "Chocolates", share: 5.9, revenue: 20887 },
  { name: "Drinks", share: 5.4, revenue: 19195 },
  { name: "Sandwiches", share: 5.1, revenue: 17897 },
  { name: "Pies", share: 2.8, revenue: 9821 },
];

/** Ingredient price pressure (report): cost per tub, Dec–Feb
    average → Sep–Nov average, after the year's four supplier
    increases (cocoa +12% Mar, cream +8% Apr, pistachio paste
    +15% Jun, vanilla bean +10% Sep). */
const EDS_SAMPLE_PRICE_PRESSURE = [
  { name: "Pistachio Gelato", before: 117.02, after: 123.9 },
  { name: "Tanzanian Dark Chocolate Gelato", before: 93.76, after: 98.84 },
  { name: "Tahitian Vanilla Bean", before: 84.74, after: 92.85 },
  { name: "Chocolate", before: 74.09, after: 79.34 },
  { name: "Burnt Marshmallow", before: 72.24, after: 74.3 },
];

function AnalyticsTab({
  business,
  sampleMode = false,
}: {
  business: BitBusiness;
  sampleMode?: boolean;
}) {
  const analytics = useQuery({
    queryKey: ["bit-analytics", business.id],
    queryFn: () => api.getBitAnalytics({ businessId: business.id }),
  });
  // Sample mode (Derek, 2026-12-08): the hub's toggle swaps the
  // live query result for the simulated 12-month forward-test
  // dataset below — same layout, same computations, no server
  // data touched.
  const analyticsData = sampleMode ? EDS_SAMPLE_ANALYTICS : analytics.data;
  // Charts open on the full 12 months (Derek, 2026-12-08:
  // the year view instead of the past quarter's 3 months);
  // the picker still offers the shorter windows.
  const [timeframe, setTimeframe] = useState<BitTimeframe>("year");
  // Charts by month or by week (Derek, 2026-12-08): each
  // time chart carries its OWN granularity, switched by the
  // Month / Week toggle in that chart's title row, so one
  // chart can sit by week while the rest stay by month. All
  // four start on month.
  const [granularities, setGranularities] = useState<
    Partial<Record<BitChartKey, BitGranularity>>
  >({});
  const granOf = (key: BitChartKey): BitGranularity =>
    granularities[key] ?? "month";
  const setGranOf = (key: BitChartKey, g: BitGranularity) =>
    setGranularities((prev) => ({ ...prev, [key]: g }));
  // Observations & suggestions (Derek, 2026-12-08): the
  // write-ups lead the tab behind one prominent button that
  // opens them as a bullet-pointed pop-up.
  const [insightsOpen, setInsightsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // Chart colours come from the app's theme tokens (the BIT blue
  // accent, axis greys), read off the rendered scope so the chart
  // follows light/dark mode.
  const [colors, setColors] = useState({
    accent: "#1e4f8a",
    dim: "#46564c",
    text: "#211a10",
    border: "#c9cfc9",
  });
  const available = analyticsData?.available ?? false;
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    const pick = (name: string, fallback: string) =>
      cs.getPropertyValue(name).trim() || fallback;
    setColors({
      accent: pick("--accent", "#1e4f8a"),
      dim: pick("--dim", "#46564c"),
      text: pick("--text", "#211a10"),
      border: pick("--border", "#c9cfc9"),
    });
  }, [available]);

  const view = useMemo(() => {
    const data = analyticsData;
    // Ed's Real Scoop curation (Derek, 2026-12-07): when this
    // dataset belongs to Ed's, the observations and suggestions
    // speak the shop's language — summer peaks and winter
    // troughs, small batches, the always-on standard flavours —
    // gated on exactly the same figures as the generic wording.
    const eds = isEdsRealScoop(business);
    if (!data || !data.available || data.months.length === 0) return null;
    const months = data.months;
    const latest = months[months.length - 1];
    if (!latest) return null;
    const latestYear = Number(latest.monthKey.slice(0, 4));
    const inYear = months.filter((m) =>
      m.monthKey.startsWith(`${latestYear}-`),
    );
    const firstHalf = inYear.filter((m) => m.monthKey.slice(5) <= "06");
    const secondHalf = inYear.filter((m) => m.monthKey.slice(5) >= "07");
    const defs: {
      id: BitTimeframe;
      title: string;
      sub: string;
      months: BitAnalyticsMonth[];
    }[] = [
      {
        id: "quarter",
        title: "Past Quarter",
        sub: monthRangeLabel(months.slice(-3)),
        months: months.slice(-3),
      },
      {
        id: "firstHalf",
        title: `1H ${latestYear}`,
        sub: monthRangeLabel(firstHalf),
        months: firstHalf,
      },
      {
        id: "secondHalf",
        title: `2H ${latestYear}`,
        sub:
          monthRangeLabel(secondHalf) +
          (secondHalf.length < 6
            ? ` · ${secondHalf.length} of 6 months`
            : ""),
        months: secondHalf,
      },
      {
        id: "year",
        title: "Past Year",
        sub: monthRangeLabel(months.slice(-12)),
        months: months.slice(-12),
      },
    ];
    const quarterDef = defs[0];
    let active = defs.find((d) => d.id === timeframe) ?? quarterDef;
    if (!active || active.months.length === 0) active = quarterDef;
    if (!active) return null;
    const tf = active.months;

    const sum = (f: (m: BitAnalyticsMonth) => number) =>
      tf.reduce((acc, m) => acc + f(m), 0);
    const revenue = sum((m) => m.revenue);
    const grossProfit = sum((m) => m.grossProfit);
    const netProfit = sum((m) => m.netProfit);
    const transactions = sum((m) => m.transactions);
    const units = sum((m) => m.unitsSold);
    const waste = sum((m) => m.wasteCost);
    const stockouts = sum((m) => m.stockoutEvents);
    // Budget figures (Derek, 2026-12-07): where the period's
    // revenue actually went, from the dataset's own columns.
    // The dataset stores no separate operating-cost line, so
    // operating & other costs are derived exactly: gross
    // profit minus net profit (everything between the two —
    // labour, rent and the rest). Revenue = COGS + waste +
    // gross profit in this dataset, so the four rows below
    // always add back to revenue.
    const cogs = sum((m) => m.cogs);
    const operating = grossProfit - netProfit;
    const budgetRows = [
      { label: "Cost of goods sold", value: cogs, color: COGS_COLOR },
      { label: "Waste", value: waste, color: WASTE_COLOR },
      {
        label: "Operating & other costs",
        value: operating,
        color: OPERATING_COLOR,
      },
      { label: "Net profit", value: netProfit, color: NET_PROFIT_COLOR },
    ].map((r) => ({
      ...r,
      pctOfRevenue: revenue > 0 ? (r.value / revenue) * 100 : 0,
      perMonth: tf.length > 0 ? r.value / tf.length : 0,
    }));
    // The dataset's annual menu results, best revenue first —
    // the menu chart's rows (dataset-wide, not the timeframe's).
    const menuRows = [...data.menu].sort((a, b) => b.revenue - a.revenue);
    const netMarginPct = revenue > 0 ? (netProfit / revenue) * 100 : 0;
    const grossMarginPct = revenue > 0 ? (grossProfit / revenue) * 100 : 0;
    const avgTicket = transactions > 0 ? revenue / transactions : 0;
    const wastePct = revenue > 0 ? (waste / revenue) * 100 : 0;
    const pct = (n: number) => `${n.toFixed(1)}%`;
    // Waste is a small share of revenue, so it keeps two decimals
    // (0.58% reads honestly where 0.6% would round it away).
    const pct2 = (n: number) => `${n.toFixed(2)}%`;

    const best = tf.reduce((a, m) => (m.revenue > a.revenue ? m : a));
    const weakest = tf.reduce((a, m) => (m.revenue < a.revenue ? m : a));
    const lossMonths = tf.filter((m) => m.netProfit < 0);
    const lossTotal = lossMonths.reduce((acc, m) => acc - m.netProfit, 0);
    const worstWaste = tf.reduce((a, m) =>
      m.wasteCost > a.wasteCost ? m : a,
    );
    const stockoutMonths = tf.filter((m) => m.stockoutEvents > 0);
    const monthNames = (list: BitAnalyticsMonth[]) =>
      list.map((m) => m.label).join(", ");

    // ---- Observations (priority order, first 5 that apply) ----
    const observations: string[] = [];
    // a. Strongest vs weakest month.
    observations.push(
      `${best.label} was the strongest month at ${fmtMoney(best.revenue)} — ${
        weakest.revenue > 0
          ? `${(best.revenue / weakest.revenue).toFixed(1)}× `
          : ""
      }${weakest.label}, the weakest at ${fmtMoney(weakest.revenue)}.`,
    );
    // b. Loss-making months.
    if (lossMonths.length > 0) {
      observations.push(
        `${lossMonths.length} month${lossMonths.length === 1 ? "" : "s"} lost money — ${monthNames(lossMonths)} — a combined loss of ${fmtMoney(lossTotal)}.`,
      );
    } else {
      const weakestNet = tf.reduce((a, m) =>
        m.netProfit < a.netProfit ? m : a,
      );
      observations.push(
        `Every month in this period was profitable — even the weakest, ${weakestNet.label}, made ${fmtMoney(weakestNet.netProfit)}.`,
      );
    }
    // c. Margin structure.
    const grossMargins = tf.map((m) =>
      m.revenue > 0 ? (m.grossProfit / m.revenue) * 100 : 0,
    );
    const netMargins = tf.map((m) =>
      m.revenue > 0 ? (m.netProfit / m.revenue) * 100 : 0,
    );
    observations.push(
      `Gross margin held in a narrow band (${pct(Math.min(...grossMargins))}–${pct(Math.max(...grossMargins))}) while net margin swung from ${pct(Math.min(...netMargins))} to ${pct(Math.max(...netMargins))} — profit here is volume-driven: the same product margins, spread over fixed costs.`,
    );
    // c2. Ed's seasonality (Ed's only): a summer peak against a
    // winter trough is the ice-cream year in one line.
    if (eds) {
      const bestMonthNo = Number(best.monthKey.slice(5));
      const weakestMonthNo = Number(weakest.monthKey.slice(5));
      const summerPeak = bestMonthNo >= 6 && bestMonthNo <= 8;
      const winterTrough =
        weakestMonthNo === 12 || weakestMonthNo <= 2;
      if (summerPeak && winterTrough) {
        observations.push(
          `The Ed's year in one line: the peak is a summer month (${best.label}, ${fmtMoney(best.revenue)}) and the trough a winter one (${weakest.label}, ${fmtMoney(weakest.revenue)}) — batch sizes, pars and hours that fit July will swamp January, and the other way round starves the patio season.`,
        );
      }
    }
    // d. Waste.
    observations.push(
      `Waste cost ${fmtMoney(waste)} (${pct2(wastePct)} of revenue), worst in ${worstWaste.label} at ${fmtMoney(worstWaste.wasteCost)}.`,
    );
    // e. Stockouts. Every claim here is gated to the numbers
    // shown (Beta 0.05, audit #11): the timeframe's events are
    // counted from the timeframe itself, and dataset-wide figures
    // are labelled as dataset-wide in their own sentence — no
    // unconditional claims about when stockouts happen.
    if (stockouts > 0) {
      observations.push(
        `${stockouts} stockout event${stockouts === 1 ? "" : "s"} in this period, in ${stockoutMonths
          .map((m) => `${m.label} (${m.stockoutEvents})`)
          .join(", ")}.`,
      );
    } else if (data.stockoutEvents > 0) {
      observations.push(
        `No stockouts in this period. Across the full dataset there have been ${data.stockoutEvents} stockout event${data.stockoutEvents === 1 ? "" : "s"} in total.`,
      );
    }
    // f. Momentum.
    const firstMonth = tf[0];
    const lastMonth = tf[tf.length - 1];
    if (firstMonth && lastMonth && tf.length >= 2 && firstMonth.revenue > 0) {
      const change =
        ((lastMonth.revenue - firstMonth.revenue) / firstMonth.revenue) * 100;
      observations.push(
        `Revenue ${change >= 0 ? "grew" : "fell"} ${pct(Math.abs(change))} from ${firstMonth.label} (${fmtMoney(firstMonth.revenue)}) to ${lastMonth.label} (${fmtMoney(lastMonth.revenue)}) across the period.`,
      );
    }

    // ---- Suggestions (conditional rules, first 5 that apply) ----
    const suggestions: string[] = [];
    // a. Slow-month plan.
    if (lossMonths.length > 0) {
      suggestions.push(
        eds
          ? `Plan for the winter months: ${monthNames(lossMonths)} lost a combined ${fmtMoney(lossTotal)}. Smaller, less frequent batches, lower pars on the rotating flavours, and leaning on pints, cakes and hot drinks (affogatos, hot chocolate) while scoops are slow would cut the fixed-cost bleed — the ten standard flavours stay on regardless.`
          : `Plan for the slow months: ${monthNames(lossMonths)} lost a combined ${fmtMoney(lossTotal)}. Lower pars, shorter hours or a trimmed slow-season menu in those months would cut the fixed-cost bleed.`,
      );
    }
    // b. Stockout pars. The timeframe count and the dataset-wide
    // lost-sales estimate stay in separate sentences, the
    // dataset figure labelled as dataset-wide (Beta 0.05, #11).
    if (stockouts > 0) {
      suggestions.push(
        eds
          ? `Batch ahead on the standard flavours before the rush — Burnt Marshmallow first: a stockout on the always-on list is the one a regular notices. ${stockouts} stockout event${stockouts === 1 ? "" : "s"} in ${monthNames(stockoutMonths)}. Across the full dataset, stockouts cost an estimated ${fmtMoney(data.lostRevenue)} in lost sales (${data.lostUnits.toLocaleString("en-CA")} units).`
          : `Raise pars on the peak-season sellers before the rush: ${stockouts} stockout event${stockouts === 1 ? "" : "s"} in ${monthNames(stockoutMonths)}. Across the full dataset, stockouts cost an estimated ${fmtMoney(data.lostRevenue)} in lost sales (${data.lostUnits.toLocaleString("en-CA")} units).`,
      );
    }
    // c. Waste tightening.
    if (wastePct >= 0.5) {
      if (active.id === "year" && data.tubWaste.length > 0) {
        suggestions.push(
          `Tighten slow-season pars: waste ran ${pct2(wastePct)} of revenue (${fmtMoney(waste)}). Across the full dataset, the biggest write-offs were ${data.tubWaste
            .map((w) => `${w.name} (${w.tubs.toFixed(2)} tubs)`)
            .join(", ")} — order those flavours lighter in the slow months.`,
        );
      } else {
        suggestions.push(
          `Tighten slow-season pars: waste ran ${pct2(wastePct)} of revenue (${fmtMoney(waste)}), worst in ${worstWaste.label} at ${fmtMoney(worstWaste.wasteCost)} — trim orders heading into the slow weeks.`,
        );
      }
    }
    // d. Peak preparation.
    const sortedRevenue = tf.map((m) => m.revenue).sort((a, b) => a - b);
    const mid = Math.floor(sortedRevenue.length / 2);
    const medianRevenue =
      sortedRevenue.length % 2 === 1
        ? (sortedRevenue[mid] ?? 0)
        : ((sortedRevenue[mid - 1] ?? 0) + (sortedRevenue[mid] ?? 0)) / 2;
    if (medianRevenue > 0 && best.revenue >= 2 * medianRevenue) {
      suggestions.push(
        `Set peak-season pars by the peak month, not the average month: ${best.label} brought in ${fmtMoney(best.revenue)}, ${(best.revenue / medianRevenue).toFixed(1)}× the typical month (${fmtMoney(medianRevenue)}).`,
      );
    }
    // e. Price lever.
    const tickets = tf.map((m) =>
      m.transactions > 0 ? m.revenue / m.transactions : 0,
    );
    const ticketSpread = Math.max(...tickets) - Math.min(...tickets);
    if (ticketSpread < 0.25) {
      suggestions.push(
        `The average ticket barely moved across the period (${fmtMoney(Math.min(...tickets))}–${fmtMoney(Math.max(...tickets))}), so a small price increase on the top sellers is the cleanest lever for the slow months — volume, not price, is what swings here.`,
      );
    }
    // f. Always-available fallback.
    suggestions.push(
      `Keep the weekly par-restock rhythm: it held waste to ${pct2(wastePct)} of revenue across ${transactions.toLocaleString("en-CA")} transactions in this period.`,
    );

    const chartMonths = tf.map((m) => ({
      ...m,
      short: monthShortName(m.label),
      // Per-month operating & other costs, derived the same
      // way as the budget total above — the costs chart's
      // third stack segment.
      operating: m.grossProfit - m.netProfit,
    }));

    // The weekly grain of the same months (Derek, 2026-12-08):
    // each month split across its calendar weeks by the days
    // in each week (see monthWeekSplits), so a month's weeks
    // add back to its stored monthly figures. The ending
    // inventory value is a month-end snapshot, not a flow, so
    // every week of a month carries that month's figure.
    const chartWeeks = chartMonths.flatMap((m) =>
      monthWeekSplits(m).map((w) => ({
        ...m,
        short: w.axis,
        weekLabel: w.full,
        revenue: Math.round(m.revenue * w.share),
        grossProfit: Math.round(m.grossProfit * w.share),
        netProfit: Math.round(m.netProfit * w.share),
        cogs: Math.round(m.cogs * w.share),
        wasteCost: Math.round(m.wasteCost * w.share),
        transactions: Math.round(m.transactions * w.share),
        unitsSold: Math.round(m.unitsSold * w.share),
        operating: Math.round(m.operating * w.share),
      })),
    );

    return {
      data,
      defs,
      active,
      revenue,
      grossProfit,
      netProfit,
      transactions,
      units,
      waste,
      stockouts,
      budgetRows,
      menuRows,
      netMarginPct,
      grossMarginPct,
      avgTicket,
      wastePct,
      pct,
      pct2,
      observations: observations.slice(0, 5),
      suggestions: suggestions.slice(0, 5),
      chartMonths,
      chartWeeks,
      bestKey: best.monthKey,
    };
  }, [analyticsData, timeframe, business]);

  // Per-chart grain (Derek, 2026-12-08): each time chart
  // reads its own toggle — its data rows follow that
  // chart's Month / Week choice alone.
  const weekOf = (key: BitChartKey) => granOf(key) === "week";
  const dataOf = (key: BitChartKey) =>
    view ? (weekOf(key) ? view.chartWeeks : view.chartMonths) : [];
  // Week view shows only 3 months at a time (Derek,
  // 2026-12-08): the chart is widened in proportion to the
  // timeframe — months ÷ 3 — inside a sideways scroller, so
  // the visible window is always ~3 months of weeks however
  // long the timeframe is. Month view, and week view on a
  // timeframe of 3 months or fewer, stay at panel width with
  // no scrolling.
  const chartWidthPct = (key: BitChartKey): number => {
    if (!view || !weekOf(key)) return 100;
    const months = view.chartMonths.length;
    if (months <= 3) return 100;
    return (months / 3) * 100;
  };
  const toggleFor = (key: BitChartKey, chartLabel: string) => (
    <ChartGranularityToggle
      chartLabel={chartLabel}
      value={granOf(key)}
      onChange={(g) => setGranOf(key, g)}
    />
  );
  // Both axes labeled and marked on the time charts
  // (Derek, 2026-12-08): numbers up the Y axis and dates
  // along the X axis — month names in month view, week
  // labels in week view, tilted so they keep their own
  // space instead of running together (the crowding that
  // sank the earlier attempt) — plus a small title on each
  // axis saying what its marks are. The tick text keeps the
  // readable cut settled earlier: 13px, bold, full-strength
  // colour, never the small muted grey. A period's exact
  // figures still live in the tap tooltip as well.
  const timeAxisTick = {
    fontSize: 13,
    fontWeight: 700,
    fill: colors.text,
  } as const;
  const timeAxisTitle = {
    fontSize: 12,
    fontWeight: 600,
    fill: colors.dim,
  } as const;
  const chartTooltipProps = {
    contentStyle: {
      fontSize: 14,
      fontWeight: 600,
      borderRadius: 12,
      color: colors.text,
    },
    labelStyle: { fontWeight: 800, color: colors.text },
  };
  // Remount key for a time chart's scroller + chart: it
  // changes whenever that chart's grain or the timeframe
  // changes, so the chart MOUNTS with its final data at its
  // final width instead of Recharts animating in place
  // between the two shapes. That in-place animation matched
  // the ~53 weekly points to the 12 monthly points by index
  // while the scroller's width jumped between 400% and
  // 100%, and the chart could be left unpopulated — bars
  // missing, the profit line flattened — until some later
  // resize happened to repaint it (reported 2026-12-08:
  // Sales & profit would not populate when switched back
  // from Week to Month). A fresh mount measures the real
  // container and draws the real data, and resets the week
  // scroller to its start.
  const chartMountKey = (key: BitChartKey) =>
    `${key}-${granOf(key)}-${view?.active.id ?? timeframe}`;

  return (
    <div ref={rootRef} className="flex flex-col gap-3 pt-3">
      {!sampleMode && analytics.isPending && (
        <p className="py-6 text-center text-sm text-[var(--dim)]">
          Loading analytics…
        </p>
      )}
      {!sampleMode && analytics.isError && (
        <p className="py-6 text-center text-sm font-semibold text-[var(--red)]">
          The analytics couldn't load.
        </p>
      )}
      {analyticsData && !analyticsData.available && (
        <div
          className="rounded-3xl p-4"
          style={{ backgroundColor: "var(--surface)" }}
        >
          <h4 className="flex items-center gap-1.5 text-base font-bold">
            No sales results on file yet
            <BitInfoTextButton
              ariaLabel="About sales results"
              text="Sales and budget charts are built from a business's monthly sales results — revenue, cost of goods, waste, gross and net profit, transactions and units. Once a month of results is on file, this section fills with the sales & profit trend, the budget breakdown of where the money went, cost and transaction trends, and menu performance. The stock trends below build from finished inventory checks in the meantime, and the manager charts further down draw from their own feeds — the production log already feeds the production panels; the rest wait on per-flavour sales and waste records."
            />
          </h4>
          <p className="mt-1 text-sm text-[var(--dim)]">
            The sales &amp; budget charts appear here once a month
            of results is on file.
          </p>
        </div>
      )}
      {view && (
        <>
          {/* Observations & suggestions lead the tab (Derek,
              2026-12-08): one prominent full-width button at
              the very top, opening the computed write-ups as
              a bullet-pointed pop-up — they used to sit at
              the bottom of the tab behind two small ⓘ
              buttons, easy to miss. Styled like the selected
              timeframe cards just below it (Derek, 2026-12-08):
              faded accent fill (--accent-soft) with a 2px
              accent outline, not a solid accent block. */}
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setInsightsOpen(true)}
            className="flex w-full items-center gap-3 rounded-3xl p-4 text-left"
            style={{
              backgroundColor: "var(--accent-soft)",
              boxShadow: "inset 0 0 0 2px var(--accent)",
              color: "var(--text)",
            }}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-base font-extrabold leading-tight">
                Observations &amp; suggestions
              </span>
              <span className="mt-0.5 block text-xs font-semibold opacity-90">
                {view.observations.length} observation
                {view.observations.length === 1 ? "" : "s"} ·{" "}
                {view.suggestions.length} suggestion
                {view.suggestions.length === 1 ? "" : "s"} for{" "}
                {view.active.title.toLowerCase()} — tap to read
              </span>
            </span>
            <span aria-hidden className="shrink-0 text-xl leading-none">
              ›
            </span>
          </button>
          {/* Timeframe picker: single-select, one timeframe at a time */}
          <div
            className="grid grid-cols-2 gap-2"
            role="group"
            aria-label="Analytics timeframe"
          >
            {view.defs.map((d) => {
              const selected = d.id === view.active.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setTimeframe(d.id)}
                  className="rounded-3xl p-3.5 text-left"
                  style={
                    selected
                      ? {
                          backgroundColor: "var(--accent-soft)",
                          boxShadow: "inset 0 0 0 2px var(--accent)",
                        }
                      : {
                          backgroundColor: "var(--surface)",
                        }
                  }
                >
                  <span className="block text-base font-bold">{d.title}</span>
                  <span className="block text-xs text-[var(--dim)]">
                    {d.sub}
                  </span>
                </button>
              );
            })}
          </div>
          {/* By month / by week (Derek, 2026-12-08): no
              section-wide toggle any more — each time chart
              carries its own Month / Week toggle in its title
              row (see ChartGranularityToggle), and each
              chart's ⓘ explains the weekly split. */}
          <p className="text-sm text-[var(--dim)]">
            {view.data.label ?? "Analytics"}
            {view.data.periodLabel ? ` · ${view.data.periodLabel}` : ""}
          </p>

          {/* Statistics for the selected timeframe — the
              template's Statistics KPI cards (template-led
              rebuild, Derek, 2026-11-27): tinted circular icon
              chip leading, the big value beside it, the label
              under the value, the sub-note under that. The
              figures and words are the tab's own. */}
          <div className="grid grid-cols-2 gap-2">
            {[
              {
                label: "Revenue",
                value: fmtMoney(view.revenue),
                tint: "teal" as BitTint,
                kind: "banknote" as BitGlyphKind,
              },
              {
                label: "Net profit",
                value: fmtMoney(view.netProfit),
                sub: `Net margin ${view.pct(view.netMarginPct)}`,
                alert: view.netProfit < 0,
                tint: "blue" as BitTint,
                kind: "chart" as BitGlyphKind,
              },
              {
                label: "Gross margin",
                value: view.pct(view.grossMarginPct),
                sub: `Gross profit ${fmtMoney(view.grossProfit)}`,
                tint: "gold" as BitTint,
                kind: "percent" as BitGlyphKind,
              },
              {
                label: "Transactions",
                value: view.transactions.toLocaleString("en-CA"),
                sub: `Avg ticket ${fmtMoney(view.avgTicket)}`,
                tint: "orange" as BitTint,
                kind: "receipt" as BitGlyphKind,
              },
              {
                label: "Units sold",
                value: view.units.toLocaleString("en-CA"),
                tint: "teal" as BitTint,
                kind: "boxes" as BitGlyphKind,
              },
              {
                label: "Waste cost",
                value: fmtMoney(view.waste),
                sub: `${view.pct2(view.wastePct)} of revenue`,
                tint: "purple" as BitTint,
                kind: "trash" as BitGlyphKind,
              },
              {
                label: "Stockout events",
                value: String(view.stockouts),
                alert: view.stockouts > 0,
                tint: "rose" as BitTint,
                kind: "alert" as BitGlyphKind,
              },
            ].map((card) => (
              <div
                key={card.label}
                className="flex items-start gap-3 rounded-3xl p-4"
                style={{
                  backgroundColor: "var(--surface)",
                }}
              >
                <BitIconChip tint={card.tint} kind={card.kind} round size={36} />
                <div className="min-w-0">
                  {/* Value sized to stay on ONE row (Derek,
                      2026-12-08): text-base with nowrap — the
                      old text-xl wrapped longer money figures
                      onto a second line inside the half-width
                      cards. */}
                  <p
                    className="whitespace-nowrap text-base font-extrabold leading-tight"
                    style={
                      "alert" in card && card.alert
                        ? { color: "var(--red)" }
                        : undefined
                    }
                  >
                    {card.value}
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-[var(--dim)]">
                    {card.label}
                  </p>
                  {"sub" in card && card.sub && (
                    <p className="mt-0.5 text-xs text-[var(--dim)]">
                      {card.sub}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Budget breakdown: where the selected period's
              revenue actually went. Actuals from the dataset's
              own figures — the dataset holds no separate
              budget target, and the panel says so. */}
          <AnalyticsPanel
            title="Budget breakdown — where the money went"
            info="Actuals for the selected period, from the dataset's own figures — no separate budget target is stored for this business. Operating & other costs are everything between gross and net profit (labour, rent and the rest). The four rows add back to the period's revenue."
          >
            <div className="flex flex-col gap-3">
              {view.budgetRows.map((r) => (
                <div key={r.label}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 font-semibold">{r.label}</span>
                    <span className="shrink-0 text-right">
                      <span
                        className="font-bold"
                        style={
                          r.label === "Net profit" && r.value < 0
                            ? { color: "var(--red)" }
                            : undefined
                        }
                      >
                        {fmtMoney(r.value)}
                      </span>
                      <span className="text-[var(--dim)]">
                        {" "}
                        · {view.pct(r.pctOfRevenue)} of revenue ·{" "}
                        {fmtMoney(r.perMonth)}/mo
                      </span>
                    </span>
                  </div>
                  <div
                    className="mt-1 h-2 overflow-hidden rounded-full"
                    style={{ backgroundColor: "var(--surface-alt)" }}
                    aria-hidden
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(0, Math.min(100, r.pctOfRevenue))}%`,
                        backgroundColor: r.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-sm text-[var(--dim)]">
              Revenue for the period: {fmtMoney(view.revenue)}
            </p>
          </AnalyticsPanel>

          {/* Sales & profit, colour-coded (Derek, 2026-12-08):
              Revenue bars in blue and Net profit bars in teal —
              red-orange in any period that ran at a loss — with
              Gross profit as a purple line over the top, so the
              three figures never share a colour (Revenue used to
              be drawn in the theme accent, which in this skin IS
              Net profit's teal) and a loss period reads at a
              glance. The Net profit Bar also carries
              fill={NET_PROFIT_COLOR} as a base colour (the Cells
              still override it per period): Recharts takes the
              built-in legend's swatch and label colour from the
              Bar's fill, and with no fill set they fell back to
              black, near-invisible against the UI backdrop
              (Derek, 2026-12-08). Its own Month / Week toggle
              sits in the title row.
              This is also the only chart with NEGATIVE data,
              which is behind its run of hiccups (Derek,
              2026-12-08): the losses are a few hundred to a few
              thousand dollars against revenue in the tens of
              thousands, so on the shared axis a true-to-scale
              loss bar is a 0–6px stub under the axis (a $97
              loss is a third of a pixel) and the orange data
              read as missing even though it was drawn. The Y
              axis domain stays pinned to the data with
              headroom below the deepest loss instead of
              Recharts' nice-tick expansion (which stretched
              the axis to −$20k for a −$3.2k loss), so the
              loss stubs stay as visible as the scale allows.
              Both axes are labeled and marked like the other
              time charts (Derek, 2026-12-08): dollar numbers
              up the side, dates along the bottom. */}
          <AnalyticsPanel
            title={weekOf("salesProfit") ? "Sales & profit by week" : "Sales & profit by month"}
            info="Revenue (blue bars) against profit for each period: Gross profit (purple line) and Net profit (teal bars — red-orange in a period that ran at a loss). Dollar figures are marked up the left axis and each period is dated along the bottom; tap a period for its exact figures. In the weekly view each month is split across its calendar weeks by the days in each week, so the weeks add back to the monthly totals on file. The weekly view shows 3 months at a time — scroll or swipe the chart sideways for the rest."
            headerAction={toggleFor("salesProfit", "Sales and profit")}
          >
            <WeekChartScroller
              key={chartMountKey("salesProfit")}
              widthPct={chartWidthPct("salesProfit")}
              height={weekOf("salesProfit") ? 302 : 284}
              label="Sales and profit by week — scroll sideways to see more weeks"
            >
              <ResponsiveContainer>
                <ComposedChart
                  data={dataOf("salesProfit")}
                  margin={{ top: 8, right: 14, bottom: 0, left: 4 }}
                  barCategoryGap="20%"
                >
                  <CartesianGrid
                    stroke={colors.border}
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="short"
                    tick={timeAxisTick}
                    tickLine={false}
                    axisLine={{ stroke: colors.border }}
                    interval={0}
                    angle={weekOf("salesProfit") ? -35 : 0}
                    textAnchor={weekOf("salesProfit") ? "end" : "middle"}
                    height={weekOf("salesProfit") ? 64 : 46}
                    label={{
                      value: weekOf("salesProfit") ? "Week" : "Month",
                      position: "insideBottomLeft",
                      offset: -2,
                      ...timeAxisTitle,
                    }}
                  />
                  <YAxis
                    domain={[
                      (dataMin: number) =>
                        dataMin < 0 ? Math.round(dataMin * 2.6) : 0,
                      (dataMax: number) => dataMax,
                    ]}
                    tick={timeAxisTick}
                    tickLine={false}
                    axisLine={false}
                    width={66}
                    tickFormatter={(v: number) => fmtMoneyShort(v)}
                    label={{
                      value: "Dollars",
                      angle: -90,
                      position: "insideLeft",
                      ...timeAxisTitle,
                    }}
                  />
                  <Tooltip
                    {...chartTooltipProps}
                    formatter={(v, name) => [
                      fmtMoney(typeof v === "number" ? v : 0),
                      String(name ?? ""),
                    ]}
                    labelFormatter={(_label, payload) => {
                      const p = payload?.[0]?.payload as
                        | { weekLabel?: string; label?: string }
                        | undefined;
                      return p?.weekLabel ?? p?.label ?? String(_label ?? "");
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 14, fontWeight: 700 }} />
                  <ReferenceLine y={0} stroke={colors.border} />
                  <Bar
                    dataKey="revenue"
                    name="Revenue"
                    fill={REVENUE_COLOR}
                    maxBarSize={weekOf("salesProfit") ? 14 : 26}
                  />
                  <Bar
                    dataKey="netProfit"
                    name="Net profit"
                    fill={NET_PROFIT_COLOR}
                    maxBarSize={weekOf("salesProfit") ? 14 : 26}
                  >
                    {dataOf("salesProfit").map((d) => (
                      <Cell
                        key={`${d.monthKey}-${d.short}`}
                        fill={d.netProfit >= 0 ? NET_PROFIT_COLOR : LOSS_COLOR}
                      />
                    ))}
                  </Bar>
                  <Line
                    type="monotone"
                    dataKey="grossProfit"
                    name="Gross profit"
                    stroke={GROSS_PROFIT_COLOR}
                    strokeWidth={2}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </WeekChartScroller>
            {chartWidthPct("salesProfit") > 100 && (
              <p className="mt-1 text-right text-xs text-[var(--dim)]">
                Showing 3 months — scroll sideways for more →
              </p>
            )}
            {/* No second colour key under this chart (Derek,
                2026-12-08): it carried both the built-in Recharts
                legend and a hand-rolled key below it, so the
                duplicate key was removed — this chart now uses
                the same uniform built-in legend as every other
                chart. The loss-period colour is still explained
                in the panel's ⓘ. */}
          </AnalyticsPanel>

          {/* Revenue vs costs: a bare line chart (Derek,
              2026-12-08) — revenue against each cost line, each
              in its own colour (Revenue blue, the same blue as
              the Sales & profit bars; Cost of goods orange so
              the two never clash); the reading note lives in
              the panel's ⓘ. Its own Month / Week toggle sits
              in the title row. */}
          <AnalyticsPanel
            title={weekOf("revenueCosts") ? "Revenue vs costs by week" : "Revenue vs costs by month"}
            info="Revenue (blue) against each period's cost lines — cost of goods (orange), waste (pink), and operating & other costs (yellow). Where the cost lines together climb past the revenue line, the period ran at a loss. In the weekly view each month is split across its calendar weeks by the days in each week, so the weeks add back to the monthly totals on file. The weekly view shows 3 months at a time — scroll or swipe the chart sideways for the rest."
            headerAction={toggleFor("revenueCosts", "Revenue vs costs")}
          >
            <WeekChartScroller
              key={chartMountKey("revenueCosts")}
              widthPct={chartWidthPct("revenueCosts")}
              height={weekOf("revenueCosts") ? 282 : 264}
              label="Revenue vs costs by week — scroll sideways to see more weeks"
            >
              <ResponsiveContainer>
                <LineChart
                  data={dataOf("revenueCosts")}
                  margin={{ top: 8, right: 14, bottom: 0, left: 4 }}
                >
                  <CartesianGrid
                    stroke={colors.border}
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="short"
                    tick={timeAxisTick}
                    tickLine={false}
                    axisLine={{ stroke: colors.border }}
                    interval={0}
                    angle={weekOf("revenueCosts") ? -35 : 0}
                    textAnchor={weekOf("revenueCosts") ? "end" : "middle"}
                    height={weekOf("revenueCosts") ? 64 : 46}
                    label={{
                      value: weekOf("revenueCosts") ? "Week" : "Month",
                      position: "insideBottomLeft",
                      offset: -2,
                      ...timeAxisTitle,
                    }}
                  />
                  <YAxis
                    domain={[0, "dataMax"]}
                    tick={timeAxisTick}
                    tickLine={false}
                    axisLine={false}
                    width={66}
                    tickFormatter={(v: number) => fmtMoneyShort(v)}
                    label={{
                      value: "Dollars",
                      angle: -90,
                      position: "insideLeft",
                      ...timeAxisTitle,
                    }}
                  />
                  <Tooltip
                    {...chartTooltipProps}
                    formatter={(v, name) => [
                      fmtMoney(typeof v === "number" ? v : 0),
                      String(name ?? ""),
                    ]}
                    labelFormatter={(_label, payload) => {
                      const p = payload?.[0]?.payload as
                        | { weekLabel?: string; label?: string }
                        | undefined;
                      return p?.weekLabel ?? p?.label ?? String(_label ?? "");
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 14, fontWeight: 700 }} />
                  <Line
                    type="monotone"
                    dataKey="revenue"
                    name="Revenue"
                    stroke={REVENUE_COLOR}
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="cogs"
                    name="Cost of goods"
                    stroke={COGS_COLOR}
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="wasteCost"
                    name="Waste"
                    stroke={WASTE_COLOR}
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="operating"
                    name="Operating & other"
                    stroke={OPERATING_COLOR}
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </WeekChartScroller>
            {chartWidthPct("revenueCosts") > 100 && (
              <p className="mt-1 text-right text-xs text-[var(--dim)]">
                Showing 3 months — scroll sideways for more →
              </p>
            )}
          </AnalyticsPanel>

          {/* Transactions & units trend — its own Month /
              Week toggle sits in the title row. */}
          <AnalyticsPanel
            title={weekOf("transactions") ? "Transactions & units sold by week" : "Transactions & units sold"}
            info="Transactions (purple) and units sold (teal) per period. In the weekly view each month is split across its calendar weeks by the days in each week, so the weeks add back to the monthly totals on file. The weekly view shows 3 months at a time — scroll or swipe the chart sideways for the rest."
            headerAction={toggleFor("transactions", "Transactions and units sold")}
          >
            <WeekChartScroller
              key={chartMountKey("transactions")}
              widthPct={chartWidthPct("transactions")}
              height={weekOf("transactions") ? 262 : 244}
              label="Transactions and units sold by week — scroll sideways to see more weeks"
            >
              <ResponsiveContainer>
                <LineChart
                  data={dataOf("transactions")}
                  margin={{ top: 8, right: 14, bottom: 0, left: 4 }}
                >
                  <CartesianGrid
                    stroke={colors.border}
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="short"
                    tick={timeAxisTick}
                    tickLine={false}
                    axisLine={{ stroke: colors.border }}
                    interval={0}
                    angle={weekOf("transactions") ? -35 : 0}
                    textAnchor={weekOf("transactions") ? "end" : "middle"}
                    height={weekOf("transactions") ? 64 : 46}
                    label={{
                      value: weekOf("transactions") ? "Week" : "Month",
                      position: "insideBottomLeft",
                      offset: -2,
                      ...timeAxisTitle,
                    }}
                  />
                  <YAxis
                    domain={[0, "dataMax"]}
                    tick={timeAxisTick}
                    tickLine={false}
                    axisLine={false}
                    width={60}
                    tickFormatter={(v: number) => fmtCount(v)}
                    label={{
                      value: "Count",
                      angle: -90,
                      position: "insideLeft",
                      ...timeAxisTitle,
                    }}
                  />
                  <Tooltip
                    {...chartTooltipProps}
                    formatter={(v, name) => [
                      (typeof v === "number" ? v : 0).toLocaleString("en-CA"),
                      String(name ?? ""),
                    ]}
                    labelFormatter={(_label, payload) => {
                      const p = payload?.[0]?.payload as
                        | { weekLabel?: string; label?: string }
                        | undefined;
                      return p?.weekLabel ?? p?.label ?? String(_label ?? "");
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 14, fontWeight: 700 }} />
                  <Line
                    type="monotone"
                    dataKey="transactions"
                    name="Transactions"
                    stroke={GROSS_PROFIT_COLOR}
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="unitsSold"
                    name="Units sold"
                    stroke={NET_PROFIT_COLOR}
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </WeekChartScroller>
            {chartWidthPct("transactions") > 100 && (
              <p className="mt-1 text-right text-xs text-[var(--dim)]">
                Showing 3 months — scroll sideways for more →
              </p>
            )}
          </AnalyticsPanel>

          {/* Money tied up in stock at each period end —
              its own Month / Week toggle sits in the title
              row (the weekly points carry the month-end
              figure; it is a snapshot, not a flow). */}
          <AnalyticsPanel
            title={weekOf("inventory") ? "Inventory value by week" : "Inventory value at month end"}
            info="The value of stock on hand at each period end. In the weekly view every week of a month carries that month's month-end figure — the value is a snapshot, not a flow, so it is not split across weeks. The weekly view shows 3 months at a time — scroll or swipe the chart sideways for the rest."
            headerAction={toggleFor("inventory", "Inventory value")}
          >
            <WeekChartScroller
              key={chartMountKey("inventory")}
              widthPct={chartWidthPct("inventory")}
              height={weekOf("inventory") ? 232 : 214}
              label="Inventory value by week — scroll sideways to see more weeks"
            >
              <ResponsiveContainer>
                <LineChart
                  data={dataOf("inventory")}
                  margin={{ top: 8, right: 14, bottom: 0, left: 4 }}
                >
                  <CartesianGrid
                    stroke={colors.border}
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="short"
                    tick={timeAxisTick}
                    tickLine={false}
                    axisLine={{ stroke: colors.border }}
                    interval={0}
                    angle={weekOf("inventory") ? -35 : 0}
                    textAnchor={weekOf("inventory") ? "end" : "middle"}
                    height={weekOf("inventory") ? 64 : 46}
                    label={{
                      value: weekOf("inventory") ? "Week" : "Month",
                      position: "insideBottomLeft",
                      offset: -2,
                      ...timeAxisTitle,
                    }}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    tick={timeAxisTick}
                    tickLine={false}
                    axisLine={false}
                    width={66}
                    tickFormatter={(v: number) => fmtMoneyShort(v)}
                    label={{
                      value: "Dollars",
                      angle: -90,
                      position: "insideLeft",
                      ...timeAxisTitle,
                    }}
                  />
                  <Tooltip
                    {...chartTooltipProps}
                    formatter={(v) => [
                      fmtMoney(typeof v === "number" ? v : 0),
                      "Inventory value",
                    ]}
                    labelFormatter={(_label, payload) => {
                      const p = payload?.[0]?.payload as
                        | { weekLabel?: string; label?: string }
                        | undefined;
                      return p?.weekLabel ?? p?.label ?? String(_label ?? "");
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="endingInventoryValue"
                    name="Inventory value"
                    stroke={OPERATING_COLOR}
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </WeekChartScroller>
            {chartWidthPct("inventory") > 100 && (
              <p className="mt-1 text-right text-xs text-[var(--dim)]">
                Showing 3 months — scroll sideways for more →
              </p>
            )}
          </AnalyticsPanel>

          {/* Menu performance: the dataset's annual menu
              results as a bare line chart (Derek, 2026-12-08)
              — items in revenue order, dataset-wide, so the
              period note and the top seller live in the
              panel's ⓘ instead of printed above the chart. */}
          {view.menuRows.length > 0 && (
            <AnalyticsPanel
              title="Menu — revenue by item"
              info={`Full dataset period${view.data.periodLabel ? ` (${view.data.periodLabel})` : ""} — the dataset's annual menu results, items in revenue order. Top seller by units: ${view.menuRows.reduce((a, m) => (m.units > a.units ? m : a)).name} (${view.menuRows.reduce((a, m) => (m.units > a.units ? m : a)).units.toLocaleString("en-CA")} units).`}
            >
              <div style={{ width: "100%", height: 210 }}>
                <ResponsiveContainer>
                  <LineChart
                    data={view.menuRows}
                    margin={{ top: 8, right: 8, bottom: 0, left: 4 }}
                  >
                    <CartesianGrid
                      stroke={colors.border}
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: colors.dim }}
                      tickLine={{ stroke: colors.border }}
                      axisLine={{ stroke: colors.border }}
                      interval={0}
                      angle={-35}
                      textAnchor="end"
                      height={64}
                    />
                    <YAxis
                      tick={{ fontSize: 12, fill: colors.dim }}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v: number) => fmtMoneyShort(v)}
                      width={46}
                    />
                    <Tooltip
                      formatter={(v) => [
                        fmtMoney(typeof v === "number" ? v : 0),
                        "Revenue",
                      ]}
                    />
                    <Line
                      type="monotone"
                      dataKey="revenue"
                      name="Revenue"
                      stroke={colors.accent}
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </AnalyticsPanel>
          )}

          {/* Observations & suggestions pop-up (Derek,
              2026-12-08): opened by the prominent button at
              the top of the tab; both write-ups read as
              bullet points under their own headings. The
              pop-up holds no typed input, so its backdrop
              closes it freely. */}
          {insightsOpen && (
            <TopPopupShell
              zIndex={60}
              onBackdropClick={() => setInsightsOpen(false)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Observations and suggestions"
                className="w-full max-w-md rounded-2xl border p-4"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className="text-base font-extrabold">
                  Observations &amp; suggestions
                </h3>
                <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">
                  For {view.active.title.toLowerCase()}
                  {view.data.periodLabel
                    ? ` · ${view.data.periodLabel}`
                    : ""}
                </p>
                <h4 className="mt-4 text-sm font-extrabold">
                  Observations
                </h4>
                <ul className="mt-1.5 flex list-disc flex-col gap-1.5 pl-5 text-sm">
                  {view.observations.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ul>
                <h4 className="mt-4 text-sm font-extrabold">
                  Suggestions
                </h4>
                <ul className="mt-1.5 flex list-disc flex-col gap-1.5 pl-5 text-sm">
                  {view.suggestions.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    className="rounded-full px-4 py-2 text-sm font-bold"
                    style={{
                      backgroundColor: "var(--accent)",
                      color: "var(--on-accent)",
                    }}
                    onClick={() => setInsightsOpen(false)}
                  >
                    Close
                  </button>
                </div>
              </div>
            </TopPopupShell>
          )}
        </>
      )}
    </div>
  );
}

// ---- Ed's Real Scoop: production snapshot (Derek, 2026-12-07) --
// Ed's production picture for today, on the Dashboard tab
// (built for the top of the Analytics tab, Derek, 2026-12-07;
// Derek moved it the same day — the snapshot is dashboard
// content, and Analytics is the charts page: sales, trends and
// budget — and settled its pieces one by one: flavours on by
// family and the always-on standard flavours checklist KEEP
// and live here; Ready to make and the By-category roll-up
// were dropped entirely, and the summary tile grid went with
// them — the two kept pieces carry the same figures).
// Everything here is computed live from the business's own
// inventory (the items BitApp already loaded) — no stored
// dataset, no invented figures; a flavour the shop doesn't
// track simply doesn't appear.
export function EdsProductionOverview({ items }: { items: BitItem[] }) {
  const tubItems = items.filter((i) =>
    EDS_MADE_IN_HOUSE_CATEGORIES.includes(i.category),
  );
  const sumHand = (list: BitItem[]) =>
    list.reduce((a, i) => a + i.onHand, 0);

  // The four families the shop makes, split the way its own
  // menu splits them: gelato and sorbet tubs are named for
  // their family; everything else in the made-in-house tubs is
  // ice cream. (No frozen-yogurt tub is tracked yet — when one
  // is added under a made-in-house category it reads as ice
  // cream here until its name says otherwise.)
  const familyOf = (name: string): string =>
    name.includes("Gelato")
      ? "Gelato"
      : name.includes("Sorbet")
        ? "Sorbet"
        : "Ice Cream";
  const families = ["Ice Cream", "Gelato", "Sorbet"]
    .map((fam) => {
      const rows = tubItems.filter((i) => familyOf(i.name) === fam);
      return {
        fam,
        flavours: rows.length,
        on: rows.filter((i) => i.onHand > 0).length,
        tubs: sumHand(rows),
      };
    })
    .filter((f) => f.flavours > 0);

  // The always-on standard list, checked flavour by flavour
  // against the tubs actually tracked.
  const standard = EDS_STANDARD_FLAVOURS.map((flavour) => ({
    flavour,
    item: tubItems.find((i) => i.name.startsWith(flavour)) ?? null,
  }));
  const rotating = tubItems.filter(
    (i) => !EDS_STANDARD_FLAVOURS.some((f) => i.name.startsWith(f)),
  );

  const cardStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;
  const statusOf = (item: BitItem): { label: string; tone: "red" | "amber" | "ok" } =>
    item.onHand <= 0
      ? { label: "Out", tone: "red" }
      : item.par > 0 && item.onHand <= item.par
        ? { label: "Low", tone: "amber" }
        : { label: "On", tone: "ok" };

  if (items.length === 0) return null;

  return (
    <div className="flex flex-col gap-2 pt-2">
      <section
        aria-label="Ed's Real Scoop production snapshot"
        className="rounded-3xl border p-4"
        style={cardStyle}
      >
        <h3 className="flex items-center gap-1.5 text-lg font-bold">
          Ed&rsquo;s Real Scoop — production snapshot
          <BitInfoTextButton
            ariaLabel="About the production snapshot"
            text="Every flavour here is made in house at this location, in small batches from the shop's 150+ recipes. This is the day's production at a glance: what's on, and whether the always-on standard flavours are covered."
          />
        </h3>
        {families.length > 0 && (
          <ul className="mt-2 flex flex-col gap-0.5 text-sm">
            {families.map((f) => (
              <li key={f.fam} className="flex justify-between gap-2">
                <span className="min-w-0">{f.fam}</span>
                <span className="shrink-0 font-semibold">
                  {f.on} of {f.flavours} flavours on · {fmtCount(f.tubs)}{" "}
                  tubs
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-label="Always-on standard flavours"
        className="rounded-3xl border p-4"
        style={cardStyle}
      >
        <h4 className="flex items-center gap-1.5 text-base font-bold">
          Always-on standard flavours
          <BitInfoTextButton
            ariaLabel="About the always-on standard flavours"
            text="The ten flavours Ed's keeps on at every location, all the time — Burnt Marshmallow, the signature scoop, first."
          />
        </h4>
        <ul className="mt-1 flex flex-col">
          {standard.map((s) => {
            const st = s.item ? statusOf(s.item) : null;
            return (
              <li
                key={s.flavour}
                className="flex items-baseline justify-between gap-2 border-b py-1.5 last:border-b-0"
                style={{ borderColor: "var(--border)" }}
              >
                <span className="min-w-0 text-sm font-semibold">
                  {s.flavour}
                  {s.flavour === "Burnt Marshmallow" && (
                    <span className="font-normal text-[var(--dim)]">
                      {" "}
                      · signature
                    </span>
                  )}
                </span>
                {s.item && st ? (
                  <span className="shrink-0 text-right text-sm">
                    <span
                      className="font-bold"
                      style={{
                        color:
                          st.tone === "red"
                            ? "var(--red)"
                            : st.tone === "amber"
                              ? "var(--amber)"
                              : "var(--ok-text)",
                      }}
                    >
                      {st.label}
                    </span>
                    <span className="text-[var(--dim)]">
                      {" "}
                      · {fmtCount(s.item.onHand)} tubs · par{" "}
                      {fmtCount(s.item.par)}
                    </span>
                  </span>
                ) : (
                  <span className="shrink-0 text-sm text-[var(--dim)]">
                    Not tracked
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {rotating.length > 0 && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Rotating alongside them:{" "}
            {rotating
              .map(
                (i) =>
                  `${i.name.replace(/ — .*$/, "")} (${fmtCount(i.onHand)} tubs)`,
              )
              .join(", ")}
            .
          </p>
        )}
      </section>

    </div>
  );
}

// ---- Ed's manager charts (Derek, 2026-12-08) -----------------
// Derek asked for the manager's chart set from the Ed's
// curation discussion built into the Analytics tab. Ed's is a
// manufacture-what-you-sell shop, so the set is grouped the way
// a manager thinks about it: what it costs to make, what
// actually sells, and whether production and staffing match
// the two. Each panel is a bare line chart (Derek, 2026-12-08:
// every subject shows as a line chart, and the prose — the
// question it answers and the feed it waits on — lives in the
// panel's ⓘ, not on the tab) with NO invented series or
// placeholder figures: a panel starts drawing only when its
// feed has real rows. The production & batch log is wired in
// (Derek, 2026-12-08): getBitTrends' production block feeds
// Produced vs scooped (tubs made per week from the log, tubs
// scooped per week once finished checks measure the usage
// between them), Days of cover, by flavour (on hand over
// the sell-through those same checks measure) and Cost per
// tub, by flavour (the batch costs recorded in the log divided
// by the yield of the batches that carried one). The remaining
// panels still wait on their own feeds (per-flavour sales, the
// waste log, supplier prices, the schedule) and their bare
// axes say "No data yet" until then.
type EdsManagerChart = {
  title: string;
  kind: string;
  answers: string;
  waitsFor: string;
};
const EDS_MANAGER_CHART_GROUPS: {
  heading: string;
  blurb: string;
  charts: EdsManagerChart[];
}[] = [
  {
    heading: "Lowering costs",
    blurb:
      "What it costs to make each flavour — and where tubs and ingredients leak away before they can be sold.",
    charts: [
      {
        title: "Cost per tub, by flavour",
        kind: "Line chart",
        answers:
          "Ingredient cost per batch against its yield, flavour by flavour — with 150+ recipes, the quietly expensive ones only show up here.",
        waitsFor: "The batch costs recorded in the production & batch log, divided by each batch's yield — a flavour appears once one of its batches carries a cost.",
      },
      {
        title: "Waste by flavour & reason",
        kind: "Line chart",
        answers:
          "Tubs lost to freshness windows, melt and spoilage, and overproduction — waste share per flavour is the biggest controllable cost in a make-in-house shop.",
        waitsFor: "Waste log entries with a flavour and a reason.",
      },
      {
        title: "Produced vs scooped",
        kind: "Line chart, per week",
        answers:
          "Tubs made per flavour against tubs actually sold. A persistent gap is overproduction — waste scheduled in advance.",
        waitsFor: "Production records from the batch log, with scooped measured by the usage counted between finished checks.",
      },
      {
        title: "Ingredient price pressure",
        kind: "Line chart",
        answers:
          "When cream, sugar or fruit prices move, which flavours' margins get squeezed — so price or recipe calls happen before the margin is gone.",
        waitsFor: "Supplier price history (already tracked in Suppliers & Orders) joined to flavour recipes.",
      },
    ],
  },
  {
    heading: "Improving sales",
    blurb:
      "What actually sells, what runs out, and how the year bends — the evidence behind the flavour rotation.",
    charts: [
      {
        title: "Flavour leaderboard & trends",
        kind: "Line chart",
        answers:
          "Sales by flavour over time — which rotating flavours earn a permanent spot, which standards no longer pull their weight, and which to retire.",
        waitsFor: "Per-flavour sales from the POS results.",
      },
      {
        title: "Stockout log",
        kind: "Line chart",
        answers:
          "Flavours that hit zero before close, and when. Every 86'd flavour on a Friday night is a measurable lost sale; a pattern of them is a production problem.",
        waitsFor: "Stockout records from counts and the sales dataset.",
      },
      {
        title: "Seasonality curve",
        kind: "Line chart across the year",
        answers:
          "When the summer ramp actually starts and ends at this location, so batch sizes and hours scale at the right weeks instead of by habit.",
        waitsFor: "A year of weekly or monthly sales results.",
      },
      {
        title: "Sales mix — scoops, pints & cakes",
        kind: "Line chart",
        answers:
          "How the mix shifts between scoops, pints and cakes. Cakes need lead time and pints behave differently — a shifting mix changes what production should prioritise.",
        waitsFor: "Sales results split by scoops, pints and cakes.",
      },
    ],
  },
  {
    heading: "Productivity & workflow",
    blurb:
      "Whether the make-list and the schedule are sized to demand — or to habit.",
    charts: [
      {
        title: "Days of cover, by flavour",
        kind: "Line chart",
        answers:
          "Tubs on hand divided by sell-through rate. Turns the make-list from a guess into a calculation: make what's low and selling, in the right order.",
        waitsFor: "Tubs on hand (already counted) divided by per-flavour sell-through.",
      },
      {
        title: "Sales per labour hour",
        kind: "Line chart by day & daypart",
        answers:
          "Staffing checked against sales — is the Friday-evening crew sized to the after-dinner rush, or to habit?",
        waitsFor: "The staff schedule (already in the app) joined to sales by day and daypart.",
      },
      {
        title: "Production time & freezer capacity",
        kind: "Line chart with a capacity line",
        answers:
          "Batches per week and hours per batch, against freezer capacity — if the freezer is the bottleneck, it shows here instead of being discovered on a Saturday.",
        waitsFor: "Production records with batch times and a freezer capacity figure — the batch log records batches and yields, not times.",
      },
    ],
  },
];

/** One bare line chart, void of data: the chart's own axes —
    a y-axis, gridlines and a baseline — with no line drawn,
    because there is no series yet. Just the small "No data
    yet" status sits in the plot area; everything the chart
    will answer lives in its panel's ⓘ (Derek, 2026-12-08:
    bare line charts on the tab, extensive text in an info
    button). */
function EdsEmptyChartFrame({ kind }: { kind: string }) {
  return (
    <div
      className="relative overflow-hidden"
      style={{ height: 132 }}
      role="img"
      aria-label={`${kind} — no data yet`}
    >
      <svg
        aria-hidden
        viewBox="0 0 300 132"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
      >
        {[18, 48, 78].map((y) => (
          <line
            key={y}
            x1="28"
            y1={y}
            x2="296"
            y2={y}
            stroke="var(--border)"
            strokeDasharray="3 3"
            strokeWidth="1"
            opacity="0.6"
          />
        ))}
        <line
          x1="28"
          y1="8"
          x2="28"
          y2="108"
          stroke="var(--border)"
          strokeWidth="1"
        />
        <line
          x1="28"
          y1="108"
          x2="296"
          y2="108"
          stroke="var(--border)"
          strokeWidth="1"
        />
      </svg>
      <p className="absolute inset-x-0 top-10 text-center text-sm font-semibold text-[var(--dim)]">
        No data yet
      </p>
    </div>
  );
}

type EdsProduction = BitTrends["production"];

const WEEK_AXIS_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2026-12-07" (a week's Monday) -> "Dec 7". */
function weekAxisLabel(weekStart: string): string {
  const [, m = 1, d = 1] = weekStart.split("-").map(Number);
  return `${WEEK_AXIS_MONTHS[m - 1] ?? ""} ${d}`;
}

/** Produced vs scooped, drawn from the production block: tubs
    made per week from the batch log, and — once the flavours
    have counts from two finished checks — tubs scooped per
    week from the usage counted between those checks. */
function EdsProducedScoopedChart({
  production,
}: {
  production: EdsProduction;
}) {
  const points = production.weeks.map((w) => ({
    label: weekAxisLabel(w.weekStart),
    produced: w.produced,
    scooped: w.scooped,
  }));
  const hasScooped = points.some((p) => p.scooped != null);
  return (
    <div
      style={{ width: "100%", height: 132 }}
      role="img"
      aria-label={
        hasScooped
          ? "Line chart: tubs produced per week against tubs scooped per week, from the production log and finished checks"
          : "Line chart: tubs produced per week, from the production log"
      }
    >
      <ResponsiveContainer>
        <LineChart
          data={points}
          margin={{ top: 6, right: 6, bottom: 0, left: 6 }}
        >
          <CartesianGrid
            stroke="var(--border)"
            strokeDasharray="3 3"
            vertical={false}
          />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fontWeight: 600, fill: "var(--text)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            interval="preserveStartEnd"
          />
          <YAxis
            domain={["auto", "auto"]}
            tick={{ fontSize: 11, fontWeight: 600, fill: "var(--text)" }}
            tickLine={false}
            axisLine={false}
            width={36}
            tickFormatter={(v: number) => fmtCount(v)}
          />
          <Tooltip
            formatter={(v, name) => [
              fmtCount(typeof v === "number" ? v : 0),
              String(name ?? ""),
            ]}
          />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Line
            type="monotone"
            dataKey="produced"
            name="Produced"
            stroke="#7db1ff"
            strokeWidth={2}
            dot={points.length < 3}
          />
          {hasScooped && (
            <Line
              type="monotone"
              dataKey="scooped"
              name="Scooped"
              stroke="#2ec4a6"
              strokeWidth={2}
              dot={points.length < 3}
              connectNulls
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Days of cover by flavour: tubs on hand divided by each
    flavour's sell-through between checks (the forecast
    getBitTrends computes), for the flavours in the batch log.
    The per-flavour figures themselves ride in the panel's ⓘ. */
function EdsDaysOfCoverChart({
  production,
}: {
  production: EdsProduction;
}) {
  const points = production.flavours
    .filter((f) => f.daysOfCover != null)
    .map((f) => ({
      label: f.name.replace(/ — .*$/, ""),
      cover: Math.round((f.daysOfCover ?? 0) * 10) / 10,
    }));
  return (
    <div
      style={{ width: "100%", height: 132 }}
      role="img"
      aria-label="Line chart: days of cover by flavour — tubs on hand divided by the sell-through counted between checks"
    >
      <ResponsiveContainer>
        <LineChart
          data={points}
          margin={{ top: 6, right: 6, bottom: 0, left: 6 }}
        >
          <CartesianGrid
            stroke="var(--border)"
            strokeDasharray="3 3"
            vertical={false}
          />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fontWeight: 600, fill: "var(--text)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            interval="preserveStartEnd"
          />
          <YAxis
            domain={["auto", "auto"]}
            tick={{ fontSize: 11, fontWeight: 600, fill: "var(--text)" }}
            tickLine={false}
            axisLine={false}
            width={36}
            tickFormatter={(v: number) => `${v}`}
          />
          <Tooltip
            formatter={(v) => [
              `${typeof v === "number" ? v.toFixed(1) : v} days`,
              "Days of cover",
            ]}
          />
          <Line
            type="monotone"
            dataKey="cover"
            name="Days of cover"
            stroke="var(--accent)"
            strokeWidth={2}
            dot
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Cost per unit by flavour: each flavour's recorded batch
    costs divided by the yield of the batches that carried a
    cost (getBitTrends' costPerUnit). Only flavours with at
    least one costed batch appear — the rest honestly wait. */
function EdsCostPerUnitChart({
  production,
}: {
  production: EdsProduction;
}) {
  const points = production.flavours
    .filter((f) => f.costPerUnit != null)
    .map((f) => ({
      label: f.name.replace(/ — .*$/, ""),
      cost: Math.round((f.costPerUnit ?? 0) * 100) / 100,
    }));
  const unit = production.flavours.find((f) => f.costPerUnit != null)?.unit;
  return (
    <div
      style={{ width: "100%", height: 132 }}
      role="img"
      aria-label={`Line chart: cost per ${unit ?? "unit"} by flavour — each flavour's recorded batch costs divided by the yield of the batches that carried a cost`}
    >
      <ResponsiveContainer>
        <LineChart
          data={points}
          margin={{ top: 6, right: 6, bottom: 0, left: 6 }}
        >
          <CartesianGrid
            stroke="var(--border)"
            strokeDasharray="3 3"
            vertical={false}
          />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fontWeight: 600, fill: "var(--text)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            interval="preserveStartEnd"
          />
          <YAxis
            domain={["auto", "auto"]}
            tick={{ fontSize: 11, fontWeight: 600, fill: "var(--text)" }}
            tickLine={false}
            axisLine={false}
            width={48}
            tickFormatter={(v: number) => fmtMoneyShort(v)}
          />
          <Tooltip
            formatter={(v) => [
              fmtMoney(typeof v === "number" ? v : 0),
              `Cost per ${unit ?? "unit"}`,
            ]}
          />
          <Line
            type="monotone"
            dataKey="cost"
            name={`Cost per ${unit ?? "unit"}`}
            stroke="var(--accent)"
            strokeWidth={2}
            dot
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Chart series palette (Derek, 2026-12-08): when a chart
    offers more than one piece of data, each series gets its
    own colour from this palette, in order — two pieces of
    data never share a colour in the same chart. The first
    entries match the colours the sales & budget charts
    already use (the theme accent, teal, blue, pink — waste's
    colour — and yellow), so a series keeps its colour from
    chart to chart where it appears in both. */
const CHART_SERIES_COLORS = [
  "var(--accent)",
  "#2ec4a6",
  "#7db1ff",
  "#f0839d",
  "#eec95e",
  "#b18cff",
  "#ff9f68",
  "#6fd3e7",
];

/** Sample-mode manager charts (Derek, 2026-12-08): the same
    bare line-chart treatment as the live panels, drawn from
    the report constants above. */
function EdsSampleLine({
  points,
  label,
  series,
  format,
}: {
  points: Record<string, unknown>[];
  label: string;
  series: { key: string; name: string; stroke: string }[];
  format: (v: number, name: string) => string;
}) {
  return (
    <div
      style={{ width: "100%", height: 132 }}
      role="img"
      aria-label={label}
    >
      <ResponsiveContainer>
        <LineChart
          data={points}
          margin={{ top: 6, right: 6, bottom: 0, left: 6 }}
        >
          <CartesianGrid
            stroke="var(--border)"
            strokeDasharray="3 3"
            vertical={false}
          />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fontWeight: 600, fill: "var(--text)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            interval="preserveStartEnd"
          />
          <YAxis
            domain={["auto", "auto"]}
            tick={{ fontSize: 11, fontWeight: 600, fill: "var(--text)" }}
            tickLine={false}
            axisLine={false}
            width={50}
            tickFormatter={(v: number) => format(v, "")}
          />
          <Tooltip
            formatter={(v, name) => [
              format(typeof v === "number" ? v : 0, String(name ?? "")),
              String(name ?? ""),
            ]}
          />
          {series.length > 1 && (
            <Legend wrapperStyle={{ fontSize: 11 }} />
          )}
          {series.map((s) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.name}
              stroke={s.stroke}
              strokeWidth={2}
              dot={points.length <= 12}
              connectNulls
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function EdsSampleChartBody({ title }: { title: string }) {
  if (title === "Cost per tub, by flavour") {
    return (
      <EdsSampleLine
        label="Line chart: sample cost per 11 L tub by flavour — Pistachio Gelato highest at $118.73"
        points={EDS_SAMPLE_COSTS.map((f) => ({
          label: f.name,
          cost: f.cost,
        }))}
        series={[{ key: "cost", name: "Cost per tub", stroke: "var(--accent)" }]}
        format={(v) => fmtMoney(v)}
      />
    );
  }
  if (title === "Waste by flavour & reason") {
    return (
      <div className="flex flex-col gap-3">
        <EdsSampleLine
          label="Line chart: sample waste dollars by flavour — French Mint highest at $603"
          points={EDS_SAMPLE_WASTE_FLAVOURS.map((f) => ({
            label: f.name,
            dollars: f.dollars,
          }))}
          series={[{ key: "dollars", name: "Waste $", stroke: "#f0839d" }]}
          format={(v) => fmtMoney(v)}
        />
        <div className="flex flex-col gap-2">
          {EDS_SAMPLE_WASTE_REASONS.map((r, i) => (
            <div key={r.name}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold">{r.name}</span>
                <span className="shrink-0 text-right">
                  <span className="font-bold">{fmtMoney(r.dollars)}</span>
                  <span className="text-[var(--dim)]">
                    {" "}
                    · {r.entries} entries ·{" "}
                    {Math.round((r.dollars / 4211) * 100)}% of waste
                  </span>
                </span>
              </div>
              <div
                className="mt-1 h-2 overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--surface-alt)" }}
                aria-hidden
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${(r.dollars / 4211) * 100}%`,
                    backgroundColor:
                      CHART_SERIES_COLORS[
                        (i + 3) % CHART_SERIES_COLORS.length
                      ],
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (title === "Produced vs scooped") {
    return (
      <EdsSampleLine
        label="Line chart: sample tubs produced against tubs scooped per month — 920 produced, 874 scooped over the year"
        points={EDS_SAMPLE_MONTHLY.map((m) => ({
          label: m.label,
          produced: m.produced,
          scooped: m.scooped,
        }))}
        series={[
          { key: "produced", name: "Produced", stroke: "#7db1ff" },
          { key: "scooped", name: "Scooped", stroke: "#2ec4a6" },
        ]}
        format={(v) => fmtCount(v)}
      />
    );
  }
  if (title === "Ingredient price pressure") {
    return (
      <EdsSampleLine
        label="Line chart: sample cost per tub before and after the year's supplier price increases — Pistachio Gelato $117.02 to $123.90"
        points={[
          {
            label: "Dec–Feb avg",
            ...Object.fromEntries(
              EDS_SAMPLE_PRICE_PRESSURE.map((f) => [f.name, f.before]),
            ),
          },
          {
            label: "Sep–Nov avg",
            ...Object.fromEntries(
              EDS_SAMPLE_PRICE_PRESSURE.map((f) => [f.name, f.after]),
            ),
          },
        ]}
        series={EDS_SAMPLE_PRICE_PRESSURE.map((f, i) => ({
          key: f.name,
          name: f.name,
          stroke:
            CHART_SERIES_COLORS[(i + 3) % CHART_SERIES_COLORS.length] ??
            "var(--accent)",
        }))}
        format={(v) => fmtMoney(v)}
      />
    );
  }
  if (title === "Flavour leaderboard & trends") {
    const top = [...EDS_SAMPLE_COSTS]
      .sort((a, b) => b.scooped - a.scooped)
      .slice(0, 12);
    return (
      <EdsSampleLine
        label="Line chart: sample flavour leaderboard, tubs scooped — Burnt Marshmallow first at 108 tubs"
        points={top.map((f) => ({ label: f.name, scooped: f.scooped }))}
        series={[{ key: "scooped", name: "Tubs scooped", stroke: "var(--accent)" }]}
        format={(v) => fmtCount(v)}
      />
    );
  }
  if (title === "Stockout log") {
    return (
      <EdsSampleLine
        label="Line chart: sample stockout events per month — 20 of 28 in August 2026"
        points={EDS_SAMPLE_MONTHLY.map((m) => ({
          label: m.label,
          events: m.stockouts,
        }))}
        series={[{ key: "events", name: "Stockout events", stroke: "#f0839d" }]}
        format={(v) => fmtCount(v)}
      />
    );
  }
  if (title === "Seasonality curve") {
    return (
      <div style={{ width: "100%", height: 132 }} role="img" aria-label="Line chart: sample seasonality index by month — July peaks at 176, February troughs at 46, 100 is the average month">
        <ResponsiveContainer>
          <LineChart
            data={EDS_SAMPLE_MONTHLY.map((m) => ({
              label: m.label,
              index: m.seasonality,
            }))}
            margin={{ top: 6, right: 6, bottom: 0, left: 6 }}
          >
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fontWeight: 600, fill: "var(--text)" }} tickLine={false} axisLine={{ stroke: "var(--border)" }} interval="preserveStartEnd" />
            <YAxis domain={["auto", "auto"]} tick={{ fontSize: 11, fontWeight: 600, fill: "var(--text)" }} tickLine={false} axisLine={false} width={34} tickFormatter={(v: number) => `${v}`} />
            <Tooltip formatter={(v) => [`${typeof v === "number" ? v : 0}`, "Seasonality index"]} />
            <ReferenceLine y={100} stroke="var(--border)" />
            <Line type="monotone" dataKey="index" name="Seasonality index" stroke="var(--accent)" strokeWidth={2} dot />
          </LineChart>
        </ResponsiveContainer>
      </div>
    );
  }
  if (title === "Sales mix — scoops, pints & cakes") {
    return (
      <div className="flex flex-col gap-2">
        {EDS_SAMPLE_MIX.map((r, i) => (
          <div key={r.name}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold">{r.name}</span>
              <span className="shrink-0 text-right">
                <span className="font-bold">{fmtMoney(r.revenue)}</span>
                <span className="text-[var(--dim)]"> · {r.share.toFixed(1)}% of revenue</span>
              </span>
            </div>
            <div
              className="mt-1 h-2 overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--surface-alt)" }}
              aria-hidden
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${r.share}%`,
                  backgroundColor:
                    CHART_SERIES_COLORS[i % CHART_SERIES_COLORS.length],
                }}
              />
            </div>
          </div>
        ))}
        <p className="text-sm text-[var(--dim)]">
          December flips the mix: scoops fall to about 44% while pints
          (18%), cakes (12%) and chocolates (14%) carry the month.
        </p>
      </div>
    );
  }
  if (title === "Days of cover, by flavour") {
    return (
      <EdsSampleLine
        label="Line chart: sample days of cover by flavour — Burnt Marshmallow tightest at 10.4 days"
        points={EDS_SAMPLE_COVER.map((f) => ({
          label: f.name,
          cover: f.cover,
        }))}
        series={[{ key: "cover", name: "Days of cover", stroke: "var(--accent)" }]}
        format={(v) => `${v.toFixed(1)} days`}
      />
    );
  }
  if (title === "Sales per labour hour") {
    return (
      <EdsSampleLine
        label="Line chart: sample sales per labour hour by month — July highest at $59.01"
        points={EDS_SAMPLE_MONTHLY.map((m) => ({
          label: m.label,
          labour: m.labour,
        }))}
        series={[{ key: "labour", name: "Sales / labour hr", stroke: "#2ec4a6" }]}
        format={(v) => fmtMoney(v)}
      />
    );
  }
  if (title === "Production time & freezer capacity") {
    return (
      <EdsSampleLine
        label="Line chart: sample batches per month — production runs in 2-tub batches, 460 batches over the year"
        points={EDS_SAMPLE_MONTHLY.map((m) => ({
          label: m.label,
          batches: m.produced / 2,
        }))}
        series={[{ key: "batches", name: "Batches (2 tubs each)", stroke: "var(--accent)" }]}
        format={(v) => fmtCount(v)}
      />
    );
  }
  return <EdsEmptyChartFrame kind="Line chart" />;
}

const EDS_SAMPLE_INFO: Record<string, string> = {
  "Cost per tub, by flavour":
    "Sample year (simulated): shop average $78.78 per 11 L tub. Pistachio Gelato is the outlier at $118.73 — more than 25% above average, with Tanzanian Dark Chocolate Gelato next at $97.76. The cheapest tubs are the sorbets: Lemon $45.79, Mango $50.88.",
  "Waste by flavour & reason":
    "Sample year (simulated): $4,211 of waste across 121 entries (55.5 tub-equivalents). French Mint leads by flavour at $603 despite mid-pack sales. By reason, overproduction is #1 — $1,740 across 47 entries (41%) — batch sizes set by habit rather than the last two weeks' usage.",
  "Produced vs scooped":
    "Sample year (simulated): 920 tubs produced against 874 scooped. July scooped (114) outran production (104) on opening stock; September produced 104 against 82 scooped — the overproduction that later shows up as waste.",
  "Ingredient price pressure":
    "Sample year (simulated): four supplier increases landed with no scoop-price change — cocoa +12% (Mar), dairy cream +8% (Apr), pistachio paste +15% (Jun), vanilla bean +10% (Sep). The lines compare each affected flavour's cost per tub, Dec–Feb average against Sep–Nov average.",
  "Flavour leaderboard & trends":
    "Sample year (simulated): Burnt Marshmallow — the signature — is the clear #1 at 108 tubs scooped, then Cookies and Cream (99), Tahitian Vanilla Bean (84) and Chocolate (80). Sorbets are the summer risers: Mango Sorbet demand skewed hard in the July/August heat.",
  "Stockout log":
    "Sample year (simulated): 28 stockout events, concentrated in August (20), July (6) and June (1) — a production/freezer capacity ceiling, not unforecastable demand. Estimated lost sales $4,250 (conservative: shortfall tubs × 30 scoops × $7.10 × 50%). Pistachio Gelato stocked out most (5 events, $879).",
  "Seasonality curve":
    "Sample year (simulated): index 100 = the average month. July peaks at 176 and February troughs at 46 — peak-month revenue is roughly 3.9× the trough, so batch sizes and hours that fit July swamp January, and the other way round starves the patio season.",
  "Sales mix — scoops, pints & cakes":
    "Sample year (simulated): scoops are 60.0% of the $352,873 revenue, pints 13.9%, cakes 6.9%, chocolates 5.9%, drinks 5.4%, sandwiches 5.1%, pies 2.8%. December flips to take-home: scoops about 44%, pints 18%, cakes 12%, chocolates 14%.",
  "Days of cover, by flavour":
    "Sample year (simulated): typical cover sampled weekly, pars at 2 tubs on standard flavours. Burnt Marshmallow (10.4 days) and Cookies and Cream (10.5) run healthiest; the slow rotators sit heavy — Sweet Cream 36.0 days, Coffee Toffee 51.4 — and winter cover on rotators is where 'past its best' waste is born.",
  "Sales per labour hour":
    "Sample year (simulated): 8,068 scheduled hours. July converts best at $59.01 of sales per labour hour; the winter trough months sit near $32–$34 — the schedule, not the product margin, is what swings winter profit.",
  "Production time & freezer capacity":
    "Sample year (simulated): production runs in small batches of 2 × 11 L tubs — 460 batches over the year, peaking at 65 batches in August. The Jul/Aug stockouts happened at this cadence: one extra production shift in peak forecast weeks covers most of the $4,250 estimated loss.",
};

function EdsManagerCharts({
  business,
  sampleMode = false,
}: {
  business: BitBusiness;
  sampleMode?: boolean;
}) {
  // The same query key TrendsView uses below, so the two share
  // one read: the production block getBitTrends joins from the
  // batch log is what wires the production-fed panels.
  const trends = useQuery({
    queryKey: ["bit-trends", business.id],
    queryFn: async () =>
      await api.getBitTrends({ businessId: business.id }),
  });
  const production = trends.data?.production;
  const hasProduction = production?.hasEntries === true;
  const coverFlavours = (production?.flavours ?? []).filter(
    (f) => f.daysOfCover != null,
  );
  const costFlavours = (production?.flavours ?? []).filter(
    (f) => f.costPerUnit != null,
  );
  const hasScooped =
    production?.weeks.some((w) => w.scooped != null) === true;

  const infoFor = (chart: EdsManagerChart): string => {
    if (sampleMode) {
      return (
        EDS_SAMPLE_INFO[chart.title] ??
        `${chart.answers} Shown from the simulated 12-month sample.`
      );
    }
    const base = `${chart.answers} ${chart.kind}. Fills in from: ${chart.waitsFor}`;
    if (!production) return base;
    if (chart.title === "Produced vs scooped" && hasProduction) {
      return (
        `${chart.answers} Now drawing from the production log: ${production.totalBatches} batch${production.totalBatches === 1 ? "" : "es"}, ${fmtCount(production.totalYield)} tubs produced so far.` +
        (hasScooped
          ? " The scooped line is the usage counted between finished checks."
          : " The scooped line joins once the flavours have been counted in two finished checks — the usage between checks is what was scooped.")
      );
    }
    if (chart.title === "Cost per tub, by flavour") {
      if (costFlavours.length > 0) {
        return `${chart.answers} Cost per ${costFlavours[0]?.unit ?? "unit"} so far: ${costFlavours
          .map(
            (f) =>
              `${f.name.replace(/ — .*$/, "")} ${fmtMoney(f.costPerUnit ?? 0)}`,
          )
          .join(" · ")}.`;
      }
      if (hasProduction) {
        return `${base} Batches are being logged — add a batch cost when you log one and this chart starts drawing.`;
      }
    }
    if (chart.title === "Days of cover, by flavour") {
      if (coverFlavours.length > 0) {
        return `${chart.answers} On hand now: ${coverFlavours
          .map(
            (f) =>
              `${f.name.replace(/ — .*$/, "")} ${(f.daysOfCover ?? 0).toFixed(1)} days`,
          )
          .join(" · ")}.`;
      }
      if (hasProduction) {
        return `${base} Batches are being logged — cover also needs each flavour's sell-through, which comes from counts in two finished checks on different days.`;
      }
    }
    return base;
  };

  const chartBody = (chart: EdsManagerChart) => {
    if (sampleMode) {
      return <EdsSampleChartBody title={chart.title} />;
    }
    if (
      chart.title === "Cost per tub, by flavour" &&
      costFlavours.length > 0 &&
      production
    ) {
      return <EdsCostPerUnitChart production={production} />;
    }
    if (
      chart.title === "Produced vs scooped" &&
      hasProduction &&
      production
    ) {
      return <EdsProducedScoopedChart production={production} />;
    }
    if (
      chart.title === "Days of cover, by flavour" &&
      coverFlavours.length > 0 &&
      production
    ) {
      return <EdsDaysOfCoverChart production={production} />;
    }
    return <EdsEmptyChartFrame kind={chart.kind} />;
  };

  return (
    <section aria-label="Manager charts" className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 pt-2 text-lg font-bold">
        Manager charts
        <BitInfoTextButton
          ariaLabel="About the manager charts"
          text={
            sampleMode
              ? "Showing the simulated 12-month sample (Dec 2025 – Nov 2026): every manager chart is drawn from the forward-test report — cost per tub, waste, produced vs scooped, the flavour leaderboard, seasonality, stockouts, days of cover and sales per labour hour. These are simulated figures for showing Mark, not the shop's live records. Press Show live data at the top of the tab to return to the real charts."
              : "The charts that run a make-in-house shop — cost per tub, waste, production against sales, the flavour leaderboard, days of cover, sales per labour hour. Each one starts drawing as its feed comes online, and nothing here is filled in with invented figures in the meantime. The production & batch log now feeds Produced vs scooped — tubs made per week, with tubs scooped joining once finished checks measure the usage between them — Days of cover, by flavour, and Cost per tub, by flavour, from the batch costs recorded in the log."
          }
        />
      </h3>
      {EDS_MANAGER_CHART_GROUPS.map((group) => (
        <div key={group.heading} className="flex flex-col gap-2 pt-1">
          <h4 className="flex items-center gap-1.5 text-base font-bold">
            {group.heading}
            <BitInfoTextButton
              ariaLabel={`About ${group.heading}`}
              text={group.blurb}
            />
          </h4>
          {group.charts.map((chart) => (
            <AnalyticsPanel
              key={chart.title}
              title={chart.title}
              info={infoFor(chart)}
            >
              {chartBody(chart)}
            </AnalyticsPanel>
          ))}
        </div>
      ))}
    </section>
  );
}

// ---- Servings panel (Build 2 — cone-based servings, Mark
// feedback 2026-12-12) -------------------------------------------
// Mark counts ice cream by serving, not by scoop: a Single, a
// Double and a Waffle, each with its own price and its own
// quantity sold. This panel is that layer: the menu broken out
// by serving type, with scoop usage DERIVED underneath
// (Single ×1, Double ×2, Waffle × the business's waffle
// setting) so produced-vs-scooped, days of cover and cost per
// tub keep running off scoops without anyone counting in
// scoops. In sample mode it shows the Ed's sample year in
// servings; live, it reads getBitAnalytics' servings block and
// the two editors save through saveBitServingSettings /
// saveBitServingSales. The waffle scoops-per-serving is a
// SETTING (default 1), not a fact — Mark still has to confirm
// how many scoops go in his waffle serving.
function ServingsPanel({
  business,
  sampleMode = false,
}: {
  business: BitBusiness;
  sampleMode?: boolean;
}) {
  const queryClient = useQueryClient();
  const analytics = useQuery({
    queryKey: ["bit-analytics", business.id],
    queryFn: () => api.getBitAnalytics({ businessId: business.id }),
    enabled: !sampleMode,
  });
  const data: BitAnalytics | undefined = sampleMode
    ? EDS_SAMPLE_ANALYTICS
    : analytics.data;
  const servings = data?.servings;
  const [waffle, setWaffle] = useState<string | null>(null);
  const [prices, setPrices] = useState<{
    single: string;
    double: string;
    waffle: string;
  } | null>(null);
  const [qtys, setQtys] = useState<{
    single: string;
    double: string;
    waffle: string;
  } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!servings || sampleMode) return;
    setWaffle(String(servings.waffleScoopsPerServing));
    const priceOf = (t: string) =>
      servings.rows.find((r) => r.type === t)?.price ?? 0;
    const qtyOf = (t: string) =>
      servings.rows.find((r) => r.type === t)?.quantity ?? 0;
    setPrices({
      single: String(priceOf("single")),
      double: String(priceOf("double")),
      waffle: String(priceOf("waffle")),
    });
    setQtys({
      single: String(qtyOf("single")),
      double: String(qtyOf("double")),
      waffle: String(qtyOf("waffle")),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.available, servings?.waffleScoopsPerServing, sampleMode]);
  const saveSettings = useMutation({
    mutationFn: async () =>
      await api.saveBitServingSettings({
        businessId: business.id,
        waffleScoopsPerServing: Math.max(
          1,
          Math.round(Number(waffle ?? "1")) || 1,
        ),
        singlePrice: prices ? Number(prices.single) || 0 : null,
        doublePrice: prices ? Number(prices.double) || 0 : null,
        wafflePrice: prices ? Number(prices.waffle) || 0 : null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setErr(null);
        setNote("Serving settings saved.");
        void queryClient.invalidateQueries({
          queryKey: ["bit-analytics", business.id],
        });
      } else {
        setNote(null);
        setErr(res.error ?? "Those settings couldn't be saved.");
      }
    },
    onError: () => setErr("Those settings couldn't be saved. Try again."),
  });
  const saveSales = useMutation({
    mutationFn: async () =>
      await api.saveBitServingSales({
        businessId: business.id,
        singleQty: Math.max(0, Math.round(Number(qtys?.single ?? "0")) || 0),
        doubleQty: Math.max(0, Math.round(Number(qtys?.double ?? "0")) || 0),
        waffleQty: Math.max(0, Math.round(Number(qtys?.waffle ?? "0")) || 0),
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setErr(null);
        setNote(
          `Servings saved — that's ${res.totalDerivedScoops.toLocaleString("en-CA")} scoops derived underneath.`,
        );
        void queryClient.invalidateQueries({
          queryKey: ["bit-analytics", business.id],
        });
      } else {
        setNote(null);
        setErr(res.error ?? "Those servings couldn't be saved.");
      }
    },
    onError: () => setErr("Those servings couldn't be saved. Try again."),
  });
  if (!servings) {
    return (
      <AnalyticsPanel title="Servings — counted by the cone">
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          Loading servings…
        </p>
      </AnalyticsPanel>
    );
  }
  const inputCls =
    "w-full rounded-lg border px-2.5 py-2 text-sm text-[var(--text)]";
  const inputSty = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;
  return (
    <AnalyticsPanel
      title="Servings — counted by the cone"
      info="Ice cream counted the way the counter counts it: a Single, a Double and a Waffle serving, each with its own price and its own quantity sold. Scoops are never counted directly — they're derived underneath (Single = 1 scoop, Double = 2, Waffle = the scoops-per-waffle setting), and the production figures (produced vs scooped, days of cover, cost per tub) run off those derived scoops. How many scoops go in a waffle serving is still to be confirmed with Mark — it stays a setting here, default 1, and every derived figure follows it."
    >
      <div className="flex flex-col gap-1">
        {servings.rows.map((r) => (
          <div
            key={r.type}
            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b py-2 last:border-b-0"
            style={{ borderColor: "var(--border)" }}
          >
            <p className="text-sm font-bold">{r.label}</p>
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              {r.quantity.toLocaleString("en-CA")} sold ×{" "}
              {fmtMoney(r.price)} ={" "}
              <span className="font-bold" style={{ color: "var(--text)" }}>
                {fmtMoney(r.revenue)}
              </span>{" "}
              · {r.derivedScoops.toLocaleString("en-CA")} scoops derived
              {r.type === "waffle"
                ? ` (at ${r.scoopsPerServing} per waffle serving)`
                : ""}
            </p>
          </div>
        ))}
        <p className="pt-2 text-sm font-bold">
          {servings.totalServings.toLocaleString("en-CA")} servings ·{" "}
          {fmtMoney(servings.totalRevenue)} ·{" "}
          {servings.totalDerivedScoops.toLocaleString("en-CA")} scoops
          derived underneath
        </p>
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          The production charts run off the derived scoops — nobody has
          to count in scoops for them to stay honest.
        </p>
      </div>
      {!sampleMode && (
        <div className="mt-3 flex flex-col gap-3">
          {note && (
            <p
              role="status"
              className="rounded-2xl border px-3 py-2 text-sm font-semibold"
              style={{
                borderColor: "var(--accent)",
                backgroundColor: "var(--accent-soft)",
              }}
            >
              {note}
            </p>
          )}
          {err && (
            <p
              role="alert"
              className="rounded-2xl border px-3 py-2 text-sm font-semibold"
              style={{
                borderColor: "var(--red)",
                backgroundColor: "var(--red-soft)",
                color: "var(--red)",
              }}
            >
              {err}
            </p>
          )}
          <div>
            <p className="text-sm font-bold">Serving prices &amp; the waffle setting</p>
            <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label className="block text-xs font-bold">
                Single price ($)
                <input
                  {...FIELDS.saveBitServingSettings.singlePrice}
                  aria-label="Single serving price"
                  type="number"
                  step="0.05"
                  className={inputCls}
                  style={inputSty}
                  value={prices?.single ?? ""}
                  onChange={(e) =>
                    setPrices((p) => ({
                      single: e.target.value,
                      double: p?.double ?? "",
                      waffle: p?.waffle ?? "",
                    }))
                  }
                />
              </label>
              <label className="block text-xs font-bold">
                Double price ($)
                <input
                  {...FIELDS.saveBitServingSettings.doublePrice}
                  aria-label="Double serving price"
                  type="number"
                  step="0.05"
                  className={inputCls}
                  style={inputSty}
                  value={prices?.double ?? ""}
                  onChange={(e) =>
                    setPrices((p) => ({
                      single: p?.single ?? "",
                      double: e.target.value,
                      waffle: p?.waffle ?? "",
                    }))
                  }
                />
              </label>
              <label className="block text-xs font-bold">
                Waffle price ($)
                <input
                  {...FIELDS.saveBitServingSettings.wafflePrice}
                  aria-label="Waffle serving price"
                  type="number"
                  step="0.05"
                  className={inputCls}
                  style={inputSty}
                  value={prices?.waffle ?? ""}
                  onChange={(e) =>
                    setPrices((p) => ({
                      single: p?.single ?? "",
                      double: p?.double ?? "",
                      waffle: e.target.value,
                    }))
                  }
                />
              </label>
              <label className="block text-xs font-bold">
                Scoops in a waffle serving
                <input
                  {...FIELDS.saveBitServingSettings.waffleScoopsPerServing}
                  aria-label="Scoops in a waffle serving"
                  type="number"
                  step="1"
                  className={inputCls}
                  style={inputSty}
                  value={waffle ?? ""}
                  onChange={(e) => setWaffle(e.target.value)}
                />
              </label>
            </div>
            <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
              The waffle number is a setting, not a fact — set it to what
              Mark confirms; every derived scoop figure follows it.
            </p>
            <button
              type="button"
              className="mt-2 rounded-full px-4 py-2 text-sm font-bold disabled:opacity-60"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--on-accent)",
              }}
              disabled={saveSettings.isPending}
              onClick={() => saveSettings.mutate()}
            >
              {saveSettings.isPending ? "Saving…" : "Save serving settings"}
            </button>
          </div>
          <div>
            <p className="text-sm font-bold">Servings sold (this dataset&rsquo;s period)</p>
            <div className="mt-1 grid grid-cols-3 gap-2">
              <label className="block text-xs font-bold">
                Singles sold
                <input
                  {...FIELDS.saveBitServingSales.singleQty}
                  aria-label="Singles sold"
                  type="number"
                  step="1"
                  className={inputCls}
                  style={inputSty}
                  value={qtys?.single ?? ""}
                  onChange={(e) =>
                    setQtys((q) => ({
                      single: e.target.value,
                      double: q?.double ?? "",
                      waffle: q?.waffle ?? "",
                    }))
                  }
                />
              </label>
              <label className="block text-xs font-bold">
                Doubles sold
                <input
                  {...FIELDS.saveBitServingSales.doubleQty}
                  aria-label="Doubles sold"
                  type="number"
                  step="1"
                  className={inputCls}
                  style={inputSty}
                  value={qtys?.double ?? ""}
                  onChange={(e) =>
                    setQtys((q) => ({
                      single: q?.single ?? "",
                      double: e.target.value,
                      waffle: q?.waffle ?? "",
                    }))
                  }
                />
              </label>
              <label className="block text-xs font-bold">
                Waffles sold
                <input
                  {...FIELDS.saveBitServingSales.waffleQty}
                  aria-label="Waffle servings sold"
                  type="number"
                  step="1"
                  className={inputCls}
                  style={inputSty}
                  value={qtys?.waffle ?? ""}
                  onChange={(e) =>
                    setQtys((q) => ({
                      single: q?.single ?? "",
                      double: q?.double ?? "",
                      waffle: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <button
              type="button"
              className="mt-2 rounded-full px-4 py-2 text-sm font-bold disabled:opacity-60"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--on-accent)",
              }}
              disabled={saveSales.isPending}
              onClick={() => saveSales.mutate()}
            >
              {saveSales.isPending ? "Saving…" : "Save servings sold"}
            </button>
          </div>
        </div>
      )}
      {sampleMode && (
        <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
          Sample year shown in servings — the waffle setting here is 1
          scoop per waffle serving, still to be confirmed with Mark.
          Switch to live data to set Ed&rsquo;s own prices, quantities
          and waffle setting.
        </p>
      )}
    </AnalyticsPanel>
  );
}

// ---- Analytics tab (Derek, 2026-12-07) ------------------------------
// The header tab beside Inventory where all of BIT's statistical
// history and analytics live. The tab itself is Ed's Real Scoop
// only (see bitTabsFor). Analytics is the charts page (Derek,
// 2026-12-07): it leads with the sales & budget analytics —
// sales and profit trends charted, the budget breakdown of
// where the money went, cost / transaction / inventory-value
// trends and menu performance, all from the monthly sales
// dataset when one is on file (AnalyticsTab says so honestly
// when there isn't) — and the stock trends (the old Trends
// view: counts over time, usage between checks, running-low
// forecasts, variances and par suggestions, from getBitTrends)
// follow. The production snapshot that used to lead this tab
// is dashboard content and renders on the Dashboard tab now.
export function AnalyticsHubTab({ business }: { business: BitBusiness }) {
  // The hub only ever renders for Ed's Real Scoop (the tab and
  // its render site are both gated on isEdsRealScoop): sales &
  // budget first, then the flavour & stock trends, both in the
  // shop's own terms.
  const eds = isEdsRealScoop(business);
  // Sample mode (Derek, 2026-12-08): a toggle at the top of the
  // tab swaps the whole layout — same sections, same charts —
  // to the simulated 12-month forward-test dataset (the report
  // prepared for Mark), so Derek can show what the tab looks
  // like lit up. Purely a client-side view: the business's live
  // data is never read differently, written, or seeded, and
  // its honest empty states return the moment the toggle is
  // pressed back to live.
  const [sampleMode, setSampleMode] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex flex-col gap-2 rounded-3xl p-4"
        style={{
          backgroundColor: sampleMode
            ? "var(--accent-soft)"
            : "var(--surface)",
          boxShadow: sampleMode
            ? "inset 0 0 0 2px var(--accent)"
            : undefined,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-base font-bold">
            {sampleMode ? "Showing the 12-month sample" : "Live data"}
            <BitInfoTextButton
              ariaLabel={
                sampleMode
                  ? "About the 12-month sample"
                  : "About the sample view"
              }
              text={
                sampleMode
                  ? "Simulated test data — the 12-month forward test (Dec 2025 – Nov 2026) prepared for Mark: revenue $352,873, Burnt Marshmallow the top flavour at 108 tubs scooped, waste $4,211, stockouts $4,250 in estimated lost sales. This is not Ed's actual books, and none of it is saved to the business — press Show live data to return to the real figures."
                  : "See this same tab filled with a full year: the simulated 12-month forward test (Dec 2025 – Nov 2026), shown as a sample without touching the shop's live data."
              }
            />
          </p>
          <button
            type="button"
            aria-pressed={sampleMode}
            onClick={() => setSampleMode((v) => !v)}
            className="shrink-0 rounded-full px-4 py-2 text-sm font-bold"
            style={{
              backgroundColor: sampleMode
                ? "var(--surface)"
                : "var(--accent)",
              color: sampleMode ? "var(--text)" : "var(--on-accent)",
              minHeight: 44,
            }}
          >
            {sampleMode ? "Show live data" : "View 12-month sample"}
          </button>
        </div>
      </div>
      <section
        aria-label="Sales and budget analytics"
        className="flex flex-col gap-2"
      >
        <h3 className="pt-2 text-lg font-bold">
          {eds ? "Sales & budget — scoops, pints & cakes" : "Sales & budget"}
        </h3>
        <AnalyticsTab business={business} sampleMode={sampleMode} />
      </section>
      <ServingsPanel business={business} sampleMode={sampleMode} />
      <EdsManagerCharts business={business} sampleMode={sampleMode} />
      <TrendsView business={business} sampleMode={sampleMode} />
    </div>
  );
}
