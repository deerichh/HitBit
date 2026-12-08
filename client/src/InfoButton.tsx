import type { ReactNode } from "react";
import {
  INFO_BUTTON_STYLE,
  useHoldInfo,
  useListInfo,
} from "./popupHooks";

/**
 * The app-wide ⓘ info button (Derek's Info Button rule,
 * 2026-11-27 — applied uniformly over the whole app, HIT and
 * BIT, every tab): definition / explanatory text lives in one
 * of these, beside the heading, label, or control it explains,
 * instead of sitting as loose text on screen. Counts, prices,
 * statuses, errors, confirmations, and button labels stay on
 * screen — only the explanation moves in here.
 *
 * Behaviour is the app's one ⓘ spec (popupHooks.ts): content
 * past two rows is hold-to-show (press and hold; it fades
 * within 2 seconds of release), two rows or fewer latches open
 * on a tap until dismissed. The popup opens ABOVE the button
 * (Derek's rule, 2026-11-27: the thumb holding the button
 * covers anything that opens below it), clamped fully on
 * screen by the hook.
 */
export function InfoButton({
  ariaLabel,
  children,
  align = "left",
}: {
  ariaLabel: string;
  children: ReactNode;
  align?: "left" | "right";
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
          className={`info-popover pointer-events-none absolute bottom-full z-50 mb-1 w-72 max-w-[calc(100vw-2rem)] rounded-lg border px-2.5 py-1.5 text-left shadow-lg ${
            align === "right" ? "right-0" : "left-0"
          }`}
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            borderColor: "var(--border)",
            fontSize: 13,
            fontWeight: 400,
            lineHeight: 1.35,
            boxShadow: "var(--popup-shadow)",
            opacity: hold.fading ? 0 : 1,
            transition: "opacity 0.7s ease",
          }}
        >
          {children}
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
          // Overrides the global 3rem button minimum in
          // theme.css so the button stays small and quiet
          // beside what it explains; the .hit24 overlay grows
          // the tappable area to 48×48 without changing the
          // layout.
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

/** One paragraph of explanation inside an InfoButton popup. */
export function InfoText({ children }: { children: ReactNode }) {
  return <span className="block [&+&]:mt-1.5">{children}</span>;
}

/** Fixed height of one row inside an InfoListButton popup.
    The popup's scroller is capped at exactly ten rows
    (Derek, 2026-11-28): a shorter list sizes the popup to
    its rows; a longer one scrolls. */
export const INFO_LIST_ROW_PX = 36;
export const INFO_LIST_VISIBLE_ROWS = 10;

/**
 * The item-list ⓘ button (Derek, 2026-11-28, Dashboard
 * stock rows): the Info Button pattern applied to a LIST of
 * items instead of an explanation. The popup carries a
 * heading (the list's name + its count) and a scroller
 * capped at ten rows — `INFO_LIST_ROW_PX` ×
 * `INFO_LIST_VISIBLE_ROWS` — so exactly ten items show and
 * anything past that scrolls inside the popup. Unlike the
 * hold-to-show ⓘ, this popup latches on a tap and NEVER
 * closes on scroll or on a timer (see useListInfo in
 * popupHooks.ts): the user can scroll the whole list at
 * leisure. It opens above the button and clamps fully on
 * screen, like every ⓘ. Rows are InfoListRow children.
 */
export function InfoListButton({
  ariaLabel,
  heading,
  count,
  align = "left",
  children,
}: {
  ariaLabel: string;
  /** The popup's heading line — the list's name. */
  heading: string;
  /** How many items the list holds (drives the count line
      and the "scroll for all" footer past ten). */
  count: number;
  align?: "left" | "right";
  children: ReactNode;
}) {
  const list = useListInfo();
  return (
    <span
      data-list-info-root=""
      className="relative inline-flex shrink-0 items-center"
    >
      {list.visible && (
        <span
          ref={list.popupRef}
          role="dialog"
          aria-label={`${heading} — ${count} item${count === 1 ? "" : "s"}`}
          className={`absolute bottom-full z-50 mb-1 block w-80 max-w-[calc(100vw-2rem)] rounded-lg border text-left shadow-lg ${
            align === "right" ? "right-0" : "left-0"
          }`}
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            borderColor: "var(--border)",
            fontSize: 13,
            fontWeight: 400,
            lineHeight: 1.35,
            boxShadow: "var(--popup-shadow)",
          }}
        >
          <span
            className="flex items-baseline justify-between gap-2 border-b px-3 py-2"
            style={{ borderColor: "var(--border)" }}
          >
            <span className="text-sm font-extrabold">{heading}</span>
            <span
              className="whitespace-nowrap text-[13px] font-bold"
              style={{ color: "var(--dim)" }}
            >
              {count} item{count === 1 ? "" : "s"}
            </span>
          </span>
          <span
            className="block overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]"
            style={{
              maxHeight:
                INFO_LIST_ROW_PX * INFO_LIST_VISIBLE_ROWS,
              touchAction: "pan-y",
            }}
          >
            {children}
          </span>
          {count > INFO_LIST_VISIBLE_ROWS && (
            <span
              className="block border-t px-3 py-1.5 text-[12px] font-semibold"
              style={{
                borderColor: "var(--border)",
                color: "var(--dim)",
              }}
            >
              Scroll to see all {count}
            </span>
          )}
        </span>
      )}
      <button
        type="button"
        aria-label={ariaLabel}
        {...list.buttonProps}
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

/** One row of an InfoListButton popup: a fixed
    INFO_LIST_ROW_PX height (the ten-row cap counts on it),
    the item's name truncating on the left and its short
    detail (stock left, store, day · meal) on the right. An
    optional state tag (Derek, 2026-11-28) sits between the
    name and the detail: a small coloured pill stating the
    item's state outright — "Out" in red, "Low" in orange —
    so the state is read off the item itself, not inferred
    from which list it appears in. */
export function InfoListRow({
  main,
  detail,
  tag,
}: {
  main: string;
  detail?: string;
  tag?: { label: string; color: string; backgroundColor: string };
}) {
  return (
    <span
      className="flex items-center justify-between gap-2 border-b px-3 last:border-b-0"
      style={{
        height: INFO_LIST_ROW_PX,
        borderColor: "var(--border)",
      }}
    >
      <span className="min-w-0 truncate text-sm font-semibold">
        {main}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {tag && (
          <span
            className="rounded-full px-1.5 py-px text-[11px] font-extrabold"
            style={{
              color: tag.color,
              backgroundColor: tag.backgroundColor,
            }}
          >
            {tag.label}
          </span>
        )}
        {detail != null && detail !== "" && (
          <span
            className="shrink-0 whitespace-nowrap text-[13px] font-bold"
            style={{ color: "var(--dim)" }}
          >
            {detail}
          </span>
        )}
      </span>
    </span>
  );
}
