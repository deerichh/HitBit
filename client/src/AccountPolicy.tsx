import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { INFO_BUTTON_STYLE, useHoldInfo } from "./popupHooks";
import {
useThemeMode,
type ThemeMode,
type ThemeSide,
} from "./themeMode";
import {
appTimeZone,
setAppTimeZone,
DEFAULT_TIME_ZONE,
} from "./dateFormat";

/** The zones the Time zone picker offers: the platform's full
    IANA list where it provides one, else a curated fallback
    (Canadian zones first, then the rest of North America, then
    a world selection). The saved zone is always in the list —
    the picker prepends it when the platform list lacks it. */
const FALLBACK_TIME_ZONES = [
  "America/Toronto",
  "America/Vancouver",
  "America/Edmonton",
  "America/Winnipeg",
  "America/Halifax",
  "America/St_Johns",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "UTC",
  "Europe/London",
  "Europe/Paris",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
];

function timeZoneOptions(current: string): string[] {
  let zones: string[] | undefined;
  try {
    zones = (
      Intl as unknown as {
        supportedValuesOf?: (key: string) => string[];
      }
    ).supportedValuesOf?.("timeZone");
  } catch {
    zones = undefined;
  }
  const list = zones && zones.length > 0 ? zones : FALLBACK_TIME_ZONES;
  return list.includes(current) ? list : [current, ...list];
}

/**
 * Accessibility / Appearance (renamed 2026-11-22; originally the
 * Beta 0.01 audit #5 Accessibility page): the Primary vs
 * Connected account settings, plus — since the rename — the
 * Day / Night appearance toggle. This page is the one place the
 * account system lives — it is NOT sprinkled through the daily
 * shopping / counting / requisition flows; those only show each
 * record's actor label and its "Permanent" state.
 *
 * Appearance (Derek, 2026-11-22): the Day / Night toggle at the
 * top of this page is PER SIDE — this page is shared by both
 * sides' Settings, and the `side` prop says which side opened
 * it, so the toggle sets THAT side's mode only (themeMode.ts
 * keeps one remembered choice per side). Day mode is the soft
 * beige regular look; Night mode is the app's dark background.
 *
 * Explanations (Derek, 2026-11-22): this page shows just the
 * settings' titles and controls. Every explanation of what a
 * setting does lives in the ⓘ button beside its title
 * (InfoNote below — the app's one info-popup spec from
 * popupHooks: content past two rows is hold-to-show, the box
 * is clamped fully on screen).
 *
 * - Acting as: this copy's role — Primary user or Connected
 *   account (Primary until changed). The role is this copy's own
 *   identity, so it can be switched from either role.
 * - Undo policy: per action type, Permanent (the action applies
 *   for good — the Settings Undo skips it and its records read
 *   as permanent) or Reversible (the Settings Undo can revert
 *   it). Everything starts Reversible. The table is editable
 *   ONLY while acting as Primary; acting as Connected it is
 *   read-only — connected-account actions stay reversible unless
 *   the Primary user changes a type here.
 * - Ownership: the Primary user can undo anyone's action; a
 *   Connected account can undo only its own actions (the server
 *   refuses the rest, and the Settings Undo skips them).
 *
 * Since Beta 0.15 the app has exactly ONE Undo: the "Undo last
 * action" button in Settings, under Switch to. It reverts the
 * last action this policy and ownership rule allow.
 */

export type ActorRole = "primary" | "connected";
type SettingsData = ApiResponse<typeof api, "getAccountSettings">;
export type PolicyType = keyof SettingsData["policy"];

export const ACTOR_LABEL: Record<ActorRole, string> = {
  primary: "Primary",
  connected: "Connected account",
};

const POLICY_ROWS: { type: PolicyType; label: string; blurb: string }[] = [
  {
    type: "purchases",
    label: "Purchases",
    blurb: "Shopping List purchases confirmed with the Purchased button.",
  },
  {
    type: "stockAdjustments",
    label: "Stock adjustments & stocktake",
    blurb: "HIT List +/− stepper taps and stocktake corrections.",
  },
  {
    type: "eaten",
    label: "Eaten",
    blurb: "Meal Planner “Eaten ✓” taps and their stock deductions.",
  },
  {
    type: "receiptScans",
    label: "Receipt scans",
    blurb: "Confirmed receipt scans and the stock they added.",
  },
  {
    type: "bitCountChanges",
    label: "BIT count changes",
    blurb: "Count edits made on the BIT Inventory tab.",
  },
  {
    type: "wasteLog",
    label: "Waste log",
    blurb: "BIT waste entries and the stock they deducted.",
  },
  {
    type: "productionLog",
    label: "Production & batch log",
    blurb: "BIT batch entries and the yield they added to stock.",
  },
  {
    type: "manifestImports",
    label: "Manifest imports",
    blurb: "BIT manifest imports and the items / counts they set.",
  },
  {
    type: "requisitionCheckOffs",
    label: "Requisition check-offs",
    blurb: "Received / Not received marks on requisition lines.",
  },
  {
    type: "alertDismissals",
    label: "Alert dismissals",
    blurb: "Dismissed alerts on the Shopping List (undoing one brings it back).",
  },
  {
    type: "posSyncs",
    label: "POS syncs",
    blurb: "POS sales and syncs applied to BIT stock.",
  },
];

/**
 * The small actor / permanence tag shown on an undoable record:
 * who performed it ("Primary" / "Connected account") and, when
 * its action type is set Permanent, that it is permanent. Renders
 * nothing extra beyond the words themselves so it can sit inside
 * existing one-line record rows.
 */
export function ActorTag({
  actor,
  permanent,
}: {
  actor: ActorRole;
  permanent: boolean;
}) {
  return (
    <>
      {" · "}
      {ACTOR_LABEL[actor]}
      {permanent ? " · Permanent" : ""}
    </>
  );
}

/**
 * The ⓘ button beside a setting's title on this page, carrying
 * that setting's explanation as prose (the prose sibling of the
 * Shopping tabs' InfoTextButton — same popupHooks spec:
 * hold-to-show past two rows, latched open at two rows or
 * fewer, clamped fully on screen either way).
 */
function InfoNote({
  text,
  ariaLabel,
}: {
  text: string;
  ariaLabel: string;
}) {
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
          className="info-popover pointer-events-none absolute bottom-full left-0 z-50 mb-1 w-60 max-w-[calc(100vw-2rem)] rounded-lg border px-2.5 py-1.5 text-left shadow-lg"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            borderColor: "var(--border)",
            fontSize: 13,
            boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
            opacity: hold.fading ? 0 : 1,
            transition: "opacity 0.7s ease",
          }}
        >
          <span className="block">{text}</span>
        </span>
      )}
      <button
        type="button"
        aria-label={ariaLabel}
        {...hold.buttonProps}
        className="hit24 inline-flex shrink-0 items-center justify-center rounded-full leading-none"
        style={{
          width: 18,
          height: 18,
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

/** A section title with its explanation's ⓘ beside it. */
function SectionTitle({
  title,
  info,
  infoLabel,
}: {
  title: string;
  info: string;
  infoLabel: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <h3 className="text-base font-bold">{title}</h3>
      <InfoNote text={info} ariaLabel={infoLabel} />
    </div>
  );
}

export function AccountPolicy({ side }: { side: ThemeSide }) {
  const queryClient = useQueryClient();
  // This side's Day / Night choice (per side, remembered
  // separately — themeMode.ts). Flipping it re-skins this side
  // only; the other side keeps its own mode.
  const [themeMode, setThemeMode] = useThemeMode(side);
  const [note, setNote] = useState<string | null>(null);
  const settings = useQuery({
    queryKey: ["account-settings"],
    queryFn: () => api.getAccountSettings({}),
  });

  // Role and policy changes affect every record's actor /
  // canUndo state app-wide, so a change refreshes everything.
  const refreshAll = () => {
    void queryClient.invalidateQueries();
  };

  const setRole = useMutation({
    mutationFn: async (role: ActorRole) => await api.setActingRole({ role }),
    onSuccess: (res) => {
      setNote(
        res.role === "primary"
          ? "This copy now acts as the Primary user — it can undo anyone's actions and edit the policy below."
          : "This copy now acts as a Connected account — it can undo only its own actions, and the policy below is read-only.",
      );
      refreshAll();
    },
    onError: () => setNote("That change couldn't be saved. Try again."),
  });

  // The app's one clock (Derek, 2026-11-22): the Time zone
  // pick below. One app-wide setting — this page is shared by
  // both sides' Settings, and the choice is saved on the
  // account settings row, so it holds for the household and
  // business sides alike. On save it stamps the active zone
  // immediately and refreshes everything, so every timestamp
  // and "today" in the app re-renders in the new zone at once.
  const [zoneNote, setZoneNote] = useState<string | null>(null);
  const setZone = useMutation({
    mutationFn: async (timeZone: string) =>
      await api.setTimeZone({ timeZone }),
    onSuccess: (res) => {
      if (res.ok) {
        setAppTimeZone(res.timeZone);
        setZoneNote(
          `Time zone saved — every date and time in the app now uses ${res.timeZone}.`,
        );
        refreshAll();
      } else {
        setZoneNote(res.error ?? "That change couldn't be saved.");
      }
    },
    onError: () => setZoneNote("That change couldn't be saved. Try again."),
  });

  const setPolicy = useMutation({
    mutationFn: async (vars: {
      type: PolicyType;
      mode: "permanent" | "reversible";
    }) => await api.setUndoPolicy({ type: vars.type, mode: vars.mode }),
    onSuccess: (res) => {
      setNote(
        res.ok
          ? "Policy saved."
          : (res.error ?? "That change couldn't be saved."),
      );
      refreshAll();
    },
    onError: () => setNote("That change couldn't be saved. Try again."),
  });

  const data = settings.data;
  const role: ActorRole = data?.role ?? "primary";
  const isPrimary = role === "primary";

  const modeButton = (m: ThemeMode, label: string) => (
    <button
      key={m}
      type="button"
      aria-pressed={themeMode === m}
      disabled={themeMode === m}
      onClick={() => setThemeMode(m)}
      className="hit24y min-h-0 min-w-0 flex-1 rounded-full px-3 py-1.5 text-sm font-bold disabled:opacity-100"
      style={
        themeMode === m
          ? {
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }
          : { color: "var(--dim)" }
      }
    >
      {label}
    </button>
  );

  const roleButton = (r: ActorRole, label: string) => (
    <button
      key={r}
      type="button"
      aria-pressed={role === r}
      disabled={setRole.isPending || role === r}
      onClick={() => setRole.mutate(r)}
      className="hit24y min-h-0 min-w-0 flex-1 rounded-full px-3 py-1.5 text-sm font-bold disabled:opacity-100"
      style={
        role === r
          ? {
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }
          : { color: "var(--dim)" }
      }
    >
      {label}
    </button>
  );

  return (
    <div className="pt-1">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold">
          Accessibility / Appearance
        </h2>
        {/* No Back button of its own (Derek, 2026-11-28): the
            Settings panel header's own Back button (‹ Settings)
            above this page does the same job — it returns to
            the Settings list; closing Settings completely is
            the tap outside the panel. */}
      </div>

      <section
        className="mt-2 rounded-xl border px-3 py-2.5"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        <SectionTitle
          title="Appearance"
          infoLabel="About Day and Night mode"
          info="Day mode is the regular look — a soft beige background with light surfaces. Night mode gives this side the app's dark background. The household and business sides each keep their own choice: changing it here changes only this side, and the choice is remembered on this device between launches."
        />
        <div
          className="mt-2 flex rounded-full p-1"
          style={{ backgroundColor: "var(--surface-alt)" }}
          role="group"
          aria-label="Day or night mode"
        >
          {modeButton("day", "Day")}
          {modeButton("night", "Night")}
        </div>
      </section>

      <section
        className="mt-2 rounded-xl border px-3 py-2.5"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        <SectionTitle
          title="Time zone"
          infoLabel="About the time zone"
          info="The app keeps one clock for both sides: every timestamp, 'today', and day boundary — Last counted and Updated stamps, Recent changes, the activity and receipt logs, analytics months, the pay cycle, and calendar 'today' — is figured in this time zone, whatever the device's own zone is. It starts on Eastern (America/Toronto). Changing it here changes it for the whole app at once."
        />
        <label className="mt-2 block">
          <span className="sr-only">App time zone</span>
          <select
            aria-label="App time zone"
            value={data?.timeZone ?? appTimeZone()}
            disabled={setZone.isPending || settings.isPending}
            onChange={(e) => setZone.mutate(e.target.value)}
            className="w-full rounded-xl px-3 py-2 text-base font-semibold"
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
              border: "1px solid var(--border)",
            }}
          >
            {timeZoneOptions(data?.timeZone ?? appTimeZone()).map((tz) => (
              <option key={tz} value={tz}>
                {tz === DEFAULT_TIME_ZONE ? `${tz} (Eastern)` : tz}
              </option>
            ))}
          </select>
        </label>
        {zoneNote && (
          <p className="mt-2 text-sm font-semibold" role="status">
            {zoneNote}
          </p>
        )}
      </section>

      <section
        className="mt-2 rounded-xl border px-3 py-2.5"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        <SectionTitle
          title="Acting as"
          infoLabel="About acting as"
          info="This copy of the app acts as one account. Everything it does — purchases, stock changes, waste entries, check-offs — is recorded under this role, and the role decides what it may undo: the Primary user can undo anyone's actions; a Connected account can undo only its own."
        />
        <div
          className="mt-2 flex rounded-full p-1"
          style={{ backgroundColor: "var(--surface-alt)" }}
          role="group"
          aria-label="Acting role"
        >
          {roleButton("primary", "Primary user")}
          {roleButton("connected", "Connected account")}
        </div>
        <p className="mt-1.5 text-sm font-semibold">
          {settings.isPending
            ? "Loading…"
            : `Currently acting as: ${isPrimary ? "Primary user" : "Connected account"}`}
        </p>
      </section>

      <section
        className="mt-2 rounded-xl border px-3 py-2.5"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        <SectionTitle
          title="Undo policy"
          infoLabel="About the undo policy"
          info="The Undo button in Settings reverts the last action in the app. For each kind of action, choose whether it is Reversible — the Undo can revert it — or Permanent — it applies for good, the Undo skips it, and its records read as permanent. Everything starts Reversible, including every Connected account action."
        />
        {!isPrimary && (
          <p
            className="mt-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold"
            style={{
              backgroundColor: "var(--amber-soft)",
              color: "var(--amber)",
            }}
          >
            Read-only while acting as a Connected account — only
            the Primary user can change this policy.
          </p>
        )}
        <ul className="mt-1 divide-y divide-[var(--border)]">
          {POLICY_ROWS.map((row) => {
            const mode = data?.policy[row.type];
            const isPermanent = mode === "permanent";
            return (
              <li key={row.type} className="py-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span className="text-sm font-bold">{row.label}</span>
                    <InfoNote
                      text={row.blurb}
                      ariaLabel={`About ${row.label}`}
                    />
                  </span>
                  <span
                    className="flex rounded-full p-0.5"
                    style={{ backgroundColor: "var(--surface-alt)" }}
                    role="group"
                    aria-label={`${row.label} policy`}
                  >
                    {(["reversible", "permanent"] as const).map((m) => {
                      const active = isPermanent === (m === "permanent");
                      return (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={active}
                          disabled={
                            !isPrimary || setPolicy.isPending || active
                          }
                          onClick={() =>
                            setPolicy.mutate({ type: row.type, mode: m })
                          }
                          className="hit24y min-h-0 rounded-full px-2.5 py-1 text-xs font-bold disabled:opacity-100"
                          style={
                            active
                              ? {
                                  backgroundColor: "var(--accent)",
                                  color: "var(--accent-text)",
                                }
                              : { color: "var(--dim)" }
                          }
                        >
                          {m === "permanent" ? "Permanent" : "Reversible"}
                        </button>
                      );
                    })}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        {note && (
          <p className="mt-2 text-sm font-semibold" role="status">
            {note}
          </p>
        )}
      </section>
    </div>
  );
}
