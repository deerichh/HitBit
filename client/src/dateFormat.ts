/**
 * The app's one date setup (Derek, 2026-11-19): dates show as
 * day, month, year — day two digits, month two digits, year
 * two digits — the whole date in brackets: "[19/11/26]".
 * Every user-facing date in the app formats through here so
 * the setup holds everywhere; date KEYS (ISO "2026-11-19"
 * strings the server stores and compares) are not display
 * and never pass through these helpers.
 *
 * The app's one clock (Derek, 2026-11-22): every timestamp,
 * "today" determination, and day boundary is computed in ONE
 * IANA time zone — the zone chosen in Settings (either side;
 * it is a single app-wide setting stored server-side on the
 * account settings row), defaulting to Eastern,
 * America/Toronto. The helpers below read the ACTIVE zone:
 * App.tsx stamps it from the saved setting on load, the
 * Settings picker stamps it the moment it changes, and the
 * last chosen zone is cached in localStorage so a fresh load
 * renders in the right zone before the settings query lands.
 * Nothing in the app should read the device's own timezone
 * for a user-facing date or a "today" again.
 */

export const DEFAULT_TIME_ZONE = "America/Toronto";

const TIME_ZONE_STORAGE_KEY = "hitbit-time-zone";

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

let activeTimeZone: string = DEFAULT_TIME_ZONE;
try {
  const saved =
    typeof window !== "undefined"
      ? window.localStorage.getItem(TIME_ZONE_STORAGE_KEY)
      : null;
  if (saved && isValidTimeZone(saved)) activeTimeZone = saved;
} catch {
  // Storage unavailable (private mode, tests): the default stands.
}

/** The zone every date in the app is currently computed in. */
export function appTimeZone(): string {
  return activeTimeZone;
}

/** Stamps the active zone (from the saved setting, or a fresh
    Settings pick) and caches it for the next load. */
export function setAppTimeZone(tz: string): void {
  if (!isValidTimeZone(tz)) return;
  activeTimeZone = tz;
  try {
    window.localStorage.setItem(TIME_ZONE_STORAGE_KEY, tz);
  } catch {
    // The in-memory zone still applies for this session.
  }
}

function partsInZone(
  d: Date,
  fields: Intl.DateTimeFormatOptions,
): Map<string, string> {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: activeTimeZone,
    ...fields,
  }).formatToParts(d);
  return new Map(parts.map((p) => [p.type, p.value]));
}

export function fmtDateDMY(input: Date | string | number): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  const p = partsInZone(d, {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
  return `[${p.get("day") ?? ""}/${p.get("month") ?? ""}/${p.get("year") ?? ""}]`;
}

/** A clock time on its own, the platform's en-CA shape
    ("9:32 a.m."), in the app's zone. */
export function fmtTimeDMY(input: Date | string | number): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-CA", {
    timeZone: activeTimeZone,
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Date and time together: "[19/11/26] · 9:32 a.m.". */
export function fmtDateTimeDMY(input: Date | string | number): string {
  const date = fmtDateDMY(input);
  const time = fmtTimeDMY(input);
  if (!date) return "";
  return time ? `${date} · ${time}` : date;
}

/** An instant's date KEY ("2026-11-19") in the app's zone —
    the day boundary every grouping and "today" check uses. */
export function dayKeyInZone(input: Date | string | number): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  const p = partsInZone(d, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return `${p.get("year") ?? ""}-${p.get("month") ?? ""}-${p.get("day") ?? ""}`;
}

/** Today's date key in the app's zone. */
export function todayKeyInZone(): string {
  return dayKeyInZone(new Date());
}
