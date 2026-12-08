import { useSyncExternalStore } from "react";

/**
 * Day / Night appearance mode (Derek's request, 2026-11-22) —
 * PER SIDE (Derek's correction, same day): HIT and BIT each
 * have their own independent Day/Night choice, made in that
 * side's own Accessibility / Appearance tab (AccountPolicy.tsx,
 * which receives the side as a prop). One side can sit in Night
 * mode while the other stays in Day.
 *
 * The whole app's colours come from the tokens in theme.css.
 * Day mode — a soft beige background — is the base palette and
 * the default look. Night mode is the app's previous dark
 * palette, declared under `[data-theme="night"]` there. Each
 * side's root element carries data-theme="night" while that
 * side is in Night mode (the HIT side root and HitFirstScreen
 * in App.tsx, the .bit-scope root in BitApp.tsx), so the stamp
 * skins exactly that side's subtree — including its doorway
 * snapshot on the chooser, which shows each side in its own
 * mode. App.tsx additionally mirrors the OPEN side's mode onto
 * <html> so the page backdrop and safe-area scrim behind the
 * side follow it too; the chooser itself is always Day.
 *
 * Each side's choice is remembered separately in localStorage
 * (one key per side), so both survive between launches. The
 * stores initialise from localStorage at module load and the
 * stamps are plain React attributes, so a side's first render
 * already carries its remembered mode — no flash of the wrong
 * one.
 */
export type ThemeMode = "day" | "night";
export type ThemeSide = "hit" | "bit";

const STORAGE_KEYS: Record<ThemeSide, string> = {
  hit: "hitbit-theme-mode-hit",
  bit: "hitbit-theme-mode-bit",
};

interface SideStore {
  mode: ThemeMode;
  listeners: Set<() => void>;
}

function readStoredMode(side: ThemeSide): ThemeMode {
  try {
    return window.localStorage.getItem(STORAGE_KEYS[side]) === "night"
      ? "night"
      : "day";
  } catch {
    return "day";
  }
}

const stores: Record<ThemeSide, SideStore> = {
  hit: { mode: readStoredMode("hit"), listeners: new Set() },
  bit: { mode: readStoredMode("bit"), listeners: new Set() },
};

export function getThemeMode(side: ThemeSide): ThemeMode {
  return stores[side].mode;
}

export function setThemeMode(side: ThemeSide, mode: ThemeMode) {
  const store = stores[side];
  store.mode = mode;
  try {
    window.localStorage.setItem(STORAGE_KEYS[side], mode);
  } catch {
    // Storage unavailable (private mode, quotas): the mode
    // still applies for this session via the side's stamp.
  }
  store.listeners.forEach((notify) => notify());
}

/** The current mode for one side, with its setter. */
export function useThemeMode(
  side: ThemeSide,
): [ThemeMode, (mode: ThemeMode) => void] {
  const store = stores[side];
  const mode = useSyncExternalStore(
    (onStoreChange) => {
      store.listeners.add(onStoreChange);
      return () => {
        store.listeners.delete(onStoreChange);
      };
    },
    () => store.mode,
  );
  return [mode, (next: ThemeMode) => setThemeMode(side, next)];
}

/** The data-theme stamp for a side's root element. */
export function themeStamp(mode: ThemeMode): "night" | undefined {
  return mode === "night" ? "night" : undefined;
}
