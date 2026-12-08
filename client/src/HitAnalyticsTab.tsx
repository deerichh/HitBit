import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Bar,
CartesianGrid,
Cell,
ComposedChart,
Line,
LineChart,
ResponsiveContainer,
XAxis,
YAxis,
} from "recharts";
import { api, type ApiResponse } from "./api";
import { fmtDateDMY, todayKeyInZone } from "./dateFormat";
import { RingWheel } from "./RingWheel";
import { InfoButton, InfoText } from "./InfoButton";

/**
 * HIT Analytics (Derek, 2026-11-22): an archive of monthly
 * analysis reports, opened from the bottom of the HIT Settings
 * drawer (it started the same day as a tab; Derek moved it into
 * Settings). The main page lists one entry per month — the
 * current month at the top, computed live and labelled "so
 * far", then the stored reports, newest first. A stored report
 * is generated on the 1st of each month for the month that just
 * ended (generateHitMonthlyReport, the artifact's monthly
 * refresh trigger) and stays frozen as written. The first
 * stored report covers November 2026 and lands December 1,
 * 2026 — no past months are fabricated before then.
 *
 * Every figure in a report is computed server-side from the
 * household's real records (receipt log, price observations,
 * stock snapshots, check-offs, usage log, expiries). A metric
 * the records can't support yet shows an honest empty state in
 * its card instead of an invented number.
 */

type Report = NonNullable<
  ApiResponse<typeof api, "getHitAnalyticsMonth">["report"]
>;

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function moneyWhole(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-CA")}`;
}

/** Whole dollars for big figures; exact cents under $100, so a
    small real amount (a $0.07 saving) never rounds away to $0. */
function moneySmart(cents: number): string {
  return Math.abs(cents) >= 10000 ? moneyWhole(cents) : money(cents);
}

const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** A date KEY ("2026-11-14") in the app's bracket style,
    "[14/11/26]". Built from the key's own parts — passing a
    bare key to Date would parse it as UTC midnight and the
    local day would shift back one in Toronto. */
function fmtDayKey(key: string): string {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return `[${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${String(y % 100).padStart(2, "0")}]`;
}

/** A date KEY as "Nov 14" for pay-period ranges. */
function fmtDayShort(key: string): string {
  const [, m = 1, d = 1] = key.split("-").map(Number);
  return `${MONTH_SHORT[m - 1] ?? ""} ${d}`;
}

const DAY_MS = 86_400_000;

function dayNumberOf(key: string): number {
  return Math.round(Date.parse(`${key}T00:00:00Z`) / DAY_MS);
}

function dateKeyOfDayNumber(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** Today as a date key in the app's configured time zone
    (dateFormat.ts — the one app-wide clock, default
    America/Toronto); the pay cycle below is anchored on it. */
function todayKeyLocal(): string {
  return todayKeyInZone();
}

/** Paydays repeat every 14 days (a fortnight) from the last
    pay date; this is the first one after today, for the
    Budget & payday card's summary line. The reports compute
    their own cycle server-side from the same rule. */
function nextPaydayKey(lastPayDate: string): string {
  const anchor = dayNumberOf(lastPayDate);
  const today = dayNumberOf(todayKeyLocal());
  const rem = (((today - anchor) % 14) + 14) % 14;
  return dateKeyOfDayNumber(rem === 0 ? today + 14 : today + (14 - rem));
}

function Card({
  title,
  sub,
  tag,
  children,
}: {
  title?: string;
  sub?: string;
  tag?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="rounded-2xl p-4"
      style={{
        backgroundColor: "var(--surface)",
        border: "1px solid var(--border)",
      }}
    >
      {(title || tag) && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h3 className="text-base font-extrabold leading-snug">
                {title}
              </h3>
            )}
            {sub && (
              <p className="mt-0.5 text-sm text-[var(--dim)]">{sub}</p>
            )}
          </div>
          {tag && (
            <span
              className="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--text)",
              }}
            >
              {tag}
            </span>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <h2
      className="flex items-center gap-2 text-xs font-extrabold uppercase"
      style={{ color: "var(--accent)", letterSpacing: "0.1em" }}
    >
      {children}
      <span
        className="h-px flex-1"
        style={{ backgroundColor: "var(--border)" }}
      />
    </h2>
  );
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 text-sm text-[var(--dim)]">{children}</p>;
}

function Row({
  title,
  sub,
  end,
  endSub,
  endColor,
  children,
}: {
  title: string;
  sub?: string;
  end?: string;
  endSub?: string;
  endColor?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className="flex items-center gap-3 py-3"
      style={{ borderTop: "1px solid var(--border)" }}
    >
      {children}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold leading-snug">{title}</p>
        {sub && (
          <p className="mt-0.5 text-xs text-[var(--dim)]">{sub}</p>
        )}
      </div>
      {(end || endSub) && (
        <div className="shrink-0 text-right">
          {end && <p className="text-base font-extrabold">{end}</p>}
          {endSub && (
            <p
              className="text-xs font-bold"
              style={{ color: endColor ?? "var(--dim)" }}
            >
              {endSub}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ReportView({
  month,
  onBack,
}: {
  month: string;
  onBack: () => void;
}) {
  const query = useQuery({
    queryKey: ["hitAnalyticsMonth", month],
    queryFn: () => api.getHitAnalyticsMonth({ month }),
  });
  const data = query.data;
  const report = data?.report ?? null;

  return (
    <div className="flex flex-col gap-4 pt-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="shrink-0 rounded-full px-3 py-1.5 text-sm font-bold"
          style={{
            backgroundColor: "var(--surface-alt)",
            color: "var(--text)",
          }}
        >
          ← Reports
        </button>
        <h2 className="min-w-0 flex-1 truncate text-xl font-extrabold">
          {report?.monthLabel ?? "Report"}
        </h2>
        {data &&
          (data.live ? (
            <span
              className="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold"
              style={{
                backgroundColor: "var(--amber-soft)",
                color: "var(--amber)",
              }}
            >
              So far · live
            </span>
          ) : (
            <span
              className="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--text)",
              }}
            >
              Monthly report
            </span>
          ))}
      </div>

      {query.isPending && (
        <p className="py-10 text-center text-sm text-[var(--dim)]">
          Adding up the month…
        </p>
      )}
      {query.error && (
        <p className="py-10 text-center text-sm text-[var(--out-text)]">
          This report couldn&apos;t load. Check your connection and try
          again.
        </p>
      )}
      {data && !report && (
        <Card title="No report for this month yet">
          <EmptyNote>
            Reports are written on the 1st of the month for the month
            that just ended, so this one hasn&apos;t been generated
            yet.
          </EmptyNote>
        </Card>
      )}
      {report && <ReportBody report={report} live={data?.live ?? false} generatedAt={data?.generatedAt ?? null} />}
    </div>
  );
}

function ReportBody({
  report,
  live,
  generatedAt,
}: {
  report: Report;
  live: boolean;
  generatedAt: string | null;
}) {
  const budget = report.budget;
  const pacePct =
    budget.monthlyBudgetCents != null && budget.monthlyBudgetCents > 0
      ? Math.min(
          100,
          Math.round((report.spentCents / budget.monthlyBudgetCents) * 100),
        )
      : null;
  const maxCat = Math.max(1, ...report.categories.map((c) => c.cents));
  const trendPoints = report.trend.filter((t) => t.spentCents != null);
  const peak = trendPoints.reduce<(typeof trendPoints)[number] | null>(
    (best, t) =>
      best == null || (t.spentCents ?? 0) > (best.spentCents ?? 0)
        ? t
        : best,
    null,
  );
  const fakeCount = report.fakeDeals.filter(
    (d) => d.verdict === "fake",
  ).length;

  return (
    <div className="flex flex-col gap-5">
      {/* Hero: monthly expenses */}
      <section
        className="rounded-2xl p-4"
        style={{
          backgroundColor: "var(--accent)",
          color: "var(--accent-text)",
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold uppercase" style={{ letterSpacing: "0.09em", opacity: 0.85 }}>
              {report.partial ? "Spent so far this month" : "Spent this month"}
            </p>
            <p className="mt-1 text-4xl font-extrabold leading-none">
              {moneyWhole(report.spentCents)}
              {budget.monthlyBudgetCents != null && (
                <span className="text-xl font-bold" style={{ opacity: 0.8 }}>
                  {" "}
                  / {moneyWhole(budget.monthlyBudgetCents)}
                </span>
              )}
            </p>
            <p className="mt-2 text-sm font-semibold" style={{ opacity: 0.92 }}>
              {report.receiptCount === 0
                ? "No receipts were logged this month."
                : report.deltaPct != null
                  ? `${report.deltaPct > 0 ? "Up" : "Down"} ${Math.abs(report.deltaPct)}% vs. last month (${moneyWhole(report.prevMonthSpentCents ?? 0)}).`
                  : report.partial
                    ? `${report.receiptCount} receipt${report.receiptCount === 1 ? "" : "s"} logged so far.`
                    : `${report.receiptCount} receipt${report.receiptCount === 1 ? "" : "s"} logged.`}
            </p>
          </div>
          <span
            className="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold"
            style={{
              backgroundColor: "rgba(255,255,255,0.16)",
              border: "1px solid rgba(255,255,255,0.25)",
            }}
          >
            {report.rangeLabel}
          </span>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2.5">
          {[
            {
              value:
                report.savedCents != null
                  ? moneySmart(report.savedCents)
                  : "—",
              label: "Saved buying on sale",
            },
            {
              value:
                report.wastedCents != null
                  ? moneySmart(report.wastedCents)
                  : "—",
              label: "Lost to waste & expiry",
            },
            {
              value:
                report.pantryValueCents != null
                  ? moneyWhole(report.pantryValueCents)
                  : "—",
              label: live
                ? "Food value at home now"
                : "Food value at home",
            },
          ].map((s) => (
            <div
              key={s.label}
              className="rounded-xl px-2.5 py-2.5"
              style={{
                backgroundColor: "rgba(255,255,255,0.12)",
                border: "1px solid rgba(255,255,255,0.16)",
              }}
            >
              <p className="text-lg font-extrabold leading-tight">
                {s.value}
              </p>
              <p
                className="mt-0.5 text-xs font-semibold"
                style={{ opacity: 0.88 }}
              >
                {s.label}
              </p>
            </div>
          ))}
        </div>
        {report.pricedReceiptCount < report.receiptCount && (
          <p className="mt-3 text-xs" style={{ opacity: 0.85 }}>
            {report.receiptCount - report.pricedReceiptCount} receipt
            {report.receiptCount - report.pricedReceiptCount === 1
              ? " has"
              : "s have"}{" "}
            no readable total, so the spend above may be missing{" "}
            {report.receiptCount - report.pricedReceiptCount === 1
              ? "it"
              : "them"}
            .
          </p>
        )}
      </section>

      {/* MONEY */}
      <div className="flex flex-col gap-3">
        <GroupLabel>Money</GroupLabel>

        <Card
          title="Budget pacing & payday cycle"
          sub={
            budget.lastPayDate != null
              ? `Paid every fortnight — paydays fall every two weeks from your last pay date, ${fmtDayKey(budget.lastPayDate)}.`
              : undefined
          }
          tag={
            pacePct != null
              ? pacePct <= 100
                ? "On pace"
                : "Over budget"
              : undefined
          }
        >
          {budget.monthlyBudgetCents == null &&
          budget.lastPayDate == null ? (
            <EmptyNote>
              No monthly budget is set yet. Add one — and your last
              pay date — in the Budget &amp; payday card on the
              Analytics home page, and this card will pace the month
              against it.
            </EmptyNote>
          ) : (
            <>
              {budget.monthlyBudgetCents != null && (
                <>
                  <div
                    className="mt-3 h-2.5 overflow-hidden rounded-full"
                    style={{ backgroundColor: "var(--surface-alt)" }}
                    aria-hidden
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pacePct ?? 0}%`,
                        backgroundColor:
                          pacePct != null && pacePct > 100
                            ? "var(--red)"
                            : "var(--accent)",
                      }}
                    />
                  </div>
                  <div className="mt-2 flex justify-between gap-3 text-xs font-semibold text-[var(--dim)]">
                    <span>
                      <b className="text-[var(--text)]">
                        {money(report.spentCents)}
                      </b>{" "}
                      spent of {money(budget.monthlyBudgetCents)}
                    </span>
                    <span>
                      {budget.monthlyBudgetCents - report.spentCents >= 0
                        ? `${money(budget.monthlyBudgetCents - report.spentCents)} left`
                        : `${money(report.spentCents - budget.monthlyBudgetCents)} over`}
                    </span>
                  </div>
                  {budget.forecastCents != null && (
                    <p className="mt-2 text-sm text-[var(--dim)]">
                      At this month&apos;s pace so far, the month
                      projects to about{" "}
                      <b className="text-[var(--text)]">
                        {money(budget.forecastCents)}
                      </b>
                      .
                    </p>
                  )}
                </>
              )}
              {budget.lastPayDate != null ? (
                <div className="mt-3 flex flex-col gap-1">
                  {live && budget.nextPayday != null && (
                    <p className="text-sm text-[var(--dim)]">
                      Next payday:{" "}
                      <b className="text-[var(--text)]">
                        {fmtDayShort(budget.nextPayday)}{" "}
                        {fmtDayKey(budget.nextPayday)}
                      </b>
                    </p>
                  )}
                  <p className="text-sm font-semibold">
                    Spending by pay period
                  </p>
                  {budget.payPeriods.map((p) => (
                    <p
                      key={p.start}
                      className="text-sm text-[var(--dim)]"
                    >
                      {fmtDayShort(p.start)} – {fmtDayShort(p.end)}:{" "}
                      <b className="text-[var(--text)]">
                        {money(p.spentCents)}
                      </b>
                      {p.current ? " · this pay period" : ""}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-sm text-[var(--dim)]">
                  Add your last pay date in the Budget &amp; payday
                  card on the Analytics home page, and this card will
                  split the month&apos;s spending by pay period —
                  paydays repeat every fortnight from that date.
                </p>
              )}
            </>
          )}
        </Card>

        {report.yearBudget && (
          <YearSection
            yearBudget={report.yearBudget}
            monthLabel={report.monthLabel}
            isDecember={report.month.endsWith("-12")}
          />
        )}

        <Card
          title="Spending by category"
          sub="From the priced lines on this month's receipts."
          tag={
            report.categories.length > 0
              ? `${money(report.categories.reduce((s, c) => s + c.cents, 0))} in lines`
              : undefined
          }
        >
          {report.categories.length === 0 ? (
            <EmptyNote>
              No priced receipt lines this month — scan and confirm a
              receipt and the breakdown appears here.
            </EmptyNote>
          ) : (
            <div className="mt-3 flex flex-col gap-3">
              {report.categories.map((c, i) => (
                <div
                  key={c.name}
                  className="grid items-center gap-2.5"
                  style={{
                    gridTemplateColumns: "92px 1fr 64px",
                  }}
                >
                  <span className="text-sm font-semibold leading-tight">
                    {c.name}
                  </span>
                  <span
                    className="h-3 overflow-hidden rounded-full"
                    style={{ backgroundColor: "var(--surface-alt)" }}
                    aria-hidden
                  >
                    <span
                      className="block h-full rounded-full"
                      style={{
                        width: `${Math.round((c.cents / maxCat) * 100)}%`,
                        backgroundColor: `var(--cat-${(i % 6) + 1}-dot)`,
                      }}
                    />
                  </span>
                  <span className="text-right text-sm font-extrabold">
                    {money(c.cents)}
                  </span>
                </div>
              ))}
              {report.unpricedLines > 0 && (
                <p className="text-xs text-[var(--dim)]">
                  {report.unpricedLines} receipt line
                  {report.unpricedLines === 1 ? " has" : "s have"} no
                  price and {report.unpricedLines === 1 ? "is" : "are"}{" "}
                  left out of the breakdown.
                </p>
              )}
            </div>
          )}
        </Card>

        <div className="grid grid-cols-2 gap-3">
          <Card>
            <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-[var(--dim)]" style={{ letterSpacing: "0.08em" }}>
              Really saved on sale
              <InfoButton ariaLabel="What Really saved on sale means">
                <InfoText>
                  Paid below your usual price on this month&apos;s
                  receipts, measured against each item&apos;s own
                  price history.
                </InfoText>
              </InfoButton>
            </p>
            {report.savedCents != null ? (
              <p className="mt-2 text-3xl font-extrabold">
                {moneySmart(report.savedCents)}
              </p>
            ) : (
              <EmptyNote>
                Not measurable yet — an item needs both a price
                history and a receipt this month.
              </EmptyNote>
            )}
          </Card>
          <Card>
            <p className="text-xs font-extrabold uppercase text-[var(--dim)]" style={{ letterSpacing: "0.08em" }}>
              Fake-deal check
            </p>
            {report.fakeDeals.length > 0 ? (
              <>
                <p className="mt-2 text-3xl font-extrabold">
                  {fakeCount}{" "}
                  <span className="text-base font-bold text-[var(--dim)]">
                    flagged
                  </span>
                </p>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  {fakeCount === 0
                    ? "Every sale price checked beats the usual price."
                    : "“Sales” that aren't cheaper than the usual price."}
                </p>
              </>
            ) : (
              <EmptyNote>
                No sale prices are on record to check right now.
              </EmptyNote>
            )}
          </Card>
        </div>

        {report.fakeDeals.length > 0 && (
          <Card
            title="Sale prices checked"
            sub="Sale price vs. the price you usually pay for the same item."
          >
            <div>
              {report.fakeDeals.map((d) => (
                <Row
                  key={d.item}
                  title={d.item}
                  sub={`Sale ${money(d.saleCents)} · your usual ${money(d.usualCents)}`}
                  end={money(d.saleCents)}
                  endSub={
                    d.verdict === "real"
                      ? `Real deal −${d.pct}%`
                      : "Not a deal"
                  }
                  endColor={
                    d.verdict === "real"
                      ? "var(--ok-text)"
                      : "var(--out-text)"
                  }
                >
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        d.verdict === "real"
                          ? "var(--ok-text)"
                          : "var(--out-text)",
                    }}
                  />
                </Row>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* TRENDS */}
      <div className="flex flex-col gap-3">
        <GroupLabel>Trends</GroupLabel>

        <Card
          title="Shopping trend"
          sub="Monthly grocery spend from your receipt log."
          tag={
            report.deltaPct != null
              ? `${report.deltaPct > 0 ? "+" : ""}${report.deltaPct}% this month`
              : undefined
          }
        >
          {trendPoints.length < 2 ? (
            <EmptyNote>
              Only one month of receipts so far — the trend line
              grows as more months are logged. Months with no
              receipts are left out, never shown as zero.
            </EmptyNote>
          ) : (
            <>
              <div className="mt-3" style={{ height: 180 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={report.trend.map((t) => ({
                      label: t.label,
                      spent:
                        t.spentCents != null ? t.spentCents / 100 : null,
                    }))}
                    margin={{ top: 8, right: 12, bottom: 0, left: 4 }}
                  >
                    <CartesianGrid
                      stroke="var(--border)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{
                        fill: "var(--dim)",
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                      axisLine={{ stroke: "var(--border)" }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, "auto"]}
                      tick={{
                        fill: "var(--dim)",
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v: number) => `$${v}`}
                      width={52}
                    />
                    <Line
                      type="monotone"
                      dataKey="spent"
                      stroke="var(--accent)"
                      strokeWidth={3}
                      dot={{ r: 4, strokeWidth: 2 }}
                      connectNulls={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              {peak && (
                <p className="mt-2 text-sm text-[var(--dim)]">
                  Spend peaked in {peak.label} at{" "}
                  <b className="text-[var(--text)]">
                    {moneyWhole(peak.spentCents ?? 0)}
                  </b>
                  .
                </p>
              )}
            </>
          )}
        </Card>

        <Card
          title="Price changes on your staples"
          sub="What you actually paid, first recorded price vs. latest."
        >
          {report.staples.length === 0 ? (
            <EmptyNote>
              No item has two recorded prices yet — price history
              builds each time the Shopping List refreshes.
            </EmptyNote>
          ) : (
            <div>
              {report.staples.map((s) => (
                <Row
                  key={s.item}
                  title={s.item}
                  sub={`${s.firstLabel} ${money(s.firstCents)} → ${s.latestLabel} ${money(s.latestCents)}`}
                  end={money(s.latestCents)}
                  endSub={`${s.pct > 0 ? "↑" : "↓"} ${Math.abs(s.pct)}%`}
                  endColor={
                    s.pct > 0 ? "var(--out-text)" : "var(--ok-text)"
                  }
                />
              ))}
            </div>
          )}
        </Card>

        <Card title="Shrinkflation alerts">
          <EmptyNote>
            Not tracked yet — the app doesn&apos;t record package
            sizes over time, so a pack quietly shrinking at the same
            price can&apos;t be spotted yet.
          </EmptyNote>
        </Card>
      </div>

      {/* HABITS */}
      <div className="flex flex-col gap-3">
        <GroupLabel>Habits</GroupLabel>

        <Card
          title="Your shopping habits"
          sub="Patterns from this month's receipts and list."
        >
          {report.habits.trips === 0 &&
          report.habits.checkedCount === 0 ? (
            <EmptyNote>
              No receipts or list activity this month yet.
            </EmptyNote>
          ) : (
            <div>
              {report.habits.trips > 0 && (
                <Row
                  title={`${report.habits.trips} shopping day${report.habits.trips === 1 ? "" : "s"}`}
                  sub={
                    report.habits.topWeekday
                      ? `Mostly on ${report.habits.topWeekday}s · ${report.habits.receipts} receipt${report.habits.receipts === 1 ? "" : "s"} logged`
                      : `${report.habits.receipts} receipt${report.habits.receipts === 1 ? "" : "s"} logged`
                  }
                  end={
                    report.habits.avgBasketCents != null
                      ? money(report.habits.avgBasketCents)
                      : undefined
                  }
                  endSub="average shop"
                />
              )}
              {report.habits.biggestCents != null && (
                <Row
                  title="Biggest shop"
                  sub="The largest single receipt of the month"
                  end={money(report.habits.biggestCents)}
                />
              )}
              {report.habits.trips > 0 && (
                <Row
                  title="Top-up shops"
                  sub="Small shops under $35"
                  end={`${report.habits.smallShops}`}
                  endSub="this month"
                />
              )}
              {report.habits.followThroughPct != null && (
                <Row
                  title="List follow-through"
                  sub={`${report.habits.checkedCount} items checked off the Shopping List`}
                  end={`${report.habits.followThroughPct}%`}
                  endSub="confirmed bought"
                />
              )}
            </div>
          )}
        </Card>

        <Card
          title="Unplanned & off-list buys"
          sub="Receipt lines that matched nothing on your HIT List."
          tag={
            report.impulse && report.impulse.count > 0
              ? `${money(report.impulse.cents)} this month`
              : undefined
          }
        >
          {report.impulse == null ? (
            <EmptyNote>No receipts logged this month.</EmptyNote>
          ) : report.impulse.count === 0 ? (
            <EmptyNote>
              Everything bought this month was on your HIT List —
              no off-list buys at all.
            </EmptyNote>
          ) : (
            <>
              <p className="mt-2 text-sm text-[var(--dim)]">
                <b className="text-[var(--text)]">
                  {report.impulse.count} line
                  {report.impulse.count === 1 ? "" : "s"}
                </b>{" "}
                bought off-list, {money(report.impulse.cents)} in
                total.
              </p>
              <div>
                {report.impulse.items.map((it) => (
                  <Row
                    key={it.name}
                    title={it.name}
                    sub={
                      it.buys > 1 ? `Bought ${it.buys} times` : "Bought once"
                    }
                    end={money(it.cents)}
                  />
                ))}
              </div>
            </>
          )}
        </Card>

        <Card
          title="Most-bought items"
          sub="By times bought on this month's receipts."
        >
          {report.mostBought.length === 0 ? (
            <EmptyNote>No receipts logged this month.</EmptyNote>
          ) : (
            <div>
              {report.mostBought.map((m, i) => (
                <Row
                  key={m.name}
                  title={m.name}
                  sub={
                    m.avgGapDays != null
                      ? `Every ~${m.avgGapDays} days on average`
                      : undefined
                  }
                  end={`${m.buys}×`}
                  endSub={money(m.cents)}
                >
                  <span
                    aria-hidden
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-extrabold"
                    style={{
                      backgroundColor: "var(--accent-soft)",
                      color: "var(--accent)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    {i + 1}
                  </span>
                </Row>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Cheapest store for your usual basket"
          sub="Your most-bought items, priced at each store from your price history."
        >
          {report.storeBasket == null ? (
            <EmptyNote>
              Not enough store price history yet — once your price
              log covers at least half of your usual basket at two
              stores, the cheapest basket shows here.
            </EmptyNote>
          ) : (
            <div>
              {report.storeBasket.map((s, i) => (
                <Row
                  key={s.store}
                  title={s.store}
                  sub={
                    i === 0
                      ? "Cheapest for your basket"
                      : `${s.covered} of ${s.basketSize} basket items priced`
                  }
                  end={money(s.basketCents)}
                  endSub={
                    i === 0 && report.storeBasket != null && report.storeBasket.length > 1
                      ? `Saves ${money((report.storeBasket[report.storeBasket.length - 1]?.basketCents ?? s.basketCents) - s.basketCents)} vs. priciest`
                      : undefined
                  }
                  endColor="var(--ok-text)"
                />
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* FOOD & HOME */}
      <div className="flex flex-col gap-3">
        <GroupLabel>Food &amp; home</GroupLabel>

        <div className="grid grid-cols-2 gap-3">
          <Card>
            <p className="text-xs font-extrabold uppercase text-[var(--dim)]" style={{ letterSpacing: "0.08em" }}>
              Cost per meal
            </p>
            {report.costPerMealCents != null ? (
              <>
                <p className="mt-2 text-3xl font-extrabold">
                  {money(report.costPerMealCents)}
                </p>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  Average cost per serving across {report.mealsCosted}{" "}
                  meal{report.mealsCosted === 1 ? "" : "s"} marked
                  eaten, from checked ingredient prices.
                </p>
              </>
            ) : (
              <EmptyNote>
                {report.mealsEaten === 0
                  ? "No meals were marked eaten this month."
                  : `${report.mealsEaten} meal${report.mealsEaten === 1 ? "" : "s"} eaten — costs appear once their ingredient prices have been checked.`}
              </EmptyNote>
            )}
          </Card>
          <Card>
            <p className="text-xs font-extrabold uppercase text-[var(--dim)]" style={{ letterSpacing: "0.08em" }}>
              Food value at home
            </p>
            {report.pantryValueCents != null ? (
              <>
                <p className="mt-2 text-3xl font-extrabold">
                  {moneyWhole(report.pantryValueCents)}
                </p>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  Stock on hand at the prices you paid — priced{" "}
                  {report.pantryPricedCount} of{" "}
                  {report.pantryItemCount} items in stock.
                </p>
              </>
            ) : (
              <EmptyNote>
                No priced items in stock yet — values appear as
                prices are recorded.
              </EmptyNote>
            )}
          </Card>
        </div>

        <Card
          title="Money lost to waste & expiry"
          sub="Items whose expiry date passed this month while still in stock."
          tag={
            report.wastedCents != null
              ? `${money(report.wastedCents)} this month`
              : undefined
          }
        >
          {report.waste.length === 0 ? (
            <EmptyNote>
              {report.expiriesTracked === 0
                ? "No expiry dates are recorded yet — add them on the HIT List and waste shows up here."
                : "Nothing expired while still in stock this month."}
            </EmptyNote>
          ) : (
            <div>
              {report.waste.map((w) => (
                <Row
                  key={`${w.item}-${w.expiryDate}`}
                  title={w.item}
                  sub={`Expired ${fmtDateDMY(w.expiryDate)} · ${w.stock} still in stock`}
                  end={w.cents != null ? money(w.cents) : undefined}
                  endSub={w.cents != null ? "value lost" : "no price on record"}
                  endColor="var(--out-text)"
                />
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Run-out predictions"
          sub="Based on how fast stock is actually dropping, from daily stock snapshots."
        >
          {report.runOuts.length === 0 ? (
            <EmptyNote>
              No steady usage pattern yet — predictions appear once
              an item&apos;s stock is seen declining over several
              days.
            </EmptyNote>
          ) : (
            <div>
              {report.runOuts.map((r) => (
                <Row
                  key={r.item}
                  title={r.item}
                  sub={`${r.stock} left at the current pace`}
                >
                  <span
                    className="ml-auto shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold"
                    style={
                      r.daysLeft <= 3
                        ? {
                            backgroundColor: "var(--out-bg)",
                            color: "var(--out-text)",
                          }
                        : r.daysLeft <= 7
                          ? {
                              backgroundColor: "var(--amber-soft)",
                              color: "var(--amber)",
                            }
                          : {
                              backgroundColor: "var(--ok-bg)",
                              color: "var(--ok-text)",
                            }
                    }
                  >
                    ~{r.daysLeft} day{r.daysLeft === 1 ? "" : "s"}
                  </span>
                </Row>
              ))}
            </div>
          )}
        </Card>

        <Card title="What's in the basket — whole vs. processed">
          <EmptyNote>
            Not tracked yet — the foods in your lists aren&apos;t
            classified as whole or processed, so there&apos;s no
            split to show.
          </EmptyNote>
        </Card>

        <Card title="How you compare">
          <EmptyNote>
            No comparison — HitBit doesn&apos;t collect other
            households&apos; spending, so there&apos;s nothing to
            compare against.
          </EmptyNote>
        </Card>
      </div>

      <p className="px-2 text-center text-xs text-[var(--dim)]">
        {live
          ? "Live figures for the month so far, from your receipts, lists and Meal Planner."
          : generatedAt
            ? `This report was generated on ${fmtDateDMY(generatedAt.slice(0, 10))} from the records as they stood then — later changes don't rewrite it.`
            : "A stored monthly report, computed from your receipts, lists and Meal Planner."}
      </p>
    </div>
  );
}

/**
 * The Wheel (Derek's pick from the budget-fill options,
 * 2026-11-22): a donut ring that fills around the circle to
 * the share of this month's budget used so far, with the
 * percentage in the middle and spent-vs-budget beside it.
 * Past 100% the ring and the wording turn red — "Over budget
 * by $X". The fill animates on change (theme.css
 * .budget-wheel-arc); it renders only when a budget is set
 * and the live month's spend is known.
 */
function BudgetWheel({
  spentCents,
  budgetCents,
}: {
  spentCents: number;
  budgetCents: number;
}) {
  const pct =
    budgetCents > 0 ? Math.round((spentCents / budgetCents) * 100) : 0;
  const over = spentCents > budgetCents;
  const frac = budgetCents > 0 ? Math.min(1, spentCents / budgetCents) : 0;
  return (
    <div className="flex items-center gap-4">
      <RingWheel
        frac={frac}
        centerText={`${pct}%`}
        ariaLabel={`Budget wheel: ${pct}% of this month's budget used`}
        arcColor={over ? "var(--red)" : "var(--accent)"}
      />
      <div className="min-w-0">
        <p className="text-sm text-[var(--dim)]">
          <b className="text-[var(--text)]">{money(spentCents)}</b>{" "}
          spent of {money(budgetCents)} this month
        </p>
        {over ? (
          <p
            className="mt-1 text-sm font-bold"
            style={{ color: "var(--red)" }}
          >
            Over budget by {money(spentCents - budgetCents)}
          </p>
        ) : (
          <p className="mt-1 text-sm text-[var(--dim)]">
            {money(budgetCents - spentCents)} left this month
          </p>
        )}
      </div>
    </div>
  );
}

function BudgetEditor({
  budget,
  spentCents,
}: {
  budget: { monthlyBudgetCents: number | null; lastPayDate: string | null };
  spentCents: number | null;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [budgetInput, setBudgetInput] = useState("");
  const [payDateInput, setPayDateInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async (values: {
      monthlyBudgetCents: number | null;
      lastPayDate: string | null;
    }) => await api.setHitBudget(values),
    onSuccess: () => {
      setEditing(false);
      setError(null);
      void queryClient.invalidateQueries({
        queryKey: ["hitAnalyticsArchive"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["hitAnalyticsMonth"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["hitBudgetSettings"],
      });
    },
    onError: (e) => {
      setError(
        e instanceof Error ? e.message : "The budget couldn't be saved.",
      );
    },
  });

  const startEdit = () => {
    setBudgetInput(
      budget.monthlyBudgetCents != null
        ? String(budget.monthlyBudgetCents / 100)
        : "",
    );
    setPayDateInput(budget.lastPayDate ?? "");
    setError(null);
    setEditing(true);
  };

  const submit = () => {
    let monthlyBudgetCents: number | null = null;
    if (budgetInput.trim() !== "") {
      const dollars = Number(budgetInput);
      if (!Number.isFinite(dollars) || dollars < 0) {
        setError("Enter the budget as a dollar amount, like 1000.");
        return;
      }
      monthlyBudgetCents = Math.round(dollars * 100);
    }
    let lastPayDate: string | null = null;
    if (payDateInput.trim() !== "") {
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(payDateInput) ||
        dateKeyOfDayNumber(dayNumberOf(payDateInput)) !== payDateInput
      ) {
        setError("Pick the date you were last paid.");
        return;
      }
      lastPayDate = payDateInput;
    }
    save.mutate({ monthlyBudgetCents, lastPayDate });
  };

  return (
    <Card
      title="Budget & payday"
      sub="Used by the pacing and payday-cycle sections of each report, and for the payday markers on the Meal Planner calendar."
    >
      {!editing ? (
        <div className="mt-2 flex flex-col gap-3">
          {budget.monthlyBudgetCents != null && spentCents != null && (
            <BudgetWheel
              spentCents={spentCents}
              budgetCents={budget.monthlyBudgetCents}
            />
          )}
          <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-[var(--dim)]">
            {budget.monthlyBudgetCents == null &&
            budget.lastPayDate == null
              ? "No budget or pay date set yet."
              : [
                  budget.monthlyBudgetCents != null
                    ? `${moneyWhole(budget.monthlyBudgetCents)} a month`
                    : "No monthly budget",
                  budget.lastPayDate != null
                    ? `last paid ${fmtDayKey(budget.lastPayDate)} · next payday ${fmtDayShort(nextPaydayKey(budget.lastPayDate))} ${fmtDayKey(nextPaydayKey(budget.lastPayDate))}`
                    : "no pay date set",
                ].join(" · ")}
          </p>
          <button
            type="button"
            onClick={startEdit}
            className="shrink-0 rounded-full px-3.5 text-sm font-bold"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {budget.monthlyBudgetCents == null &&
            budget.lastPayDate == null
              ? "Set"
              : "Edit"}
          </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Monthly grocery budget ($)
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              placeholder="e.g. 1000"
              className="rounded-lg px-3 py-2 text-base font-normal"
              style={{
                backgroundColor: "var(--surface-alt)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Last pay date
            <input
              type="date"
              value={payDateInput}
              onChange={(e) => setPayDateInput(e.target.value)}
              className="rounded-lg px-3 py-2 text-base font-normal"
              style={{
                backgroundColor: "var(--surface-alt)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            />
            <span className="text-xs font-normal text-[var(--dim)]">
              Most people are paid every fortnight, so paydays repeat
              every two weeks from this date — the reports split
              spending by pay period, and the Meal Planner marks
              each payday.
            </span>
          </label>
          <p className="text-xs text-[var(--dim)]">
            Leave a field blank to clear it.
          </p>
          {error && (
            <p className="text-sm" style={{ color: "var(--red)" }} role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={save.isPending}
              className="flex-1 rounded-full text-sm font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {save.isPending ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="flex-1 rounded-full text-sm font-bold"
              style={{
                backgroundColor: "var(--surface-alt)",
                color: "var(--text)",
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}

/**
 * The year view (Derek, 2026-11-22): a section of the
 * monthly report itself — the report year's months, January
 * through the report month, as bars of actual spend against
 * the monthly budget line, plus the plain over/under verdict
 * for the year so far: total spent vs 12 × the monthly
 * budget. A December report's verdict is the year's final
 * one. Months with no receipts logged are gaps in the graph,
 * never $0 bars, and months after the report month aren't
 * shown as data at all — the figures come from the report
 * payload, so a stored report's year section stays exactly
 * as it was written.
 */
function YearSection({
  yearBudget,
  monthLabel,
  isDecember,
}: {
  yearBudget: NonNullable<Report["yearBudget"]>;
  monthLabel: string;
  isDecember: boolean;
}) {
  const budget = yearBudget.monthlyBudgetCents;
  const monthsWithData = yearBudget.months.filter(
    (m) => m.spentCents != null,
  );
  const totalSpent = monthsWithData.reduce(
    (s, m) => s + (m.spentCents ?? 0),
    0,
  );
  const yearBudgetCents = budget != null ? budget * 12 : null;
  const diff =
    yearBudgetCents != null ? yearBudgetCents - totalSpent : null;

  return (
    <Card
      title={`Budget vs spending — ${yearBudget.year}`}
      sub="The year to this report, month by month, against your monthly budget."
    >
      {budget == null ? (
        <EmptyNote>
          No monthly budget is set yet. Set one in the Budget &amp;
          payday card on the Analytics home page and this section
          will track the year against it.
        </EmptyNote>
      ) : monthsWithData.length === 0 ? (
        <EmptyNote>
          No receipts logged yet in {yearBudget.year} — each month
          fills in as its receipts come in. Months with nothing
          logged stay blank, never a made-up $0.
        </EmptyNote>
      ) : (
        <>
          <div className="mt-3" style={{ height: 190 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={yearBudget.months.map((m) => ({
                  label: m.label,
                  spent:
                    m.spentCents != null ? m.spentCents / 100 : null,
                  budgetLine: budget / 100,
                }))}
                margin={{ top: 8, right: 12, bottom: 0, left: 4 }}
              >
                <CartesianGrid
                  stroke="var(--border)"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{
                    fill: "var(--dim)",
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                  axisLine={{ stroke: "var(--border)" }}
                  tickLine={false}
                  interval={0}
                />
                <YAxis
                  domain={[0, "auto"]}
                  tick={{
                    fill: "var(--dim)",
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => `$${v}`}
                  width={52}
                />
                <Bar dataKey="spent" radius={[4, 4, 0, 0]}>
                  {yearBudget.months.map((m) => (
                    <Cell
                      key={m.month}
                      fill={
                        m.spentCents != null && m.spentCents > budget
                          ? "var(--red)"
                          : "var(--accent)"
                      }
                    />
                  ))}
                </Bar>
                <Line
                  type="linear"
                  dataKey="budgetLine"
                  stroke="var(--amber)"
                  strokeWidth={2}
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[var(--dim)]">
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: "var(--accent)" }}
              />
              Spent
            </span>
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block h-0.5 w-4"
                style={{ backgroundColor: "var(--amber)" }}
              />
              Monthly budget ({moneyWhole(budget)})
            </span>
            <span>Blank months had no receipts logged.</span>
          </div>
          {diff != null && yearBudgetCents != null && (
            <p className="mt-3 text-sm text-[var(--dim)]">
              {isDecember ? (
                <>
                  {yearBudget.year} finished{" "}
                  {diff === 0 ? (
                    <b className="text-[var(--text)]">
                      exactly on budget
                    </b>
                  ) : (
                    <b
                      style={{
                        color: diff > 0 ? "var(--text)" : "var(--red)",
                      }}
                    >
                      {moneyWhole(Math.abs(diff))}{" "}
                      {diff > 0 ? "under" : "over"} budget
                    </b>
                  )}{" "}
                  —{" "}
                  <b className="text-[var(--text)]">
                    {moneyWhole(totalSpent)}
                  </b>{" "}
                  spent of {moneyWhole(yearBudgetCents)}.
                </>
              ) : (
                <>
                  Year to date through {monthLabel}:{" "}
                  <b className="text-[var(--text)]">
                    {moneyWhole(totalSpent)}
                  </b>{" "}
                  spent of {moneyWhole(yearBudgetCents)} for the
                  year —{" "}
                  {diff === 0 ? (
                    <b className="text-[var(--text)]">
                      exactly on budget
                    </b>
                  ) : (
                    <b
                      style={{
                        color: diff > 0 ? "var(--text)" : "var(--red)",
                      }}
                    >
                      {moneyWhole(Math.abs(diff))}{" "}
                      {diff > 0 ? "under" : "over"} budget so far
                    </b>
                  )}
                  .
                </>
              )}
            </p>
          )}
          <p className="mt-1 text-xs text-[var(--dim)]">
            Totals count the {monthsWithData.length} month
            {monthsWithData.length === 1 ? "" : "s"} with receipts
            logged, against the full year&apos;s budget of 12 ×{" "}
            {moneyWhole(budget)}.
          </p>
        </>
      )}
    </Card>
  );
}

export function HitAnalyticsTab() {
  const [openMonth, setOpenMonth] = useState<string | null>(null);
  const archive = useQuery({
    queryKey: ["hitAnalyticsArchive"],
    queryFn: () => api.getHitAnalyticsArchive({}),
  });
  const currentMonth = archive.data?.currentMonth ?? null;
  const current = useQuery({
    queryKey: ["hitAnalyticsMonth", currentMonth],
    queryFn: () => api.getHitAnalyticsMonth({ month: currentMonth ?? "" }),
    enabled: currentMonth != null && openMonth == null,
  });

  if (openMonth != null) {
    return (
      <ReportView month={openMonth} onBack={() => setOpenMonth(null)} />
    );
  }

  const reports = archive.data?.reports ?? [];
  const currentReport = current.data?.report ?? null;
  const nextMonthLabel = (() => {
    if (!currentMonth) return null;
    const [y = 1970, m = 1] = currentMonth.split("-").map(Number);
    const names = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ];
    return `${names[m - 1] ?? ""} ${y}`;
  })();

  return (
    <div className="flex flex-col gap-4 pt-3">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-xl font-extrabold">
            Analytics
            <InfoButton ariaLabel="About Analytics">
              <InfoText>
                A full analysis of each month&apos;s shopping —
                trends, habits, and where the money leaks —
                written on the 1st of the next month and kept as
                written.
              </InfoText>
            </InfoButton>
          </h2>
          {/* No Back button of its own (Derek, 2026-11-28):
              the Settings panel header's Back button above
              this page does the same job. */}
        </div>
      </div>

      {archive.isPending && (
        <p className="py-10 text-center text-sm text-[var(--dim)]">
          Loading your reports…
        </p>
      )}
      {archive.error && (
        <p className="py-10 text-center text-sm text-[var(--out-text)]">
          Your reports couldn&apos;t load. Check your connection and
          reopen Analytics.
        </p>
      )}

      {archive.data && (
        <>
          {/* Current month — live, clearly labelled as not yet a
              finished report. */}
          <button
            type="button"
            onClick={() => setOpenMonth(currentMonth)}
            className="flex w-full items-center gap-3 rounded-2xl p-4 text-left"
            style={{
              backgroundColor: "var(--surface)",
              border: "2px solid var(--accent)",
            }}
            aria-label={`Open the live analytics for ${nextMonthLabel ?? "this month"} so far`}
          >
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-base font-extrabold">
                {nextMonthLabel}
                <span
                  className="rounded-full px-2.5 py-0.5 text-xs font-bold"
                  style={{
                    backgroundColor: "var(--amber-soft)",
                    color: "var(--amber)",
                  }}
                >
                  Month so far · live
                </span>
              </p>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {currentReport
                  ? `${moneyWhole(currentReport.spentCents)} spent · ${currentReport.receiptCount} receipt${currentReport.receiptCount === 1 ? "" : "s"} logged`
                  : "Tap to see this month's figures so far."}
              </p>
            </div>
            <span aria-hidden className="shrink-0 text-xl text-[var(--dim)]">
              ›
            </span>
          </button>

          {reports.length === 0 ? (
            <Card title="Your first report is on its way">
              <EmptyNote>
                The first monthly report covers {nextMonthLabel} and
                arrives on the 1st of next month. Until then, the
                live month-so-far above is the one to watch — nothing
                is back-filled or made up for earlier months.
              </EmptyNote>
            </Card>
          ) : (
            <div className="flex flex-col gap-2">
              {reports.map((r) => (
                <button
                  key={r.month}
                  type="button"
                  onClick={() => setOpenMonth(r.month)}
                  className="flex w-full items-center gap-3 rounded-2xl p-4 text-left"
                  style={{
                    backgroundColor: "var(--surface)",
                    border: "1px solid var(--border)",
                  }}
                  aria-label={`Open the ${r.monthLabel} report`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-extrabold">
                      {r.monthLabel}
                    </p>
                    <p className="mt-0.5 text-sm text-[var(--dim)]">
                      {moneyWhole(r.spentCents)} spent ·{" "}
                      {r.receiptCount} receipt
                      {r.receiptCount === 1 ? "" : "s"} · generated{" "}
                      {fmtDateDMY(r.generatedAt.slice(0, 10))}
                    </p>
                  </div>
                  <span
                    aria-hidden
                    className="shrink-0 text-xl text-[var(--dim)]"
                  >
                    ›
                  </span>
                </button>
              ))}
            </div>
          )}

          <BudgetEditor
            budget={archive.data.budget}
            spentCents={currentReport?.spentCents ?? null}
          />
        </>
      )}
    </div>
  );
}
