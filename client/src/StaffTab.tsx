// ---- Staff & Scheduling tab (generic template, Derek, 2026-12-07) ----
// A generic staffing template for any BIT business: employee
// profiles (roles, contact, emergency contact, certifications
// with expiry dates, status, hire date, optional wage),
// a weekly availability pattern per person plus dated time off,
// and a week-view schedule builder. Nothing business-specific is
// baked in — roles and areas are free text the business itself
// uses; a later pass customises this per business (Ed's first).
// Warnings are computed here from the stored records: an open
// shift, a double-booking, a shift outside the person's stated
// availability or inside their time off, a role the person isn't
// listed for, and certifications expired / expiring within 30
// days. "Find cover" ranks who could take a shift: available
// that day, not on time off, not already working then, active,
// with role matches first. Hours per person for the shown week
// and a labour-cost estimate (only from wages actually on file)
// sit above the week.
//
// Alpha 0.25 (Derek, 2026-12-07): employee profiles also carry
// optional HR caps (max weekly hours / shifts per week /
// consecutive days). "Auto-populate this week" (server-side)
// builds the week's slots from last week's pattern when there
// is one and fills every open slot with the best fit inside
// availability, time off (vacation days) and those caps — and
// names a designated backup for each filled shift. The sick
// call-in safety net: a shift can be marked "Called in", which
// takes the person off, flags the gap, and surfaces the backup
// and Find cover to fill it. The Schedule also has a Calendar
// layout on the HIT Meal Planner calendar pattern: a month grid
// whose days open in place into a day view — who's on, in what
// role, hour by hour across the day's staffed hours — with the
// day's full shift rows (same rendering as the week view)
// underneath.
//
// Ed's Real Scoop (Derek, 2026-12-07): the calendar considers
// the shop's operating hours, which ride on its curated profile
// in bitPacks.ts (open daily at noon; close 9:30 p.m. Sunday to
// Thursday, 10 p.m. Friday and Saturday). On Ed's business the
// day view always spans the full open window — open hours are
// highlighted, an open hour with nobody on shows as a gap, and
// shifts outside the hours are flagged in the day view and on
// the month grid. Every other business keeps the plain
// shift-span window, exactly as before.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { api, type ApiResponse } from "./api";
import type { Actions } from "../../server/src/actions";
import { todayKeyInZone } from "./dateFormat";
import { EDS_REAL_SCOOP_PROFILE } from "./bitPacks";
import { StaffConnectionsPanel } from "./StaffConnections";

const FIELDS = actionFields<typeof Actions>();

type BitStaffData = ApiResponse<typeof api, "getBitStaff">;
type StaffEmployee = BitStaffData["employees"][number];
type StaffCert = BitStaffData["certifications"][number];
type StaffTimeOff = BitStaffData["timeOff"][number];
type StaffShift = BitStaffData["shifts"][number];
type AvailabilityDay = { available: boolean; start: string | null; end: string | null };
type Availability = Record<string, AvailabilityDay>;

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const DAY_LABELS: Record<string, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};
// getUTCDay(): 0 = Sunday … 6 = Saturday.
const KEY_BY_UTC_DAY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const inputClass =
  "mt-1 w-full rounded-lg border px-2.5 py-2 text-sm text-[var(--text)]";
const inputStyle = {
  borderColor: "var(--border)",
  backgroundColor: "var(--surface)",
} as const;
const labelClass = "mt-2 block text-xs font-bold text-[var(--text)]";
const sectionStyle = {
  borderColor: "var(--border)",
  backgroundColor: "var(--surface)",
} as const;

function parseKey(key: string): Date {
  return new Date(`${key}T00:00:00Z`);
}
function toKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function addDaysKey(key: string, days: number): string {
  const d = parseKey(key);
  d.setUTCDate(d.getUTCDate() + days);
  return toKey(d);
}
/** The Monday (YYYY-MM-DD) of the week containing `key`. */
function mondayOf(key: string): string {
  const d = parseKey(key);
  const dow = d.getUTCDay(); // 0 Sun … 6 Sat
  const sinceMonday = (dow + 6) % 7;
  return addDaysKey(key, -sinceMonday);
}
function weekdayKeyOf(key: string): string {
  return KEY_BY_UTC_DAY[parseKey(key).getUTCDay()] ?? "mon";
}
function fmtDay(key: string): string {
  return parseKey(key).toLocaleDateString("en-CA", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
function fmtDayLong(key: string): string {
  return parseKey(key).toLocaleDateString("en-CA", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}
function fmtDateShort(key: string | null): string {
  if (!key) return "";
  return parseKey(key).toLocaleDateString("en-CA", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
/** "09:30" → "9:30 a.m." */
function fmtTime(t: string): string {
  const [hRaw = "0", mRaw = "0"] = t.split(":");
  const h = Number(hRaw);
  const m = Number(mRaw);
  if (Number.isNaN(h) || Number.isNaN(m)) return t;
  const suffix = h >= 12 ? "p.m." : "a.m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}
function minutesOf(t: string): number {
  const [hRaw = "0", mRaw = "0"] = t.split(":");
  return Number(hRaw) * 60 + Number(mRaw);
}
function shiftHours(s: { startTime: string; endTime: string }): number {
  return Math.max(0, (minutesOf(s.endTime) - minutesOf(s.startTime)) / 60);
}

/** Ed's Real Scoop's operating window for one date, in minutes
    from midnight — null for every other business (identified by
    name, the same rule BitApp uses for Ed's-only tabs). The
    hours themselves live on the curated profile in bitPacks.ts. */
function operatingWindowFor(
  businessName: string,
  dateKey: string,
): { openMin: number; closeMin: number; open: string; close: string } | null {
  if (
    businessName.trim().toLowerCase() !==
    EDS_REAL_SCOOP_PROFILE.businessName.trim().toLowerCase()
  ) {
    return null;
  }
  const hours = EDS_REAL_SCOOP_PROFILE.operatingHours;
  if (!hours) return null;
  const close = hours.closeByDay[weekdayKeyOf(dateKey)];
  if (!close) return null;
  return {
    openMin: minutesOf(hours.open),
    closeMin: minutesOf(close),
    open: hours.open,
    close,
  };
}

/** Whether a shift pokes outside an operating window — starts
    before opening or ends after closing. */
function shiftOutsideWindow(
  s: { startTime: string; endTime: string },
  win: { openMin: number; closeMin: number },
): boolean {
  return minutesOf(s.startTime) < win.openMin || minutesOf(s.endTime) > win.closeMin;
}
function fmtHours(h: number): string {
  return `${Math.round(h * 10) / 10}h`;
}
function fmtMoney(n: number): string {
  return `$${n.toFixed(2)}`;
}
function daysBetween(a: string, b: string): number {
  return Math.round(
    (parseKey(b).getTime() - parseKey(a).getTime()) / 86400000,
  );
}

function timeOffOn(
  timeOff: StaffTimeOff[],
  employeeId: number,
  date: string,
): StaffTimeOff | undefined {
  return timeOff.find(
    (t) =>
      t.employeeId === employeeId && t.startDate <= date && date <= t.endDate,
  );
}

function overlaps(
  a: { startTime: string; endTime: string },
  b: { startTime: string; endTime: string },
): boolean {
  return a.startTime < b.endTime && b.startTime < a.endTime;
}

/** The warnings one shift carries, in plain words. The week's
    per-employee totals ride along so an assignment that pushes
    someone past an HR cap is flagged where it sits. */
function shiftWarnings(
  shift: StaffShift,
  employees: StaffEmployee[],
  timeOff: StaffTimeOff[],
  allShifts: StaffShift[],
  weekHoursByEmp?: Map<number, number>,
  weekCountByEmp?: Map<number, number>,
): string[] {
  const warnings: string[] = [];
  if (shift.calledIn) {
    warnings.push("Called in — this shift needs cover");
    return warnings;
  }
  if (shift.employeeId == null) {
    warnings.push("Open shift — nobody assigned");
    return warnings;
  }
  const emp = employees.find((e) => e.id === shift.employeeId);
  if (!emp) return warnings;
  if (emp.status === "inactive") warnings.push(`${emp.name} is marked inactive`);
  if (timeOffOn(timeOff, emp.id, shift.date)) {
    warnings.push(`${emp.name} has time off this day`);
  }
  const day = emp.availability[weekdayKeyOf(shift.date)];
  if (day) {
    if (!day.available) {
      warnings.push(`${emp.name} isn't available on ${DAY_LABELS[weekdayKeyOf(shift.date)] ?? "this day"}s`);
    } else {
      if (day.start && shift.startTime < day.start) {
        warnings.push(`Starts before ${emp.name}'s availability (${fmtTime(day.start)})`);
      }
      if (day.end && shift.endTime > day.end) {
        warnings.push(`Ends after ${emp.name}'s availability (${fmtTime(day.end)})`);
      }
    }
  }
  if (
    shift.role.trim() &&
    emp.roles.length > 0 &&
    !emp.roles.some(
      (r) => r.trim().toLowerCase() === shift.role.trim().toLowerCase(),
    )
  ) {
    warnings.push(`${emp.name} isn't listed for the ${shift.role} role`);
  }
  const clash = allShifts.some(
    (s) =>
      s.id !== shift.id &&
      s.employeeId === emp.id &&
      s.date === shift.date &&
      overlaps(s, shift),
  );
  if (clash) warnings.push(`${emp.name} is double-booked at this time`);
  if (weekHoursByEmp && emp.maxWeeklyHours != null) {
    const hrs = weekHoursByEmp.get(emp.id) ?? 0;
    if (hrs > emp.maxWeeklyHours) {
      warnings.push(
        `${emp.name} is over their ${fmtHours(emp.maxWeeklyHours)} weekly cap (${fmtHours(hrs)} scheduled)`,
      );
    }
  }
  if (weekCountByEmp && emp.maxShiftsPerWeek != null) {
    const n = weekCountByEmp.get(emp.id) ?? 0;
    if (n > emp.maxShiftsPerWeek) {
      warnings.push(
        `${emp.name} is over their ${emp.maxShiftsPerWeek}-shifts-a-week cap (${n} scheduled)`,
      );
    }
  }
  return warnings;
}

type CoverCandidate = {
  employee: StaffEmployee;
  roleMatch: boolean;
  weekHours: number;
};

/** Who could cover a shift, best first: active staff who are
    available that day, not on time off, not already working an
    overlapping shift, and not pushed past an HR cap by taking
    it — role matches first, then fewest hours already scheduled
    that week. */
function coverCandidates(
  shift: StaffShift,
  employees: StaffEmployee[],
  timeOff: StaffTimeOff[],
  allShifts: StaffShift[],
  weekStart: string,
): CoverCandidate[] {
  const weekEnd = addDaysKey(weekStart, 6);
  const out: CoverCandidate[] = [];
  for (const emp of employees) {
    if (emp.status === "inactive") continue;
    if (emp.id === shift.employeeId) continue;
    if (timeOffOn(timeOff, emp.id, shift.date)) continue;
    const day = emp.availability[weekdayKeyOf(shift.date)];
    if (day) {
      if (!day.available) continue;
      if (day.start && shift.startTime < day.start) continue;
      if (day.end && shift.endTime > day.end) continue;
    }
    const clash = allShifts.some(
      (s) =>
        s.id !== shift.id &&
        s.employeeId === emp.id &&
        s.date === shift.date &&
        overlaps(s, shift),
    );
    if (clash) continue;
    const weekHours = allShifts
      .filter(
        (s) =>
          s.employeeId === emp.id && s.date >= weekStart && s.date <= weekEnd,
      )
      .reduce((sum, s) => sum + shiftHours(s), 0);
    // HR caps: covering shouldn't push anyone past theirs.
    if (
      emp.maxWeeklyHours != null &&
      weekHours + shiftHours(shift) > emp.maxWeeklyHours
    ) {
      continue;
    }
    const empWeekShifts = allShifts.filter(
      (s) =>
        s.employeeId === emp.id && s.date >= weekStart && s.date <= weekEnd,
    );
    if (
      emp.maxShiftsPerWeek != null &&
      empWeekShifts.length + 1 > emp.maxShiftsPerWeek
    ) {
      continue;
    }
    if (emp.maxConsecutiveDays != null) {
      const days = new Set(empWeekShifts.map((s) => s.date));
      if (!days.has(shift.date)) {
        let run = 1;
        for (
          let d = addDaysKey(shift.date, -1);
          days.has(d);
          d = addDaysKey(d, -1)
        ) {
          run += 1;
        }
        for (
          let d = addDaysKey(shift.date, 1);
          days.has(d);
          d = addDaysKey(d, 1)
        ) {
          run += 1;
        }
        if (run > emp.maxConsecutiveDays) continue;
      }
    }
    const roleMatch =
      shift.role.trim() === "" ||
      emp.roles.some(
        (r) => r.trim().toLowerCase() === shift.role.trim().toLowerCase(),
      );
    out.push({ employee: emp, roleMatch, weekHours });
  }
  out.sort((a, b) => {
    if (a.roleMatch !== b.roleMatch) return a.roleMatch ? -1 : 1;
    if (a.weekHours !== b.weekHours) return a.weekHours - b.weekHours;
    return a.employee.name.localeCompare(b.employee.name);
  });
  return out;
}

/** A two-tap delete button (the Suppliers tab's pattern): the
    first tap arms it, the second deletes. */
function StaffDeleteButton({
  label,
  confirmKey,
  armedKey,
  onArm,
  onDelete,
  pending,
}: {
  label: string;
  confirmKey: string;
  armedKey: string | null;
  onArm: (key: string | null) => void;
  onDelete: () => void;
  pending: boolean;
}) {
  const armed = armedKey === confirmKey;
  return (
    <button
      type="button"
      aria-label={label}
      disabled={pending}
      onClick={() => {
        if (armed) {
          onArm(null);
          onDelete();
        } else {
          onArm(confirmKey);
        }
      }}
      className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-60"
      style={
        armed
          ? { backgroundColor: "var(--red)", color: "#ffffff" }
          : { backgroundColor: "var(--surface-alt)", color: "var(--text)" }
      }
    >
      {armed ? "Tap again to delete" : "Delete"}
    </button>
  );
}

function WarningChips({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {warnings.map((w) => (
        <span
          key={w}
          className="rounded-full px-2 py-0.5 text-[11px] font-bold"
          style={{ backgroundColor: "var(--red-soft)", color: "var(--red)" }}
        >
          {w}
        </span>
      ))}
    </div>
  );
}

/** Certification state against today: expired, expiring within
    30 days, or fine (null expiry = no warning). */
function certState(
  cert: StaffCert,
  today: string,
): { label: string; urgent: boolean } | null {
  if (!cert.expiryDate) return null;
  const days = daysBetween(today, cert.expiryDate);
  if (days < 0)
    return { label: `Expired ${fmtDateShort(cert.expiryDate)}`, urgent: true };
  if (days <= 30)
    return {
      label: `Expires ${fmtDateShort(cert.expiryDate)} (${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"}`})`,
      urgent: true,
    };
  return { label: `Expires ${fmtDateShort(cert.expiryDate)}`, urgent: false };
}

function availabilitySummary(emp: StaffEmployee): string {
  const parts: string[] = [];
  for (const k of DAY_KEYS) {
    const d = emp.availability[k];
    if (d?.available) {
      parts.push(
        `${(DAY_LABELS[k] ?? k).slice(0, 3)}${d.start && d.end ? ` ${fmtTime(d.start)}–${fmtTime(d.end)}` : ""}`,
      );
    }
  }
  return parts.length > 0 ? parts.join(" · ") : "No weekly availability set";
}

export function StaffTab({
  businessId,
  businessName,
  areas,
}: {
  businessId: number;
  businessName: string;
  areas: string[];
}) {
  const queryClient = useQueryClient();
  const staffQuery = useQuery({
    queryKey: ["bit-staff", businessId],
    queryFn: async () => await api.getBitStaff({ businessId }),
  });
  const data = staffQuery.data;
  const employees = useMemo(() => data?.employees ?? [], [data]);
  const certifications = useMemo(() => data?.certifications ?? [], [data]);
  const timeOff = useMemo(() => data?.timeOff ?? [], [data]);
  // Time off in force (2026-12-11): only APPROVED entries count
  // for schedule warnings, cover suggestions and the "off
  // today" lists — an employee's request still waiting on a
  // manager (status "requested") and a declined one must not
  // take anyone off the schedule.
  const approvedTimeOff = useMemo(
    () => timeOff.filter((t) => t.status === "approved"),
    [timeOff],
  );
  const shifts = useMemo(() => data?.shifts ?? [], [data]);
  const today = todayKeyInZone();

  const invalidateStaff = () => {
    void queryClient.invalidateQueries({ queryKey: ["bit-staff"] });
    void queryClient.invalidateQueries({ queryKey: ["bit"] });
  };

  const [view, setView] = useState<
    "schedule" | "team" | "timeoff" | "connect"
  >("schedule");
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [weekStart, setWeekStart] = useState(() => mondayOf(todayKeyInZone()));

  // ---- Week figures -------------------------------------------------
  const weekEnd = addDaysKey(weekStart, 6);
  const weekShifts = useMemo(
    () => shifts.filter((s) => s.date >= weekStart && s.date <= weekEnd),
    [shifts, weekStart, weekEnd],
  );
  const openCount = weekShifts.filter((s) => s.employeeId == null).length;
  const weekHoursTotal = weekShifts.reduce((sum, s) => sum + shiftHours(s), 0);
  const hoursByEmployee = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of weekShifts) {
      if (s.employeeId != null) {
        map.set(s.employeeId, (map.get(s.employeeId) ?? 0) + shiftHours(s));
      }
    }
    return map;
  }, [weekShifts]);
  const shiftCountByEmployee = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of weekShifts) {
      if (s.employeeId != null) {
        map.set(s.employeeId, (map.get(s.employeeId) ?? 0) + 1);
      }
    }
    return map;
  }, [weekShifts]);
  // Every shift still flagged called-in, soonest first — the
  // safety net's open gaps, surfaced above the week.
  const calledInShifts = useMemo(
    () =>
      shifts
        .filter((s) => s.calledIn)
        .sort((a, b) =>
          a.date === b.date
            ? a.startTime < b.startTime
              ? -1
              : 1
            : a.date < b.date
              ? -1
              : 1,
        ),
    [shifts],
  );

  // ---- Scheduling calendar (month → day, on the HIT Meal
  // Planner calendar pattern, Derek, 2026-12-07): a Monday-first
  // month grid; tapping a day opens that day in place of the
  // grid — who's on, in what role, hour by hour across the
  // day's staffed hours — with "Return to calendar" to go back.
  const [schedMode, setSchedMode] = useState<"week" | "calendar">("week");
  const [calCursor, setCalCursor] = useState(() => {
    const t = parseKey(todayKeyInZone());
    return { year: t.getUTCFullYear(), month: t.getUTCMonth() };
  });
  const [calDay, setCalDay] = useState<string | null>(null);
  const calCells = useMemo(() => {
    const firstKey = `${calCursor.year}-${String(calCursor.month + 1).padStart(2, "0")}-01`;
    const start = mondayOf(firstKey);
    return Array.from({ length: 42 }, (_, i) => {
      const key = addDaysKey(start, i);
      const d = parseKey(key);
      return {
        key,
        dayNum: d.getUTCDate(),
        inMonth: d.getUTCMonth() === calCursor.month,
      };
    });
  }, [calCursor]);
  const calMonthLabel = useMemo(
    () =>
      new Date(Date.UTC(calCursor.year, calCursor.month, 1)).toLocaleDateString(
        "en-CA",
        { month: "long", year: "numeric", timeZone: "UTC" },
      ),
    [calCursor],
  );
  const moveCalMonth = (delta: number) => {
    setCalCursor((c) => {
      const n = new Date(Date.UTC(c.year, c.month + delta, 1));
      return { year: n.getUTCFullYear(), month: n.getUTCMonth() };
    });
  };
  const calDayShifts = useMemo(
    () =>
      calDay == null
        ? []
        : shifts
            .filter((s) => s.date === calDay)
            .sort((a, b) =>
              a.startTime === b.startTime
                ? a.id - b.id
                : a.startTime < b.startTime
                  ? -1
                  : 1,
            ),
    [shifts, calDay],
  );
  // Ed's operating window for the open calendar day (null on
  // every other business) — drives the day view's highlighted
  // open hours and its outside-hours flags.
  const edsTodayWindow = operatingWindowFor(businessName, today);
  const calDayWindow = useMemo(
    () => (calDay == null ? null : operatingWindowFor(businessName, calDay)),
    [calDay, businessName],
  );
  const calDayOutside = useMemo(
    () =>
      calDayWindow == null
        ? []
        : calDayShifts.filter((s) => shiftOutsideWindow(s, calDayWindow)),
    [calDayShifts, calDayWindow],
  );
  // The day's staffed hours, one row per hour: who is on during
  // that hour. The window is the day's own span — earliest start
  // to latest end among the assigned shifts — widened on Ed's to
  // always cover the shop's full operating window, so an open
  // hour with nobody on reads as a gap. Each row knows whether
  // it falls inside the operating hours.
  const calDayHours = useMemo(() => {
    const assigned = calDayShifts.filter((s) => s.employeeId != null);
    let startMin =
      assigned.length > 0
        ? Math.min(...assigned.map((s) => minutesOf(s.startTime)))
        : Number.POSITIVE_INFINITY;
    let endMin =
      assigned.length > 0
        ? Math.max(...assigned.map((s) => minutesOf(s.endTime)))
        : Number.NEGATIVE_INFINITY;
    if (calDayWindow) {
      startMin = Math.min(startMin, calDayWindow.openMin);
      endMin = Math.max(endMin, calDayWindow.closeMin);
    }
    if (!Number.isFinite(startMin) || !Number.isFinite(endMin)) return [];
    const from = Math.floor(startMin / 60);
    const to = Math.ceil(endMin / 60);
    const rows: { label: string; on: StaffShift[]; inHours: boolean }[] = [];
    for (let h = from; h < to; h++) {
      const hs = `${String(h).padStart(2, "0")}:00`;
      const he = `${String(h + 1).padStart(2, "0")}:00`;
      rows.push({
        label: fmtTime(hs),
        on: assigned.filter((s) => s.startTime < he && hs < s.endTime),
        inHours:
          calDayWindow != null &&
          h * 60 < calDayWindow.closeMin &&
          (h + 1) * 60 > calDayWindow.openMin,
      });
    }
    return rows;
  }, [calDayShifts, calDayWindow]);
  const labour = useMemo(() => {
    let cost = 0;
    let anyWage = false;
    let missingWage = false;
    for (const [empId, hrs] of hoursByEmployee) {
      const emp = employees.find((e) => e.id === empId);
      if (emp?.hourlyWage != null) {
        cost += hrs * emp.hourlyWage;
        anyWage = true;
      } else if (hrs > 0) {
        missingWage = true;
      }
    }
    return { cost, anyWage, missingWage };
  }, [hoursByEmployee, employees]);

  const certAlerts = useMemo(
    () =>
      certifications
        .map((c) => ({ cert: c, state: certState(c, today) }))
        .filter((x) => x.state?.urgent),
    [certifications, today],
  );

  // ---- Shift form ---------------------------------------------------
  const emptyShiftForm = {
    date: todayKeyInZone(),
    startTime: "09:00",
    endTime: "17:00",
    role: "",
    area: "",
    employeeKey: "open",
    notes: "",
  };
  const [shiftFormOpen, setShiftFormOpen] = useState(false);
  const [editingShiftId, setEditingShiftId] = useState<number | null>(null);
  const [shiftForm, setShiftForm] = useState(emptyShiftForm);
  const [shiftError, setShiftError] = useState<string | null>(null);
  const [coverForId, setCoverForId] = useState<number | null>(null);
  const [copyNote, setCopyNote] = useState<string | null>(null);

  const saveShift = useMutation({
    mutationFn: async (input: {
      id: number | null;
      employeeId: number | null;
      date: string;
      startTime: string;
      endTime: string;
      role: string;
      area: string | null;
      notes: string | null;
    }) => await api.saveBitShift({ businessId, ...input }),
    onSuccess: (res) => {
      if (res.ok) {
        setShiftFormOpen(false);
        setEditingShiftId(null);
        setShiftError(null);
        setCoverForId(null);
        invalidateStaff();
      } else {
        setShiftError(res.error ?? "That shift couldn't be saved.");
      }
    },
    onError: () => setShiftError("That shift couldn't be saved. Try again."),
  });
  const deleteShift = useMutation({
    mutationFn: async (id: number) =>
      await api.deleteBitShift({ businessId, id }),
    onSuccess: () => invalidateStaff(),
    onError: () => setShiftError("That shift couldn't be deleted."),
  });
  const copyWeek = useMutation({
    mutationFn: async () =>
      await api.copyBitWeekShifts({
        businessId,
        fromWeekStart: addDaysKey(weekStart, -7),
        toWeekStart: weekStart,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setCopyNote(
          res.copied > 0
            ? `Copied ${res.copied} shift${res.copied === 1 ? "" : "s"} from last week${res.skipped > 0 ? ` (${res.skipped} already here, skipped)` : ""}.`
            : "Last week has no shifts to copy into this week.",
        );
        invalidateStaff();
      } else {
        setCopyNote(res.error ?? "The week couldn't be copied.");
      }
    },
    onError: () => setCopyNote("The week couldn't be copied. Try again."),
  });

  // ---- Auto-populate + sick call-in safety net ----------------------
  const [autoNotes, setAutoNotes] = useState<string[] | null>(null);
  const [autoError, setAutoError] = useState<string | null>(null);
  const autoPopulate = useMutation({
    mutationFn: async () =>
      await api.autoPopulateBitWeek({ businessId, weekStart }),
    onSuccess: (res) => {
      if (res.ok) {
        setAutoNotes(res.notes);
        setAutoError(null);
        invalidateStaff();
      } else {
        setAutoNotes(null);
        setAutoError(res.error ?? "Auto-populate couldn't run.");
      }
    },
    onError: () => {
      setAutoNotes(null);
      setAutoError("Auto-populate couldn't run. Try again.");
    },
  });
  const [callInForId, setCallInForId] = useState<number | null>(null);
  const [callInNote, setCallInNote] = useState("");
  const [callInError, setCallInError] = useState<string | null>(null);
  const markCalledIn = useMutation({
    mutationFn: async (input: { id: number; note: string | null }) =>
      await api.markBitShiftCalledIn({ businessId, ...input }),
    onSuccess: (res) => {
      if (res.ok) {
        setCallInForId(null);
        setCallInNote("");
        setCallInError(null);
        // Land on the cover options straight away — filling the
        // gap is the next thing anyone does after a call-in.
        setCoverForId(null);
        invalidateStaff();
      } else {
        setCallInError(res.error ?? "That call-in couldn't be recorded.");
      }
    },
    onError: () => setCallInError("That call-in couldn't be recorded."),
  });
  const clearCalledIn = useMutation({
    mutationFn: async (id: number) =>
      await api.clearBitShiftCalledIn({ businessId, id }),
    onSuccess: () => invalidateStaff(),
    onError: () => setCallInError("That call-in couldn't be undone."),
  });

  const openNewShift = (dateKey: string) => {
    // The shift form lives in the week layout — jump there (on
    // the date's own week) when a day view asked for it.
    setSchedMode("week");
    setWeekStart(mondayOf(dateKey));
    setEditingShiftId(null);
    setShiftError(null);
    setShiftForm({ ...emptyShiftForm, date: dateKey });
    setShiftFormOpen(true);
  };
  const openEditShift = (s: StaffShift) => {
    setSchedMode("week");
    setWeekStart(mondayOf(s.date));
    setEditingShiftId(s.id);
    setShiftError(null);
    setShiftForm({
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      role: s.role,
      area: s.area ?? "",
      employeeKey: s.employeeId != null ? String(s.employeeId) : "open",
      notes: s.notes ?? "",
    });
    setShiftFormOpen(true);
  };
  const submitShift = () => {
    if (!shiftForm.date) {
      setShiftError("Pick the shift's date.");
      return;
    }
    if (shiftForm.endTime <= shiftForm.startTime) {
      setShiftError("The end time must be after the start time.");
      return;
    }
    saveShift.mutate({
      id: editingShiftId,
      employeeId:
        shiftForm.employeeKey === "open" ? null : Number(shiftForm.employeeKey),
      date: shiftForm.date,
      startTime: shiftForm.startTime,
      endTime: shiftForm.endTime,
      role: shiftForm.role,
      area: shiftForm.area.trim() ? shiftForm.area : null,
      notes: shiftForm.notes.trim() ? shiftForm.notes : null,
    });
  };
  const assignCover = (shift: StaffShift, employeeId: number) => {
    saveShift.mutate({
      id: shift.id,
      employeeId,
      date: shift.date,
      startTime: shift.startTime,
      endTime: shift.endTime,
      role: shift.role,
      area: shift.area,
      notes: shift.notes,
    });
  };

  // Availability hint for the shift form's current pick.
  const shiftFormHint = useMemo(() => {
    if (shiftForm.employeeKey === "open" || !shiftForm.date) return null;
    const emp = employees.find(
      (e) => String(e.id) === shiftForm.employeeKey,
    );
    if (!emp) return null;
    const off = timeOffOn(approvedTimeOff, emp.id, shiftForm.date);
    if (off) return `${emp.name} has time off on this date${off.reason ? ` (${off.reason})` : ""}.`;
    const day = emp.availability[weekdayKeyOf(shiftForm.date)];
    if (!day) return `${emp.name} has no availability set for ${DAY_LABELS[weekdayKeyOf(shiftForm.date)] ?? "this day"}.`;
    if (!day.available)
      return `${emp.name} isn't available on ${DAY_LABELS[weekdayKeyOf(shiftForm.date)] ?? "this day"}s.`;
    if (day.start || day.end)
      return `${emp.name} is available ${day.start ? fmtTime(day.start) : "…"} – ${day.end ? fmtTime(day.end) : "…"} on ${DAY_LABELS[weekdayKeyOf(shiftForm.date)] ?? "this day"}s.`;
    return `${emp.name} is available on ${DAY_LABELS[weekdayKeyOf(shiftForm.date)] ?? "this day"}s (no set hours).`;
  }, [shiftForm.employeeKey, shiftForm.date, employees, approvedTimeOff]);

  const roleSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const e of employees) for (const r of e.roles) set.add(r);
    for (const s of shifts) if (s.role.trim()) set.add(s.role.trim());
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [employees, shifts]);
  const areaSuggestions = useMemo(() => {
    const set = new Set<string>(areas);
    for (const s of shifts) if (s.area?.trim()) set.add(s.area.trim());
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [areas, shifts]);

  // ---- Employee form --------------------------------------------------
  const emptyAvailability = (): Availability => {
    const out: Availability = {};
    for (const k of DAY_KEYS) out[k] = { available: false, start: null, end: null };
    return out;
  };
  const emptyEmployeeForm = {
    name: "",
    roles: "",
    phone: "",
    email: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    status: "active" as StaffEmployee["status"],
    hireDate: "",
    hourlyWage: "",
    maxWeeklyHours: "",
    maxShiftsPerWeek: "",
    maxConsecutiveDays: "",
    notes: "",
    availability: emptyAvailability(),
  };
  const [employeeFormOpen, setEmployeeFormOpen] = useState(false);
  const [editingEmployeeId, setEditingEmployeeId] = useState<number | null>(null);
  const [employeeForm, setEmployeeForm] = useState(emptyEmployeeForm);
  const [employeeError, setEmployeeError] = useState<string | null>(null);

  const saveEmployee = useMutation({
    mutationFn: async () =>
      await api.saveBitEmployee({
        businessId,
        id: editingEmployeeId,
        name: employeeForm.name,
        roles: employeeForm.roles
          .split(",")
          .map((r) => r.trim())
          .filter(Boolean),
        phone: employeeForm.phone.trim() ? employeeForm.phone : null,
        email: employeeForm.email.trim() ? employeeForm.email : null,
        emergencyContactName: employeeForm.emergencyContactName.trim()
          ? employeeForm.emergencyContactName
          : null,
        emergencyContactPhone: employeeForm.emergencyContactPhone.trim()
          ? employeeForm.emergencyContactPhone
          : null,
        status: employeeForm.status,
        hireDate: employeeForm.hireDate || null,
        hourlyWage:
          employeeForm.hourlyWage.trim() === ""
            ? null
            : Number(employeeForm.hourlyWage),
        maxWeeklyHours:
          employeeForm.maxWeeklyHours.trim() === ""
            ? null
            : Number(employeeForm.maxWeeklyHours),
        maxShiftsPerWeek:
          employeeForm.maxShiftsPerWeek.trim() === ""
            ? null
            : Number(employeeForm.maxShiftsPerWeek),
        maxConsecutiveDays:
          employeeForm.maxConsecutiveDays.trim() === ""
            ? null
            : Number(employeeForm.maxConsecutiveDays),
        notes: employeeForm.notes.trim() ? employeeForm.notes : null,
        availability: employeeForm.availability,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setEmployeeFormOpen(false);
        setEditingEmployeeId(null);
        setEmployeeForm(emptyEmployeeForm);
        setEmployeeError(null);
        invalidateStaff();
      } else {
        setEmployeeError(res.error ?? "That employee couldn't be saved.");
      }
    },
    onError: () =>
      setEmployeeError("That employee couldn't be saved. Try again."),
  });
  const deleteEmployee = useMutation({
    mutationFn: async (id: number) =>
      await api.deleteBitEmployee({ businessId, id }),
    onSuccess: () => invalidateStaff(),
    onError: () => setEmployeeError("That employee couldn't be removed."),
  });

  const openNewEmployee = () => {
    setEditingEmployeeId(null);
    setEmployeeError(null);
    setEmployeeForm(emptyEmployeeForm);
    setEmployeeFormOpen(true);
  };
  const openEditEmployee = (e: StaffEmployee) => {
    setEditingEmployeeId(e.id);
    setEmployeeError(null);
    const availability = emptyAvailability();
    for (const k of DAY_KEYS) {
      const d = e.availability[k];
      if (d) availability[k] = { ...d };
    }
    setEmployeeForm({
      name: e.name,
      roles: e.roles.join(", "),
      phone: e.phone ?? "",
      email: e.email ?? "",
      emergencyContactName: e.emergencyContactName ?? "",
      emergencyContactPhone: e.emergencyContactPhone ?? "",
      status: e.status,
      hireDate: e.hireDate ?? "",
      hourlyWage: e.hourlyWage != null ? String(e.hourlyWage) : "",
      maxWeeklyHours: e.maxWeeklyHours != null ? String(e.maxWeeklyHours) : "",
      maxShiftsPerWeek:
        e.maxShiftsPerWeek != null ? String(e.maxShiftsPerWeek) : "",
      maxConsecutiveDays:
        e.maxConsecutiveDays != null ? String(e.maxConsecutiveDays) : "",
      notes: e.notes ?? "",
      availability,
    });
    setEmployeeFormOpen(true);
  };
  const submitEmployee = () => {
    if (!employeeForm.name.trim()) {
      setEmployeeError("Give the employee a name.");
      return;
    }
    if (
      employeeForm.hourlyWage.trim() !== "" &&
      (Number.isNaN(Number(employeeForm.hourlyWage)) ||
        Number(employeeForm.hourlyWage) < 0)
    ) {
      setEmployeeError("The hourly wage needs to be a number, or left blank.");
      return;
    }
    const capChecks: { value: string; label: string; max: number }[] = [
      { value: employeeForm.maxWeeklyHours, label: "Max hours per week", max: 168 },
      { value: employeeForm.maxShiftsPerWeek, label: "Max shifts per week", max: 21 },
      { value: employeeForm.maxConsecutiveDays, label: "Max days in a row", max: 7 },
    ];
    for (const c of capChecks) {
      if (c.value.trim() === "") continue;
      const n = Number(c.value);
      if (Number.isNaN(n) || n <= 0 || n > c.max) {
        setEmployeeError(
          `${c.label} needs to be a number between 1 and ${c.max}, or left blank for no cap.`,
        );
        return;
      }
      if (
        c.label !== "Max hours per week" &&
        Math.floor(n) !== n
      ) {
        setEmployeeError(`${c.label} needs to be a whole number, or left blank.`);
        return;
      }
    }
    saveEmployee.mutate();
  };

  // ---- Certification form (per employee, inline) ----------------------
  const [certFormFor, setCertFormFor] = useState<number | null>(null);
  const [certForm, setCertForm] = useState({
    name: "",
    issuedDate: "",
    expiryDate: "",
    notes: "",
  });
  const [certError, setCertError] = useState<string | null>(null);
  const saveCert = useMutation({
    mutationFn: async (employeeId: number) =>
      await api.saveBitCertification({
        businessId,
        id: null,
        employeeId,
        name: certForm.name,
        issuedDate: certForm.issuedDate || null,
        expiryDate: certForm.expiryDate || null,
        notes: certForm.notes.trim() ? certForm.notes : null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setCertFormFor(null);
        setCertForm({ name: "", issuedDate: "", expiryDate: "", notes: "" });
        setCertError(null);
        invalidateStaff();
      } else {
        setCertError(res.error ?? "That certification couldn't be saved.");
      }
    },
    onError: () =>
      setCertError("That certification couldn't be saved. Try again."),
  });
  const deleteCert = useMutation({
    mutationFn: async (id: number) =>
      await api.deleteBitCertification({ businessId, id }),
    onSuccess: () => invalidateStaff(),
    onError: () => setCertError("That certification couldn't be deleted."),
  });

  // ---- Time-off form --------------------------------------------------
  const emptyTimeOffForm = {
    employeeKey: "",
    startDate: todayKeyInZone(),
    endDate: todayKeyInZone(),
    reason: "",
    notes: "",
  };
  const [timeOffFormOpen, setTimeOffFormOpen] = useState(false);
  const [editingTimeOffId, setEditingTimeOffId] = useState<number | null>(null);
  const [timeOffForm, setTimeOffForm] = useState(emptyTimeOffForm);
  const [timeOffError, setTimeOffError] = useState<string | null>(null);
  const saveTimeOff = useMutation({
    mutationFn: async (input: {
      id: number | null;
      employeeId: number;
      startDate: string;
      endDate: string;
      reason: string | null;
      notes: string | null;
    }) => await api.saveBitTimeOff({ businessId, ...input }),
    onSuccess: (res) => {
      if (res.ok) {
        setTimeOffFormOpen(false);
        setEditingTimeOffId(null);
        setTimeOffForm(emptyTimeOffForm);
        setTimeOffError(null);
        invalidateStaff();
      } else {
        setTimeOffError(res.error ?? "That time off couldn't be saved.");
      }
    },
    onError: () => setTimeOffError("That time off couldn't be saved. Try again."),
  });
  // Employee time-off requests (2026-12-11): approving puts
  // the time off in force and takes the person off shifts in
  // the range (server-side); declining records the answer.
  const resolveTimeOff = useMutation({
    mutationFn: async (input: {
      id: number;
      decision: "approve" | "decline";
    }) => await api.resolveBitTimeOff({ businessId, ...input }),
    onSuccess: (res) => {
      if (res.ok) invalidateStaff();
      else setTimeOffError(res.error ?? "That request couldn't be answered.");
    },
    onError: () => setTimeOffError("That request couldn't be answered. Try again."),
  });
  const deleteTimeOff = useMutation({
    mutationFn: async (id: number) =>
      await api.deleteBitTimeOff({ businessId, id }),
    onSuccess: () => invalidateStaff(),
    onError: () => setTimeOffError("That time off couldn't be deleted."),
  });
  const submitTimeOff = () => {
    if (!timeOffForm.employeeKey) {
      setTimeOffError("Pick the employee this time off is for.");
      return;
    }
    if (!timeOffForm.startDate || !timeOffForm.endDate) {
      setTimeOffError("Pick the start and end dates.");
      return;
    }
    if (timeOffForm.endDate < timeOffForm.startDate) {
      setTimeOffError("The end date is before the start date.");
      return;
    }
    saveTimeOff.mutate({
      id: editingTimeOffId,
      employeeId: Number(timeOffForm.employeeKey),
      startDate: timeOffForm.startDate,
      endDate: timeOffForm.endDate,
      reason: timeOffForm.reason.trim() ? timeOffForm.reason : null,
      notes: timeOffForm.notes.trim() ? timeOffForm.notes : null,
    });
  };

  const subTabs: { id: typeof view; label: string }[] = [
    { id: "schedule", label: "Schedule" },
    { id: "team", label: "Team" },
    { id: "timeoff", label: "Time off" },
    { id: "connect", label: "Connections" },
  ];

  // One shift row — shared by the week view's day sections and
  // the calendar's day view, so both carry the same warnings,
  // cover options, backup and call-in controls.
  const renderShiftRow = (s: StaffShift) => {
    const warnings = shiftWarnings(
      s,
      employees,
      approvedTimeOff,
      shifts,
      hoursByEmployee,
      shiftCountByEmployee,
    );
    const candidates =
      coverForId === s.id
        ? coverCandidates(s, employees, approvedTimeOff, shifts, mondayOf(s.date))
        : [];
    return (
      <li
        key={s.id}
        className="border-b py-2.5 last:border-b-0"
        style={{ borderColor: "var(--border)" }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-bold">
              {fmtTime(s.startTime)} – {fmtTime(s.endTime)}
              <span className="font-normal text-[var(--dim)]">
                {" "}
                ({fmtHours(shiftHours(s))})
              </span>
            </p>
            <p className="text-sm">
              {s.calledIn ? (
                <span className="font-bold text-[var(--red)]">
                  {s.employeeName
                    ? `${s.employeeName} called in`
                    : "Called in"}
                  {" — needs cover"}
                </span>
              ) : (
                (s.employeeName ?? (
                  <span className="font-bold text-[var(--red)]">
                    Open shift
                  </span>
                ))
              )}
              {s.role && (
                <span className="text-[var(--dim)]"> · {s.role}</span>
              )}
              {s.area && (
                <span className="text-[var(--dim)]"> · {s.area}</span>
              )}
            </p>
            {s.calledIn && s.calledInNote && (
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                Call-in note: {s.calledInNote}
              </p>
            )}
            {s.backupEmployeeName && (
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {s.calledIn ? "Backup to ask: " : "Backup: "}
                <span className="font-semibold text-[var(--text)]">
                  {s.backupEmployeeName}
                </span>
                {s.calledIn && s.backupEmployeeId != null && (
                  <button
                    type="button"
                    disabled={saveShift.isPending}
                    onClick={() =>
                      assignCover(s, s.backupEmployeeId as number)
                    }
                    className="ml-2 rounded-full px-2.5 py-1 text-xs font-bold disabled:opacity-60"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                  >
                    Assign backup
                  </button>
                )}
              </p>
            )}
            {s.notes && (
              <p className="mt-0.5 text-sm text-[var(--dim)]">{s.notes}</p>
            )}
          </div>
        </div>
        <WarningChips warnings={warnings} />
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            aria-label={`Find cover for the ${s.role || "shift"} on ${fmtDay(s.date)}`}
            onClick={() =>
              setCoverForId(coverForId === s.id ? null : s.id)
            }
            className="rounded-full px-3 py-1.5 text-xs font-bold"
            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
          >
            {coverForId === s.id ? "Hide cover options" : "Find cover"}
          </button>
          {s.employeeId != null && !s.calledIn && (
            <button
              type="button"
              aria-label={`Mark the ${s.role || "shift"} on ${fmtDay(s.date)} as called in`}
              onClick={() => {
                setCallInError(null);
                setCallInNote("");
                setCallInForId(
                  callInForId === s.id ? null : s.id,
                );
              }}
              className="rounded-full px-3 py-1.5 text-xs font-bold"
              style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
            >
              {callInForId === s.id ? "Never mind" : "Called in"}
            </button>
          )}
          {s.calledIn && (
            <button
              type="button"
              aria-label={`Undo the call-in on the ${s.role || "shift"} on ${fmtDay(s.date)}`}
              disabled={clearCalledIn.isPending}
              onClick={() => clearCalledIn.mutate(s.id)}
              className="rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-60"
              style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
            >
              Undo call-in
            </button>
          )}
          <button
            type="button"
            aria-label={`Edit the shift on ${fmtDay(s.date)} at ${fmtTime(s.startTime)}`}
            onClick={() => openEditShift(s)}
            className="rounded-full px-3 py-1.5 text-xs font-bold"
            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
          >
            Edit
          </button>
          <StaffDeleteButton
            label={`Delete the shift on ${fmtDay(s.date)} at ${fmtTime(s.startTime)}`}
            confirmKey={`shift:${s.id}`}
            armedKey={confirmKey}
            onArm={setConfirmKey}
            onDelete={() => deleteShift.mutate(s.id)}
            pending={deleteShift.isPending}
          />
        </div>
        {callInForId === s.id && (
          <div
            className="mt-2 rounded-2xl p-3"
            style={{ backgroundColor: "var(--red-soft)" }}
          >
            <p className="text-xs font-bold text-[var(--red)]">
              {s.employeeName} called in — the shift stays
              here as a gap to cover
              {s.backupEmployeeName
                ? `, with ${s.backupEmployeeName} as the backup to ask first`
                : ""}
              .
            </p>
            <label
              className="mt-2 block text-xs font-bold"
              htmlFor={`callin-note-${s.id}`}
            >
              Note (optional)
            </label>
            <input
              {...FIELDS.markBitShiftCalledIn.note}
              id={`callin-note-${s.id}`}
              value={callInNote}
              onChange={(e) => setCallInNote(e.target.value)}
              placeholder="e.g. Sick — flu"
              className={inputClass}
              style={inputStyle}
            />
            {callInError && (
              <p role="alert" className="mt-1 text-sm font-semibold text-[var(--red)]">
                {callInError}
              </p>
            )}
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={markCalledIn.isPending}
                onClick={() => {
                  markCalledIn.mutate({
                    id: s.id,
                    note: callInNote.trim() ? callInNote : null,
                  });
                  setCoverForId(s.id);
                }}
                className="rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
              >
                {markCalledIn.isPending
                  ? "Recording…"
                  : "Record call-in"}
              </button>
              <button
                type="button"
                onClick={() => setCallInForId(null)}
                className="rounded-full px-3 py-1.5 text-xs font-bold"
                style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {coverForId === s.id && (
          <div
            className="mt-2 rounded-2xl p-3"
            style={{ backgroundColor: "var(--surface-alt)" }}
          >
            <p className="text-xs font-bold">
              Who could take this shift
            </p>
            {candidates.length === 0 ? (
              <p className="mt-1 text-sm text-[var(--dim)]">
                Nobody on the team is free and available for
                this shift — everyone is off, already working,
                outside their availability, or at an HR cap.
              </p>
            ) : (
              <ul className="mt-1.5 flex flex-col gap-1.5">
                {candidates.map((c) => (
                  <li
                    key={c.employee.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0 text-sm">
                      <span className="font-semibold">
                        {c.employee.name}
                      </span>
                      <span className="text-[var(--dim)]">
                        {" "}
                        · {fmtHours(c.weekHours)} this week
                        {c.roleMatch && s.role
                          ? ` · works ${s.role}`
                          : ""}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={saveShift.isPending}
                      onClick={() => assignCover(s, c.employee.id)}
                      className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                      style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                    >
                      Assign
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-3 pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-bold">Staff &amp; Scheduling</h3>
        <span className="text-sm text-[var(--dim)]">{businessName}</span>
      </div>

      <div
        className="flex rounded-full border p-1"
        style={sectionStyle}
        role="group"
        aria-label="Staff sections"
      >
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={view === t.id}
            onClick={() => setView(t.id)}
            className="flex-1 rounded-full px-3 py-2 text-sm font-bold"
            style={
              view === t.id
                ? { backgroundColor: "var(--accent)", color: "var(--accent-text)" }
                : { color: "var(--dim)" }
            }
          >
            {t.label}
            {t.id === "team" && employees.length > 0 ? ` (${employees.length})` : ""}
          </button>
        ))}
      </div>

      {staffQuery.isPending && (
        <p className="py-4 text-center text-sm text-[var(--dim)]">
          Loading staff…
        </p>
      )}
      {staffQuery.isError && (
        <div className="py-4 text-center">
          <p role="alert" className="text-sm font-semibold text-[var(--red)]">
            Staff couldn&rsquo;t load. Please try again.
          </p>
          <button
            type="button"
            className="mt-2 rounded-full px-4 py-2 text-sm font-bold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            onClick={() => void staffQuery.refetch()}
          >
            Try again
          </button>
        </div>
      )}

      {data && certAlerts.length > 0 && view !== "team" && (
        <button
          type="button"
          onClick={() => setView("team")}
          className="rounded-3xl border p-3 text-left"
          style={{ borderColor: "var(--red)", backgroundColor: "var(--red-soft)" }}
        >
          <span className="text-sm font-bold text-[var(--red)]">
            {certAlerts.length} certification{certAlerts.length === 1 ? "" : "s"} need
            attention —{" "}
            {certAlerts
              .slice(0, 3)
              .map((x) => `${x.cert.employeeName}: ${x.cert.name}`)
              .join("; ")}
            {certAlerts.length > 3 ? "…" : ""} Tap to see the team.
          </span>
        </button>
      )}

      {data && view === "schedule" && (
        <>
          <div
            className="flex rounded-full border p-1"
            style={sectionStyle}
            role="group"
            aria-label="Schedule layout"
          >
            {(
              [
                { id: "week", label: "Week" },
                { id: "calendar", label: "Calendar" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={schedMode === m.id}
                onClick={() => setSchedMode(m.id)}
                className="flex-1 rounded-full px-3 py-2 text-sm font-bold"
                style={
                  schedMode === m.id
                    ? { backgroundColor: "var(--accent)", color: "var(--accent-text)" }
                    : { color: "var(--dim)" }
                }
              >
                {m.label}
              </button>
            ))}
          </div>

          {schedMode === "week" && (
            <>
          {/* Week navigator + figures */}
          <section
            aria-label="Week"
            className="rounded-3xl border p-4"
            style={sectionStyle}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Previous week"
                onClick={() => {
                  setWeekStart(addDaysKey(weekStart, -7));
                  setCopyNote(null);
                  setAutoNotes(null);
                  setAutoError(null);
                }}
                className="rounded-full px-3 py-2 text-sm font-bold"
                style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
              >
                ‹ Prev
              </button>
              <div className="min-w-0 text-center">
                <p className="text-base font-bold">
                  Week of {fmtDay(weekStart)}
                </p>
                <p className="text-xs text-[var(--dim)]">
                  {fmtDay(weekStart)} – {fmtDay(weekEnd)}
                  {weekStart === mondayOf(today) ? " · this week" : ""}
                </p>
              </div>
              <button
                type="button"
                aria-label="Next week"
                onClick={() => {
                  setWeekStart(addDaysKey(weekStart, 7));
                  setCopyNote(null);
                  setAutoNotes(null);
                  setAutoError(null);
                }}
                className="rounded-full px-3 py-2 text-sm font-bold"
                style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
              >
                Next ›
              </button>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl p-2" style={{ backgroundColor: "var(--surface-alt)" }}>
                <p className="text-lg font-extrabold">{weekShifts.length}</p>
                <p className="text-[11px] font-bold text-[var(--dim)]">Shifts</p>
              </div>
              <div className="rounded-2xl p-2" style={{ backgroundColor: "var(--surface-alt)" }}>
                <p
                  className="text-lg font-extrabold"
                  style={openCount > 0 ? { color: "var(--red)" } : undefined}
                >
                  {openCount}
                </p>
                <p className="text-[11px] font-bold text-[var(--dim)]">Open</p>
              </div>
              <div className="rounded-2xl p-2" style={{ backgroundColor: "var(--surface-alt)" }}>
                <p className="text-lg font-extrabold">{fmtHours(weekHoursTotal)}</p>
                <p className="text-[11px] font-bold text-[var(--dim)]">Scheduled</p>
              </div>
            </div>
            {hoursByEmployee.size > 0 && (
              <div className="mt-3 flex flex-col gap-1">
                {[...hoursByEmployee.entries()]
                  .map(([empId, hrs]) => ({
                    emp: employees.find((e) => e.id === empId),
                    hrs,
                  }))
                  .filter((x) => x.emp)
                  .sort((a, b) => b.hrs - a.hrs)
                  .map(({ emp, hrs }) => {
                    const overCap =
                      emp?.maxWeeklyHours != null && hrs > emp.maxWeeklyHours;
                    const count = emp ? (shiftCountByEmployee.get(emp.id) ?? 0) : 0;
                    const overCount =
                      emp?.maxShiftsPerWeek != null &&
                      count > emp.maxShiftsPerWeek;
                    return (
                      <p key={emp?.id} className="flex justify-between text-sm">
                        <span>{emp?.name}</span>
                        <span
                          className="font-bold"
                          style={
                            overCap || overCount
                              ? { color: "var(--red)" }
                              : undefined
                          }
                        >
                          {fmtHours(hrs)}
                          {emp?.maxWeeklyHours != null
                            ? ` / ${fmtHours(emp.maxWeeklyHours)} cap`
                            : ""}
                          {emp?.maxShiftsPerWeek != null
                            ? ` · ${count}/${emp.maxShiftsPerWeek} shifts`
                            : ""}
                          {emp?.hourlyWage != null
                            ? ` · ${fmtMoney(hrs * emp.hourlyWage)}`
                            : ""}
                          {overCap || overCount ? " — over cap" : ""}
                        </span>
                      </p>
                    );
                  })}
                {labour.anyWage && (
                  <p className="mt-1 flex justify-between border-t pt-1.5 text-sm font-bold" style={{ borderColor: "var(--border)" }}>
                    <span>Estimated labour cost</span>
                    <span>{fmtMoney(labour.cost)}</span>
                  </p>
                )}
                {labour.missingWage && (
                  <p className="text-xs text-[var(--dim)]">
                    Some staff have no wage on file — their hours aren&rsquo;t in
                    the cost estimate.
                  </p>
                )}
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={autoPopulate.isPending}
                onClick={() => autoPopulate.mutate()}
                className="rounded-full px-3 py-2 text-xs font-bold disabled:opacity-60"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
              >
                {autoPopulate.isPending
                  ? "Auto-populating…"
                  : "Auto-populate this week"}
              </button>
              <button
                type="button"
                disabled={copyWeek.isPending}
                onClick={() => copyWeek.mutate()}
                className="rounded-full px-3 py-2 text-xs font-bold disabled:opacity-60"
                style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
              >
                {copyWeek.isPending ? "Copying…" : "Copy last week into this week"}
              </button>
              {weekStart !== mondayOf(today) && (
                <button
                  type="button"
                  onClick={() => {
                    setWeekStart(mondayOf(today));
                    setCopyNote(null);
                    setAutoNotes(null);
                    setAutoError(null);
                  }}
                  className="rounded-full px-3 py-2 text-xs font-bold"
                  style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                >
                  Back to this week
                </button>
              )}
            </div>
            {copyNote && (
              <p className="mt-2 text-sm text-[var(--dim)]">{copyNote}</p>
            )}
            <p className="mt-2 text-xs text-[var(--dim)]">
              Auto-populate builds this week from last week&rsquo;s pattern
              and fills every open shift with whoever fits — their
              availability, time off and HR caps (set caps on a profile
              under Team) — and names a backup for each filled shift in
              case of a call-in. Assigned shifts are never moved.
            </p>
            {autoError && (
              <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
                {autoError}
              </p>
            )}
            {autoNotes && (
              <ul className="mt-2 flex flex-col gap-0.5">
                {autoNotes.map((n) => (
                  <li key={n} className="text-sm text-[var(--dim)]">
                    {n}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {calledInShifts.length > 0 && (
            <section
              aria-label="Shifts needing cover after a call-in"
              className="rounded-3xl border p-4"
              style={{ borderColor: "var(--red)", backgroundColor: "var(--red-soft)" }}
            >
              <h4 className="text-base font-bold text-[var(--red)]">
                {calledInShifts.length} shift{calledInShifts.length === 1 ? "" : "s"} need
                cover — call-ins
              </h4>
              <ul className="mt-1 flex flex-col gap-1.5">
                {calledInShifts.map((s) => (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="text-sm">
                      <span className="font-semibold">
                        {fmtDay(s.date)} · {fmtTime(s.startTime)} – {fmtTime(s.endTime)}
                      </span>
                      {s.role ? ` · ${s.role}` : ""}
                      {s.employeeName ? ` — ${s.employeeName} called in` : ""}
                      {s.backupEmployeeName
                        ? ` · backup: ${s.backupEmployeeName}`
                        : ""}
                    </span>
                    <button
                      type="button"
                      aria-label={`Go to the called-in ${s.role || "shift"} on ${fmtDay(s.date)} and find cover`}
                      onClick={() => {
                        setSchedMode("week");
                        setWeekStart(mondayOf(s.date));
                        setCoverForId(s.id);
                        setAutoNotes(null);
                        setAutoError(null);
                      }}
                      className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
                      style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                    >
                      Find cover
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex items-center justify-between gap-2">
            <h4 className="text-base font-bold">Shifts</h4>
            <button
              type="button"
              onClick={() => {
                if (shiftFormOpen && editingShiftId == null) {
                  setShiftFormOpen(false);
                } else {
                  openNewShift(
                    today >= weekStart && today <= weekEnd ? today : weekStart,
                  );
                }
              }}
              className="shrink-0 rounded-full px-4 py-2 text-sm font-bold"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            >
              {shiftFormOpen && editingShiftId == null ? "Close" : "Add shift"}
            </button>
          </div>

          {shiftFormOpen && (
            <form
              aria-label={editingShiftId == null ? "Add shift" : "Edit shift"}
              className="rounded-3xl border p-4"
              style={sectionStyle}
              onSubmit={(e) => {
                e.preventDefault();
                submitShift();
              }}
            >
              <h4 className="text-base font-bold">
                {editingShiftId == null ? "Add shift" : "Edit shift"}
              </h4>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-3 sm:col-span-1">
                  <label className={labelClass} htmlFor="shift-date">
                    Date
                  </label>
                  <input
                    {...FIELDS.saveBitShift.date}
                    id="shift-date"
                    type="date"
                    value={shiftForm.date}
                    onChange={(e) => setShiftForm({ ...shiftForm, date: e.target.value })}
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="shift-start">
                    Starts
                  </label>
                  <input
                    {...FIELDS.saveBitShift.startTime}
                    id="shift-start"
                    type="time"
                    value={shiftForm.startTime}
                    onChange={(e) => setShiftForm({ ...shiftForm, startTime: e.target.value })}
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="shift-end">
                    Ends
                  </label>
                  <input
                    {...FIELDS.saveBitShift.endTime}
                    id="shift-end"
                    type="time"
                    value={shiftForm.endTime}
                    onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })}
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelClass} htmlFor="shift-role">
                    Role (optional)
                  </label>
                  <input
                    {...FIELDS.saveBitShift.role}
                    id="shift-role"
                    list="staff-roles"
                    value={shiftForm.role}
                    onChange={(e) => setShiftForm({ ...shiftForm, role: e.target.value })}
                    className={inputClass}
                    style={inputStyle}
                  />
                  <datalist id="staff-roles">
                    {roleSuggestions.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className={labelClass} htmlFor="shift-area">
                    Area (optional)
                  </label>
                  <input
                    {...FIELDS.saveBitShift.area}
                    id="shift-area"
                    list="staff-areas"
                    value={shiftForm.area}
                    onChange={(e) => setShiftForm({ ...shiftForm, area: e.target.value })}
                    className={inputClass}
                    style={inputStyle}
                  />
                  <datalist id="staff-areas">
                    {areaSuggestions.map((a) => (
                      <option key={a} value={a} />
                    ))}
                  </datalist>
                </div>
              </div>
              <label className={labelClass} htmlFor="shift-employee">
                Assigned to
              </label>
              <select
                id="shift-employee"
                value={shiftForm.employeeKey}
                onChange={(e) => setShiftForm({ ...shiftForm, employeeKey: e.target.value })}
                className={inputClass}
                style={inputStyle}
              >
                <option value="open">Open — nobody yet</option>
                {employees.map((e) => (
                  <option key={e.id} value={String(e.id)}>
                    {e.name}
                    {e.status !== "active" ? ` (${e.status})` : ""}
                  </option>
                ))}
              </select>
              {shiftFormHint && (
                <p className="mt-1 text-xs font-semibold text-[var(--dim)]">
                  {shiftFormHint}
                </p>
              )}
              <label className={labelClass} htmlFor="shift-notes">
                Notes (optional)
              </label>
              <input
                {...FIELDS.saveBitShift.notes}
                id="shift-notes"
                value={shiftForm.notes}
                onChange={(e) => setShiftForm({ ...shiftForm, notes: e.target.value })}
                className={inputClass}
                style={inputStyle}
              />
              {shiftError && (
                <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
                  {shiftError}
                </p>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  type="submit"
                  disabled={saveShift.isPending}
                  className="flex-1 rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                >
                  {saveShift.isPending
                    ? "Saving…"
                    : editingShiftId == null
                      ? "Add shift"
                      : "Save shift"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShiftFormOpen(false);
                    setEditingShiftId(null);
                  }}
                  className="rounded-full px-4 py-2.5 text-sm font-bold"
                  style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          {!shiftFormOpen && shiftError && (
            <p role="alert" className="text-sm font-semibold text-[var(--red)]">
              {shiftError}
            </p>
          )}

          {employees.length === 0 && weekShifts.length === 0 && (
            <div className="rounded-3xl border p-4 text-center" style={sectionStyle}>
              <p className="text-base font-bold">No staff or shifts yet</p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                Add your team under Team first — names, roles, contact details
                and weekly availability — then place shifts here. You can also
                add an open shift now and assign it later.
              </p>
              <button
                type="button"
                onClick={() => setView("team")}
                className="mt-3 rounded-full px-4 py-2 text-sm font-bold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
              >
                Go to Team
              </button>
            </div>
          )}

          {/* The week, one day card per day */}
          {DAY_KEYS.map((_, i) => {
            const dateKey = addDaysKey(weekStart, i);
            const dayShifts = weekShifts
              .filter((s) => s.date === dateKey)
              .sort((a, b) =>
                a.startTime === b.startTime
                  ? a.id - b.id
                  : a.startTime < b.startTime
                    ? -1
                    : 1,
              );
            const dayHours = dayShifts.reduce((sum, s) => sum + shiftHours(s), 0);
            const dayOpen = dayShifts.filter((s) => s.employeeId == null).length;
            const offToday = approvedTimeOff.filter(
              (t) => t.startDate <= dateKey && dateKey <= t.endDate,
            );
            return (
              <section
                key={dateKey}
                aria-label={fmtDayLong(dateKey)}
                className="rounded-3xl border p-4"
                style={{
                  ...sectionStyle,
                  ...(dateKey === today
                    ? { borderColor: "var(--accent)" }
                    : {}),
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-base font-bold">
                    {fmtDay(dateKey)}
                    {dateKey === today && (
                      <span className="ml-2 text-xs font-bold text-[var(--accent)]">
                        Today
                      </span>
                    )}
                  </h4>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[var(--dim)]">
                      {dayShifts.length > 0
                        ? `${fmtHours(dayHours)}${dayOpen > 0 ? ` · ${dayOpen} open` : ""}`
                        : ""}
                    </span>
                    <button
                      type="button"
                      aria-label={`Add a shift on ${fmtDay(dateKey)}`}
                      onClick={() => openNewShift(dateKey)}
                      className="rounded-full px-2.5 py-1 text-xs font-bold"
                      style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                    >
                      + Shift
                    </button>
                  </div>
                </div>
                {offToday.length > 0 && (
                  <p className="mt-1 text-xs text-[var(--dim)]">
                    Off: {offToday.map((t) => t.employeeName).join(", ")}
                  </p>
                )}
                {dayShifts.length === 0 ? (
                  <p className="mt-1 text-sm text-[var(--dim)]">No shifts.</p>
                ) : (
                  <ul className="mt-1 flex flex-col">
                    {dayShifts.map((s) => renderShiftRow(s))}
                  </ul>
                )}
              </section>
            );
          })}
            </>
          )}

          {schedMode === "calendar" && calDay == null && (
            <section
              aria-label="Schedule calendar"
              className="rounded-3xl border p-4"
              style={sectionStyle}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => moveCalMonth(-1)}
                  className="rounded-full px-3 py-2 text-sm font-bold"
                  style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                >
                  ‹ Prev
                </button>
                <p className="text-base font-bold">{calMonthLabel}</p>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => moveCalMonth(1)}
                  className="rounded-full px-3 py-2 text-sm font-bold"
                  style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                >
                  Next ›
                </button>
              </div>
              <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs font-bold text-[var(--dim)]">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>
              <div className="flex flex-col gap-1">
                {Array.from({ length: 6 }, (_, r) =>
                  calCells.slice(r * 7, r * 7 + 7),
                ).map((row, ri) => (
                  <div key={ri} className="grid grid-cols-7 gap-1">
                    {row.map((cell) => {
                      const cellShifts = shifts.filter(
                        (s) => s.date === cell.key,
                      );
                      const onCount = new Set(
                        cellShifts
                          .map((s) => s.employeeId)
                          .filter((id) => id != null),
                      ).size;
                      const openN = cellShifts.filter(
                        (s) => s.employeeId == null,
                      ).length;
                      const cellWin = operatingWindowFor(businessName, cell.key);
                      const outsideN = cellWin
                        ? cellShifts.filter((s) =>
                            shiftOutsideWindow(s, cellWin),
                          ).length
                        : 0;
                      const isToday = cell.key === today;
                      return (
                        <button
                          key={cell.key}
                          type="button"
                          aria-label={`${fmtDayLong(cell.key)}${cellShifts.length > 0 ? `: ${onCount} staff on, ${openN} open${outsideN > 0 ? `, ${outsideN} outside opening hours` : ""}` : ": no shifts"}`}
                          onClick={() => setCalDay(cell.key)}
                          className="flex min-h-[64px] flex-col items-stretch gap-0.5 rounded-[var(--radius)] border p-1.5 text-left sm:min-h-[76px]"
                          style={{
                            borderColor: isToday
                              ? "var(--accent)"
                              : "var(--border)",
                            backgroundColor: "var(--surface)",
                            ...(cell.inMonth ? {} : { opacity: 0.45 }),
                          }}
                        >
                          <span
                            className={
                              isToday
                                ? "flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold"
                                : "text-sm font-bold"
                            }
                            style={
                              isToday
                                ? {
                                    backgroundColor: "var(--accent)",
                                    color: "var(--accent-text)",
                                  }
                                : undefined
                            }
                          >
                            {cell.dayNum}
                          </span>
                          {onCount > 0 && (
                            <span className="text-[11px] font-bold leading-tight">
                              {onCount} on
                            </span>
                          )}
                          {openN > 0 && (
                            <span
                              className="text-[11px] font-bold leading-tight"
                              style={{ color: "var(--red)" }}
                            >
                              {openN} open
                            </span>
                          )}
                          {outsideN > 0 && (
                            <span
                              className="text-[11px] font-bold leading-tight"
                              style={{ color: "var(--red)" }}
                            >
                              {outsideN} outside hrs
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-[var(--dim)]">
                Tap a day to open it — who&rsquo;s on, in what role, hour by
                hour across the day&rsquo;s hours. Red marks shifts still
                open or called in.
                {edsTodayWindow && (
                  <>
                    {" "}
                    On Ed&rsquo;s, a day&rsquo;s highlighted hours are the
                    shop&rsquo;s opening hours —{" "}
                    {EDS_REAL_SCOOP_PROFILE.operatingHours?.summary} An open
                    hour with nobody on shows as a gap, and shifts outside
                    the hours are flagged.
                  </>
                )}
              </p>
            </section>
          )}

          {schedMode === "calendar" && calDay != null && (
            <>
              <section
                aria-label={`Schedule for ${fmtDayLong(calDay)}`}
                className="rounded-3xl border p-4"
                style={{
                  ...sectionStyle,
                  ...(calDay === today ? { borderColor: "var(--accent)" } : {}),
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="min-w-0 text-base font-bold">
                    {fmtDayLong(calDay)}
                    {calDay === today && (
                      <span className="ml-2 text-xs font-bold text-[var(--accent)]">
                        Today
                      </span>
                    )}
                  </h4>
                  <button
                    type="button"
                    aria-label={`Close ${fmtDayLong(calDay)} and return to the calendar`}
                    onClick={() => setCalDay(null)}
                    className="shrink-0 rounded-full px-4 py-2 text-sm font-bold whitespace-nowrap"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                  >
                    Return to calendar
                  </button>
                </div>
                {(() => {
                  const onIds = new Set(
                    calDayShifts
                      .map((s) => s.employeeId)
                      .filter((id) => id != null),
                  );
                  const openN = calDayShifts.filter(
                    (s) => s.employeeId == null,
                  ).length;
                  const dayHoursTotal = calDayShifts.reduce(
                    (sum, s) => sum + shiftHours(s),
                    0,
                  );
                  const offToday = approvedTimeOff.filter(
                    (t) => t.startDate <= calDay && calDay <= t.endDate,
                  );
                  return (
                    <>
                      <p className="mt-1 text-sm text-[var(--dim)]">
                        {calDayShifts.length === 0
                          ? "No shifts this day."
                          : `${onIds.size} staff on · ${fmtHours(dayHoursTotal)} scheduled${openN > 0 ? ` · ${openN} open` : ""}`}
                      </p>
                      {calDayWindow && (
                        <p
                          className="mt-1 text-sm font-bold"
                          style={{ color: "var(--accent)" }}
                        >
                          Open {fmtTime(calDayWindow.open)} –{" "}
                          {fmtTime(calDayWindow.close)} today
                        </p>
                      )}
                      {calDayWindow && calDayOutside.length > 0 && (
                        <p
                          className="mt-0.5 text-xs font-bold"
                          style={{ color: "var(--red)" }}
                        >
                          {calDayOutside.length}{" "}
                          {calDayOutside.length === 1 ? "shift falls" : "shifts fall"}{" "}
                          outside opening hours (
                          {fmtTime(calDayWindow.open)} –{" "}
                          {fmtTime(calDayWindow.close)})
                        </p>
                      )}
                      {offToday.length > 0 && (
                        <p className="mt-0.5 text-xs text-[var(--dim)]">
                          Off: {offToday.map((t) => t.employeeName).join(", ")}
                        </p>
                      )}
                      {calDayHours.length > 0 && (
                        <div className="mt-3 flex flex-col gap-1">
                          {calDayHours.map((row) => (
                            <div
                              key={row.label}
                              className="flex gap-2 rounded-2xl px-3 py-2"
                              style={{
                                backgroundColor: row.inHours
                                  ? "var(--accent-soft)"
                                  : "var(--surface-alt)",
                              }}
                            >
                              <span className="w-16 shrink-0 pt-0.5 text-xs font-bold">
                                {row.label}
                              </span>
                              <span className="flex min-w-0 flex-wrap items-center gap-1">
                                {calDayWindow &&
                                  (row.inHours ? (
                                    <span
                                      className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                                      style={{
                                        backgroundColor: "var(--accent)",
                                        color: "var(--accent-text)",
                                      }}
                                    >
                                      Open
                                    </span>
                                  ) : row.on.length > 0 ? (
                                    <span
                                      className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                                      style={{
                                        backgroundColor: "var(--red-soft)",
                                        color: "var(--red)",
                                      }}
                                    >
                                      Outside hours
                                    </span>
                                  ) : null)}
                                {row.on.length === 0 ? (
                                  row.inHours ? (
                                    <span
                                      className="text-xs font-bold"
                                      style={{ color: "var(--red)" }}
                                    >
                                      Nobody on — gap in open hours
                                    </span>
                                  ) : (
                                    <span className="text-xs text-[var(--dim)]">
                                      Nobody on
                                    </span>
                                  )
                                ) : (
                                  row.on.map((s) => (
                                    <span
                                      key={s.id}
                                      className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                                      style={{
                                        backgroundColor: "var(--surface)",
                                        color: "var(--text)",
                                      }}
                                    >
                                      {s.employeeName}
                                      {s.role ? ` · ${s.role}` : ""}
                                    </span>
                                  ))
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </section>

              <div className="flex items-center justify-between gap-2">
                <h4 className="text-base font-bold">Shifts</h4>
                <button
                  type="button"
                  onClick={() => openNewShift(calDay)}
                  className="shrink-0 rounded-full px-4 py-2 text-sm font-bold"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                >
                  Add shift
                </button>
              </div>
              {calDayShifts.length === 0 ? (
                <div className="rounded-3xl border p-4 text-center" style={sectionStyle}>
                  <p className="text-sm text-[var(--dim)]">
                    Nobody is scheduled this day yet. Add a shift, or run
                    Auto-populate from the Week view to fill the week around
                    it.
                  </p>
                </div>
              ) : (
                <section
                  aria-label={`Shifts on ${fmtDayLong(calDay)}`}
                  className="rounded-3xl border p-4"
                  style={sectionStyle}
                >
                  <ul className="flex flex-col">
                    {calDayShifts.map((s) => renderShiftRow(s))}
                  </ul>
                </section>
              )}
            </>
          )}
        </>
      )}

      {data && view === "team" && (
        <>
          {certAlerts.length > 0 && (
            <section
              aria-label="Certifications needing attention"
              className="rounded-3xl border p-4"
              style={{ borderColor: "var(--red)", backgroundColor: "var(--red-soft)" }}
            >
              <h4 className="text-base font-bold text-[var(--red)]">
                Certifications needing attention
              </h4>
              <ul className="mt-1 flex flex-col gap-1">
                {certAlerts.map(({ cert, state }) => (
                  <li key={cert.id} className="text-sm">
                    <span className="font-semibold">{cert.employeeName}</span> —{" "}
                    {cert.name}: {state?.label}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex items-center justify-between gap-2">
            <h4 className="text-base font-bold">Team</h4>
            <button
              type="button"
              onClick={() => {
                if (employeeFormOpen && editingEmployeeId == null) {
                  setEmployeeFormOpen(false);
                } else {
                  openNewEmployee();
                }
              }}
              className="shrink-0 rounded-full px-4 py-2 text-sm font-bold"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            >
              {employeeFormOpen && editingEmployeeId == null
                ? "Close"
                : "Add employee"}
            </button>
          </div>

          {employeeFormOpen && (
            <form
              aria-label={
                editingEmployeeId == null ? "Add employee" : "Edit employee"
              }
              className="rounded-3xl border p-4"
              style={sectionStyle}
              onSubmit={(e) => {
                e.preventDefault();
                submitEmployee();
              }}
            >
              <h4 className="text-base font-bold">
                {editingEmployeeId == null ? "Add employee" : "Edit employee"}
              </h4>
              <label className={labelClass} htmlFor="emp-name">
                Name
              </label>
              <input
                {...FIELDS.saveBitEmployee.name}
                id="emp-name"
                value={employeeForm.name}
                onChange={(e) =>
                  setEmployeeForm({ ...employeeForm, name: e.target.value })
                }
                className={inputClass}
                style={inputStyle}
              />
              <label className={labelClass} htmlFor="emp-roles">
                Roles (comma-separated)
              </label>
              <input
                id="emp-roles"
                value={employeeForm.roles}
                onChange={(e) =>
                  setEmployeeForm({ ...employeeForm, roles: e.target.value })
                }
                placeholder="e.g. Counter, Kitchen, Supervisor"
                className={inputClass}
                style={inputStyle}
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelClass} htmlFor="emp-phone">
                    Phone (optional)
                  </label>
                  <input
                    {...FIELDS.saveBitEmployee.phone}
                    id="emp-phone"
                    type="tel"
                    value={employeeForm.phone}
                    onChange={(e) =>
                      setEmployeeForm({ ...employeeForm, phone: e.target.value })
                    }
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="emp-email">
                    Email (optional)
                  </label>
                  <input
                    {...FIELDS.saveBitEmployee.email}
                    id="emp-email"
                    type="email"
                    value={employeeForm.email}
                    onChange={(e) =>
                      setEmployeeForm({ ...employeeForm, email: e.target.value })
                    }
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="emp-ec-name">
                    Emergency contact (optional)
                  </label>
                  <input
                    {...FIELDS.saveBitEmployee.emergencyContactName}
                    id="emp-ec-name"
                    value={employeeForm.emergencyContactName}
                    onChange={(e) =>
                      setEmployeeForm({
                        ...employeeForm,
                        emergencyContactName: e.target.value,
                      })
                    }
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="emp-ec-phone">
                    Emergency phone (optional)
                  </label>
                  <input
                    {...FIELDS.saveBitEmployee.emergencyContactPhone}
                    id="emp-ec-phone"
                    type="tel"
                    value={employeeForm.emergencyContactPhone}
                    onChange={(e) =>
                      setEmployeeForm({
                        ...employeeForm,
                        emergencyContactPhone: e.target.value,
                      })
                    }
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="emp-status">
                    Status
                  </label>
                  <select
                    id="emp-status"
                    value={employeeForm.status}
                    onChange={(e) =>
                      setEmployeeForm({
                        ...employeeForm,
                        status: e.target.value as StaffEmployee["status"],
                      })
                    }
                    className={inputClass}
                    style={inputStyle}
                  >
                    <option value="active">Active</option>
                    <option value="seasonal">Seasonal</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass} htmlFor="emp-hire">
                    Hire date (optional)
                  </label>
                  <input
                    {...FIELDS.saveBitEmployee.hireDate}
                    id="emp-hire"
                    type="date"
                    value={employeeForm.hireDate}
                    onChange={(e) =>
                      setEmployeeForm({ ...employeeForm, hireDate: e.target.value })
                    }
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="emp-wage">
                    Hourly wage $ (optional)
                  </label>
                  <input
                    {...FIELDS.saveBitEmployee.hourlyWage}
                    id="emp-wage"
                    type="text"
                    inputMode="decimal"
                    value={employeeForm.hourlyWage}
                    onChange={(e) =>
                      setEmployeeForm({ ...employeeForm, hourlyWage: e.target.value })
                    }
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
              </div>
              <p className={`${labelClass} mt-4`}>HR caps (optional)</p>
              <p className="text-xs text-[var(--dim)]">
                The most this person may be scheduled. Leave a cap blank for
                no limit. Auto-populate and Find cover never put anyone past
                a cap, and the week flags anyone already over one.
              </p>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className={labelClass} htmlFor="emp-cap-hours">
                    Max hours / week
                  </label>
                  <input
                    {...FIELDS.saveBitEmployee.maxWeeklyHours}
                    id="emp-cap-hours"
                    type="text"
                    inputMode="decimal"
                    value={employeeForm.maxWeeklyHours}
                    onChange={(e) =>
                      setEmployeeForm({ ...employeeForm, maxWeeklyHours: e.target.value })
                    }
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="emp-cap-shifts">
                    Max shifts / week
                  </label>
                  <input
                    {...FIELDS.saveBitEmployee.maxShiftsPerWeek}
                    id="emp-cap-shifts"
                    type="text"
                    inputMode="numeric"
                    value={employeeForm.maxShiftsPerWeek}
                    onChange={(e) =>
                      setEmployeeForm({ ...employeeForm, maxShiftsPerWeek: e.target.value })
                    }
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="emp-cap-days">
                    Max days in a row
                  </label>
                  <input
                    {...FIELDS.saveBitEmployee.maxConsecutiveDays}
                    id="emp-cap-days"
                    type="text"
                    inputMode="numeric"
                    value={employeeForm.maxConsecutiveDays}
                    onChange={(e) =>
                      setEmployeeForm({ ...employeeForm, maxConsecutiveDays: e.target.value })
                    }
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
              </div>
              <label className={labelClass} htmlFor="emp-notes">
                Notes (optional)
              </label>
              <textarea
                {...FIELDS.saveBitEmployee.notes}
                id="emp-notes"
                value={employeeForm.notes}
                onChange={(e) =>
                  setEmployeeForm({ ...employeeForm, notes: e.target.value })
                }
                className={inputClass}
                style={inputStyle}
                rows={2}
              />

              <p className={`${labelClass} mt-4`}>Weekly availability</p>
              <p className="text-xs text-[var(--dim)]">
                Tick the days this person can work and the hours they&rsquo;re
                available. Leave the hours blank when any time that day works.
                The schedule flags shifts placed outside what&rsquo;s set here.
              </p>
              <div className="mt-2 flex flex-col gap-1.5">
                {DAY_KEYS.map((k) => {
                  const d =
                    employeeForm.availability[k] ??
                    { available: false, start: null, end: null };
                  const setDay = (patch: Partial<AvailabilityDay>) =>
                    setEmployeeForm({
                      ...employeeForm,
                      availability: {
                        ...employeeForm.availability,
                        [k]: { ...d, ...patch },
                      },
                    });
                  return (
                    <div
                      key={k}
                      className="flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2"
                      style={{ backgroundColor: "var(--surface-alt)" }}
                    >
                      <label className="flex min-w-28 items-center gap-2 text-sm font-bold">
                        <input
                          type="checkbox"
                          aria-label={`${DAY_LABELS[k] ?? k} available`}
                          checked={d.available}
                          onChange={(e) => setDay({ available: e.target.checked })}
                        />
                        {(DAY_LABELS[k] ?? k).slice(0, 3)}
                      </label>
                      <input
                        type="time"
                        aria-label={`${DAY_LABELS[k] ?? k} available from`}
                        disabled={!d.available}
                        value={d.start ?? ""}
                        onChange={(e) => setDay({ start: e.target.value || null })}
                        className="rounded-lg border px-2 py-1.5 text-sm disabled:opacity-40"
                        style={inputStyle}
                      />
                      <span className="text-sm text-[var(--dim)]">to</span>
                      <input
                        type="time"
                        aria-label={`${DAY_LABELS[k] ?? k} available until`}
                        disabled={!d.available}
                        value={d.end ?? ""}
                        onChange={(e) => setDay({ end: e.target.value || null })}
                        className="rounded-lg border px-2 py-1.5 text-sm disabled:opacity-40"
                        style={inputStyle}
                      />
                    </div>
                  );
                })}
              </div>

              {employeeError && (
                <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
                  {employeeError}
                </p>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  type="submit"
                  disabled={saveEmployee.isPending}
                  className="flex-1 rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                >
                  {saveEmployee.isPending
                    ? "Saving…"
                    : editingEmployeeId == null
                      ? "Add employee"
                      : "Save employee"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmployeeFormOpen(false);
                    setEditingEmployeeId(null);
                  }}
                  className="rounded-full px-4 py-2.5 text-sm font-bold"
                  style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          {!employeeFormOpen && employeeError && (
            <p role="alert" className="text-sm font-semibold text-[var(--red)]">
              {employeeError}
            </p>
          )}

          {employees.length === 0 && !employeeFormOpen && (
            <div className="rounded-3xl border p-4 text-center" style={sectionStyle}>
              <p className="text-base font-bold">No employees on file yet</p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                Add the people who work here — their roles, contact details,
                certifications and weekly availability — and the schedule can
                be built around who&rsquo;s actually free.
              </p>
            </div>
          )}

          {employees.map((emp) => {
            const empCerts = certifications.filter((c) => c.employeeId === emp.id);
            const empHours = hoursByEmployee.get(emp.id) ?? 0;
            return (
              <section
                key={emp.id}
                aria-label={`Employee ${emp.name}`}
                className="rounded-3xl border p-4"
                style={{
                  ...sectionStyle,
                  ...(emp.status === "inactive" ? { opacity: 0.65 } : {}),
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-base font-bold">
                      {emp.name}
                      {emp.status !== "active" && (
                        <span
                          className="ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold align-middle"
                          style={{ backgroundColor: "var(--surface-alt)", color: "var(--dim)" }}
                        >
                          {emp.status === "seasonal" ? "Seasonal" : "Inactive"}
                        </span>
                      )}
                      {/* App connection (2026-12-11): whether
                          this person is linked to their own
                          copy of the app — managed in the
                          Connections view. */}
                      {emp.connectionStatus === "connected" && (
                        <span
                          className="ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold align-middle"
                          style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                        >
                          Connected
                        </span>
                      )}
                      {emp.connectionStatus === "invited" && (
                        <span
                          className="ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold align-middle"
                          style={{ backgroundColor: "var(--amber-soft)", color: "var(--amber)" }}
                        >
                          Invite sent
                        </span>
                      )}
                      {emp.connectionStatus === "join_requested" && (
                        <span
                          className="ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold align-middle"
                          style={{ backgroundColor: "var(--amber-soft)", color: "var(--amber)" }}
                        >
                          Wants to join
                        </span>
                      )}
                    </h4>
                    {emp.roles.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {emp.roles.map((r) => (
                          <span
                            key={r}
                            className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                          >
                            {r}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      aria-label={`Edit ${emp.name}`}
                      onClick={() => openEditEmployee(emp)}
                      className="rounded-full px-3 py-1.5 text-xs font-bold"
                      style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                    >
                      Edit
                    </button>
                    <StaffDeleteButton
                      label={`Remove ${emp.name}`}
                      confirmKey={`emp:${emp.id}`}
                      armedKey={confirmKey}
                      onArm={setConfirmKey}
                      onDelete={() => deleteEmployee.mutate(emp.id)}
                      pending={deleteEmployee.isPending}
                    />
                  </div>
                </div>

                <div className="mt-2 flex flex-col gap-0.5 text-sm">
                  {emp.phone && (
                    <p>
                      Phone:{" "}
                      <a href={`tel:${emp.phone}`} className="font-semibold underline">
                        {emp.phone}
                      </a>
                    </p>
                  )}
                  {emp.email && (
                    <p>
                      Email:{" "}
                      <a href={`mailto:${emp.email}`} className="font-semibold underline">
                        {emp.email}
                      </a>
                    </p>
                  )}
                  {(emp.emergencyContactName || emp.emergencyContactPhone) && (
                    <p className="text-[var(--dim)]">
                      Emergency: {emp.emergencyContactName ?? ""}
                      {emp.emergencyContactPhone ? (
                        <>
                          {" "}
                          ·{" "}
                          <a href={`tel:${emp.emergencyContactPhone}`} className="underline">
                            {emp.emergencyContactPhone}
                          </a>
                        </>
                      ) : (
                        ""
                      )}
                    </p>
                  )}
                  {emp.hireDate && (
                    <p className="text-[var(--dim)]">
                      Hired {fmtDateShort(emp.hireDate)}
                    </p>
                  )}
                  {emp.hourlyWage != null && (
                    <p className="text-[var(--dim)]">
                      {fmtMoney(emp.hourlyWage)}/hr
                      {empHours > 0
                        ? ` · ${fmtHours(empHours)} scheduled this week`
                        : ""}
                    </p>
                  )}
                  {(emp.maxWeeklyHours != null ||
                    emp.maxShiftsPerWeek != null ||
                    emp.maxConsecutiveDays != null) && (
                    <p className="text-[var(--dim)]">
                      HR caps:{" "}
                      {[
                        emp.maxWeeklyHours != null
                          ? `max ${fmtHours(emp.maxWeeklyHours)}/week`
                          : null,
                        emp.maxShiftsPerWeek != null
                          ? `max ${emp.maxShiftsPerWeek} shifts/week`
                          : null,
                        emp.maxConsecutiveDays != null
                          ? `max ${emp.maxConsecutiveDays} days in a row`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  <p className="text-[var(--dim)]">{availabilitySummary(emp)}</p>
                  {emp.notes && <p>{emp.notes}</p>}
                </div>

                {/* Certifications for this employee */}
                <div className="mt-3 border-t pt-2.5" style={{ borderColor: "var(--border)" }}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold">Certifications</p>
                    <button
                      type="button"
                      aria-label={`Add a certification for ${emp.name}`}
                      onClick={() => {
                        setCertError(null);
                        setCertForm({ name: "", issuedDate: "", expiryDate: "", notes: "" });
                        setCertFormFor(certFormFor === emp.id ? null : emp.id);
                      }}
                      className="rounded-full px-3 py-1.5 text-xs font-bold"
                      style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                    >
                      {certFormFor === emp.id ? "Close" : "Add certification"}
                    </button>
                  </div>
                  {empCerts.length === 0 && certFormFor !== emp.id && (
                    <p className="mt-1 text-sm text-[var(--dim)]">
                      None on file.
                    </p>
                  )}
                  {empCerts.length > 0 && (
                    <ul className="mt-1 flex flex-col">
                      {empCerts.map((c) => {
                        const st = certState(c, today);
                        return (
                          <li
                            key={c.id}
                            className="flex items-start justify-between gap-2 border-b py-2 last:border-b-0"
                            style={{ borderColor: "var(--border)" }}
                          >
                            <div className="min-w-0 text-sm">
                              <p className="font-semibold">{c.name}</p>
                              {st && (
                                <p
                                  className="text-xs font-bold"
                                  style={
                                    st.urgent
                                      ? { color: "var(--red)" }
                                      : { color: "var(--dim)" }
                                  }
                                >
                                  {st.label}
                                </p>
                              )}
                              {c.notes && (
                                <p className="text-[var(--dim)]">{c.notes}</p>
                              )}
                            </div>
                            <StaffDeleteButton
                              label={`Delete the ${c.name} certification for ${emp.name}`}
                              confirmKey={`cert:${c.id}`}
                              armedKey={confirmKey}
                              onArm={setConfirmKey}
                              onDelete={() => deleteCert.mutate(c.id)}
                              pending={deleteCert.isPending}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {certFormFor === emp.id && (
                    <form
                      aria-label={`Add a certification for ${emp.name}`}
                      className="mt-2 rounded-2xl p-3"
                      style={{ backgroundColor: "var(--surface-alt)" }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!certForm.name.trim()) {
                          setCertError("Name the certification.");
                          return;
                        }
                        saveCert.mutate(emp.id);
                      }}
                    >
                      <label className={labelClass} htmlFor={`cert-name-${emp.id}`}>
                        Certification
                      </label>
                      <input
                        {...FIELDS.saveBitCertification.name}
                        id={`cert-name-${emp.id}`}
                        value={certForm.name}
                        onChange={(e) => setCertForm({ ...certForm, name: e.target.value })}
                        placeholder="e.g. Food Handler, First Aid, Smart Serve"
                        className={inputClass}
                        style={inputStyle}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className={labelClass} htmlFor={`cert-issued-${emp.id}`}>
                            Issued (optional)
                          </label>
                          <input
                            {...FIELDS.saveBitCertification.issuedDate}
                            id={`cert-issued-${emp.id}`}
                            type="date"
                            value={certForm.issuedDate}
                            onChange={(e) => setCertForm({ ...certForm, issuedDate: e.target.value })}
                            className={inputClass}
                            style={inputStyle}
                          />
                        </div>
                        <div>
                          <label className={labelClass} htmlFor={`cert-expiry-${emp.id}`}>
                            Expires (optional)
                          </label>
                          <input
                            {...FIELDS.saveBitCertification.expiryDate}
                            id={`cert-expiry-${emp.id}`}
                            type="date"
                            value={certForm.expiryDate}
                            onChange={(e) => setCertForm({ ...certForm, expiryDate: e.target.value })}
                            className={inputClass}
                            style={inputStyle}
                          />
                        </div>
                      </div>
                      <label className={labelClass} htmlFor={`cert-notes-${emp.id}`}>
                        Notes (optional)
                      </label>
                      <input
                        {...FIELDS.saveBitCertification.notes}
                        id={`cert-notes-${emp.id}`}
                        value={certForm.notes}
                        onChange={(e) => setCertForm({ ...certForm, notes: e.target.value })}
                        className={inputClass}
                        style={inputStyle}
                      />
                      {certError && (
                        <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
                          {certError}
                        </p>
                      )}
                      <button
                        type="submit"
                        disabled={saveCert.isPending}
                        className="mt-3 w-full rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60"
                        style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                      >
                        {saveCert.isPending ? "Saving…" : "Add certification"}
                      </button>
                    </form>
                  )}
                  {certFormFor !== emp.id && certError && (
                    <p role="alert" className="mt-1 text-sm font-semibold text-[var(--red)]">
                      {certError}
                    </p>
                  )}
                </div>
              </section>
            );
          })}
        </>
      )}

      {data && view === "timeoff" && (
        <>
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-base font-bold">Time off</h4>
            <button
              type="button"
              onClick={() => {
                if (timeOffFormOpen && editingTimeOffId == null) {
                  setTimeOffFormOpen(false);
                } else {
                  setEditingTimeOffId(null);
                  setTimeOffError(null);
                  setTimeOffForm({
                    ...emptyTimeOffForm,
                    employeeKey:
                      employees.length > 0 ? String(employees[0]?.id ?? "") : "",
                  });
                  setTimeOffFormOpen(true);
                }
              }}
              className="shrink-0 rounded-full px-4 py-2 text-sm font-bold"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            >
              {timeOffFormOpen && editingTimeOffId == null ? "Close" : "Add time off"}
            </button>
          </div>
          <p className="text-sm text-[var(--dim)]">
            Dated time off sits on top of the weekly availability pattern —
            shifts inside these dates are flagged, and the person drops out of
            cover suggestions for those days.
          </p>

          {timeOffFormOpen && (
            <form
              aria-label={editingTimeOffId == null ? "Add time off" : "Edit time off"}
              className="rounded-3xl border p-4"
              style={sectionStyle}
              onSubmit={(e) => {
                e.preventDefault();
                submitTimeOff();
              }}
            >
              <h4 className="text-base font-bold">
                {editingTimeOffId == null ? "Add time off" : "Edit time off"}
              </h4>
              <label className={labelClass} htmlFor="off-employee">
                Employee
              </label>
              <select
                id="off-employee"
                value={timeOffForm.employeeKey}
                onChange={(e) => setTimeOffForm({ ...timeOffForm, employeeKey: e.target.value })}
                className={inputClass}
                style={inputStyle}
              >
                <option value="">Pick an employee…</option>
                {employees.map((e) => (
                  <option key={e.id} value={String(e.id)}>
                    {e.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelClass} htmlFor="off-start">
                    From
                  </label>
                  <input
                    {...FIELDS.saveBitTimeOff.startDate}
                    id="off-start"
                    type="date"
                    value={timeOffForm.startDate}
                    onChange={(e) => setTimeOffForm({ ...timeOffForm, startDate: e.target.value })}
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="off-end">
                    To
                  </label>
                  <input
                    {...FIELDS.saveBitTimeOff.endDate}
                    id="off-end"
                    type="date"
                    value={timeOffForm.endDate}
                    onChange={(e) => setTimeOffForm({ ...timeOffForm, endDate: e.target.value })}
                    className={inputClass}
                    style={inputStyle}
                  />
                </div>
              </div>
              <label className={labelClass} htmlFor="off-reason">
                Reason (optional)
              </label>
              <input
                {...FIELDS.saveBitTimeOff.reason}
                id="off-reason"
                value={timeOffForm.reason}
                onChange={(e) => setTimeOffForm({ ...timeOffForm, reason: e.target.value })}
                placeholder="e.g. Vacation, Appointment, Exam week"
                className={inputClass}
                style={inputStyle}
              />
              <label className={labelClass} htmlFor="off-notes">
                Notes (optional)
              </label>
              <input
                {...FIELDS.saveBitTimeOff.notes}
                id="off-notes"
                value={timeOffForm.notes}
                onChange={(e) => setTimeOffForm({ ...timeOffForm, notes: e.target.value })}
                className={inputClass}
                style={inputStyle}
              />
              {timeOffError && (
                <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
                  {timeOffError}
                </p>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  type="submit"
                  disabled={saveTimeOff.isPending}
                  className="flex-1 rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                >
                  {saveTimeOff.isPending
                    ? "Saving…"
                    : editingTimeOffId == null
                      ? "Add time off"
                      : "Save time off"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTimeOffFormOpen(false);
                    setEditingTimeOffId(null);
                  }}
                  className="rounded-full px-4 py-2.5 text-sm font-bold"
                  style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          {!timeOffFormOpen && timeOffError && (
            <p role="alert" className="text-sm font-semibold text-[var(--red)]">
              {timeOffError}
            </p>
          )}

          {timeOff.length === 0 && !timeOffFormOpen ? (
            <div className="rounded-3xl border p-4 text-center" style={sectionStyle}>
              <p className="text-base font-bold">No time off booked</p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                When someone books days off, add them here so the schedule
                works around them.
              </p>
            </div>
          ) : (
            <section
              aria-label="Time off on record"
              className="rounded-3xl border p-4"
              style={sectionStyle}
            >
              <ul className="flex flex-col">
                {timeOff.map((t) => {
                  const past = t.endDate < today;
                  const current =
                    !past && t.startDate <= today && t.status === "approved";
                  return (
                    <li
                      key={t.id}
                      className="border-b py-2.5 last:border-b-0"
                      style={{ borderColor: "var(--border)", ...(past || t.status === "declined" ? { opacity: 0.6 } : {}) }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold">
                            {t.employeeName}
                            {t.status === "requested" && (
                              <span
                                className="ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold"
                                style={{ backgroundColor: "var(--amber-soft)", color: "var(--amber)" }}
                              >
                                Requested — waiting
                              </span>
                            )}
                            {t.status === "declined" && (
                              <span
                                className="ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold"
                                style={{ backgroundColor: "var(--red-soft)", color: "var(--red)" }}
                              >
                                Declined
                              </span>
                            )}
                            {current && (
                              <span
                                className="ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold"
                                style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                              >
                                Away now
                              </span>
                            )}
                            {past && t.status === "approved" && (
                              <span className="ml-2 text-[11px] font-bold text-[var(--dim)]">
                                Past
                              </span>
                            )}
                          </p>
                          <p className="text-sm text-[var(--dim)]">
                            {fmtDateShort(t.startDate)}
                            {t.endDate !== t.startDate
                              ? ` – ${fmtDateShort(t.endDate)}`
                              : ""}
                            {t.reason ? ` · ${t.reason}` : ""}
                          </p>
                          {t.notes && <p className="mt-0.5 text-sm">{t.notes}</p>}
                        </div>
                        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                          {t.status === "requested" && (
                            <>
                              <button
                                type="button"
                                aria-label={`Approve ${t.employeeName}'s time-off request`}
                                disabled={resolveTimeOff.isPending}
                                onClick={() =>
                                  resolveTimeOff.mutate({ id: t.id, decision: "approve" })
                                }
                                className="rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                                style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                aria-label={`Decline ${t.employeeName}'s time-off request`}
                                disabled={resolveTimeOff.isPending}
                                onClick={() =>
                                  resolveTimeOff.mutate({ id: t.id, decision: "decline" })
                                }
                                className="rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                                style={{ backgroundColor: "var(--surface-alt)", color: "var(--red)" }}
                              >
                                Decline
                              </button>
                            </>
                          )}
                          {t.status !== "requested" && (
                          <button
                            type="button"
                            aria-label={`Edit ${t.employeeName}'s time off from ${fmtDateShort(t.startDate)}`}
                            onClick={() => {
                              setEditingTimeOffId(t.id);
                              setTimeOffError(null);
                              setTimeOffForm({
                                employeeKey: String(t.employeeId),
                                startDate: t.startDate,
                                endDate: t.endDate,
                                reason: t.reason ?? "",
                                notes: t.notes ?? "",
                              });
                              setTimeOffFormOpen(true);
                            }}
                            className="rounded-full px-3 py-1.5 text-xs font-bold"
                            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                          >
                            Edit
                          </button>
                          )}
                          <StaffDeleteButton
                            label={`Delete ${t.employeeName}'s time off from ${fmtDateShort(t.startDate)}`}
                            confirmKey={`off:${t.id}`}
                            armedKey={confirmKey}
                            onArm={setConfirmKey}
                            onDelete={() => deleteTimeOff.mutate(t.id)}
                            pending={deleteTimeOff.isPending}
                          />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {/* Connections (2026-12-11): employee app links, join
          requests, the location's codes, sister locations and
          coverage — the manager half of the employee side. */}
      {data && view === "connect" && (
        <StaffConnectionsPanel
          businessId={businessId}
          businessName={businessName}
          employees={employees}
          timeOff={timeOff}
        />
      )}
    </div>
  );
}
