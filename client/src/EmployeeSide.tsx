// ---- BIT employee side (Derek, 2026-12-11) -----------------
// The bare-bones side a Connected copy of the app opens,
// built into BIT from the approved scheduling sample: just
// Scheduling, Inventory Checks and My Profile — no inventory
// lists, requisitions, suppliers or settings. It renders in
// place of the full BIT tab set whenever this copy acts as a
// Connected account (the Primary vs Connected role). The copy
// links to a real bit_employees row two ways: a personal
// invite code from the manager (connects at once), or the
// location's join code (a request the manager approves first).
// Everything reads and writes the real BIT staff tables —
// shifts, the dated 8-week availability book, time-off
// requests, coverage offers — so what an employee saves here
// is what the manager sees in Staff & Scheduling.

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { api, type ApiResponse } from "./api";
import type { Actions } from "../../server/src/actions";
import { todayKeyInZone } from "./dateFormat";
import { RoundsTab } from "./BitApp";
import { DeferredHelpChat } from "./DeferredHelpChat";

const FIELDS = actionFields<typeof Actions>();

type BitState = ApiResponse<typeof api, "getBitState">;
type BitBusiness = NonNullable<BitState["business"]>;
type MeData = ApiResponse<typeof api, "getBitEmployeeMe">;
type StaffData = ApiResponse<typeof api, "getBitStaff">;
type StaffEmployee = StaffData["employees"][number];
type ConnData = ApiResponse<typeof api, "getBitConnections">;
type CoverageRow = ConnData["coverage"][number];
type ChatData = ApiResponse<typeof api, "getBitEmployeeChat">;
type ProposalRow = NonNullable<ChatData["thread"]>["proposals"][number];
type AvailDay = { am: boolean; mid: boolean; eve: boolean };

const AVAIL_WEEKS = 8;
const PARTS: { key: keyof AvailDay; label: string }[] = [
  { key: "am", label: "Morning" },
  { key: "mid", label: "Midday" },
  { key: "eve", label: "Evening" },
];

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
const primaryBtn =
  "rounded-full px-4 py-2 text-sm font-bold disabled:opacity-60";
const smallBtn =
  "rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-60";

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
function mondayOf(key: string): string {
  const d = parseKey(key);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  return addDaysKey(key, -sinceMonday);
}
function fmtDay(key: string): string {
  return parseKey(key).toLocaleDateString("en-CA", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
function fmtDayFull(key: string): string {
  return parseKey(key).toLocaleDateString("en-CA", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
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
function fmtHours(h: number): string {
  return `${Math.round(h * 10) / 10}h`;
}
function fmtStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-CA", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// ---- The Build 1 confirmation window (Mark feedback,
// 2026-12-12) -------------------------------------------------
// Before a swap or coverage acceptance takes effect, this
// window states the commitment plainly — who is taking the
// shift, which shift, which location, date and start–end
// times — and nothing happens until the employee taps the
// explicit confirm action. No manager approval is involved:
// confirming IS the acceptance, and it is logged with a
// timestamp the employee and the manager both see.
function ShiftConfirmModal({
  employeeName,
  locationName,
  date,
  startTime,
  endTime,
  role,
  contextLine,
  pending,
  onConfirm,
  onCancel,
}: {
  employeeName: string;
  locationName: string;
  date: string;
  startTime: string;
  endTime: string;
  role: string;
  contextLine: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirm this shift"
      className="fixed inset-0 z-50 flex items-end justify-center p-3 pb-safe sm:items-center"
      style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-3xl border p-4"
        style={sectionStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-bold">Confirm this shift</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">{contextLine}</p>
        <dl className="mt-3 flex flex-col gap-1.5 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="font-semibold text-[var(--dim)]">Who</dt>
            <dd className="text-right font-bold">{employeeName} (you)</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-semibold text-[var(--dim)]">Shift</dt>
            <dd className="text-right font-bold">
              {fmtDayFull(date)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-semibold text-[var(--dim)]">Time</dt>
            <dd className="text-right font-bold">
              {fmtTime(startTime)} – {fmtTime(endTime)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-semibold text-[var(--dim)]">Location</dt>
            <dd className="text-right font-bold">{locationName}</dd>
          </div>
          {role && (
            <div className="flex justify-between gap-3">
              <dt className="font-semibold text-[var(--dim)]">Role</dt>
              <dd className="text-right font-bold">{role}</dd>
            </div>
          )}
        </dl>
        <p className="mt-3 text-sm text-[var(--dim)]">
          Confirming records your commitment with a timestamp — you and
          your manager can both see it. There&rsquo;s no separate manager
          approval: your confirmation is the agreement.
        </p>
        <div className="mt-3 flex flex-col gap-2">
          <button
            type="button"
            className={primaryBtn}
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
              minHeight: 44,
            }}
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? "Confirming…" : "I confirm I'll work this shift"}
          </button>
          <button
            type="button"
            className={primaryBtn}
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
              minHeight: 44,
            }}
            disabled={pending}
            onClick={onCancel}
          >
            Go back
          </button>
        </div>
      </div>
    </div>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + last).toUpperCase();
}
function blankWeek(): AvailDay[] {
  return Array.from({ length: 7 }, () => ({ am: false, mid: false, eve: false }));
}
function cloneDays(days: AvailDay[]): AvailDay[] {
  return days.map((d) => ({ ...d }));
}

function Chip({
  tone,
  children,
}: {
  tone: "ok" | "wait" | "off" | "bad" | "info";
  children: string;
}) {
  const styles: Record<string, { backgroundColor: string; color: string }> = {
    ok: { backgroundColor: "var(--accent-soft)", color: "var(--accent)" },
    wait: { backgroundColor: "var(--amber-soft)", color: "var(--amber)" },
    off: { backgroundColor: "var(--surface-alt)", color: "var(--dim)" },
    bad: { backgroundColor: "var(--red-soft)", color: "var(--red)" },
    info: { backgroundColor: "var(--surface-alt)", color: "var(--text)" },
  };
  return (
    <span
      className="inline-block rounded-full px-2 py-0.5 text-[11px] font-bold align-middle"
      style={styles[tone]}
    >
      {children}
    </span>
  );
}

// ---- The gate: connect / waiting / shell --------------------

export function BitEmployeeGate({
  business,
  bitData,
}: {
  business: BitBusiness | null;
  bitData: BitState | null;
}) {
  const queryClient = useQueryClient();
  const meQuery = useQuery({
    queryKey: ["bit-employee-me"],
    queryFn: async () => await api.getBitEmployeeMe({}),
  });
  const me = meQuery.data;
  const invalidateMe = () => {
    void queryClient.invalidateQueries({ queryKey: ["bit-employee-me"] });
    void queryClient.invalidateQueries({ queryKey: ["account-settings"] });
    void queryClient.invalidateQueries({ queryKey: ["bit"] });
    void queryClient.invalidateQueries({ queryKey: ["bit-staff"] });
  };

  if (meQuery.isPending || !me) {
    return (
      <p className="pt-6 text-center text-sm text-[var(--dim)]">
        Loading your employee side…
      </p>
    );
  }
  if (me.linked) {
    if (!business || business.id !== me.linked.businessId || !bitData) {
      return (
        <p className="pt-6 text-center text-sm text-[var(--dim)]">
          Loading {me.linked.businessName}…
        </p>
      );
    }
    return (
      <EmployeeShell me={me} business={business} bitData={bitData} />
    );
  }
  if (me.pending) {
    return (
      <div className="mx-auto max-w-xl pt-4">
        <section
          aria-label="Join request waiting"
          className="rounded-3xl border p-4"
          style={sectionStyle}
        >
          <h3 className="text-base font-bold">
            Request sent to {me.pending.businessName}
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Their manager approves join requests. Once they approve, this
            side opens on your schedule, your checks and your profile —
            nothing else. If this was a mistake, you can cancel the request.
          </p>
          <button
            type="button"
            className={`${smallBtn} mt-3`}
            style={{ backgroundColor: "var(--surface-alt)", color: "var(--red)" }}
            onClick={() =>
              void api
                .leaveBitLocation({ businessId: me.pending?.businessId ?? 0 })
                .then(() => invalidateMe())
            }
          >
            Cancel request
          </button>
        </section>
      </div>
    );
  }
  return <EmployeeConnect me={me} onChanged={invalidateMe} />;
}

// ---- Connect screen ------------------------------------------

function EmployeeConnect({
  me,
  onChanged,
}: {
  me: MeData;
  onChanged: () => void;
}) {
  const [inviteCode, setInviteCode] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [joinName, setJoinName] = useState("");
  const [joinContact, setJoinContact] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const joinInvite = useMutation({
    mutationFn: async (code: string) => await api.joinBitByInviteCode({ code }),
    onSuccess: (res) => {
      if (res.ok) {
        setError(null);
        setNotice(
          `You're connected to ${res.businessName ?? "your location"} as ${res.employeeName ?? "yourself"}.`,
        );
        onChanged();
      } else {
        setNotice(null);
        setError(res.error ?? "That code didn't work. Try again.");
      }
    },
    onError: () => setError("That code didn't work. Try again."),
  });
  const joinLocation = useMutation({
    mutationFn: async () =>
      await api.joinBitByLocationCode({
        code: joinCode.trim(),
        name: joinName.trim(),
        email: joinContact.includes("@") ? joinContact.trim() : null,
        phone: joinContact && !joinContact.includes("@") ? joinContact.trim() : null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setError(null);
        setNotice(
          `Request sent to ${res.businessName ?? "that location"} — their manager approves it before your side opens there.`,
        );
        onChanged();
      } else {
        setNotice(null);
        setError(res.error ?? "That code didn't work. Try again.");
      }
    },
    onError: () => setError("That code didn't work. Try again."),
  });

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-3 pt-4">
      <p className="text-sm text-[var(--dim)]">
        This copy of BIT is acting as a Connected account — the employee
        side. Connect it to your workplace and you&rsquo;ll see just your
        schedule, the inventory checks, and your own profile.
      </p>
      {notice && (
        <p
          role="status"
          className="rounded-2xl border px-3 py-2 text-sm font-semibold"
          style={{ borderColor: "var(--accent)", backgroundColor: "var(--accent-soft)" }}
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-2xl border px-3 py-2 text-sm font-semibold text-[var(--red)]"
          style={{ borderColor: "var(--red)", backgroundColor: "var(--red-soft)" }}
        >
          {error}
        </p>
      )}
      {me.locations.length > 0 && (
        <section
          aria-label="Your connections"
          className="rounded-3xl border p-4"
          style={sectionStyle}
        >
          <h3 className="text-base font-bold">Your connections</h3>
          <ul className="mt-1 flex flex-col">
            {me.locations.map((l) => (
              <li
                key={`${l.businessId}-${l.employeeId}`}
                className="flex items-center justify-between gap-2 border-b py-2 last:border-b-0"
                style={{ borderColor: "var(--border)" }}
              >
                <span className="text-sm font-semibold">{l.businessName}</span>
                {l.status === "connected" ? (
                  <Chip tone="ok">Connected</Chip>
                ) : l.status === "invited" ? (
                  <Chip tone="wait">Invited — use your invite code</Chip>
                ) : (
                  <Chip tone="wait">Request waiting</Chip>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section
        aria-label="Connect with an invite code"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <h3 className="text-base font-bold">I have an invite code</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          Your manager sent you a personal code. Enter it and you&rsquo;re
          connected right away — no shared password.
        </p>
        <form
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!inviteCode.trim()) {
              setError("Enter your invite code.");
              return;
            }
            setError(null);
            joinInvite.mutate(inviteCode.trim());
          }}
        >
          <input
            {...FIELDS.joinBitByInviteCode.code}
            aria-label="Invite code"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            placeholder="Invite code, e.g. 4821-PN"
            autoComplete="off"
            className="min-w-44 flex-1 rounded-lg border px-2.5 py-2 text-sm"
            style={inputStyle}
          />
          <button
            type="submit"
            className={primaryBtn}
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            disabled={joinInvite.isPending}
          >
            {joinInvite.isPending ? "Connecting…" : "Connect"}
          </button>
        </form>
      </section>
      <section
        aria-label="Ask to join with a location join code"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <h3 className="text-base font-bold">I have a location join code</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          Enter the location&rsquo;s join code and your name — the manager
          approves your request before you see anything there.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!joinCode.trim() || !joinName.trim()) {
              setError("Add the join code and your name.");
              return;
            }
            setError(null);
            joinLocation.mutate();
          }}
        >
          <label className={labelClass} htmlFor="join-code">
            Join code
          </label>
          <input
            {...FIELDS.joinBitByLocationCode.code}
            id="join-code"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="Join code, e.g. ERS-4821"
            autoComplete="off"
            className={inputClass}
            style={inputStyle}
          />
          <label className={labelClass} htmlFor="join-name">
            Your name
          </label>
          <input
            {...FIELDS.joinBitByLocationCode.name}
            id="join-name"
            value={joinName}
            onChange={(e) => setJoinName(e.target.value)}
            autoComplete="name"
            className={inputClass}
            style={inputStyle}
          />
          <label className={labelClass} htmlFor="join-contact">
            Email or phone (optional)
          </label>
          <input
            {...FIELDS.joinBitByLocationCode.email}
            id="join-contact"
            value={joinContact}
            onChange={(e) => setJoinContact(e.target.value)}
            autoComplete="email"
            className={inputClass}
            style={inputStyle}
          />
          <button
            type="submit"
            className={`${primaryBtn} mt-3`}
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            disabled={joinLocation.isPending}
          >
            {joinLocation.isPending ? "Sending…" : "Ask to join"}
          </button>
        </form>
      </section>
      <p className="text-sm text-[var(--dim)]">
        Not an employee here? Whoever runs this copy can switch it back to
        the Primary user in Settings — the gear at the top — under
        Accessibility.
      </p>
    </div>
  );
}

// ---- The shell: Scheduling / Inventory Checks / My Profile ---

function EmployeeShell({
  me,
  business,
  bitData,
}: {
  me: MeData;
  business: BitBusiness;
  bitData: BitState;
}) {
  const [tab, setTab] = useState<
    "scheduling" | "messages" | "checks" | "profile"
  >("scheduling");
  const linked = me.linked;
  if (!linked) return null;
  return (
    <div className="pt-2">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold"
          style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
        >
          {initials(linked.employeeName)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-base font-bold">{linked.employeeName}</p>
          <p className="truncate text-sm text-[var(--dim)]">
            {business.name} · connected through this location&rsquo;s BIT
          </p>
        </div>
      </div>
      <p className="mt-2 text-sm text-[var(--dim)]">
        The employee side is deliberately bare-bones: just Scheduling,
        Messages, Inventory Checks, and your own profile.
      </p>
      <div
        role="tablist"
        aria-label="Employee sections"
        className="mt-3 flex gap-1 overflow-x-auto border-b-2"
        style={{ borderColor: "var(--border)" }}
      >
        {(
          [
            { id: "scheduling", label: "Scheduling" },
            { id: "messages", label: "Messages" },
            { id: "checks", label: "Inventory Checks" },
            { id: "profile", label: "My Profile" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className="-mb-0.5 whitespace-nowrap px-3.5 py-2.5 text-[15px] font-semibold"
            style={{
              color: tab === t.id ? "var(--accent)" : "var(--dim)",
              borderBottom:
                tab === t.id
                  ? "3px solid var(--accent)"
                  : "3px solid transparent",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "scheduling" && (
        <EmployeeScheduling
          businessId={business.id}
          businessName={business.name}
          employeeId={linked.employeeId}
          employeeName={linked.employeeName}
        />
      )}
      {tab === "messages" && (
        <EmployeeMessages
          businessId={business.id}
          businessName={business.name}
          employeeId={linked.employeeId}
          employeeName={linked.employeeName}
        />
      )}
      {tab === "checks" && (
        <div className="pt-3">
          <RoundsTab
            business={business}
            items={bitData.items}
            manifestItems={bitData.manifestItems}
            rounds={bitData.rounds}
            resubmittedLines={bitData.resubmittedLines}
            draftExtras={bitData.draftExtras}
            requisition={bitData.requisition}
            requisitionHistory={bitData.requisitionHistory}
            productionLog={bitData.productionLog}
            enterDayRequest={null}
          />
        </div>
      )}
      {tab === "profile" && (
        <EmployeeProfile
          me={me}
          businessId={business.id}
          employeeId={linked.employeeId}
        />
      )}
      {/* The Help chatbot rides over the employee side too —
          it serves both roles, and a connected employee is who
          it was built to support. */}
      <DeferredHelpChat businessId={business.id} businessName={business.name} />
    </div>
  );
}

// ---- Scheduling pane -----------------------------------------

function EmployeeScheduling({
  businessId,
  businessName,
  employeeId,
  employeeName,
}: {
  businessId: number;
  businessName: string;
  employeeId: number;
  employeeName: string;
}) {
  const queryClient = useQueryClient();
  const firstWeekStart = useMemo(() => mondayOf(todayKeyInZone()), []);
  const lastWeekStart = addDaysKey(firstWeekStart, (AVAIL_WEEKS - 1) * 7);
  const staffQuery = useQuery({
    queryKey: ["bit-staff", businessId],
    queryFn: async () => await api.getBitStaff({ businessId }),
  });
  const connQuery = useQuery({
    queryKey: ["bit-connections", businessId, firstWeekStart],
    queryFn: async () =>
      await api.getBitConnections({ businessId, firstWeekStart }),
  });
  const bookQuery = useQuery({
    queryKey: ["bit-availability-book", businessId, employeeId, firstWeekStart],
    queryFn: async () =>
      await api.getBitAvailabilityBook({
        businessId,
        employeeId,
        firstWeekStart,
      }),
  });
  const staff = staffQuery.data;
  const me = staff?.employees.find((e) => e.id === employeeId);
  const myShifts = useMemo(
    () => (staff?.shifts ?? []).filter((s) => s.employeeId === employeeId),
    [staff, employeeId],
  );
  const myTimeOff = useMemo(
    () => (staff?.timeOff ?? []).filter((t) => t.employeeId === employeeId),
    [staff, employeeId],
  );
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["bit-staff"] });
    void queryClient.invalidateQueries({ queryKey: ["bit-connections"] });
    void queryClient.invalidateQueries({
      queryKey: ["bit-availability-book"],
    });
  };
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = (msg: string) => (res: { ok: boolean; error: string | null }) => {
    if (res.ok) {
      setError(null);
      setNotice(msg);
      invalidate();
    } else {
      setNotice(null);
      setError(res.error ?? "That didn't go through. Try again.");
    }
  };
  const failed = () => {
    setNotice(null);
    setError("That didn't go through. Try again.");
  };

  // -- shifts week paging --
  const [shiftWeek, setShiftWeek] = useState(0);
  const shiftWeekStart = addDaysKey(firstWeekStart, shiftWeek * 7);
  const shiftWeekEnd = addDaysKey(shiftWeekStart, 6);
  const weekShifts = myShifts.filter(
    (s) => s.date >= shiftWeekStart && s.date <= shiftWeekEnd,
  );
  const weekHours = weekShifts.reduce((sum, s) => sum + shiftHours(s), 0);
  const weekOff = myTimeOff.filter(
    (t) =>
      t.status === "approved" &&
      t.startDate <= shiftWeekEnd &&
      t.endDate >= shiftWeekStart,
  );

  // -- coverage offers --
  const offers = (connQuery.data?.coverage ?? []).filter(
    (c) =>
      c.direction === "incoming" &&
      c.offeredEmployeeId === employeeId &&
      c.status === "offered",
  );
  const covering = (connQuery.data?.coverage ?? []).filter(
    (c) =>
      c.direction === "incoming" &&
      c.offeredEmployeeId === employeeId &&
      c.status === "covered",
  );
  // Build 1: accepting a coverage offer goes through the
  // confirmation window first — the acceptance only takes
  // effect (and is only logged) when the employee confirms.
  const [confirmingCov, setConfirmingCov] = useState<CoverageRow | null>(
    null,
  );
  const respondCoverage = useMutation({
    mutationFn: async (input: {
      coverageId: number;
      decision: "accept" | "decline";
    }) => await api.respondBitCoverage(input),
    onSuccess: (res, input) => {
      setConfirmingCov(null);
      done(
        input.decision === "accept"
          ? "Confirmed — your commitment is on record with its timestamp, and the other location and your manager can both see you're covering."
          : "Declined — your manager will see it and can offer someone else.",
      )(res);
    },
    onError: failed,
  });
  const myConfirmations = (connQuery.data?.confirmations ?? []).filter(
    (c) => c.employeeId === employeeId,
  );

  // -- availability book draft --
  const [draft, setDraft] = useState<(AvailDay[] | null)[] | null>(null);
  const dirtyRef = useRef(false);
  useEffect(() => {
    if (!bookQuery.data) return;
    if (dirtyRef.current) return;
    setDraft(bookQuery.data.weeks.map((w) => (w.days ? cloneDays(w.days) : null)));
  }, [bookQuery.data]);
  const [availWeek, setAvailWeek] = useState(0);
  const [availNote, setAvailNote] = useState<string | null>(null);
  const saveBook = useMutation({
    mutationFn: async () =>
      await api.saveBitAvailabilityBook({
        businessId,
        employeeId,
        weeks: (draft ?? []).map((days, i) => ({
          weekStart: addDaysKey(firstWeekStart, i * 7),
          days: days ?? blankWeek(),
        })),
      }),
    onSuccess: (res) => {
      if (res.ok) {
        dirtyRef.current = false;
        setAvailNote("Saved — your manager sees it on the staff list now.");
        invalidate();
      } else {
        setAvailNote(null);
        setError(res.error ?? "Your availability couldn't be saved.");
      }
    },
    onError: () => setError("Your availability couldn't be saved. Try again."),
  });
  const draftWeek = draft?.[availWeek] ?? null;
  const weekIsSet = draftWeek != null && draftWeek.some((d) => d.am || d.mid || d.eve);
  const togglePart = (dayIdx: number, key: keyof AvailDay) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = prev.map((w, i) =>
        i === availWeek ? cloneDays(w ?? blankWeek()) : w,
      );
      const wk = next[availWeek];
      if (wk && wk[dayIdx]) {
        wk[dayIdx] = { ...wk[dayIdx], [key]: !wk[dayIdx][key] };
      }
      return next;
    });
    dirtyRef.current = true;
    setAvailNote("Unsaved changes");
  };

  // -- time off --
  const [toDay, setToDay] = useState(firstWeekStart);
  const [toNote, setToNote] = useState("");
  const requestOff = useMutation({
    mutationFn: async () =>
      await api.requestBitTimeOff({
        businessId,
        date: toDay,
        note: toNote.trim() ? toNote.trim() : null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setToNote("");
        done("Request sent — it shows as waiting on your manager's side.")(res);
      } else {
        setNotice(null);
        setError(res.error ?? "That request couldn't be sent.");
      }
    },
    onError: () => setError("That request couldn't be sent. Try again."),
  });

  return (
    <div className="flex flex-col gap-3 pt-3">
      {notice && (
        <p
          role="status"
          className="rounded-2xl border px-3 py-2 text-sm font-semibold"
          style={{ borderColor: "var(--accent)", backgroundColor: "var(--accent-soft)" }}
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-2xl border px-3 py-2 text-sm font-semibold text-[var(--red)]"
          style={{ borderColor: "var(--red)", backgroundColor: "var(--red-soft)" }}
        >
          {error}
        </p>
      )}

      {/* Coverage offers from a sister location */}
      {offers.map((c) => (
        <section
          key={c.id}
          aria-label={`Coverage request from ${c.otherBusinessName}`}
          className="rounded-3xl border p-4"
          style={{ borderColor: "var(--accent)", backgroundColor: "var(--accent-soft)" }}
        >
          <h3 className="text-base font-bold">
            Coverage request from {c.otherBusinessName} (sister location)
          </h3>
          <p className="mt-1 text-sm">
            Your manager offered you for a{c.role ? ` ${c.role}` : ""} shift:{" "}
            {fmtDayFull(c.date)}, {fmtTime(c.startTime)} – {fmtTime(c.endTime)}.
            It counts toward your hours here.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className={primaryBtn}
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
              disabled={respondCoverage.isPending}
              onClick={() => setConfirmingCov(c)}
            >
              Accept shift
            </button>
            <button
              type="button"
              className={primaryBtn}
              style={{ backgroundColor: "var(--surface)", color: "var(--text)" }}
              disabled={respondCoverage.isPending}
              onClick={() =>
                respondCoverage.mutate({ coverageId: c.id, decision: "decline" })
              }
            >
              Decline
            </button>
          </div>
        </section>
      ))}
      {covering.map((c) => (
        <section
          key={c.id}
          aria-label={`Covering at ${c.otherBusinessName}`}
          className="rounded-3xl border p-4"
          style={sectionStyle}
        >
          <h3 className="text-base font-bold">
            You&rsquo;re covering at {c.otherBusinessName}
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {fmtDayFull(c.date)}, {fmtTime(c.startTime)} – {fmtTime(c.endTime)}
            {c.role ? ` · ${c.role}` : ""}
          </p>
          {c.confirmedAt && (
            <p className="mt-1 text-sm font-semibold text-[var(--accent)]">
              ✓ You confirmed this shift on {fmtStamp(c.confirmedAt)} —
              it&rsquo;s on record for you and your manager.
            </p>
          )}
        </section>
      ))}
      {confirmingCov && (
        <ShiftConfirmModal
          employeeName={employeeName}
          locationName={confirmingCov.otherBusinessName}
          date={confirmingCov.date}
          startTime={confirmingCov.startTime}
          endTime={confirmingCov.endTime}
          role={confirmingCov.role}
          contextLine={`${confirmingCov.otherBusinessName} (sister location) asked ${businessName} for cover, and your manager offered it to you.`}
          pending={respondCoverage.isPending}
          onCancel={() => setConfirmingCov(null)}
          onConfirm={() =>
            respondCoverage.mutate({
              coverageId: confirmingCov.id,
              decision: "accept",
            })
          }
        />
      )}
      {myConfirmations.length > 0 && (
        <section
          aria-label="My confirmed commitments"
          className="rounded-3xl border p-4"
          style={sectionStyle}
        >
          <h3 className="text-base font-bold">My confirmed commitments</h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            Every shift you&rsquo;ve confirmed, with when you confirmed
            it — the same record your manager sees.
          </p>
          {myConfirmations.map((c) => (
            <div
              key={c.id}
              className="border-t py-2.5 first:border-t-0"
              style={{ borderColor: "var(--border)" }}
            >
              <p className="text-sm font-bold">
                {fmtDayFull(c.date)}, {fmtTime(c.startTime)} –{" "}
                {fmtTime(c.endTime)}
                {c.role ? ` · ${c.role}` : ""}
              </p>
              <p className="text-sm text-[var(--dim)]">
                At {c.locationBusinessName} · confirmed{" "}
                {fmtStamp(c.confirmedAt)}
              </p>
            </div>
          ))}
        </section>
      )}

      {/* My shifts */}
      <section
        aria-label="My shifts"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold">
            My shifts — week of {fmtDay(shiftWeekStart)}
          </h3>
          <Chip tone="info">{`${fmtHours(weekHours)} scheduled${me?.maxWeeklyHours != null ? ` · max ${me.maxWeeklyHours}h` : ""}`}</Chip>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            className={smallBtn}
            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
            disabled={shiftWeek === 0}
            onClick={() => setShiftWeek((w) => Math.max(0, w - 1))}
          >
            ‹ Earlier
          </button>
          <span className="text-sm text-[var(--dim)]">
            {fmtDay(shiftWeekStart)} – {fmtDay(shiftWeekEnd)}
          </span>
          <button
            type="button"
            className={smallBtn}
            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
            disabled={shiftWeek === AVAIL_WEEKS - 1}
            onClick={() => setShiftWeek((w) => Math.min(AVAIL_WEEKS - 1, w + 1))}
          >
            Later ›
          </button>
        </div>
        {weekShifts.length === 0 && weekOff.length === 0 && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            No shifts scheduled this week yet.
          </p>
        )}
        {weekShifts.map((s) => (
          <div
            key={s.id}
            className="flex flex-wrap items-start justify-between gap-2 border-t py-2.5 first:border-t-0"
            style={{ borderColor: "var(--border)" }}
          >
            <div>
              <p className="text-sm font-bold">{fmtDayFull(s.date)}</p>
              <p className="text-sm text-[var(--dim)]">
                {s.role ? `${s.role} · ` : ""}
                {businessName}
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold">
                {fmtTime(s.startTime)} – {fmtTime(s.endTime)}
              </p>
              <p className="text-sm text-[var(--dim)]">{fmtHours(shiftHours(s))}</p>
            </div>
          </div>
        ))}
        {weekOff.map((t) => (
          <div
            key={t.id}
            className="flex flex-wrap items-center justify-between gap-2 border-t py-2.5"
            style={{ borderColor: "var(--border)" }}
          >
            <div>
              <p className="text-sm font-bold">
                {fmtDay(t.startDate)}
                {t.endDate !== t.startDate ? ` – ${fmtDay(t.endDate)}` : ""}
              </p>
              <p className="text-sm text-[var(--dim)]">Time off</p>
            </div>
            <Chip tone="ok">Day off approved</Chip>
          </div>
        ))}
      </section>

      {/* My availability — the 8-week book */}
      <section
        aria-label="My availability"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <h3 className="text-base font-bold">My availability</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          Tap the parts of the day you can work — your manager sees this when
          building the schedule.
        </p>
        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            className={smallBtn}
            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
            disabled={availWeek === 0}
            onClick={() => setAvailWeek((w) => Math.max(0, w - 1))}
          >
            ‹ Earlier
          </button>
          <div className="text-center">
            <p className="text-sm font-bold">
              {fmtDay(addDaysKey(firstWeekStart, availWeek * 7))} –{" "}
              {fmtDay(addDaysKey(firstWeekStart, availWeek * 7 + 6))}
            </p>
            <p className="text-xs text-[var(--dim)]">
              {availWeek === 0
                ? "This week"
                : availWeek === 1
                  ? "Next week"
                  : `Week ${availWeek + 1} of ${AVAIL_WEEKS}`}
            </p>
          </div>
          <button
            type="button"
            className={smallBtn}
            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
            disabled={availWeek === AVAIL_WEEKS - 1}
            onClick={() => setAvailWeek((w) => Math.min(AVAIL_WEEKS - 1, w + 1))}
          >
            Later ›
          </button>
        </div>
        {!weekIsSet && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Nothing set for this week yet — tap the parts of the day you can
            work, or copy the week before. Until you set it, your manager just
            sees &ldquo;not set yet&rdquo; for this week.
          </p>
        )}
        <div className="mt-2 flex flex-col gap-2">
          {Array.from({ length: 7 }, (_, d) => {
            const day = draftWeek?.[d] ?? { am: false, mid: false, eve: false };
            const dayKey = addDaysKey(firstWeekStart, availWeek * 7 + d);
            return (
              <div
                key={dayKey}
                className="grid grid-cols-[86px_1fr_1fr_1fr] items-center gap-2"
              >
                <span className="text-sm font-semibold">{fmtDay(dayKey)}</span>
                {PARTS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    aria-pressed={day[p.key]}
                    aria-label={`${fmtDay(dayKey)} ${p.label} availability`}
                    onClick={() => togglePart(d, p.key)}
                    className="min-h-10 rounded-lg border px-1 py-1.5 text-[13px] font-semibold"
                    style={
                      day[p.key]
                        ? {
                            backgroundColor: "var(--accent-soft)",
                            borderColor: "var(--accent)",
                            color: "var(--accent)",
                          }
                        : {
                            backgroundColor: "var(--surface)",
                            borderColor: "var(--border)",
                            color: "var(--dim)",
                          }
                    }
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={primaryBtn}
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            disabled={saveBook.isPending || !draft}
            onClick={() => saveBook.mutate()}
          >
            {saveBook.isPending ? "Saving…" : "Save availability"}
          </button>
          <button
            type="button"
            className={primaryBtn}
            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
            disabled={availWeek === 0 || !draft}
            onClick={() => {
              setDraft((prev) => {
                if (!prev) return prev;
                const next = [...prev];
                const before = next[availWeek - 1];
                next[availWeek] = before ? cloneDays(before) : blankWeek();
                return next;
              });
              dirtyRef.current = true;
              setAvailNote("Unsaved changes");
            }}
          >
            Copy previous week
          </button>
          {availNote && (
            <span className="text-sm text-[var(--dim)]">{availNote}</span>
          )}
        </div>
        <p className="mt-2 text-sm text-[var(--dim)]">
          You can set availability up to 2 months ahead — through{" "}
          {fmtDay(addDaysKey(lastWeekStart, 6))}. Set only the weeks you want;
          anything you leave blank shows to your manager as &ldquo;not set
          yet&rdquo;, not as time off.
        </p>
      </section>

      {/* Time off */}
      <section
        aria-label="Time off"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <h3 className="text-base font-bold">Time off</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          You can book days up to 2 months ahead — through{" "}
          {fmtDay(addDaysKey(lastWeekStart, 6))}.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            requestOff.mutate();
          }}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="to-day">
                Day
              </label>
              <select
                id="to-day"
                className={inputClass}
                style={inputStyle}
                value={toDay}
                onChange={(e) => setToDay(e.target.value)}
              >
                {Array.from({ length: AVAIL_WEEKS }, (_, w) => (
                  <optgroup
                    key={w}
                    label={`Week of ${fmtDay(addDaysKey(firstWeekStart, w * 7))}`}
                  >
                    {Array.from({ length: 7 }, (_, d) => {
                      const key = addDaysKey(firstWeekStart, w * 7 + d);
                      return (
                        <option key={key} value={key}>
                          {fmtDay(key)}
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="to-note">
                Note for your manager (optional)
              </label>
              <input
                {...FIELDS.requestBitTimeOff.note}
                id="to-note"
                value={toNote}
                onChange={(e) => setToNote(e.target.value)}
                placeholder="e.g. Dentist appointment"
                autoComplete="off"
                className={inputClass}
                style={inputStyle}
              />
            </div>
          </div>
          <button
            type="submit"
            className={`${primaryBtn} mt-3`}
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            disabled={requestOff.isPending}
          >
            {requestOff.isPending ? "Sending…" : "Request day off"}
          </button>
        </form>
        <div className="mt-2">
          {myTimeOff.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">
              You have no time-off requests yet — you can book days up to 2
              months ahead.
            </p>
          ) : (
            [...myTimeOff].reverse().map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-2 border-t py-2.5 first:border-t-0"
                style={{ borderColor: "var(--border)" }}
              >
                <div>
                  <p className="text-sm font-bold">
                    {fmtDay(t.startDate)}
                    {t.endDate !== t.startDate ? ` – ${fmtDay(t.endDate)}` : ""}
                  </p>
                  {t.reason && (
                    <p className="text-sm text-[var(--dim)]">
                      &ldquo;{t.reason}&rdquo;
                    </p>
                  )}
                </div>
                {t.status === "requested" ? (
                  <Chip tone="wait">Waiting on manager</Chip>
                ) : t.status === "approved" ? (
                  <Chip tone="ok">Approved</Chip>
                ) : (
                  <Chip tone="bad">Declined</Chip>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

// ---- Messages pane: employee-to-employee chat (Derek,
// 2026-12-12) ---------------------------------------------------
// A conversation-style text chat between the connected staff of
// this one business — primarily for arranging shift swaps and
// coverage between themselves. A "Propose swap" in the thread
// posts a proposal card; when the other employee confirms it
// through the same Build 1 confirmation window, the arrangement
// leaves chat text and becomes a timestamped commitment (and
// the shift itself changes hands). Chats are private to the two
// employees — the manager sees only the confirmation records,
// never the messages.
function EmployeeMessages({
  businessId,
  businessName,
  employeeId,
  employeeName,
}: {
  businessId: number;
  businessName: string;
  employeeId: number;
  employeeName: string;
}) {
  const queryClient = useQueryClient();
  const [peerId, setPeerId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chatQuery = useQuery({
    queryKey: ["bit-employee-chat", businessId, peerId],
    queryFn: async () =>
      await api.getBitEmployeeChat({
        businessId,
        peerEmployeeId: peerId,
      }),
    refetchInterval: 20000,
  });
  const staffQuery = useQuery({
    queryKey: ["bit-staff", businessId],
    queryFn: async () => await api.getBitStaff({ businessId }),
  });
  const chat = chatQuery.data;
  const thread = chat?.thread ?? null;
  const myShifts = useMemo(
    () =>
      (staffQuery.data?.shifts ?? []).filter(
        (s) => s.employeeId === employeeId,
      ),
    [staffQuery.data, employeeId],
  );
  const invalidate = () => {
    void queryClient.invalidateQueries({
      queryKey: ["bit-employee-chat"],
    });
    void queryClient.invalidateQueries({ queryKey: ["bit-staff"] });
    void queryClient.invalidateQueries({
      queryKey: ["bit-connections"],
    });
  };
  const failed = () => {
    setNotice(null);
    setError("That didn't go through. Try again.");
  };
  const send = useMutation({
    mutationFn: async () =>
      await api.sendBitEmployeeMessage({
        businessId,
        peerEmployeeId: peerId ?? 0,
        body: draft.trim(),
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setDraft("");
        setError(null);
        invalidate();
      } else {
        setError(res.error ?? "That message couldn't be sent.");
      }
    },
    onError: failed,
  });
  // -- propose swap form --
  const [propShiftId, setPropShiftId] = useState("");
  const [propDate, setPropDate] = useState("");
  const [propStart, setPropStart] = useState("12:00");
  const [propEnd, setPropEnd] = useState("18:00");
  const [propRole, setPropRole] = useState("");
  const [propError, setPropError] = useState<string | null>(null);
  const propose = useMutation({
    mutationFn: async () =>
      await api.proposeBitSwap({
        businessId,
        peerEmployeeId: peerId ?? 0,
        shiftId: propShiftId ? Number(propShiftId) : null,
        date: propShiftId ? null : propDate || null,
        startTime: propShiftId ? null : propStart,
        endTime: propShiftId ? null : propEnd,
        role: propRole.trim(),
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setPropError(null);
        setPropShiftId("");
        setNotice(
          "Swap proposed — it takes effect only when they confirm it in the confirmation window.",
        );
        invalidate();
      } else {
        setPropError(res.error ?? "That proposal couldn't be sent.");
      }
    },
    onError: () => setPropError("That proposal couldn't be sent. Try again."),
  });
  // -- respond to a proposal (through the confirmation window) --
  const [confirmingProp, setConfirmingProp] =
    useState<ProposalRow | null>(null);
  const respondProp = useMutation({
    mutationFn: async (input: {
      proposalId: number;
      decision: "confirm" | "decline";
    }) => await api.respondBitSwapProposal(input),
    onSuccess: (res, input) => {
      setConfirmingProp(null);
      if (res.ok) {
        setError(null);
        setNotice(
          input.decision === "confirm"
            ? "Confirmed — the shift is yours now, and your commitment is on record with its timestamp."
            : "Declined — they've been told in the thread.",
        );
        invalidate();
      } else {
        setNotice(null);
        setError(res.error ?? "That didn't go through. Try again.");
      }
    },
    onError: failed,
  });
  const proposalById = useMemo(() => {
    const map = new Map<number, ProposalRow>();
    for (const p of thread?.proposals ?? []) map.set(p.id, p);
    return map;
  }, [thread]);

  if (chatQuery.isPending || !chat) {
    return (
      <p className="pt-4 text-sm text-[var(--dim)]">Loading messages…</p>
    );
  }
  if (!chat.linked) {
    return (
      <p className="pt-4 text-sm text-[var(--dim)]">
        Messages open once this copy is connected to your profile.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3 pt-3">
      {notice && (
        <p
          role="status"
          className="rounded-2xl border px-3 py-2 text-sm font-semibold"
          style={{
            borderColor: "var(--accent)",
            backgroundColor: "var(--accent-soft)",
          }}
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-2xl border px-3 py-2 text-sm font-semibold text-[var(--red)]"
          style={{
            borderColor: "var(--red)",
            backgroundColor: "var(--red-soft)",
          }}
        >
          {error}
        </p>
      )}
      {peerId == null ? (
        <section
          aria-label="Conversations"
          className="rounded-3xl border p-4"
          style={sectionStyle}
        >
          <h3 className="text-base font-bold">Messages</h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            Message anyone on the {businessName} team — handy for
            arranging a swap or cover between yourselves. Chats are
            between you and them; your manager sees only the shifts
            you confirm, never the messages.
          </p>
          {chat.peers.length === 0 && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              No one else is on the team yet.
            </p>
          )}
          <ul className="mt-1 flex flex-col">
            {chat.peers.map((p) => {
              const conv = chat.conversations.find(
                (c) => c.peerEmployeeId === p.id,
              );
              return (
                <li
                  key={p.id}
                  className="border-b py-2.5 last:border-b-0"
                  style={{ borderColor: "var(--border)" }}
                >
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 text-left"
                    style={{ minHeight: 44 }}
                    onClick={() => setPeerId(p.id)}
                    aria-label={`Message ${p.name}`}
                  >
                    <span
                      aria-hidden
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                      style={{
                        backgroundColor: "var(--accent-soft)",
                        color: "var(--accent)",
                      }}
                    >
                      {initials(p.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">
                        {p.name}
                        {p.connected ? "" : " · not connected yet"}
                      </span>
                      <span className="block truncate text-sm text-[var(--dim)]">
                        {conv?.lastBody ??
                          (p.roles.length > 0
                            ? p.roles.join(", ")
                            : "Tap to message")}
                      </span>
                    </span>
                    {conv?.lastAt && (
                      <span className="shrink-0 text-xs text-[var(--dim)]">
                        {fmtStamp(conv.lastAt)}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={smallBtn}
              style={{
                backgroundColor: "var(--surface-alt)",
                color: "var(--text)",
                minHeight: 40,
              }}
              onClick={() => setPeerId(null)}
            >
              ‹ All messages
            </button>
            <p className="text-base font-bold">
              {thread?.peerName ?? "Conversation"}
            </p>
          </div>
          <section
            aria-label={`Conversation with ${thread?.peerName ?? "co-worker"}`}
            className="rounded-3xl border p-4"
            style={sectionStyle}
          >
            {(!thread || thread.messages.length === 0) && (
              <p className="text-sm text-[var(--dim)]">
                No messages yet — say hello, or propose a swap below.
              </p>
            )}
            <div className="flex flex-col gap-2">
              {(thread?.messages ?? []).map((m) => {
                if (m.kind === "proposal" && m.proposalId != null) {
                  const p = proposalById.get(m.proposalId);
                  if (p) {
                    const waitingOnMe =
                      p.status === "proposed" &&
                      p.recipientEmployeeId === employeeId;
                    return (
                      <div
                        key={m.id}
                        className="rounded-2xl border p-3"
                        style={{
                          borderColor: "var(--accent)",
                          backgroundColor: "var(--accent-soft)",
                        }}
                      >
                        <p className="text-sm font-bold">
                          {p.mine
                            ? `You proposed a swap to ${p.recipientName}`
                            : `${p.proposerName} proposes a swap`}
                        </p>
                        <p className="mt-0.5 text-sm">
                          {fmtDayFull(p.date)}, {fmtTime(p.startTime)} –{" "}
                          {fmtTime(p.endTime)}
                          {p.role ? ` · ${p.role}` : ""} at {businessName}
                        </p>
                        {p.status === "proposed" && (
                          <p className="mt-0.5 text-sm text-[var(--dim)]">
                            {waitingOnMe
                              ? "It takes effect only if you confirm it — confirming records your commitment with a timestamp."
                              : `Waiting on ${p.recipientName} to confirm.`}
                          </p>
                        )}
                        {p.status === "confirmed" && (
                          <p className="mt-0.5 text-sm font-semibold text-[var(--accent)]">
                            ✓ Confirmed
                            {p.confirmedAt
                              ? ` on ${fmtStamp(p.confirmedAt)}`
                              : ""}{" "}
                            — on record for both of you and your manager.
                          </p>
                        )}
                        {p.status === "declined" && (
                          <p className="mt-0.5 text-sm font-semibold text-[var(--red)]">
                            Declined.
                          </p>
                        )}
                        {waitingOnMe && (
                          <div className="mt-2 flex gap-2">
                            <button
                              type="button"
                              className={primaryBtn}
                              style={{
                                backgroundColor: "var(--accent)",
                                color: "var(--accent-text)",
                              }}
                              disabled={respondProp.isPending}
                              onClick={() => setConfirmingProp(p)}
                            >
                              Confirm this shift
                            </button>
                            <button
                              type="button"
                              className={primaryBtn}
                              style={{
                                backgroundColor: "var(--surface)",
                                color: "var(--text)",
                              }}
                              disabled={respondProp.isPending}
                              onClick={() =>
                                respondProp.mutate({
                                  proposalId: p.id,
                                  decision: "decline",
                                })
                              }
                            >
                              Decline
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  }
                }
                return (
                  <div
                    key={m.id}
                    className={`max-w-[85%] rounded-2xl px-3 py-2 ${
                      m.mine ? "self-end" : "self-start"
                    }`}
                    style={
                      m.mine
                        ? {
                            backgroundColor: "var(--accent)",
                            color: "var(--accent-text)",
                          }
                        : {
                            backgroundColor: "var(--surface-alt)",
                            color: "var(--text)",
                          }
                    }
                  >
                    {!m.mine && (
                      <p className="text-xs font-bold opacity-80">
                        {m.senderName}
                      </p>
                    )}
                    <p className="text-sm">{m.body}</p>
                    <p className="mt-0.5 text-right text-[11px] opacity-70">
                      {fmtStamp(m.createdAt)}
                    </p>
                  </div>
                );
              })}
            </div>
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.trim()) {
                  setError("Write a message first.");
                  return;
                }
                setError(null);
                send.mutate();
              }}
            >
              <input
                {...FIELDS.sendBitEmployeeMessage.body}
                aria-label="Message text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`Message ${thread?.peerName ?? ""}…`}
                autoComplete="off"
                className="min-w-0 flex-1 rounded-full border px-3.5 py-2.5 text-sm"
                style={inputStyle}
              />
              <button
                type="submit"
                className={primaryBtn}
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                  minHeight: 44,
                }}
                disabled={send.isPending}
              >
                {send.isPending ? "Sending…" : "Send"}
              </button>
            </form>
          </section>
          <section
            aria-label="Propose a swap"
            className="rounded-3xl border p-4"
            style={sectionStyle}
          >
            <h3 className="text-base font-bold">Propose a swap</h3>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              Offer {thread?.peerName ?? "them"} one of your shifts, or
              describe a shift you need covered. Nothing is committed
              until they confirm it in the confirmation window — that
              confirmation is the record your manager sees.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!propShiftId && !propDate) {
                  setPropError(
                    "Pick one of your shifts, or add the date of the shift you need covered.",
                  );
                  return;
                }
                if (!propShiftId && propEnd <= propStart) {
                  setPropError("The end time must be after the start time.");
                  return;
                }
                setPropError(null);
                propose.mutate();
              }}
            >
              {myShifts.length > 0 && (
                <div>
                  <label className={labelClass} htmlFor="prop-shift">
                    One of my shifts (optional)
                  </label>
                  <select
                    id="prop-shift"
                    className={inputClass}
                    style={inputStyle}
                    value={propShiftId}
                    onChange={(e) => setPropShiftId(e.target.value)}
                  >
                    <option value="">Describe a shift instead…</option>
                    {myShifts.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {fmtDay(s.date)} · {fmtTime(s.startTime)} –{" "}
                        {fmtTime(s.endTime)}
                        {s.role ? ` · ${s.role}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {!propShiftId && (
                <div className="grid gap-2 sm:grid-cols-3">
                  <div>
                    <label className={labelClass} htmlFor="prop-date">
                      Day
                    </label>
                    <input
                      id="prop-date"
                      type="date"
                      className={inputClass}
                      style={inputStyle}
                      value={propDate}
                      onChange={(e) => setPropDate(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="prop-start">
                      Start
                    </label>
                    <input
                      id="prop-start"
                      type="time"
                      className={inputClass}
                      style={inputStyle}
                      value={propStart}
                      onChange={(e) => setPropStart(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="prop-end">
                      End
                    </label>
                    <input
                      id="prop-end"
                      type="time"
                      className={inputClass}
                      style={inputStyle}
                      value={propEnd}
                      onChange={(e) => setPropEnd(e.target.value)}
                    />
                  </div>
                </div>
              )}
              <label className={labelClass} htmlFor="prop-role">
                Role (optional)
              </label>
              <input
                {...FIELDS.proposeBitSwap.role}
                id="prop-role"
                className={inputClass}
                style={inputStyle}
                value={propRole}
                onChange={(e) => setPropRole(e.target.value)}
                placeholder="e.g. Counter"
                autoComplete="off"
              />
              {propError && (
                <p
                  role="alert"
                  className="mt-2 text-sm font-semibold text-[var(--red)]"
                >
                  {propError}
                </p>
              )}
              <button
                type="submit"
                className={`${primaryBtn} mt-3`}
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                  minHeight: 44,
                }}
                disabled={propose.isPending}
              >
                {propose.isPending ? "Sending…" : "Propose swap"}
              </button>
            </form>
          </section>
        </>
      )}
      {confirmingProp && (
        <ShiftConfirmModal
          employeeName={employeeName}
          locationName={businessName}
          date={confirmingProp.date}
          startTime={confirmingProp.startTime}
          endTime={confirmingProp.endTime}
          role={confirmingProp.role}
          contextLine={`${confirmingProp.proposerName} proposed this swap in your messages. Confirming hands the shift to you.`}
          pending={respondProp.isPending}
          onCancel={() => setConfirmingProp(null)}
          onConfirm={() =>
            respondProp.mutate({
              proposalId: confirmingProp.id,
              decision: "confirm",
            })
          }
        />
      )}
    </div>
  );
}

// ---- My Profile pane ------------------------------------------

function EmployeeProfile({
  me,
  businessId,
  employeeId,
}: {
  me: MeData;
  businessId: number;
  employeeId: number;
}) {
  const queryClient = useQueryClient();
  const staffQuery = useQuery({
    queryKey: ["bit-staff", businessId],
    queryFn: async () => await api.getBitStaff({ businessId }),
  });
  const emp: StaffEmployee | undefined = staffQuery.data?.employees.find(
    (e) => e.id === employeeId,
  );
  const [form, setForm] = useState<{
    name: string;
    roles: string;
    phone: string;
    email: string;
    emergencyContactName: string;
    emergencyContactPhone: string;
    maxWeeklyHours: string;
  } | null>(null);
  useEffect(() => {
    if (!emp || form) return;
    setForm({
      name: emp.name,
      roles: emp.roles.join(", "),
      phone: emp.phone ?? "",
      email: emp.email ?? "",
      emergencyContactName: emp.emergencyContactName ?? "",
      emergencyContactPhone: emp.emergencyContactPhone ?? "",
      maxWeeklyHours:
        emp.maxWeeklyHours != null ? String(emp.maxWeeklyHours) : "",
    });
  }, [emp, form]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [joinMsg, setJoinMsg] = useState<string | null>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["bit-staff"] });
    void queryClient.invalidateQueries({ queryKey: ["bit-employee-me"] });
    void queryClient.invalidateQueries({ queryKey: ["account-settings"] });
  };
  const saveProfile = useMutation({
    mutationFn: async () =>
      await api.saveBitOwnProfile({
        name: form?.name.trim() ?? "",
        roles: (form?.roles ?? "")
          .split(",")
          .map((r) => r.trim())
          .filter(Boolean),
        phone: form?.phone.trim() ? form.phone.trim() : null,
        email: form?.email.trim() ? form.email.trim() : null,
        emergencyContactName: form?.emergencyContactName.trim()
          ? form.emergencyContactName.trim()
          : null,
        emergencyContactPhone: form?.emergencyContactPhone.trim()
          ? form.emergencyContactPhone.trim()
          : null,
        maxWeeklyHours:
          form?.maxWeeklyHours.trim() === ""
            ? null
            : Number(form?.maxWeeklyHours),
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setError(null);
        setNotice("Profile saved — your manager's staff list shows the update.");
        invalidate();
      } else {
        setNotice(null);
        setError(res.error ?? "Your profile couldn't be saved.");
      }
    },
    onError: () => setError("Your profile couldn't be saved. Try again."),
  });
  const joinAnother = useMutation({
    mutationFn: async (code: string) =>
      await api.joinBitByLocationCode({
        code,
        name: emp?.name ?? form?.name ?? "",
        phone: emp?.phone ?? null,
        email: emp?.email ?? null,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setJoinCode("");
        setJoinMsg(
          `Request sent to ${res.businessName ?? "that location"} — their manager approves join requests. Once approved, that location can schedule you too.`,
        );
        invalidate();
      } else {
        setJoinMsg(res.error ?? "That code didn't work.");
      }
    },
    onError: () => setJoinMsg("That code didn't work. Try again."),
  });
  const leave = useMutation({
    mutationFn: async (locBusinessId: number) =>
      await api.leaveBitLocation({ businessId: locBusinessId }),
    onSuccess: (res) => {
      if (res.ok) invalidate();
      else setError(res.error ?? "That didn't go through.");
    },
    onError: () => setError("That didn't go through. Try again."),
  });

  if (!emp || !form) {
    return (
      <p className="pt-4 text-sm text-[var(--dim)]">Loading your profile…</p>
    );
  }
  return (
    <div className="flex flex-col gap-3 pt-3">
      {notice && (
        <p
          role="status"
          className="rounded-2xl border px-3 py-2 text-sm font-semibold"
          style={{ borderColor: "var(--accent)", backgroundColor: "var(--accent-soft)" }}
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-2xl border px-3 py-2 text-sm font-semibold text-[var(--red)]"
          style={{ borderColor: "var(--red)", backgroundColor: "var(--red-soft)" }}
        >
          {error}
        </p>
      )}
      <section
        aria-label="My profile"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <h3 className="text-base font-bold">My profile</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          Changes show on your manager&rsquo;s staff list right away.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.name.trim()) {
              setError("Your name can't be blank.");
              return;
            }
            setError(null);
            saveProfile.mutate();
          }}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="pf-name">
                Full name
              </label>
              <input
                {...FIELDS.saveBitOwnProfile.name}
                id="pf-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={inputClass}
                style={inputStyle}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="pf-roles">
                Roles (comma-separated)
              </label>
              <input
                id="pf-roles"
                value={form.roles}
                onChange={(e) => setForm({ ...form, roles: e.target.value })}
                placeholder="e.g. Counter, Kitchen"
                className={inputClass}
                style={inputStyle}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="pf-phone">
                Phone
              </label>
              <input
                {...FIELDS.saveBitOwnProfile.phone}
                id="pf-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputClass}
                style={inputStyle}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="pf-email">
                Email
              </label>
              <input
                {...FIELDS.saveBitOwnProfile.email}
                id="pf-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClass}
                style={inputStyle}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="pf-max">
                Max hours per week
              </label>
              <input
                {...FIELDS.saveBitOwnProfile.maxWeeklyHours}
                id="pf-max"
                type="number"
                value={form.maxWeeklyHours}
                onChange={(e) =>
                  setForm({ ...form, maxWeeklyHours: e.target.value })
                }
                className={inputClass}
                style={inputStyle}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="pf-ec-name">
                Emergency contact
              </label>
              <input
                {...FIELDS.saveBitOwnProfile.emergencyContactName}
                id="pf-ec-name"
                value={form.emergencyContactName}
                onChange={(e) =>
                  setForm({ ...form, emergencyContactName: e.target.value })
                }
                className={inputClass}
                style={inputStyle}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="pf-ec-phone">
                Emergency contact phone
              </label>
              <input
                {...FIELDS.saveBitOwnProfile.emergencyContactPhone}
                id="pf-ec-phone"
                type="tel"
                value={form.emergencyContactPhone}
                onChange={(e) =>
                  setForm({ ...form, emergencyContactPhone: e.target.value })
                }
                className={inputClass}
                style={inputStyle}
              />
            </div>
          </div>
          <button
            type="submit"
            className={`${primaryBtn} mt-3`}
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            disabled={saveProfile.isPending}
          >
            {saveProfile.isPending ? "Saving…" : "Save profile"}
          </button>
        </form>
      </section>

      <section
        aria-label="My connections"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <h3 className="text-base font-bold">My connections</h3>
        <ul className="mt-1 flex flex-col">
          {me.locations.map((l) => (
            <li
              key={`${l.businessId}-${l.employeeId}`}
              className="border-b py-3 last:border-b-0"
              style={{ borderColor: "var(--border)" }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold">{l.businessName}</span>
                {l.status === "connected" ? (
                  <Chip tone="ok">Connected</Chip>
                ) : l.status === "invited" ? (
                  <Chip tone="wait">Invited</Chip>
                ) : (
                  <Chip tone="wait">Request waiting</Chip>
                )}
              </div>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                {l.businessId === businessId
                  ? "This location sees your profile, availability, and shifts — nothing else."
                  : "Once approved there, that location can schedule you too."}
              </p>
              <button
                type="button"
                className={`${smallBtn} mt-2`}
                style={{ backgroundColor: "var(--surface-alt)", color: "var(--red)" }}
                disabled={leave.isPending}
                onClick={() => leave.mutate(l.businessId)}
              >
                {l.status === "join_requested"
                  ? "Cancel request"
                  : "Disconnect"}
              </button>
            </li>
          ))}
        </ul>
        <h4 className="mt-2 text-sm font-bold">Join another BIT</h4>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          Working at a second location too? Enter its join code and that
          manager approves you — then both locations can schedule you.
        </p>
        <form
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!joinCode.trim()) {
              setJoinMsg("Enter the join code the other location gave you.");
              return;
            }
            joinAnother.mutate(joinCode.trim());
          }}
        >
          <input
            {...FIELDS.joinBitByLocationCode.code}
            aria-label="Join code for another location"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="Join code, e.g. EDS-LES-31"
            autoComplete="off"
            className="min-w-44 flex-1 rounded-lg border px-2.5 py-2 text-sm"
            style={inputStyle}
          />
          <button
            type="submit"
            className={primaryBtn}
            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
            disabled={joinAnother.isPending}
          >
            {joinAnother.isPending ? "Sending…" : "Ask to join"}
          </button>
        </form>
        {joinMsg && (
          <p className="mt-2 text-sm text-[var(--dim)]">{joinMsg}</p>
        )}
      </section>
    </div>
  );
}
