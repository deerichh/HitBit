// ---- Staff → Connections view (Derek, 2026-12-11) ----------
// The manager half of the employee side, built into BIT from
// the approved scheduling sample: who on the team is connected
// to their own copy of the app (and how — a per-employee
// invite code, or this location's join code with a request the
// manager approves), the requests waiting (join requests and
// employees' time-off requests), sister locations linked by
// link code, and cross-location coverage requests. Everything
// here reads and writes the real BIT staff tables through the
// connection actions in server/src/actions.ts; the dated
// availability book summaries come from getBitConnections — a
// week with no row is "not set yet", never time off.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { api, type ApiResponse } from "./api";
import type { Actions } from "../../server/src/actions";
import { todayKeyInZone } from "./dateFormat";

const FIELDS = actionFields<typeof Actions>();

type BitStaffData = ApiResponse<typeof api, "getBitStaff">;
type StaffEmployee = BitStaffData["employees"][number];
type StaffTimeOff = BitStaffData["timeOff"][number];
type ConnectionsData = ApiResponse<typeof api, "getBitConnections">;
type CoverageRow = ConnectionsData["coverage"][number];
type LinkRow = ConnectionsData["links"][number];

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
function fmtTime(t: string): string {
  const [hRaw = "0", mRaw = "0"] = t.split(":");
  const h = Number(hRaw);
  const m = Number(mRaw);
  if (Number.isNaN(h) || Number.isNaN(m)) return t;
  const suffix = h >= 12 ? "p.m." : "a.m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + last).toUpperCase();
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

export function StaffConnectionsPanel({
  businessId,
  businessName,
  employees,
  timeOff,
}: {
  businessId: number;
  businessName: string;
  employees: StaffEmployee[];
  timeOff: StaffTimeOff[];
}) {
  const queryClient = useQueryClient();
  const firstWeekStart = useMemo(() => mondayOf(todayKeyInZone()), []);
  const connQuery = useQuery({
    queryKey: ["bit-connections", businessId, firstWeekStart],
    queryFn: async () =>
      await api.getBitConnections({ businessId, firstWeekStart }),
  });
  const conn = connQuery.data;
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["bit-staff"] });
    void queryClient.invalidateQueries({ queryKey: ["bit-connections"] });
    void queryClient.invalidateQueries({ queryKey: ["bit"] });
  };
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

  const invite = useMutation({
    mutationFn: async (input: { name: string; contact: string }) =>
      await api.inviteBitEmployee({ businessId, ...input }),
    onSuccess: (res) => {
      if (res.ok) {
        setInviteForm({ name: "", contact: "" });
        done(`Invite ready — the code is on their row below.`)(res);
      } else {
        setNotice(null);
        setError(res.error ?? "That invite couldn't be created.");
      }
    },
    onError: failed,
  });
  const setConnection = useMutation({
    mutationFn: async (input: {
      employeeId: number;
      mode: "disconnect" | "mark_joined" | "new_code";
    }) => await api.setBitEmployeeConnection({ businessId, ...input }),
    onSuccess: (res, input) =>
      done(
        input.mode === "disconnect"
          ? "Disconnected — their profile stays on the staff list."
          : input.mode === "mark_joined"
            ? "Marked as joined — they're connected now."
            : "New invite code issued.",
      )(res),
    onError: failed,
  });
  const resolveJoin = useMutation({
    mutationFn: async (input: {
      employeeId: number;
      decision: "approve" | "decline";
    }) => await api.resolveBitJoinRequest({ businessId, ...input }),
    onSuccess: (res, input) =>
      done(
        input.decision === "approve"
          ? "Approved — they're connected and can open their employee side."
          : "Join request declined.",
      )(res),
    onError: failed,
  });
  const resolveOff = useMutation({
    mutationFn: async (input: { id: number; decision: "approve" | "decline" }) =>
      await api.resolveBitTimeOff({ businessId, ...input }),
    onSuccess: (res, input) =>
      done(
        input.decision === "approve"
          ? "Approved — they're off those days and any shifts in the way are now open."
          : "Time-off request declined.",
      )(res),
    onError: failed,
  });
  const linkRequest = useMutation({
    mutationFn: async (code: string) =>
      await api.requestBitLocationLink({ businessId, code }),
    onSuccess: (res) => {
      if (res.ok) {
        setLinkCode("");
        done(`Link request sent to ${res.otherBusinessName ?? "that location"} — their manager approves before anything is shared.`)(res);
      } else {
        setNotice(null);
        setError(res.error ?? "That link request couldn't be sent.");
      }
    },
    onError: failed,
  });
  const resolveLink = useMutation({
    mutationFn: async (input: { linkId: number; decision: "approve" | "decline" }) =>
      await api.resolveBitLocationLink({ businessId, ...input }),
    onSuccess: (res, input) =>
      done(
        input.decision === "approve"
          ? "Locations linked — you can ask each other for coverage now."
          : "Link request declined.",
      )(res),
    onError: failed,
  });
  const askCoverage = useMutation({
    mutationFn: async (input: {
      toBusinessId: number;
      date: string;
      startTime: string;
      endTime: string;
      role: string;
    }) => await api.createBitCoverageRequest({ businessId, ...input }),
    onSuccess: (res) =>
      done("Coverage asked — their manager can offer one of their staff.")(res),
    onError: failed,
  });
  const offerCoverage = useMutation({
    mutationFn: async (input: { coverageId: number; employeeId: number }) =>
      await api.offerBitCoverage({ businessId, ...input }),
    onSuccess: (res) =>
      done("Offered — they'll see it on their side to accept or decline.")(res),
    onError: failed,
  });

  const [inviteForm, setInviteForm] = useState({ name: "", contact: "" });
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [linkCode, setLinkCode] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [offerPick, setOfferPick] = useState<Record<number, string>>({});
  const [covForm, setCovForm] = useState({
    toBusinessId: "",
    date: todayKeyInZone(),
    startTime: "12:00",
    endTime: "18:00",
    role: "",
  });
  const [covError, setCovError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const joinRequests = employees.filter(
    (e) => e.connectionStatus === "join_requested",
  );
  const offRequests = timeOff.filter((t) => t.status === "requested");
  const waitingCount = joinRequests.length + offRequests.length;
  const connectedCount = employees.filter(
    (e) => e.connectionStatus === "connected",
  ).length;
  const availByEmployee = useMemo(() => {
    const map = new Map<number, { weeksSet: number; furthestWeekStart: string | null }>();
    for (const a of conn?.availability ?? []) {
      map.set(a.employeeId, {
        weeksSet: a.weeksSet,
        furthestWeekStart: a.furthestWeekStart,
      });
    }
    return map;
  }, [conn]);
  const linkedLocations = (conn?.links ?? []).filter(
    (l) => l.status === "linked",
  );
  const incomingCoverage = (conn?.coverage ?? []).filter(
    (c) => c.direction === "incoming",
  );
  const outgoingCoverage = (conn?.coverage ?? []).filter(
    (c) => c.direction === "outgoing",
  );

  const copyCode = async (code: string, label: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(label);
    } catch {
      setCopied(null);
      setError(`Copy isn't available here — the ${label} is ${code}.`);
    }
  };

  const coverageLine = (c: CoverageRow) =>
    `${fmtDay(c.date)} · ${fmtTime(c.startTime)} – ${fmtTime(c.endTime)}${c.role ? ` · ${c.role}` : ""}`;
  const coverageChip = (c: CoverageRow) => {
    switch (c.status) {
      case "open":
        return <Chip tone="wait">Needs cover</Chip>;
      case "offered":
        return <Chip tone="info">{`Offered to ${c.offeredEmployeeName ?? "an employee"}`}</Chip>;
      case "covered":
        return <Chip tone="ok">{`Covered by ${c.offeredEmployeeName ?? "an employee"}`}</Chip>;
      default:
        return <Chip tone="bad">Declined</Chip>;
    }
  };
  const linkChip = (l: LinkRow) =>
    l.status === "linked" ? (
      <Chip tone="ok">Linked</Chip>
    ) : l.direction === "incoming" ? (
      <Chip tone="wait">Wants to link</Chip>
    ) : (
      <Chip tone="wait">Request sent</Chip>
    );

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-[var(--dim)]">
        How {businessName} connects with its people and its sister locations.
        Employees get the bare-bones side of BIT — Scheduling, Inventory
        Checks and their own profile — and what they save there shows up here.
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

      {/* ---- Requests waiting ---- */}
      <section
        aria-label="Requests waiting"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-base font-bold">Requests</h4>
          {waitingCount > 0 ? (
            <Chip tone="wait">{`${waitingCount} waiting`}</Chip>
          ) : (
            <Chip tone="ok">All caught up</Chip>
          )}
        </div>
        {waitingCount === 0 && (
          <p className="mt-1 text-sm text-[var(--dim)]">
            No requests waiting. Join requests and employees&rsquo; time-off
            requests land here.
          </p>
        )}
        {joinRequests.map((e) => (
          <div
            key={`join-${e.id}`}
            className="mt-3 rounded-2xl border p-3"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-alt)" }}
          >
            <p className="text-sm font-bold">
              {e.name} — wants to join {businessName}
            </p>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              Asked with this location&rsquo;s join code
              {e.phone ? ` · ${e.phone}` : ""}
              {e.email ? ` · ${e.email}` : ""}. Approving connects them —
              they&rsquo;ll see their schedule, checks and profile here, and
              nothing else.
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className={smallBtn}
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                disabled={resolveJoin.isPending}
                onClick={() => resolveJoin.mutate({ employeeId: e.id, decision: "approve" })}
              >
                Approve
              </button>
              <button
                type="button"
                className={smallBtn}
                style={{ backgroundColor: "var(--surface)", color: "var(--red)" }}
                disabled={resolveJoin.isPending}
                onClick={() => resolveJoin.mutate({ employeeId: e.id, decision: "decline" })}
              >
                Decline
              </button>
            </div>
          </div>
        ))}
        {offRequests.map((t) => (
          <div
            key={`off-${t.id}`}
            className="mt-3 rounded-2xl border p-3"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-alt)" }}
          >
            <p className="text-sm font-bold">
              {t.employeeName} — {fmtDay(t.startDate)}
              {t.endDate !== t.startDate ? ` – ${fmtDay(t.endDate)}` : ""} off
            </p>
            {t.reason && (
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                &ldquo;{t.reason}&rdquo;
              </p>
            )}
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              Approving takes them off any shifts already scheduled on those
              days — the shifts stay as open shifts to fill.
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className={smallBtn}
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                disabled={resolveOff.isPending}
                onClick={() => resolveOff.mutate({ id: t.id, decision: "approve" })}
              >
                Approve
              </button>
              <button
                type="button"
                className={smallBtn}
                style={{ backgroundColor: "var(--surface)", color: "var(--red)" }}
                disabled={resolveOff.isPending}
                onClick={() => resolveOff.mutate({ id: t.id, decision: "decline" })}
              >
                Decline
              </button>
            </div>
          </div>
        ))}

        {/* Coverage asked of this location */}
        {incomingCoverage.length > 0 && (
          <>
            <h5 className="mt-4 text-sm font-bold">
              Coverage from a sister location
            </h5>
            {incomingCoverage.map((c) => (
              <div
                key={`cov-${c.id}`}
                className="mt-2 rounded-2xl border p-3"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-alt)" }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold">
                    {c.otherBusinessName} needs cover
                  </p>
                  {coverageChip(c)}
                </div>
                <p className="mt-0.5 text-sm text-[var(--dim)]">{coverageLine(c)}</p>
                {c.status === "covered" && c.confirmedAt && (
                  <p className="mt-0.5 text-sm font-semibold text-[var(--accent)]">
                    ✓ Confirmed by {c.offeredEmployeeName ?? "the employee"}{" "}
                    on {fmtStamp(c.confirmedAt)} — commitment on record.
                  </p>
                )}
                {c.status === "open" && (
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <div className="min-w-40 flex-1">
                      <label className={labelClass} htmlFor={`offer-${c.id}`}>
                        Offer one of your staff
                      </label>
                      <select
                        id={`offer-${c.id}`}
                        className={inputClass}
                        style={inputStyle}
                        value={offerPick[c.id] ?? ""}
                        onChange={(e) =>
                          setOfferPick({ ...offerPick, [c.id]: e.target.value })
                        }
                      >
                        <option value="">Pick an employee…</option>
                        {employees
                          .filter((e) => e.status === "active")
                          .map((e) => (
                            <option key={e.id} value={String(e.id)}>
                              {e.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      className={primaryBtn}
                      style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                      disabled={offerCoverage.isPending || !(offerPick[c.id] ?? "")}
                      onClick={() =>
                        offerCoverage.mutate({
                          coverageId: c.id,
                          employeeId: Number(offerPick[c.id]),
                        })
                      }
                    >
                      Offer
                    </button>
                  </div>
                )}
              </div>
            ))}
          </>
        )}
      </section>

      {/* ---- Staff & connections ---- */}
      <section
        aria-label="Staff and connections"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-base font-bold">Staff &amp; connections</h4>
          <Chip tone="info">{`${connectedCount} connected · ${employees.length} total`}</Chip>
        </div>
        {employees.length === 0 && (
          <p className="mt-1 text-sm text-[var(--dim)]">
            No staff on file yet — add people on the Team view, or invite
            someone below and their profile is created with the invite.
          </p>
        )}
        <ul className="flex flex-col">
          {employees.map((e) => {
            const book = availByEmployee.get(e.id);
            return (
              <li
                key={e.id}
                className="border-b py-3 last:border-b-0"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                    style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                  >
                    {initials(e.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">
                      {e.name}{" "}
                      {e.connectionStatus === "connected" && <Chip tone="ok">Connected</Chip>}
                      {e.connectionStatus === "invited" && <Chip tone="wait">Invite sent</Chip>}
                      {e.connectionStatus === "join_requested" && <Chip tone="wait">Wants to join</Chip>}
                      {e.connectionStatus === "none" && <Chip tone="off">Not connected</Chip>}
                    </p>
                    <p className="text-sm text-[var(--dim)]">
                      {e.roles.length > 0 ? e.roles.join(", ") : "No role set"}
                      {e.maxWeeklyHours != null ? ` · max ${e.maxWeeklyHours}h/week` : ""}
                    </p>
                    {e.connectionStatus === "invited" && e.inviteCode && (
                      <p className="text-sm text-[var(--dim)]">
                        Invite code{" "}
                        <span className="font-bold tracking-wider text-[var(--text)]">
                          {e.inviteCode}
                        </span>{" "}
                        — they enter it in their BIT app to join.
                      </p>
                    )}
                    {e.connectionStatus === "connected" && (
                      <p className="text-sm text-[var(--dim)]">
                        <span className="font-semibold text-[var(--text)]">
                          Availability book:
                        </span>{" "}
                        {book && book.weeksSet > 0
                          ? `${book.weeksSet} of 8 weeks set${book.furthestWeekStart ? `, furthest the week of ${fmtDay(book.furthestWeekStart)}` : ""} — weeks they haven't set read "not set yet".`
                          : "not set yet for the next 8 weeks."}
                      </p>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2 pl-13">
                  {e.connectionStatus === "none" && (
                    <button
                      type="button"
                      className={smallBtn}
                      style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                      disabled={setConnection.isPending}
                      onClick={() => setConnection.mutate({ employeeId: e.id, mode: "new_code" })}
                    >
                      Invite to connect
                    </button>
                  )}
                  {e.connectionStatus === "invited" && (
                    <>
                      <button
                        type="button"
                        className={smallBtn}
                        style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                        disabled={setConnection.isPending}
                        onClick={() => setConnection.mutate({ employeeId: e.id, mode: "mark_joined" })}
                      >
                        Mark as joined
                      </button>
                      <button
                        type="button"
                        className={smallBtn}
                        style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                        disabled={setConnection.isPending}
                        onClick={() => setConnection.mutate({ employeeId: e.id, mode: "new_code" })}
                      >
                        New code
                      </button>
                    </>
                  )}
                  {e.connectionStatus === "connected" && (
                    <button
                      type="button"
                      className={smallBtn}
                      style={{ backgroundColor: "var(--surface-alt)", color: "var(--red)" }}
                      disabled={setConnection.isPending}
                      onClick={() => setConnection.mutate({ employeeId: e.id, mode: "disconnect" })}
                    >
                      Disconnect
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        <h5 className="mt-2 text-sm font-bold">Invite an employee</h5>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          Send an invite and they join with a code — no shared password, and
          you can disconnect them any time.
        </p>
        <form
          aria-label="Invite an employee"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (!inviteForm.name.trim() || !inviteForm.contact.trim()) {
              setInviteError("Add a name and an email or phone for the invite.");
              return;
            }
            setInviteError(null);
            invite.mutate({
              name: inviteForm.name.trim(),
              contact: inviteForm.contact.trim(),
            });
          }}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="inv-name">
                Name
              </label>
              <input
                {...FIELDS.inviteBitEmployee.name}
                id="inv-name"
                value={inviteForm.name}
                onChange={(e) => setInviteForm({ ...inviteForm, name: e.target.value })}
                placeholder="e.g. Alex Morgan"
                autoComplete="off"
                className={inputClass}
                style={inputStyle}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="inv-contact">
                Email or phone
              </label>
              <input
                {...FIELDS.inviteBitEmployee.contact}
                id="inv-contact"
                value={inviteForm.contact}
                onChange={(e) => setInviteForm({ ...inviteForm, contact: e.target.value })}
                placeholder="alex@example.com"
                autoComplete="off"
                className={inputClass}
                style={inputStyle}
              />
            </div>
          </div>
          {inviteError && (
            <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
              {inviteError}
            </p>
          )}
          <button
            type="submit"
            className={`${primaryBtn} mt-3`}
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            disabled={invite.isPending}
          >
            {invite.isPending ? "Sending…" : "Send invite"}
          </button>
        </form>

        {/* Location join code */}
        <div
          className="mt-4 rounded-2xl border border-dashed p-3"
          style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-alt)" }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="text-xs font-bold text-[var(--dim)]">
                Your location&rsquo;s join code
              </p>
              <p className="text-xl font-bold tracking-[0.12em]">
                {conn?.joinCode ?? "…"}
              </p>
            </div>
            {conn?.joinCode && (
              <button
                type="button"
                className={`${smallBtn} ml-auto`}
                style={{ backgroundColor: "var(--surface)", color: "var(--text)" }}
                onClick={() => void copyCode(conn.joinCode ?? "", "join code")}
              >
                {copied === "join code" ? "Copied" : "Copy code"}
              </button>
            )}
          </div>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Anyone with this code can ask to join this location; you approve
            each request above before they see anything.
          </p>
        </div>
      </section>

      {/* ---- Sister locations ---- */}
      <section
        aria-label="Sister locations"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <h4 className="text-base font-bold">Sister locations</h4>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          Linked BITs can ask each other for shift coverage. Your link code is{" "}
          <span className="font-bold tracking-wider text-[var(--text)]">
            {conn?.linkCode ?? "…"}
          </span>{" "}
          — another location&rsquo;s manager enters it on their side to ask
          for a link, and you approve here.
        </p>
        {(conn?.links ?? []).length === 0 && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            No sister locations linked yet.
          </p>
        )}
        {(conn?.links ?? []).map((l) => (
          <div
            key={l.id}
            className="mt-2 rounded-2xl border p-3"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-alt)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold">{l.otherBusinessName}</p>
              {linkChip(l)}
            </div>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              {l.status === "linked"
                ? "Linked — you can ask each other for shift coverage."
                : l.direction === "incoming"
                  ? "They asked to link with this location. Nothing is shared until you approve."
                  : "Link request sent — waiting for their manager to approve. Nothing is shared until they do."}
            </p>
            {l.status === "requested" && l.direction === "incoming" && (
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className={smallBtn}
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                  disabled={resolveLink.isPending}
                  onClick={() => resolveLink.mutate({ linkId: l.id, decision: "approve" })}
                >
                  Approve link
                </button>
                <button
                  type="button"
                  className={smallBtn}
                  style={{ backgroundColor: "var(--surface)", color: "var(--red)" }}
                  disabled={resolveLink.isPending}
                  onClick={() => resolveLink.mutate({ linkId: l.id, decision: "decline" })}
                >
                  Decline
                </button>
              </div>
            )}
          </div>
        ))}

        <h5 className="mt-4 text-sm font-bold">Link another location</h5>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          Ask the other location&rsquo;s manager for their link code and enter
          it here. They approve on their side before anything is shared.
        </p>
        <form
          aria-label="Link another location"
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (!linkCode.trim()) {
              setLinkError("Enter the other location's link code.");
              return;
            }
            setLinkError(null);
            linkRequest.mutate(linkCode.trim());
          }}
        >
          <input
            {...FIELDS.requestBitLocationLink.code}
            aria-label="Sister location link code"
            value={linkCode}
            onChange={(e) => setLinkCode(e.target.value)}
            placeholder="Link code, e.g. ERS-4821"
            autoComplete="off"
            className="min-w-44 flex-1 rounded-lg border px-2.5 py-2 text-sm"
            style={inputStyle}
          />
          <button
            type="submit"
            className={primaryBtn}
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            disabled={linkRequest.isPending}
          >
            {linkRequest.isPending ? "Sending…" : "Send link request"}
          </button>
        </form>
        {linkError && (
          <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
            {linkError}
          </p>
        )}

        {/* Ask a linked location for coverage */}
        <h5 className="mt-4 text-sm font-bold">Ask for coverage</h5>
        {linkedLocations.length === 0 ? (
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            Once a sister location is linked, you can ask it to cover a shift
            here.
          </p>
        ) : (
          <form
            aria-label="Ask a sister location for coverage"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (!covForm.toBusinessId) {
                setCovError("Pick the location to ask.");
                return;
              }
              if (covForm.endTime <= covForm.startTime) {
                setCovError("The end time must be after the start time.");
                return;
              }
              setCovError(null);
              askCoverage.mutate({
                toBusinessId: Number(covForm.toBusinessId),
                date: covForm.date,
                startTime: covForm.startTime,
                endTime: covForm.endTime,
                role: covForm.role.trim(),
              });
            }}
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="cov-loc">
                  Location to ask
                </label>
                <select
                  id="cov-loc"
                  className={inputClass}
                  style={inputStyle}
                  value={covForm.toBusinessId}
                  onChange={(e) => setCovForm({ ...covForm, toBusinessId: e.target.value })}
                >
                  <option value="">Pick a linked location…</option>
                  {linkedLocations.map((l) => (
                    <option key={l.id} value={String(l.otherBusinessId)}>
                      {l.otherBusinessName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="cov-date">
                  Day
                </label>
                <input
                  {...FIELDS.createBitCoverageRequest.date}
                  id="cov-date"
                  type="date"
                  className={inputClass}
                  style={inputStyle}
                  value={covForm.date}
                  onChange={(e) => setCovForm({ ...covForm, date: e.target.value })}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="cov-start">
                  Start
                </label>
                <input
                  {...FIELDS.createBitCoverageRequest.startTime}
                  id="cov-start"
                  type="time"
                  className={inputClass}
                  style={inputStyle}
                  value={covForm.startTime}
                  onChange={(e) => setCovForm({ ...covForm, startTime: e.target.value })}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="cov-end">
                  End
                </label>
                <input
                  {...FIELDS.createBitCoverageRequest.endTime}
                  id="cov-end"
                  type="time"
                  className={inputClass}
                  style={inputStyle}
                  value={covForm.endTime}
                  onChange={(e) => setCovForm({ ...covForm, endTime: e.target.value })}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="cov-role">
                  Role needed (optional)
                </label>
                <input
                  {...FIELDS.createBitCoverageRequest.role}
                  id="cov-role"
                  className={inputClass}
                  style={inputStyle}
                  value={covForm.role}
                  onChange={(e) => setCovForm({ ...covForm, role: e.target.value })}
                  placeholder="e.g. Counter"
                />
              </div>
            </div>
            {covError && (
              <p role="alert" className="mt-2 text-sm font-semibold text-[var(--red)]">
                {covError}
              </p>
            )}
            <button
              type="submit"
              className={`${primaryBtn} mt-3`}
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
              disabled={askCoverage.isPending}
            >
              {askCoverage.isPending ? "Asking…" : "Ask for coverage"}
            </button>
          </form>
        )}
        {outgoingCoverage.map((c) => (
          <div
            key={`outcov-${c.id}`}
            className="mt-2 rounded-2xl border p-3"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-alt)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold">
                {c.otherBusinessName} — asked for cover
              </p>
              {coverageChip(c)}
            </div>
            <p className="mt-0.5 text-sm text-[var(--dim)]">{coverageLine(c)}</p>
            {c.status === "covered" && c.confirmedAt && (
              <p className="mt-0.5 text-sm font-semibold text-[var(--accent)]">
                ✓ Confirmed by {c.offeredEmployeeName ?? "the employee"} on{" "}
                {fmtStamp(c.confirmedAt)} — commitment on record.
              </p>
            )}
          </div>
        ))}
      </section>

      {/* ---- Confirmed commitments (Build 1 log) ---- */}
      <section
        aria-label="Confirmed commitments"
        className="rounded-3xl border p-4"
        style={sectionStyle}
      >
        <h4 className="text-base font-bold">Confirmed commitments</h4>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          Every shift an employee has confirmed — in the confirmation
          window, for sister-location coverage or for a swap arranged
          in their messages — with the exact time they confirmed it.
          This is the record to rely on if someone doesn&rsquo;t show.
          Employees&rsquo; chat messages themselves stay between the
          employees; only these confirmations are visible here.
        </p>
        {(conn?.confirmations ?? []).length === 0 && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            No confirmed commitments yet.
          </p>
        )}
        {(conn?.confirmations ?? []).map((c) => (
          <div
            key={`conf-${c.id}`}
            className="mt-2 rounded-2xl border p-3"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface-alt)",
            }}
          >
            <p className="text-sm font-bold">
              {c.employeeName} — {fmtDay(c.date)} · {fmtTime(c.startTime)}{" "}
              – {fmtTime(c.endTime)}
              {c.role ? ` · ${c.role}` : ""}
            </p>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              At {c.locationBusinessName} · confirmed{" "}
              {fmtStamp(c.confirmedAt)}
              {c.coverageId != null
                ? " · sister-location coverage"
                : " · swap arranged in messages"}
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}
