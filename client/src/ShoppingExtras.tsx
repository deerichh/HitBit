import {
useEffect,
useRef,
useState,
type PointerEvent as ReactPointerEvent,
type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fileToBase64 } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";
import { fetchFullReceiptFiles } from "./pagedFetch";
import { fmtDateDMY, fmtDateTimeDMY, fmtTimeDMY } from "./dateFormat";
import { INFO_BUTTON_STYLE, useHoldInfo } from "./popupHooks";
import { TopPopupShell } from "./TopPopup";
import { InfoButton, InfoText } from "./InfoButton";

type ReceiptScansData = ApiResponse<typeof api, "getReceiptScans">;
type ReceiptScan = ReceiptScansData["scans"][number];
type ReceiptLine = ReceiptScan["lines"][number];

// The same rotating chevron the section headers use (points down
// when expanded, sideways when collapsed).
function Chevron({ collapsed }: { collapsed: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center self-center text-[var(--dim)] transition-transform duration-200"
      style={{ transform: collapsed ? "rotate(-90deg)" : "rotate(0deg)" }}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M3 5.5L7 9.5L11 5.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

function alertTime(iso: string): string {
  return fmtDateTimeDMY(iso);
}

/**
 * The small, visually quiet info (ⓘ) button for a section header,
 * with its popup listing — names only, one per line, no heading —
 * what the header's count counts (the app's one info-popup spec,
 * popupHooks: content past two rows is hold-to-show, two rows or
 * fewer latch open on a tap; the box is clamped inside the screen
 * either way). Restored 2026-11-22 for the Alerts strip and the
 * Receipt scans banner: Derek's header-ⓘ removal that day was
 * meant only for the top two Shopping List section banners
 * (Shopping List and Low Stock on Sale Now).
 */
function InfoListButton({
  names,
  emptyText,
  ariaLabel,
  align = "right",
}: {
  names: string[];
  emptyText: string;
  ariaLabel: string;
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
          className={`info-popover pointer-events-none absolute bottom-full z-50 mb-1 w-56 max-w-[calc(100vw-2rem)] rounded-lg border px-2.5 py-1.5 text-left shadow-lg ${align === "right" ? "right-0" : "left-0"}`}
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            borderColor: "var(--border)",
            fontSize: 13,
            boxShadow: "var(--popup-shadow)",
            opacity: hold.fading ? 0 : 1,
            transition: "opacity 0.7s ease",
          }}
        >
          {names.length > 0 ? (
            names.map((name, i) => (
              <span
                key={`${i}-${name}`}
                className="block font-semibold break-words"
              >
                {name}
              </span>
            ))
          ) : (
            <span className="block font-semibold break-words">
              {emptyText}
            </span>
          )}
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

/**
 * The prose sibling of InfoListButton: an ⓘ beside a section
 * header whose popup carries explanation text instead of a name
 * list (the Receipt log's filed-by-month explanation). Same
 * info-popup spec — hold-to-show past two rows, clamped fully
 * on screen.
 */
function InfoTextButton({
  text,
  ariaLabel,
  align = "left",
}: {
  text: string;
  ariaLabel: string;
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
          className={`info-popover pointer-events-none absolute bottom-full z-50 mb-1 w-60 max-w-[calc(100vw-2rem)] rounded-lg border px-2.5 py-1.5 text-left shadow-lg ${align === "right" ? "right-0" : "left-0"}`}
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            borderColor: "var(--border)",
            fontSize: 13,
            boxShadow: "var(--popup-shadow)",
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

/** A receipt money amount the way it belongs on a receipt: $12.34. */
function receiptMoneyText(value: number): string {
  return `$${value.toFixed(2)}`;
}

/**
 * A last-updated stamp that can't be missed (Beta 0.25): the
 * full date and time on its own — "[18/11/26] · 9:32 a.m." —
 * shown big in the scan pop-up, never buried inside a sentence.
 */
function receiptUpdatedStamp(iso: string): string {
  const d = new Date(iso);
  return `${fmtDateDMY(d)} · ${fmtTimeDMY(d)}`;
}

/** The grouping for a Receipt log file's matched lines:
    one entry per bought item, quantities combined and line
    prices totalled. A line already added to the inventory as
    a count from its New items row (addedAsCount) counts into
    addedQty instead of quantity: its stock is already in, so
    it carries no quantity chooser and Confirm never sends it
    again. A line stored as already counted (alreadyCounted —
    its purchase was recorded by the Shopping List's own
    Purchased confirmation) counts into countedQty instead:
    its stock is already in too, and it is never offered for
    another add. What remains in quantity is what the row's
    own Add can still top up. */
function mergeFileLineGroups(
  lines: ReceiptFile["lines"],
): {
  item: string;
  quantity: number;
  addedQty: number;
  countedQty: number;
  price: number | null;
}[] {
  const byItem = new Map<
    string,
    {
      item: string;
      quantity: number;
      addedQty: number;
      countedQty: number;
      price: number | null;
    }
  >();
  for (const l of lines) {
    if (l.item == null) continue;
    const key = l.item.trim().toLowerCase();
    const g = byItem.get(key);
    if (!g) {
      byItem.set(key, {
        item: l.item,
        quantity: l.addedAsCount || l.alreadyCounted ? 0 : l.quantity,
        addedQty: l.addedAsCount ? l.quantity : 0,
        countedQty: l.alreadyCounted ? l.quantity : 0,
        price: l.price,
      });
      continue;
    }
    if (l.addedAsCount) {
      g.addedQty += l.quantity;
    } else if (l.alreadyCounted) {
      g.countedQty += l.quantity;
    } else {
      g.quantity += l.quantity;
    }
    g.price =
      g.price == null && l.price == null
        ? null
        : Math.round(((g.price ?? 0) + (l.price ?? 0)) * 100) / 100;
  }
  return [...byItem.values()];
}

/**
 * Downscale a receipt photo before upload: phone photos are several
 * megabytes, and a long edge around 2000px keeps every receipt line
 * legible for the reader while the upload stays small. Falls back
 * to the original file whenever anything about the resize fails.
 */
async function prepareReceiptImage(
  file: File,
): Promise<{ dataBase64: string; mimeType: string }> {
  try {
    const bitmap = await createImageBitmap(file);
    const MAX_EDGE = 2000;
    const scale = Math.min(
      1,
      MAX_EDGE / Math.max(bitmap.width, bitmap.height),
    );
    if (scale >= 1 && file.type === "image/jpeg") {
      bitmap.close();
      return await fileToBase64(file);
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) throw new Error("no 2d context");
    ctx2d.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob) throw new Error("encode failed");
    return await fileToBase64(blob);
  } catch {
    return await fileToBase64(file);
  }
}

/**
 * Try to decode a QR code from the photo in the browser, using the
 * platform's BarcodeDetector when it exists (the same API the HIT
 * List barcode scanner uses). Receipts often carry a QR code, and
 * some receipts are only a QR code linking to a digital copy — the
 * decoded value is stored with the scan so the reader can follow
 * it to the digital receipt. Returns null when decoding isn't
 * supported or no QR code is found; the photo is still uploaded
 * either way and the reader attempts decoding on its side.
 */
async function decodeQrCode(file: File): Promise<string | null> {
  try {
    type Detector = new (options?: {
      formats?: string[];
    }) => {
      detect: (
        source: ImageBitmap,
      ) => Promise<{ rawValue?: string }[]>;
    };
    const BarcodeDetectorCtor = (
      window as unknown as { BarcodeDetector?: Detector }
    ).BarcodeDetector;
    if (!BarcodeDetectorCtor) return null;
    let detector: InstanceType<Detector>;
    try {
      detector = new BarcodeDetectorCtor({ formats: ["qr_code"] });
    } catch {
      detector = new BarcodeDetectorCtor();
    }
    const bitmap = await createImageBitmap(file);
    try {
      const codes = await detector.detect(bitmap);
      const value = codes[0]?.rawValue?.trim();
      return value ? value : null;
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

/**
 * Electric-banner text (Derek, 2026-11-19): receipt item lines
 * can run long (a store's full item text) and were cut off by
 * their row. A line whose text overflows sits at the start
 * briefly, then scrolls left at a readable speed until its end
 * is fully shown, rests there about a second, then resets to
 * the start and repeats while it's on screen. A line that fits
 * its row never moves. Only the text moves, clipped to its own
 * line — the row's layout and height never change. When
 * reduced motion is on, nothing auto-scrolls: the text sits
 * still, clipped as it was before.
 */
function MarqueeText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const outerRef = useRef<HTMLSpanElement | null>(null);
  const innerRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    let anim: Animation | null = null;
    let raf = 0;
    const start = () => {
      anim?.cancel();
      anim = null;
      const overflow = inner.scrollWidth - outer.clientWidth;
      if (overflow <= 1) return;
      if (
        window.matchMedia("(prefers-reduced-motion: reduce)")
          .matches
      ) {
        return;
      }
      const holdStartMs = 1200;
      const scrollMs = Math.max(1200, (overflow / 45) * 1000);
      const holdEndMs = 1000;
      const totalMs = holdStartMs + scrollMs + holdEndMs;
      anim = inner.animate(
        [
          { transform: "translateX(0px)", offset: 0 },
          {
            transform: "translateX(0px)",
            offset: holdStartMs / totalMs,
          },
          {
            transform: `translateX(${-overflow}px)`,
            offset: (holdStartMs + scrollMs) / totalMs,
          },
          {
            transform: `translateX(${-overflow}px)`,
            offset: 1,
          },
        ],
        { duration: totalMs, iterations: Infinity },
      );
    };
    raf = window.requestAnimationFrame(start);
    const ro = new ResizeObserver(() => start());
    ro.observe(outer);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      anim?.cancel();
    };
  }, [text]);

  return (
    <span
      ref={outerRef}
      className={`block min-w-0 overflow-hidden ${className ?? ""}`}
    >
      <span
        ref={innerRef}
        className="inline-block whitespace-nowrap will-change-transform"
      >
        {text}
      </span>
    </span>
  );
}

/**
 * Duplicate printed lines of one unmatched receipt item, folded
 * into a single row (the same grouping the recognized lines
 * get): quantities combined, line prices totalled — one counter
 * row per item bought, however many times it was rung up.
 */
function groupLeftoverLines(
  lines: { receiptText: string; quantity: number; price: number | null }[],
): { receiptText: string; quantity: number; price: number | null }[] {
  const byText = new Map<
    string,
    { receiptText: string; quantity: number; price: number | null }
  >();
  const order: { receiptText: string; quantity: number; price: number | null }[] = [];
  for (const l of lines) {
    const key = l.receiptText.trim().toLowerCase();
    const existing = byText.get(key);
    if (!existing) {
      const copy = {
        receiptText: l.receiptText,
        quantity: l.quantity,
        price: l.price,
      };
      byText.set(key, copy);
      order.push(copy);
      continue;
    }
    existing.quantity += l.quantity;
    existing.price =
      existing.price == null && l.price == null
        ? null
        : Math.round(((existing.price ?? 0) + (l.price ?? 0)) * 100) / 100;
  }
  return order;
}

/**
 * One receipt line the reader couldn't match to the HIT List,
 * with its plus/minus inventory counter (Derek, 2026-11-22):
 * the counter starts at the quantity bought on the receipt,
 * the user adjusts it, and Add puts the item into the
 * inventory AS A COUNT — a brand-new inventory item with that
 * starting stock when the item isn't in the inventory yet, or
 * that much added to its stock when it is — through
 * addReceiptItemAsCount, with no detour through the HIT List's
 * Add item form. The write lands on the inventory only; the
 * line then shows under the receipt's "Already in your
 * inventory" list, marked as added.
 */
function ReceiptNewItemRow({
  scanId,
  line,
  onAdded,
}: {
  scanId: number;
  line: { receiptText: string; quantity: number; price: number | null };
  onAdded: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [qty, setQty] = useState(() =>
    Math.min(999, Math.max(1, line.quantity || 1)),
  );
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: async () =>
      await api.addReceiptItemAsCount({
        scanId,
        receiptText: line.receiptText,
        quantity: qty,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        setError(null);
        onAdded(
          res.mode === "new"
            ? `Added ${res.item} to the inventory with a count of ${qty}.`
            : `Added ${qty} to ${res.item} — its count is now ${res.stock}.`,
        );
        queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
        queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
        queryClient.invalidateQueries({ queryKey: ["hit"] });
        queryClient.invalidateQueries({ queryKey: ["list"] });
      } else {
        setError(res.error ?? "That item couldn't be added. Try again.");
      }
    },
    onError: () => setError("That item couldn't be added. Try again."),
  });
  return (
    <li>
      {/* One line, never wrapping: the name takes what's left
          (its MarqueeText scrolls a long name, as the matched
          rows' names do), the counter and Add keep their
          size — the Item List's nested indent leaves only
          ~250px, which a wrapping row overshot. */}
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1">
          <MarqueeText
            text={line.receiptText}
            className="text-xs font-semibold text-[var(--text)]"
          />
          {line.price != null && (
            <span className="block text-xs text-[var(--dim)]">
              {receiptMoneyText(line.price)}
            </span>
          )}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label={`One fewer of ${line.receiptText} to add to the inventory`}
            disabled={qty <= 1 || add.isPending}
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 font-medium disabled:opacity-40"
          >
            −
          </button>
          <span className="min-w-6 text-center text-sm font-medium tabular-nums">
            {qty}
          </span>
          <button
            type="button"
            aria-label={`One more of ${line.receiptText} to add to the inventory`}
            disabled={add.isPending}
            onClick={() => setQty((q) => Math.min(999, q + 1))}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 font-medium disabled:opacity-40"
          >
            +
          </button>
        </span>
        <button
          type="button"
          aria-label={`Add ${line.receiptText} to the inventory as a count of ${qty}`}
          disabled={add.isPending}
          onClick={() => add.mutate()}
          className="shrink-0 rounded-full px-3 py-0.5 text-xs font-bold disabled:opacity-50"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--accent)",
            border: "1px solid var(--accent)",
          }}
        >
          {add.isPending ? "Adding…" : "Add"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-0.5 text-xs text-[var(--red)]">
          {error}
        </p>
      )}
    </li>
  );
}


/** The scan pop-up's matched lines, grouped the way the
    Receipt log's Item List groups them (mergeFileLineGroups):
    duplicate lines of one item fold into a single box —
    quantities combined, line prices totalled, the newest
    last-updated stamp kept — with the quantity split three
    ways: what the box's own Add can still top up (quantity),
    what this receipt already put into the inventory through
    a per-line add (addedQty), and what the Shopping List's
    own Purchased confirmation already recorded (countedQty).
    A box counts as already counted only when everything on
    it was counted and nothing on it was added or is left. */
type PopupMatchedGroup = {
  item: string;
  quantity: number;
  addedQty: number;
  countedQty: number;
  price: number | null;
  lastUpdatedAt: string | null;
  alreadyCounted: boolean;
};

function groupPopupMatchedLines(
  lines: ReceiptLine[],
): PopupMatchedGroup[] {
  const byItem = new Map<string, PopupMatchedGroup>();
  const order: PopupMatchedGroup[] = [];
  for (const l of lines) {
    if (l.item == null) continue;
    const key = l.item.trim().toLowerCase();
    let g = byItem.get(key);
    if (!g) {
      g = {
        item: l.item,
        quantity: 0,
        addedQty: 0,
        countedQty: 0,
        price: null,
        lastUpdatedAt: null,
        alreadyCounted: false,
      };
      byItem.set(key, g);
      order.push(g);
    }
    if (l.addedAsCount) {
      g.addedQty += l.quantity;
    } else if (l.alreadyCounted) {
      g.countedQty += l.quantity;
    } else {
      g.quantity += l.quantity;
    }
    g.price =
      g.price == null && l.price == null
        ? null
        : Math.round(((g.price ?? 0) + (l.price ?? 0)) * 100) / 100;
    if (
      l.lastUpdatedAt &&
      (!g.lastUpdatedAt ||
        new Date(l.lastUpdatedAt).getTime() >
          new Date(g.lastUpdatedAt).getTime())
    ) {
      g.lastUpdatedAt = l.lastUpdatedAt;
    }
  }
  for (const g of order) {
    g.alreadyCounted =
      g.countedQty > 0 && g.quantity === 0 && g.addedQty === 0;
  }
  return order;
}

/**
 * One matched item's box in the scan pop-up (Derek,
 * 2026-11-25): the box leads with its last-updated stamp, as
 * it always has — and now carries the same add path the
 * Receipt log's Item List rows have, because Derek found he
 * couldn't add anything from these boxes at all. While any
 * of the item's quantity is still addable, the box shows the
 * quantity counter (starting at the quantity left on the
 * receipt) and its own Add, which tops the existing item's
 * stock up by that amount through addReceiptMatchedItem —
 * the receipt writes to the inventory only, exactly as at
 * Confirm, and a partial add leaves the rest of the line on
 * the receipt, still addable here. A quantity already added
 * from this receipt, or already counted from the Shopping
 * List, shows as a marked note instead, with no Add: it
 * can't be added twice.
 */
function ReceiptMatchedPopupRow({
  scanId,
  group,
}: {
  scanId: number;
  group: PopupMatchedGroup;
}) {
  const queryClient = useQueryClient();
  const [qty, setQty] = useState(() =>
    Math.min(999, Math.max(1, group.quantity || 1)),
  );
  const [error, setError] = useState<string | null>(null);
  const [addedNote, setAddedNote] = useState<string | null>(null);
  const [countedNote, setCountedNote] = useState(false);
  const item = group.item;
  const add = useMutation({
    mutationFn: async () =>
      await api.addReceiptMatchedItem({
        scanId,
        item,
        quantity: qty,
      }),
    onSuccess: (res) => {
      if (res.ok && res.alreadyCounted) {
        setError(null);
        setCountedNote(true);
      } else if (res.ok) {
        setError(null);
        setAddedNote(
          res.stock != null
            ? `Added ${qty} to ${res.item ?? item} — its count is now ${res.stock}.`
            : `Added ${qty} to ${res.item ?? item}.`,
        );
      } else {
        setError(res.error ?? "That item couldn't be added. Try again.");
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
      queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
      queryClient.invalidateQueries({ queryKey: ["hit"] });
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
    onError: () =>
      setError("That item couldn't be added. Try again."),
  });
  const totalQty = group.quantity + group.addedQty + group.countedQty;
  const counted = group.alreadyCounted || countedNote;
  return (
    <li
      className="rounded-xl px-3 py-2"
      style={{ backgroundColor: "var(--surface-alt)" }}
    >
      {/* The update stamp leads the item's block — big, bold,
          on its own lines, so it can't be missed the way a
          timestamp inside a sentence was. An already-counted
          item (its purchase was recorded when it was marked
          Purchased on the Shopping List) says so in the same
          place, with the time it was counted. */}
      <p
        className="text-[13px] font-bold tracking-wide uppercase"
        style={{
          color: counted ? "var(--amber)" : "var(--dim)",
        }}
      >
        {counted ? "✓ Already counted" : "Last updated"}
      </p>
      <p className="text-xl leading-tight font-extrabold text-[var(--text)]">
        {group.lastUpdatedAt
          ? receiptUpdatedStamp(group.lastUpdatedAt)
          : "No update on record"}
      </p>
      <p className="mt-1 text-sm font-semibold text-[var(--text)]">
        {item}
        <span className="font-normal text-[var(--dim)]">
          {" "}
          × {totalQty}
          {group.price != null
            ? ` · ${receiptMoneyText(group.price)}`
            : ""}
        </span>
      </p>
      {counted ? (
        <p className="mt-0.5 text-[13px] font-semibold text-[var(--amber)]">
          Recorded from the Shopping List — won&rsquo;t be added
          again.
        </p>
      ) : (
        <>
          {group.addedQty > 0 && (
            <p
              className="mt-0.5 text-[13px] font-semibold"
              style={{ color: "var(--accent)" }}
            >
              ✓ {group.addedQty} already added to the inventory
              from this receipt
            </p>
          )}
          {group.countedQty > 0 && (
            <p className="mt-0.5 text-[13px] font-semibold text-[var(--amber)]">
              ✓ {group.countedQty} already counted from the
              Shopping List — not added again
            </p>
          )}
          {addedNote && (
            <p
              role="status"
              className="mt-0.5 text-[13px] font-semibold"
              style={{ color: "var(--accent)" }}
            >
              ✓ {addedNote}
            </p>
          )}
          {group.quantity > 0 && (
            <div className="mt-1.5 flex items-center gap-2">
              <span className="inline-flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  aria-label={`One fewer of ${item} to add`}
                  disabled={qty <= 1 || add.isPending}
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 font-medium disabled:opacity-40"
                >
                  −
                </button>
                <span className="min-w-6 text-center text-sm font-medium tabular-nums">
                  {qty}
                </span>
                <button
                  type="button"
                  aria-label={`One more of ${item} to add`}
                  disabled={add.isPending}
                  onClick={() =>
                    setQty((q) => Math.min(999, q + 1))
                  }
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 font-medium disabled:opacity-40"
                >
                  +
                </button>
              </span>
              <button
                type="button"
                aria-label={`Add ${qty} of ${item} from this receipt — tops up the count already in your inventory`}
                disabled={add.isPending}
                onClick={() => add.mutate()}
                className="shrink-0 rounded-full px-3 py-0.5 text-xs font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--surface)",
                  color: "var(--accent)",
                  border: "1px solid var(--accent)",
                }}
              >
                {add.isPending ? "Adding…" : "Add"}
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="mt-0.5 text-xs text-[var(--red)]">
              {error}
            </p>
          )}
        </>
      )}
    </li>
  );
}

/**
 * The pop-up shown when a receipt's read lands (Beta 0.25;
 * timestamp banner Beta 0.26): the last-updated date and time
 * sits prominently ON ITS OWN at the very top of the pop-up —
 * a bordered banner directly under the title, before any
 * other words — after Derek saw a first version where the
 * time sat inside a sentence and he never saw it. When any
 * item on the receipt was already counted (its purchase was
 * already recorded by the Shopping List's own Purchased
 * confirmation), the banner is the already-counted one: it
 * says "Already counted — last updated" with that update's
 * date and time big, so the Coconut Milk case — finish-shop
 * +7 at 10:32 a.m., then the receipt for the same 7 — reads
 * at a glance as already updated at 10:32 a.m. Below the
 * banner, each item still leads its own block with its
 * last-updated stamp. Confirm skips already-counted items
 * server-side, so the same shopping trip can't be added
 * twice. Each block — a "Last Updated box" — also carries
 * its own quantity counter and Add (Derek, 2026-11-25: he
 * couldn't add anything from these boxes), which tops the
 * item up in the inventory right there through the same
 * addReceiptMatchedItem the Receipt log's Item List rows
 * use; anything not added in the pop-up is still added by
 * Confirm in the review below. Closing the pop-up lands on
 * the receipt's own entry in the Receipt log, where Add to
 * inventory records them — the Add click is the whole action
 * (Derek, 2026-11-19: no separate log / Done finishing step
 * after it).
 */
function ReceiptScanPopup({
  scan,
  onClose,
}: {
  scan: ReceiptScan;
  onClose: () => void;
}) {
  // The result of adding a not-yet-in-inventory item as a
  // count from its counter row below, said right here in the
  // pop-up (the row itself leaves the unmatched list and the
  // item joins the matched list above once the add lands).
  const [addedNote, setAddedNote] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const matched = groupPopupMatchedLines(
    scan.lines.filter((l) => l.item != null),
  );
  const unmatched = scan.lines.filter((l) => l.item == null);
  // The top banner's stamp (Beta 0.26): when any matched item
  // was already counted, the banner shows THAT update — the
  // newest last-updated time among the already-counted lines;
  // otherwise it shows the newest last-updated time among all
  // matched lines. One stamp, on its own, at the top.
  const alreadyCountedLines = matched.filter((l) => l.alreadyCounted);
  const bannerIsAlready = alreadyCountedLines.length > 0;
  const bannerLines = bannerIsAlready ? alreadyCountedLines : matched;
  const bannerStampIso = bannerLines.reduce<string | null>(
    (latest, l) => {
      if (!l.lastUpdatedAt) return latest;
      if (!latest) return l.lastUpdatedAt;
      return new Date(l.lastUpdatedAt).getTime() >
        new Date(latest).getTime()
        ? l.lastUpdatedAt
        : latest;
    },
    null,
  );
  return (
    <TopPopupShell onBackdropClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Receipt scanned — the items it found and when each was last updated"
        className="w-full max-w-md rounded-2xl p-4 shadow-xl"
        style={{ backgroundColor: "var(--surface)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 text-lg font-extrabold text-[var(--text)]">
            Receipt scanned
          </h2>
          <button
            type="button"
            aria-label="Close this pop-up"
            onClick={onClose}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg text-[var(--dim)]"
          >
            ×
          </button>
        </div>
        {/* Last-updated banner (Beta 0.26): the date and time
            on its own at the very top of the pop-up, before
            any other words — big, bold, bordered, centred —
            so it can't be missed the way a timestamp buried
            in a sentence was. For an already-counted item it
            names that update: e.g. Coconut Milk already
            updated at 10:32 a.m. from the Shopping List. */}
        {matched.length > 0 && (
          <div
            role="status"
            aria-label={
              bannerStampIso
                ? `${bannerIsAlready ? "Already counted, last updated" : "Last updated"} ${receiptUpdatedStamp(bannerStampIso)}`
                : bannerIsAlready
                  ? "Already counted"
                  : "No inventory update on record"
            }
            className="mt-3 rounded-xl px-4 py-3 text-center"
            style={{
              backgroundColor: bannerIsAlready
                ? "var(--amber-soft)"
                : "var(--accent-soft)",
              border: `2px solid ${bannerIsAlready ? "var(--amber)" : "var(--accent)"}`,
            }}
          >
            <p
              className="text-[13px] font-extrabold tracking-widest uppercase"
              style={{
                color: bannerIsAlready
                  ? "var(--amber)"
                  : "var(--accent)",
              }}
            >
              {bannerIsAlready
                ? "✓ Already counted — last updated"
                : "Last updated"}
            </p>
            <p className="mt-1 text-2xl leading-tight font-extrabold text-[var(--text)]">
              {bannerStampIso
                ? receiptUpdatedStamp(bannerStampIso)
                : "No update on record"}
            </p>
            {bannerIsAlready && (
              <p
                className="mt-1 text-sm font-bold"
                style={{ color: "var(--amber)" }}
              >
                Already updated from the Shopping List — won&rsquo;t
                be added again
              </p>
            )}
          </div>
        )}
        <p className="mt-2 text-xs text-[var(--dim)]">
          Sent {alertTime(scan.createdAt)}
          {scan.note ? ` · ${scan.note}` : ""}
        </p>
        {matched.length > 0 ? (
          <ul className="mt-2 flex flex-col gap-2">
            {matched.map((g) => (
              <ReceiptMatchedPopupRow
                key={`${scan.id}:${g.item}:${g.quantity}:${g.addedQty}:${g.countedQty}`}
                scanId={scan.id}
                group={g}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Nothing on this receipt matched the HIT List.
          </p>
        )}
        {unmatched.length > 0 && (
          <div className="mt-3">
            <p className="text-[13px] font-bold text-[var(--dim)]">
              Also on this receipt — not in your inventory yet:
            </p>
            <ul className="mt-0.5 flex flex-col gap-1.5">
              {groupLeftoverLines(unmatched).map((l) => (
                <ReceiptNewItemRow
                  key={l.receiptText}
                  scanId={scan.id}
                  line={l}
                  onAdded={setAddedNote}
                />
              ))}
            </ul>
          </div>
        )}
        {addedNote && (
          <p role="status" className="mt-2 text-xs text-[var(--dim)]">
            {addedNote}
          </p>
        )}
        {scan.total != null && (
          <p className="mt-2 text-sm font-bold text-[var(--text)]">
            Receipt total: {receiptMoneyText(scan.total)}
          </p>
        )}
        <p className="mt-3">
          <InfoButton ariaLabel="About reviewing a receipt scan">
            <InfoText>
              Each matched item&rsquo;s own Add tops it up in
              the inventory right away, at the amount on its
              counter; anything you don&rsquo;t add here is
              added when you confirm in the review below. An
              item marked Already counted isn&rsquo;t added
              either way: it was already recorded when it was
              marked Purchased on the Shopping List. A new
              item&rsquo;s own Add puts that item into the
              inventory as a count right away too.
            </InfoText>
          </InfoButton>
        </p>
        <button
          type="button"
          aria-label="Close this pop-up and review the receipt scan"
          onClick={onClose}
          className="mt-3 w-full rounded-full px-4 py-2 text-sm font-bold"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
        >
          Review &amp; confirm
        </button>
      </div>
    </TopPopupShell>
  );
}

type ReceiptFilesData = ApiResponse<typeof api, "getReceiptFiles">;
type ReceiptFile = ReceiptFilesData["files"][number];

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** A month's short stamp form (Derek, 2026-11-22): the first
 * three letters of its name in capitals — "NOV" — the form
 * the Receipt log's month headers and range lines use, the
 * same abbreviation the app's calendars stamp ("NOV/26"). */
function monthAbbr(month: number): string {
  return (MONTH_NAMES[month - 1] ?? "").slice(0, 3).toUpperCase();
}

const FILE_STATUS_LABEL: Record<ReceiptFile["status"], string> = {
  pending: "Waiting to be read",
  proposed: "Ready to review",
  confirmed: "Logged",
  dismissed: "Dismissed",
};

/**
 * The month a receipt photo belongs to, in the user's own
 * timezone (America/Toronto — the app's dates are Toronto
 * dates): a photo sent late on the 31st files under that month,
 * not the next one.
 */
function receiptFileMonth(iso: string): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date(iso));
  return {
    year: Number(parts.find((p) => p.type === "year")?.value ?? 0),
    month: Number(parts.find((p) => p.type === "month")?.value ?? 0),
  };
}

/**
 * The month a receipt files under in the Receipt log: the
 * receipt's own month when its date was read (a plain calendar
 * date — no timezone shift), else the month the photo was sent,
 * in the user's own timezone (see receiptFileMonth).
 */
function receiptLogYearMonth(f: ReceiptFile): { year: number; month: number } {
  if (f.receiptDate) {
    const [y = 0, m = 0] = f.receiptDate.split("-").map(Number);
    if (y > 0 && m >= 1 && m <= 12) return { year: y, month: m };
  }
  return receiptFileMonth(f.createdAt);
}

/** A receipt's date the way the log shows it: "[18/11/26]"
    (the app's date setup). */
function receiptDateLabel(yyyyMmDd: string): string {
  const [y = 0, m = 0, d = 0] = yyyyMmDd.split("-").map(Number);
  if (y === 0 || m === 0 || d === 0) return yyyyMmDd;
  return fmtDateDMY(new Date(y, m - 1, d));
}

/**
 * The receipt view's open state, kept outside the components
 * (Derek, 2026-11-19): the Shopping List tab unmounts when the
 * user switches tabs, so this snapshot is what a return trip
 * restores from: the Receipt scans dropdown, the Receipt log,
 * its month groups, the opened receipt entries and their Item
 * List sections all come back exactly as they were. First
 * visits read the defaults: the Receipt log and its month
 * groups start collapsed.
 */
let savedScansOpenOverride: boolean | null = null;
let savedLogOpen = false;
let savedMonthKeys: string[] = [];
let savedOpenReceiptIds: number[] = [];
let savedOpenItemListIds: number[] = [];
let savedClosedItemListIds: number[] = [];

// ---- Swipe-to-delete row (Receipt log) ---------------------------
// The same swipe pattern as the BIT side's rows and saved
// requisitions (SwipeToDeleteRow in BitApp.tsx): sliding the
// entry left exposes a red Delete box on the right — an 88px
// target exactly as tall as the entry, showing just a small
// lowercase "x" — and tapping Delete removes the entry. The
// whole entry slides as one piece; the drag works with touch
// and mouse alike (pointer events), snaps open past the halfway
// point, and a tap on the entry while it is open — or a slide
// back to the right — closes it without deleting. The Delete
// box is a real button with its own accessible name, so it can
// also be reached and used without the gesture; focusing it
// slides the entry open so it is visible. A drag suppresses the
// click that would otherwise land on the control the finger or
// mouse lets go over, so a swipe never taps a stepper or toggle
// inside the entry. The sliding layer's background is the page
// background: log entries are unboxed rows sitting on it, so
// the slide covers the red box without changing how a resting
// entry looks. At rest the layer carries NO transform — a
// transform, even translateX(0), would make it the containing
// block for any position:fixed pop-up rendered inside the
// entry (the same phone bug the BIT rows hit, 2026-11-19).
const SWIPE_DELETE_WIDTH = 88;

export function SwipeDeleteRow({
  deleteLabel,
  onDelete,
  layerBackground,
  children,
}: {
  /** The Delete box's accessible name. */
  deleteLabel: string;
  onDelete: () => void;
  /** The sliding layer's background. Defaults to the page
   * background (the Receipt log's unboxed rows); the Shopping
   * List's rows sit on a surface panel, so they pass the
   * surface colour — the slide then covers the Delete box
   * without changing how a resting row looks. */
  layerBackground?: string;
  children: ReactNode;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    base: number;
    active: boolean;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      base: dx,
      active: false,
      moved: false,
    };
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const deltaX = e.clientX - drag.startX;
    const deltaY = e.clientY - drag.startY;
    if (!drag.active) {
      // Only a mostly-horizontal pull takes over the gesture;
      // a vertical one is the page scrolling and is left alone.
      if (Math.abs(deltaX) < 8) return;
      if (Math.abs(deltaY) > Math.abs(deltaX)) {
        dragRef.current = null;
        return;
      }
      drag.active = true;
      setDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* capture is a nicety, not a requirement */
      }
    }
    drag.moved = true;
    setDx(
      Math.max(
        -SWIPE_DELETE_WIDTH,
        Math.min(0, drag.base + deltaX),
      ),
    );
  }
  function endDrag() {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (drag?.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 50);
    }
    // Snap: past halfway stays open on the Delete box; anything
    // less slides shut.
    setDx((cur) => (cur <= -SWIPE_DELETE_WIDTH / 2 ? -SWIPE_DELETE_WIDTH : 0));
  }
  return (
    <div
      className="relative overflow-hidden rounded-xl"
      onClickCapture={(e) => {
        if (suppressClickRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <button
        type="button"
        aria-label={deleteLabel}
        onFocus={() => setDx(-SWIPE_DELETE_WIDTH)}
        onClick={() => {
          setDx(0);
          onDelete();
        }}
        className="absolute inset-y-0 right-0 flex min-h-0 items-center justify-center text-lg font-semibold leading-none"
        style={{
          width: SWIPE_DELETE_WIDTH,
          backgroundColor: "var(--red)",
          color: "#ffffff",
        }}
      >
        x
      </button>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
          // A tap on the entry while the Delete box is open just
          // closes it — captured here so the tap never reaches
          // the entry's own controls underneath.
          if (dx !== 0) {
            e.preventDefault();
            e.stopPropagation();
            setDx(0);
          }
        }}
        className="relative rounded-xl"
        style={{
          transform:
            dx !== 0 || dragging
              ? `translateX(${dx}px)`
              : undefined,
          transition: dragging ? undefined : "transform 0.18s ease-out",
          touchAction: "pan-y",
          backgroundColor: layerBackground ?? "var(--bg)",
        }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The "Receipt log" (Beta 0.25 as the photo archive; records
 * added Beta 0.27): every receipt the app has saved, filed by
 * month — each month labelled with its full span, the 1st
 * through the 28th, 29th, 30th or 31st as the month falls —
 * and, once a year holds receipts in all 12 of its months,
 * rolled up under that year, the same month-then-year filing
 * as the Receipt Logs spreadsheet. A confirmed receipt carries
 * its saved record — date, store, items with quantities and
 * prices, and the receipt total — written automatically when
 * the scan was confirmed; a receipt still waiting shows the
 * lines its read found so far. Each month heads with the total
 * spent across its recorded receipts. Tapping a receipt's
 * photo (or its row) opens that receipt's own detail: the
 * full receipt photo itself, right there in the detail (the
 * stored photo's raw file link only ever offered a download,
 * never the picture) but starting COLLAPSED behind its Show
 * photo button, and — only inside that opened detail, never
 * in this list itself — the receipt's Item List dropdown,
 * which starts EXPANDED (both defaults Derek, 2026-11-22)
 * (Derek, 2026-11-22): its items organised into "Already in
 * your inventory" (the items the scan matched, isolated in
 * their own group — Derek, 2026-11-25: every line on the
 * receipt is eligible for Add, so each matched row carries
 * its own quantity chooser and Add, which tops up the item
 * already in the inventory; a receipt still waiting for
 * review also carries the Add to inventory button there,
 * which adds the rows' remaining amounts all at once and
 * completes the receipt) and "New items" (the lines that
 * matched nothing, each with its plus/minus inventory counter
 * — Derek, 2026-11-22: the counter starts at the quantity
 * bought, and its Add puts the item into the inventory as a
 * count, a new item with that starting stock or that much
 * added to an existing item's stock, with no trip through
 * the HIT List's Add item form). A dismissed receipt's lines
 * are listed plainly in both groups — it was thrown away, so
 * nothing on it is addable.
 */
function ReceiptFilesArchive() {
  const queryClient = useQueryClient();
  const filesQuery = useQuery({
    queryKey: ["receipt-files"],
    queryFn: () => fetchFullReceiptFiles(),
  });
  // The log itself, its month groups and the opened receipt
  // entries all START COLLAPSED (Derek, 2026-11-19) — the
  // header shows, and tapping a header expands it as before.
  // The states initialise from the module snapshot above and
  // write back to it, so a return trip restores them exactly
  // instead of resetting to collapsed.
  const [logOpen, setLogOpen] = useState<boolean>(
    () => savedLogOpen,
  );
  const [openKeys, setOpenKeys] = useState<Set<string>>(
    () => new Set(savedMonthKeys),
  );
  const [openReceipts, setOpenReceipts] = useState<Set<number>>(
    () => new Set(savedOpenReceiptIds),
  );
  // Each entry's Item List dropdown (Derek, 2026-11-22): the
  // Item List starts EXPANDED for every receipt — waiting for
  // review or finished, its items are the point of opening
  // the entry. (Earlier the same day only a waiting receipt
  // started open and a finished one started collapsed; Derek
  // settled it: expanded is the default.) A tap records an
  // explicit open/closed choice in these sets, which wins
  // over the default from then on.
  const [openItemLists, setOpenItemLists] = useState<Set<number>>(
    () => new Set(savedOpenItemListIds),
  );
  const [closedItemLists, setClosedItemLists] =
    useState<Set<number>>(() => new Set(savedClosedItemListIds));
  useEffect(() => {
    savedLogOpen = logOpen;
  }, [logOpen]);
  useEffect(() => {
    savedMonthKeys = [...openKeys];
  }, [openKeys]);
  useEffect(() => {
    savedOpenReceiptIds = [...openReceipts];
  }, [openReceipts]);
  useEffect(() => {
    savedOpenItemListIds = [...openItemLists];
  }, [openItemLists]);
  useEffect(() => {
    savedClosedItemListIds = [...closedItemLists];
  }, [closedItemLists]);
  const itemListOpenFor = (f: ReceiptFile): boolean =>
    openItemLists.has(f.id)
      ? true
      : closedItemLists.has(f.id)
        ? false
        : true;
  const toggleItemList = (f: ReceiptFile) => {
    if (itemListOpenFor(f)) {
      setOpenItemLists((prev) => {
        const next = new Set(prev);
        next.delete(f.id);
        return next;
      });
      setClosedItemLists((prev) => new Set(prev).add(f.id));
    } else {
      setClosedItemLists((prev) => {
        const next = new Set(prev);
        next.delete(f.id);
        return next;
      });
      setOpenItemLists((prev) => new Set(prev).add(f.id));
    }
  };
  // Receipt photos start COLLAPSED inside their detail
  // (Derek, 2026-11-22): opening a receipt shows its items,
  // not the picture — the photo waits behind its "Show
  // photo" button, which swaps to Hide photo while the photo
  // is up. (The 2026-11-19 arrangement showed the photo as
  // soon as the receipt opened; Derek reversed the default —
  // the items take the space, the photo is one tap away.)
  const [shownPhotos, setShownPhotos] = useState<Set<number>>(
    () => new Set(),
  );
  const togglePhoto = (id: number) =>
    setShownPhotos((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  const rows = filesQuery.data?.files ?? [];

  // Adding a still-unconfirmed receipt's items to the inventory
  // from inside its own detail: a receipt that is still waiting
  // for review ('proposed') can be confirmed right here, at the
  // rows where the quantities are chosen — duplicate lines of
  // one item grouped into a single row (quantities combined),
  // each row with its own quantity chooser, and the Add button
  // records exactly the chosen amounts through the same
  // confirmReceiptScan the receipt pop-up runs, so the
  // single-write path (the receipt writes to the inventory
  // only, and the inventory settles the Shopping List) is
  // unchanged. Without this, the detail listed the matched
  // items as plain text with no way to add them, and a receipt
  // opened from its photo looked like a dead end.
  // The result of finishing a receipt from its entry (Add to
  // inventory / Log amount only), reported as one status line
  // under the Receipt log header (Derek, 2026-11-22): it used
  // to land inside a per-entry "Actions" dropdown, which he
  // asked to have removed — the line says the same thing with
  // no dropdown to open.
  const [actionNote, setActionNote] = useState<string | null>(
    null,
  );
  // The quantities chosen in a receipt detail's add rows,
  // keyed `${fileId}:${item}`; a row with no entry keeps the
  // quantity its read grouped together.
  const [addQty, setAddQty] = useState<Record<string, number>>({});
  const confirmFile = useMutation({
    mutationFn: async (input: {
      f: ReceiptFile;
      lines: { item: string; quantity: number }[];
    }) =>
      await api.confirmReceiptScan({
        id: input.f.id,
        lines: input.lines,
      }),
    onSuccess: (res) => {
      let text: string;
      if (res.ok) {
        const parts: string[] = [];
        if (res.recorded > 0) {
          parts.push(
            `Added ${res.recorded} ${res.recorded === 1 ? "item" : "items"} from this receipt — inventory updated just now.`,
          );
        }
        if (res.alreadyCounted.length > 0) {
          parts.push(
            `${res.alreadyCounted.join(", ")} ${res.alreadyCounted.length === 1 ? "was" : "were"} already counted from the Shopping List — not added again.`,
          );
        }
        if (res.shoppingListItems.length > 0) {
          parts.push(
            `On the Shopping List, ${res.shoppingListItems.join(", ")} ${res.shoppingListItems.length === 1 ? "is" : "are"} marked Purchased.`,
          );
        }
        parts.push("The receipt is saved in the Receipt log.");
        text = parts.join(" ");
      } else {
        text = res.error ?? "Those items couldn't be saved. Try again.";
      }
      setActionNote(text);
      queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
      queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
      queryClient.invalidateQueries({ queryKey: ["hit"] });
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
    onError: () => {
      setActionNote("Those items couldn't be saved. Try again.");
    },
  });

  // Topping up ONE matched item from its own row (Derek,
  // 2026-11-25): every line on a receipt is eligible for Add —
  // a matched item's own Add updates the item already in the
  // inventory (its stock grows by the row's counter amount)
  // instead of adding everything at once or creating a
  // duplicate, and it works the same on a receipt still
  // waiting for review and on a finished one, whose matched
  // lines used to be listed with no way to add them. The
  // server folds the line to added-as-count, so the row comes
  // back marked as added and can't be added twice, and the
  // receipt's Confirm (while it is still waiting) skips it.
  const topUpFile = useMutation({
    mutationFn: async (input: {
      f: ReceiptFile;
      item: string;
      quantity: number;
    }) =>
      await api.addReceiptMatchedItem({
        scanId: input.f.id,
        item: input.item,
        quantity: input.quantity,
      }),
    onSuccess: (res, input) => {
      if (res.ok && res.alreadyCounted) {
        setActionNote(
          `${res.item ?? input.item} was already counted from the Shopping List — not added again.`,
        );
      } else if (res.ok) {
        setActionNote(
          res.stock != null
            ? `Added ${input.quantity} to ${res.item ?? input.item} — its count is now ${res.stock}.`
            : `Added ${input.quantity} to ${res.item ?? input.item}.`,
        );
      } else {
        setActionNote(
          res.error ?? "That item couldn't be added. Try again.",
        );
      }
      queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
      queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
      queryClient.invalidateQueries({ queryKey: ["hit"] });
      queryClient.invalidateQueries({ queryKey: ["list"] });
    },
    onError: () => {
      setActionNote("That item couldn't be added. Try again.");
    },
  });

  // Log amount only (Derek, 2026-11-19): for a read receipt
  // where NOTHING is to be added to inventory — the total is
  // counted toward the month's spending and the receipt
  // completes, through the server's one record write, so the
  // spend lands exactly once whichever way a receipt is
  // finished. (Not a revival of the removed Done button: that
  // one duplicated Add to inventory; this covers the opposite
  // case, no items at all.)
  const logAmount = useMutation({
    mutationFn: async (f: ReceiptFile) =>
      await api.logReceiptAmountOnly({ id: f.id }),
    onSuccess: (res, f) => {
      const total = res.total ?? f.total;
      setActionNote(
        res.ok
          ? total != null
            ? `Logged the amount only — ${receiptMoneyText(total)} counted toward this month's spending. No items were added to inventory.`
            : "Logged the amount only — no items were added to inventory."
          : (res.error ?? "That amount couldn't be logged. Try again."),
      );
      queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
      queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
    },
    onError: () => {
      setActionNote("That amount couldn't be logged. Try again.");
    },
  });

  // Swipe-to-delete (Derek, 2026-11-22): a receipt scanned
  // twice leaves a duplicate entry in the log. Swiping an
  // entry left and tapping the red Delete box removes it for
  // good through deleteReceiptScan — the scan, its saved
  // record and its photo go, and the record's total leaves
  // the month's spent total with it. The inventory is NOT
  // touched: stock the receipt added stays exactly as it
  // stands.
  const [deleteNote, setDeleteNote] = useState<string | null>(null);
  const deleteFile = useMutation({
    mutationFn: async (f: ReceiptFile) =>
      await api.deleteReceiptScan({ id: f.id }),
    onSuccess: (res, f) => {
      if (res.ok) {
        const name = `${f.store ?? "receipt"} receipt${f.receiptDate ? ` dated ${receiptDateLabel(f.receiptDate)}` : ""}`;
        setDeleteNote(
          `Deleted the ${name} from the Receipt log. Anything it added to the inventory stays as it is.`,
        );
        setOpenReceipts((prev) => {
          const next = new Set(prev);
          next.delete(f.id);
          return next;
        });
      } else {
        setDeleteNote(
          res.error ?? "That receipt couldn't be deleted. Try again.",
        );
      }
      queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
      queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
    },
    onError: () =>
      setDeleteNote("That receipt couldn't be deleted. Try again."),
  });

  type MonthGroup = { year: number; month: number; files: ReceiptFile[] };
  const byYear = new Map<number, Map<number, ReceiptFile[]>>();
  for (const f of rows) {
    const { year, month } = receiptLogYearMonth(f);
    if (year === 0 || month === 0) continue;
    let months = byYear.get(year);
    if (!months) {
      months = new Map();
      byYear.set(year, months);
    }
    const bucket = months.get(month) ?? [];
    bucket.push(f);
    months.set(month, bucket);
  }
  const years = [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, months]) => ({
      year,
      complete: months.size === 12,
      count: [...months.values()].reduce((n, fs) => n + fs.length, 0),
      months: [...months.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([month, fs]): MonthGroup => ({ year, month, files: fs })),
    }));

  const monthKey = (g: MonthGroup) => `m-${g.year}-${g.month}`;
  const isOpen = (key: string) => openKeys.has(key);
  const toggle = (key: string) =>
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });

  const toggleReceipt = (id: number) =>
    setOpenReceipts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });

  // One matched item's row in a receipt's Item List (Derek,
  // 2026-11-25): the matched items sit in their own group —
  // "Already in your inventory" — set apart from the New
  // items, and EVERY row carries an add path. While any of
  // the item's quantity is still addable, the row shows the
  // quantity chooser (starting at the quantity left on the
  // receipt) and its own Add, which tops the existing item's
  // stock up by that amount through addReceiptMatchedItem —
  // on a receipt still waiting for review and on a finished
  // one alike. A quantity already added from this receipt, or
  // already counted from the Shopping List, shows as a marked
  // note instead, with no Add: it can't be added twice.
  const renderMatchedRow = (
    f: ReceiptFile,
    g: ReturnType<typeof mergeFileLineGroups>[number],
  ) => {
    const qtyKey = `${f.id}:${g.item}`;
    const qty = addQty[qtyKey] ?? g.quantity;
    const toppingThis =
      topUpFile.isPending &&
      topUpFile.variables?.f.id === f.id &&
      topUpFile.variables?.item === g.item;
    return (
      <li key={qtyKey} className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">
          <MarqueeText
            text={g.item}
            className="text-xs font-semibold text-[var(--text)]"
          />
          {g.price != null && (
            <span className="block text-xs text-[var(--dim)]">
              {receiptMoneyText(g.price)}
            </span>
          )}
        </span>
        {g.quantity > 0 ? (
          <>
            <span className="inline-flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-label={`One fewer of ${g.item} to add`}
                disabled={qty <= 1 || toppingThis}
                onClick={() =>
                  setAddQty((prev) => ({
                    ...prev,
                    [qtyKey]: Math.max(1, qty - 1),
                  }))
                }
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 font-medium disabled:opacity-40"
              >
                −
              </button>
              <span className="min-w-6 text-center text-sm font-medium tabular-nums">
                {qty}
              </span>
              <button
                type="button"
                aria-label={`One more of ${g.item} to add`}
                disabled={toppingThis}
                onClick={() =>
                  setAddQty((prev) => ({
                    ...prev,
                    [qtyKey]: Math.min(999, qty + 1),
                  }))
                }
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 font-medium disabled:opacity-40"
              >
                +
              </button>
            </span>
            <button
              type="button"
              aria-label={`Add ${qty} of ${g.item} from this receipt — tops up the count already in your inventory`}
              disabled={toppingThis}
              onClick={() =>
                topUpFile.mutate({ f, item: g.item, quantity: qty })
              }
              className="shrink-0 rounded-full px-3 py-0.5 text-xs font-bold disabled:opacity-50"
              style={{
                backgroundColor: "var(--surface)",
                color: "var(--accent)",
                border: "1px solid var(--accent)",
              }}
            >
              {toppingThis ? "Adding…" : "Add"}
            </button>
          </>
        ) : g.addedQty > 0 ? (
          <span className="shrink-0 text-xs text-[var(--dim)]">
            × {g.addedQty}
          </span>
        ) : null}
        {g.addedQty > 0 && (
          <span
            className="w-full text-xs font-semibold"
            style={{ color: "var(--accent)" }}
          >
            ✓ {g.addedQty} already added to the inventory from
            this receipt
          </span>
        )}
        {g.countedQty > 0 && (
          <span
            className="w-full text-xs font-semibold"
            style={{ color: "var(--amber)" }}
          >
            ✓ {g.countedQty} already counted from the Shopping
            List — not added again
          </span>
        )}
      </li>
    );
  };

  const renderMonth = (g: MonthGroup) => {
    const key = monthKey(g);
    const open = isOpen(key);
    // The month's last day: the 28th, 29th, 30th or 31st, as
    // the month falls (day 0 of the next month).
    const lastDay = new Date(g.year, g.month, 0).getDate();
    // The month's total spent: the recorded receipts' totals
    // added up — the log's counterpart of the spreadsheet's
    // monthly summary.
    const recordedFiles = g.files.filter((f) => f.recorded);
    const monthTotal = recordedFiles.reduce(
      (sum, f) => sum + (f.total ?? 0),
      0,
    );
    const hasMonthTotal = recordedFiles.some((f) => f.total != null);
    return (
      <div key={key}>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} receipt log for ${MONTH_NAMES[g.month - 1]} ${g.year}`}
          onClick={() => toggle(key)}
          className="flex w-full items-center gap-1.5 py-1 text-left"
        >
          <Chevron collapsed={!open} />
          {/* Month stamp format (Derek, 2026-11-22): the
              header reads in the app's calendar stamp style —
              three-letter month in capitals, slash, two-digit
              year ("NOV/26") — and the range line beside it
              uses the same capital abbreviation ("NOV 1–30")
              instead of the full month name. The aria-label
              keeps the full month and year spelled out. */}
          <span className="text-sm font-bold text-[var(--text)]">
            {monthAbbr(g.month)}/{String(g.year).slice(2)}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs text-[var(--dim)]">
            {monthAbbr(g.month)} 1–{lastDay} · {g.files.length}{" "}
            {g.files.length === 1 ? "receipt" : "receipts"}
            {hasMonthTotal
              ? ` · ${receiptMoneyText(monthTotal)} spent`
              : ""}
          </span>
        </button>
        {open && (
          <ul className="flex flex-col gap-1 pb-1 pl-6">
            {g.files.map((f) => {
              const receiptOpen = openReceipts.has(f.id);
              const hasLines = f.lines.length > 0;
              // The detail opens whenever it has anything to
              // show: the receipt's lines, or its photo.
              const canOpen = hasLines || f.imageUrl != null;
              // The lines that went on the HIT List, and the
              // leftovers — the lines left on the receipt that
              // matched nothing. The leftovers live inside this
              // receipt's opened detail only (Beta 0.28).
              const matchedLines = f.lines.filter((l) => l.item != null);
              const leftoverLines = f.lines.filter((l) => l.item == null);
              // Duplicate lines of one item, grouped into a
              // single entry (Derek, 2026-11-19): the detail
              // shows the item once, quantities combined.
              const matchedGroups = mergeFileLineGroups(matchedLines);
              // The lines Add to inventory records: each
              // grouped item at the quantity chosen in its row.
              // Groups whose quantity all arrived as a count
              // already (addedQty only) send nothing — their
              // stock is already in the inventory.
              const chosenLines = matchedGroups
                .filter((g) => g.quantity > 0)
                .map((g) => ({
                  item: g.item,
                  quantity: addQty[`${f.id}:${g.item}`] ?? g.quantity,
                }));
              const addingThis =
                confirmFile.isPending &&
                confirmFile.variables?.f.id === f.id;
              const loggingThis =
                logAmount.isPending &&
                logAmount.variables?.id === f.id;
              const itemListOpen = itemListOpenFor(f);
              const receiptName = `${f.store ?? "receipt"} receipt${f.receiptDate ? ` dated ${receiptDateLabel(f.receiptDate)}` : ""}`;
              return (
                <li key={f.id}>
                  <SwipeDeleteRow
                    deleteLabel={`Delete the ${receiptName} from the Receipt log`}
                    onDelete={() => deleteFile.mutate(f)}
                  >
                  <div className="flex items-center gap-2">
                    {f.imageUrl ? (
                      // The picture is the way into this
                      // receipt's detail (Beta 0.28): tapping
                      // it opens the detail, which now shows
                      // the full photo itself — the photo is
                      // never a link out to the raw stored
                      // file, which only ever offered a
                      // download instead of the picture.
                      <button
                        type="button"
                        aria-expanded={receiptOpen}
                        aria-label={`${receiptOpen ? "Close" : "Open"} the ${receiptName} — its photo, its items and anything left on it`}
                        onClick={() => toggleReceipt(f.id)}
                        className="shrink-0"
                      >
                        <img
                          src={f.imageUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="h-10 w-10 rounded-md object-cover"
                          style={{ border: "1px solid var(--border)" }}
                        />
                      </button>
                    ) : (
                      <span
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md text-[13px] text-[var(--dim)]"
                        style={{ border: "1px solid var(--border)" }}
                      >
                        No photo
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={!canOpen}
                      aria-expanded={canOpen ? receiptOpen : undefined}
                      aria-label={
                        canOpen
                          ? `${receiptOpen ? "Hide" : "Show"} the ${hasLines ? "items" : "photo"} on the ${f.store ?? "receipt"} receipt${f.receiptDate ? ` dated ${receiptDateLabel(f.receiptDate)}` : ""}`
                          : undefined
                      }
                      onClick={() => toggleReceipt(f.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      {/* The entry's headline line — date, the
                          store's name as read, and its state.
                          A long store name used to be cut off
                          here; the line banners when it
                          overflows (MarqueeText). */}
                      <MarqueeText
                        text={`${f.receiptDate ? receiptDateLabel(f.receiptDate) : alertTime(f.createdAt)}${f.store ? ` · ${f.store}` : ""} · ${f.recorded ? "Logged" : FILE_STATUS_LABEL[f.status]}`}
                        className="text-[13px] font-semibold text-[var(--text)]"
                      />
                      <p className="truncate text-xs text-[var(--dim)]">
                        {f.itemCount}{" "}
                        {f.itemCount === 1 ? "item" : "items"}
                        {f.total != null
                          ? ` · Total ${receiptMoneyText(f.total)}`
                          : ""}
                        {canOpen
                          ? receiptOpen
                            ? hasLines
                              ? " · Hide items"
                              : " · Hide photo"
                            : hasLines
                              ? " · Show items"
                              : " · Show photo"
                          : ""}
                      </p>
                    </button>
                  </div>
                  {receiptOpen && canOpen && (
                    <div className="pb-1 pl-12 pr-1 pt-0.5">
                      {f.imageUrl && (
                        // The full photo, in the detail itself:
                        // the stored photo renders here at the
                        // width of the detail — the old "Open the
                        // full photo" link pointed at the raw
                        // stored file, which the browser only
                        // offered to save. The photo starts
                        // COLLAPSED (Derek, 2026-11-22): the
                        // "Show photo" button is what brings the
                        // picture up, and Hide photo folds it
                        // away again so the items keep the
                        // detail's space.
                        <>
                          <p className="mb-1">
                            <button
                              type="button"
                              aria-expanded={shownPhotos.has(f.id)}
                              aria-label={`${shownPhotos.has(f.id) ? "Hide" : "Show"} the photo of the ${receiptName}`}
                              onClick={() => togglePhoto(f.id)}
                              className="text-xs font-bold underline"
                              style={{ color: "var(--accent)" }}
                            >
                              {shownPhotos.has(f.id)
                                ? "Hide photo"
                                : "Show photo"}
                            </button>
                          </p>
                          {shownPhotos.has(f.id) && (
                            <img
                              src={f.imageUrl}
                              alt={`The full photo of the ${receiptName}`}
                              loading="lazy"
                              decoding="async"
                              className="mb-1.5 w-full rounded-lg object-contain"
                              style={{
                                border: "1px solid var(--border)",
                                maxHeight: "70vh",
                                backgroundColor: "var(--surface)",
                              }}
                            />
                          )}
                        </>
                      )}
                      {f.amountOnly && (
                        // Logged the amount only, as a plain
                        // line in the detail (Derek, 2026-11-22):
                        // it used to sit inside the entry's
                        // "Actions" dropdown, which he asked to
                        // have removed — the fact itself still
                        // belongs on the entry, since the
                        // headline only says "Logged" either way.
                        <p className="mt-1 text-xs text-[var(--dim)]">
                          Logged the amount only
                          {f.total != null
                            ? ` — ${receiptMoneyText(f.total)} counted toward this month's spending`
                            : ""}
                          . No items were added to inventory.
                        </p>
                      )}
                      {(matchedGroups.length > 0 ||
                        leftoverLines.length > 0) && (
                        // Item List (Derek, 2026-11-22): the
                        // receipt's items live in their own
                        // dropdown inside the entry, organised
                        // into two lists — "Already in your
                        // inventory", the items the scan matched
                        // (each row's own Add tops that item up;
                        // while the receipt waits for review,
                        // the Add to inventory button under the
                        // rows adds their remaining amounts all
                        // at once), and "New items", the lines
                        // that matched nothing, each with its
                        // own plus/minus inventory counter whose
                        // Add puts the item into the inventory
                        // as a count. A list with no items
                        // doesn't show, and the dropdown itself
                        // shows only when the receipt has items
                        // at all.
                        <div className="mt-1.5">
                          <button
                            type="button"
                            aria-expanded={itemListOpen}
                            aria-label={`${itemListOpen ? "Collapse" : "Expand"} the item list for the ${receiptName}`}
                            onClick={() => toggleItemList(f)}
                            className="flex items-center gap-1.5 py-0.5 text-left"
                          >
                            <Chevron collapsed={!itemListOpen} />
                            <span className="text-[13px] font-bold text-[var(--text)]">
                              Item List
                            </span>
                          </button>
                          {itemListOpen && (
                            <div className="pl-5 pt-0.5">
                              {matchedGroups.length > 0 && (
                                <div>
                                  {/* The matched items, isolated
                                      in their own group (Derek,
                                      2026-11-25): the heading
                                      says plainly that these are
                                      already in the inventory —
                                      their Adds update those
                                      items rather than adding
                                      new ones. */}
                                  <p className="text-[13px] font-bold text-[var(--dim)]">
                                    Already in your inventory
                                  </p>
                                  {f.status === "dismissed" ? (
                                    // A dismissed receipt's
                                    // matched lines, listed
                                    // plainly: the receipt was
                                    // thrown away, so nothing on
                                    // it is addable — its lines
                                    // stay as its record only.
                                    <ul className="mt-0.5 flex flex-col gap-0.5">
                                      {matchedGroups.map((g) => (
                                        <li
                                          key={`${f.id}-m-${g.item}`}
                                          className="flex items-baseline gap-2 text-xs"
                                        >
                                          <MarqueeText
                                            text={g.item}
                                            className="flex-1 text-[var(--text)]"
                                          />
                                          <span className="shrink-0 text-[var(--dim)]">
                                            ×{" "}
                                            {g.quantity +
                                              g.addedQty +
                                              g.countedQty}
                                          </span>
                                          <span className="shrink-0 font-semibold text-[var(--text)]">
                                            {g.price != null
                                              ? receiptMoneyText(g.price)
                                              : "—"}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    // Every matched row carries
                                    // its own quantity chooser
                                    // and Add (renderMatchedRow):
                                    // the Add tops up just that
                                    // item, on a finished receipt
                                    // as much as on a waiting
                                    // one. A receipt still
                                    // waiting for review is also
                                    // finished right here (Derek,
                                    // 2026-11-19): the Add to
                                    // inventory button under the
                                    // rows records the rows'
                                    // remaining chosen amounts
                                    // all at once — the Add click
                                    // itself completes the
                                    // receipt, through the same
                                    // confirmReceiptScan the
                                    // receipt pop-up runs; there
                                    // is no separate log / Done
                                    // step after it. Rows already
                                    // added one by one are
                                    // skipped by that Confirm, so
                                    // nothing is recorded twice.
                                    <div className="mt-1">
                                      <ul className="flex flex-col gap-1.5">
                                        {matchedGroups.map((g) =>
                                          renderMatchedRow(f, g),
                                        )}
                                      </ul>
                                      {f.status === "proposed" &&
                                        chosenLines.length > 0 && (
                                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                            <button
                                              type="button"
                                              aria-label={`Add the items on the ${receiptName} to the inventory`}
                                              disabled={addingThis}
                                              onClick={() =>
                                                confirmFile.mutate({
                                                  f,
                                                  lines: chosenLines,
                                                })
                                              }
                                              className="rounded-full px-4 py-1 text-sm font-bold disabled:opacity-50"
                                              style={{
                                                backgroundColor:
                                                  "var(--accent)",
                                                color:
                                                  "var(--accent-text)",
                                              }}
                                            >
                                              {addingThis
                                                ? "Adding…"
                                                : "Add to inventory"}
                                            </button>
                                          </div>
                                        )}
                                    </div>
                                  )}
                                </div>
                              )}
                              {leftoverLines.length > 0 && (
                                <div className="mt-1.5">
                                  <p className="text-[13px] font-bold text-[var(--dim)]">
                                    New items
                                  </p>
                                  {f.status === "dismissed" ? (
                                    // A dismissed receipt's
                                    // leftover lines, listed
                                    // plainly like its matched
                                    // ones: the receipt was
                                    // thrown away, so nothing
                                    // on it is addable.
                                    <ul className="mt-0.5 flex flex-col gap-0.5">
                                      {groupLeftoverLines(
                                        leftoverLines,
                                      ).map((l) => (
                                        <li
                                          key={`${f.id}-left-${l.receiptText}`}
                                          className="flex items-baseline gap-2 text-xs"
                                        >
                                          <MarqueeText
                                            text={l.receiptText}
                                            className="flex-1 text-[var(--text)]"
                                          />
                                          <span className="shrink-0 text-[var(--dim)]">
                                            × {l.quantity}
                                          </span>
                                          <span className="shrink-0 font-semibold text-[var(--text)]">
                                            {l.price != null
                                              ? receiptMoneyText(l.price)
                                              : "—"}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <ul className="mt-0.5 flex flex-col gap-1.5">
                                      {groupLeftoverLines(leftoverLines).map(
                                        (l) => (
                                          <ReceiptNewItemRow
                                            key={`${f.id}-left-${l.receiptText}`}
                                            scanId={f.id}
                                            line={l}
                                            onAdded={(message) =>
                                              setActionNote(message)
                                            }
                                          />
                                        ),
                                      )}
                                    </ul>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      {f.status === "proposed" && (
                        // Log amount only (Derek, 2026-11-19):
                        // the opposite case from Add to
                        // inventory — nothing on this receipt is
                        // to be added; its total alone is counted
                        // toward the month's spending and the
                        // receipt completes. Shown for every
                        // read receipt, matched lines or none.
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Log the amount only on the ${receiptName} — count its total as spent without adding any items to the inventory`}
                            disabled={loggingThis || addingThis}
                            onClick={() => logAmount.mutate(f)}
                            className="rounded-full px-4 py-1 text-sm font-bold disabled:opacity-50"
                            style={{
                              backgroundColor: "var(--surface)",
                              color: "var(--accent)",
                              border: "1.5px solid var(--accent)",
                            }}
                          >
                            {loggingThis
                              ? "Logging…"
                              : "Log amount only"}
                          </button>
                          <span className="text-xs text-[var(--dim)]">
                            Counts the total as spent; adds no
                            items.
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                  </SwipeDeleteRow>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  return (
    <div className="mt-2 px-1">
      {/* The header row (Derek, 2026-11-19): "Receipt log",
          plus the ⓘ beside the title carrying the log's
          filed-by-month explanation (removed in the 2026-11-22
          header-ⓘ pass, restored the same day — that removal
          was meant only for the top two Shopping List section
          banners). The header is itself the log's collapse
          toggle, and the log STARTS COLLAPSED (Derek,
          2026-11-19): the header shows, the months wait
          inside. Two 2026-11-22 refinements: the title steps
          UP a size (16px — smaller than the "Receipt scans"
          banner's 18px, larger than the month rows' 14px, so
          the hierarchy reads Receipt scans > Receipt log >
          month), and the count that used to sit beside the
          title is GONE — every receipt is already counted in
          its month header below, so the total here only
          duplicated it. */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-expanded={logOpen}
          aria-label={`${logOpen ? "Collapse" : "Expand"} the Receipt log`}
          onClick={() => setLogOpen((o) => !o)}
          className="flex items-center gap-1.5 text-left"
        >
          <Chevron collapsed={!logOpen} />
          <span className="text-base font-extrabold text-[var(--text)]">
            Receipt log
          </span>
        </button>
        <InfoTextButton
          text="Every receipt you've sent, filed by month — and by year once a year has all 12 months. Confirming a receipt saves its record here automatically: date, store, items, prices and total. Tap a receipt's photo to open it: its items — and anything left on the receipt that isn't on the HIT List — are inside. Swipe a receipt left to delete its entry — say, one scanned twice; what it added to the inventory stays as it is."
          ariaLabel="About the Receipt log"
        />
      </div>
      {deleteNote && (
        <p role="status" className="mt-1 text-xs text-[var(--dim)]">
          {deleteNote}
        </p>
      )}
      {actionNote && (
        <p role="status" className="mt-1 text-xs text-[var(--dim)]">
          {actionNote}
        </p>
      )}
      {logOpen &&
        (filesQuery.isPending ? (
          <p className="mt-1 text-xs text-[var(--dim)]">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="mt-1 text-xs text-[var(--dim)]">
            No receipts saved yet — receipts you scan are recorded
            here.
          </p>
        ) : (
          <div className="mt-1 flex flex-col">
          {years.map((y) =>
            y.complete ? (
              <div key={y.year}>
                <button
                  type="button"
                  aria-expanded={isOpen(`y-${y.year}`)}
                  aria-label={`${isOpen(`y-${y.year}`) ? "Collapse" : "Expand"} receipt log for ${y.year}`}
                  onClick={() => toggle(`y-${y.year}`)}
                  className="flex w-full items-center gap-1.5 py-1 text-left"
                >
                  <Chevron collapsed={!isOpen(`y-${y.year}`)} />
                  <span className="text-sm font-extrabold text-[var(--text)]">
                    {y.year}
                  </span>
                  <span className="text-xs text-[var(--dim)]">
                    12 months · {y.count}{" "}
                    {y.count === 1 ? "receipt" : "receipts"}
                  </span>
                </button>
                {isOpen(`y-${y.year}`) && (
                  <div className="pl-3">{y.months.map(renderMonth)}</div>
                )}
              </div>
            ) : (
              <div key={y.year}>{y.months.map(renderMonth)}</div>
            ),
          )}
          </div>
        ))}
    </div>
  );
}

/**
 * The collapsible "Receipt scans" area in the Shopping List tab:
 * the "Receipt scan" entry point (take or upload a photo of a store
 * receipt — a printed receipt, a receipt photo carrying a QR code,
 * or a photo that is only a QR code), any proposal awaiting review,
 * and scans whose read is still running. Past scans show no
 * history lines here (Derek, 2026-11-22 — the Receipt log below
 * holds their records); a past scan keeps a row only while it
 * still offers an action (Find total for one never read for a
 * total — the Restore button a dismissed or undone scan used
 * to carry was removed the same day: a dismissed scan is gone
 * for good, and an undone confirmation is settled by re-adding
 * the items, not by resurrecting the scan). Sending a photo reads it automatically in that same send
 * (requestReceiptScan — the app scans the photo itself for the
 * purchased items, so the review is usually ready right away), and
 * any scan found still waiting gets read from here the same way
 * (its stored photo is fetched and sent to readReceiptScanNow) —
 * retried every few minutes while it stays waiting, with a
 * "Read now" button on each waiting scan's card, so nothing
 * sits unread. Sending a
 * photo records nothing — stock only moves when a proposal's
 * Confirm is pressed. When a read lands, the scanned items pop
 * up with when each was last updated (ReceiptScanPopup). Inside
 * this dropdown the Receipt log comes FIRST (Beta 0.28, user
 * request — at the top of this section, not above the tab's
 * other dropdowns): it files every saved receipt by month,
 * rolling up to years (ReceiptFilesArchive), and each receipt's
 * items live inside that receipt's own opened detail there, in
 * its Item List dropdown (Already in your inventory / New items).
 * Confirming writes to the inventory only; the inventory update
 * itself settles bought items on the Shopping List as
 * Purchased — and the same Confirm saves the receipt's record
 * (date, store, items, prices, total) to the log automatically
 * (Beta 0.27). (The Meal
 * Planner tab's separate "Scan recipe" link / file import that
 * saves a meal is a different feature and is not touched by
 * this area.)
 */
export function ReceiptScansSection() {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  // Initialised from — and written back to — the module
  // snapshot by the Receipt log's states (see above), so the
  // section's open state also survives a tab switch's
  // unmount/remount and is restored on the return trip.
  // First visit: null, and the section opens itself while
  // receipts wait to be checked.
  const [openOverride, setOpenOverride] = useState<boolean | null>(
    () => savedScansOpenOverride,
  );
  useEffect(() => {
    savedScansOpenOverride = openOverride;
  }, [openOverride]);
  const [note, setNote] = useState<string | null>(null);

  const scans = useQuery({
    queryKey: ["receipt-scans"],
    queryFn: () => api.getReceiptScans({}),
    // A pending scan's proposal lands asynchronously; poll while
    // one is outstanding so its log entry fills in on its own.
    refetchInterval: (query) =>
      query.state.data?.scans.some((s) => s.status === "pending")
        ? 8000
        : false,
  });

  const send = useMutation({
    mutationFn: async (file: File) => {
      // Decode any QR code from the photo in parallel with the
      // downscale; a QR-only photo is accepted like any other, and
      // the decoded value rides along so the reader can follow it
      // to the digital receipt. When in-browser decoding isn't
      // available, qrValue is null and the reader tries on its side.
      const [image, qrValue] = await Promise.all([
        prepareReceiptImage(file),
        decodeQrCode(file),
      ]);
      const res = await api.requestReceiptScan({ image, qrValue });
      return { res, qrFound: qrValue != null };
    },
    onSuccess: ({ res, qrFound }) => {
      if (res.ok) {
        setNote(
          res.status === "proposed"
            ? "Receipt read — the items you purchased are below for your review. Nothing is added to the inventory until you confirm."
            : qrFound
              ? "Receipt photo sent — QR code found, so the reader can follow it to the digital receipt. It's being read now, and the items you purchased will appear here for your review. Nothing is added until you confirm."
              : "Receipt photo sent — it's being read now, and the items you purchased will appear here for your review. Nothing is added until you confirm.",
        );
        setOpenOverride(true);
      } else {
        setNote(res.error ?? "That receipt photo couldn't be sent. Try again.");
      }
      queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
      queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
    },
    onError: () => setNote("That receipt photo couldn't be sent. Try again."),
  });

  // Re-read for the total (Beta 0.13): scans read before totals
  // were captured have no total stored — the reader back then
  // only pulled items and quantities — so their cards offer this:
  // the tab fetches the scan's stored photo and sends it to
  // rereadReceiptScan, which fills in the receipt's total and the
  // line prices from the photo and changes nothing else.
  const [rereadingIds, setRereadingIds] = useState<number[]>([]);
  const rereadScan = useMutation({
    mutationFn: async (scan: ReceiptScan) => {
      if (!scan.imageUrl) throw new Error("no stored photo");
      const res = await fetch(scan.imageUrl);
      if (!res.ok) throw new Error("stored photo fetch failed");
      const photo = await res.blob();
      const image = await fileToBase64(photo);
      if (!image.mimeType) {
        image.mimeType = "image/jpeg";
      }
      return await api.rereadReceiptScan({ id: scan.id, image });
    },
    onMutate: (scan) =>
      setRereadingIds((prev) =>
        prev.includes(scan.id) ? prev : [...prev, scan.id],
      ),
    onSuccess: (res) => {
      setNote(
        !res.ok
          ? (res.error ?? "That receipt couldn't be re-read.")
          : res.total != null
            ? `Receipt re-read — its total is ${receiptMoneyText(res.total)}.`
            : "That receipt was re-read, but its total still couldn't be read from the photo.",
      );
      queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
      queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
    },
    onError: () => setNote("That receipt couldn't be re-read. Try again."),
    onSettled: (_res, _err, scan) =>
      setRereadingIds((prev) => prev.filter((x) => x !== scan.id)),
  });

  // Automatic reading for scans still waiting: any scan the list
  // shows as pending gets read by the app's own reader — the tab
  // fetches the scan's stored photo and sends it to
  // readReceiptScanNow, which scans the image for the purchased
  // items in that call. If the photo can't be fetched at all, the
  // background reader is started instead (readPendingReceiptScans).
  // This picks up scans sent before in-app reading existed, or
  // whose read never finished, without the user sending anything
  // new. The pickup is not one-shot: while a scan stays pending
  // (its read fell back to the background reader, which can
  // stall), the tab retries the in-app read every few minutes,
  // up to a few attempts per scan — and each waiting scan's card
  // carries its own "Read now" button running the same read on
  // the spot.
  const startReads = useMutation({
    mutationFn: async () => await api.readPendingReceiptScans({}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
      queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
    },
  });
  const startReadsMutate = startReads.mutate;
  // Scans whose in-app read is running right now — drives the
  // "Reading…" state on the cards' Read now buttons and keeps
  // the automatic pickup from doubling up on a scan.
  const [readingIds, setReadingIds] = useState<number[]>([]);
  const readNow = useMutation({
    mutationFn: async (scanId: number) => {
      const pending = await api.getPendingReceiptScans({});
      const entry = pending.pending.find((p) => p.id === scanId);
      if (!entry?.imageUrl) throw new Error("no stored photo");
      const res = await fetch(entry.imageUrl);
      if (!res.ok) throw new Error("stored photo fetch failed");
      const photo = await res.blob();
      const image = await fileToBase64(photo);
      if (!image.mimeType) {
        image.mimeType = entry.imageMimeType ?? "image/jpeg";
      }
      return await api.readReceiptScanNow({ id: scanId, image });
    },
    onMutate: (scanId) =>
      setReadingIds((prev) =>
        prev.includes(scanId) ? prev : [...prev, scanId],
      ),
    onSuccess: (res) => {
      if (res.status === "proposed") {
        setNote(
          "Receipt read — the items you purchased are below for your review. Nothing is added to the inventory until you confirm.",
        );
      } else if (!res.ok && res.error) {
        setNote(res.error);
      }
      queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
      queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
    },
    onError: () => startReadsMutate(),
    onSettled: (_res, _err, scanId) =>
      setReadingIds((prev) => prev.filter((x) => x !== scanId)),
  });
  const readNowMutate = readNow.mutate;
  const pendingIds = (scans.data?.scans ?? [])
    .filter((s) => s.status === "pending")
    .map((s) => s.id);
  const pendingKey = pendingIds.join(",");
  const readAttempts = useRef(
    new Map<number, { count: number; lastAt: number }>(),
  );
  const scansUpdatedAt = scans.dataUpdatedAt;
  useEffect(() => {
    if (!pendingKey) return;
    const now = Date.now();
    for (const id of pendingIds) {
      if (readingIds.includes(id)) continue;
      const prev = readAttempts.current.get(id);
      // Retry a still-waiting scan's in-app read every few
      // minutes (the list polls every 8s while a scan is
      // pending, which is what re-runs this), up to 4 attempts
      // per scan per showing — after that the card's Read now
      // button remains.
      if (prev && (prev.count >= 4 || now - prev.lastAt < 150_000)) {
        continue;
      }
      readAttempts.current.set(id, {
        count: (prev?.count ?? 0) + 1,
        lastAt: now,
      });
      readNowMutate(id);
    }
    // pendingIds is derived from pendingKey; scansUpdatedAt is
    // the poll tick that re-checks the retries. readingIds is
    // read for the in-flight guard only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey, scansUpdatedAt, readNowMutate]);

  // The last-updated pop-up (Beta 0.25): when a scan's read
  // lands while this section is showing — a fresh send, a Read
  // now, or the automatic pickup — its items pop up with when
  // each was last updated. Scans already waiting when the
  // section opened don't pop (their Receipt log entry shows
  // the same items); each scan pops at most once
  // per showing.
  const [popupScanId, setPopupScanId] = useState<number | null>(null);
  const popupShownIds = useRef<Set<number>>(new Set());
  const popupBaselineDone = useRef(false);
  const scansData = scans.data;
  useEffect(() => {
    if (!scansData) return;
    if (!popupBaselineDone.current) {
      popupBaselineDone.current = true;
      for (const s of scansData.scans) {
        if (s.status === "proposed") popupShownIds.current.add(s.id);
      }
      return;
    }
    if (popupScanId != null) return;
    const next = scansData.scans.find(
      (s) => s.status === "proposed" && !popupShownIds.current.has(s.id),
    );
    if (next) {
      popupShownIds.current.add(next.id);
      setPopupScanId(next.id);
      setOpenOverride(true);
    }
  }, [scansData, popupScanId]);

  const rows = scans.data?.scans ?? [];
  const proposed = rows.filter((s) => s.status === "proposed");
  const pending = rows.filter((s) => s.status === "pending");
  const past = rows.filter(
    (s) => s.status === "confirmed" || s.status === "dismissed",
  );
  const popupScan =
    popupScanId != null
      ? (rows.find(
          (s) => s.id === popupScanId && s.status === "proposed",
        ) ?? null)
      : null;
  const open = openOverride ?? proposed.length > 0;
  // The banner title is just "Receipt scans" (Derek,
  // 2026-11-22): the "- N" it used to carry counted the scans
  // still waiting to be read or reviewed, which read as a
  // stray number beside the title. The ⓘ beside the title
  // still lists those waiting scans by name — it was removed
  // in the 2026-11-22 header-ⓘ pass and restored the same
  // day, that removal having been meant only for the top two
  // Shopping List section banners. A waiting scan is named by
  // its state ("Waiting to be read" / "Ready to review") and
  // its reader's note when it has one, else when it was sent.
  const waitingNames = rows
    .filter((s) => s.status === "pending" || s.status === "proposed")
    .map(
      (s) =>
        `${s.status === "pending" ? "Waiting to be read" : "Ready to review"} — ${s.note ?? `Receipt photo sent ${alertTime(s.createdAt)}`}`,
    );

  return (
    <section className="mt-2">
      <div className="flex items-center gap-2">
        <div
          className="flex min-w-0 flex-1 items-center rounded-xl px-3 py-2"
          style={{
            backgroundColor: "var(--accent-soft)",
            border: "2px solid var(--accent)",
          }}
        >
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${open ? "Collapse" : "Expand"} Receipt scans section`}
            onClick={() => setOpenOverride(!open)}
            // -my-2 py-2 (audit #10): the toggle's tappable area
            // fills the banner's full height, like the other
            // banner toggles — the negative margins cancel the
            // extra padding in layout, so the banner doesn't grow.
            className="-my-2 flex min-w-0 flex-1 items-center gap-1.5 py-2 text-left"
          >
            <Chevron collapsed={!open} />
            <span
              className="font-bold whitespace-nowrap text-[var(--text)]"
              style={{ fontSize: 18, lineHeight: 1.2 }}
            >
              Receipt scans
            </span>
          </button>
          <InfoListButton
            names={waitingNames}
            emptyText="No scans waiting"
            ariaLabel="Show the scans waiting to be read or reviewed"
          />
        </div>
        <button
          type="button"
          aria-label="Scan a photo of a receipt"
          disabled={send.isPending}
          onClick={() => fileRef.current?.click()}
          className="shrink-0 rounded-full px-3 py-1 text-sm font-bold disabled:opacity-50"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--accent)",
            border: "1.5px solid var(--accent)",
          }}
        >
          {send.isPending ? "Reading…" : "Receipt scan"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          aria-label="Receipt photo"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) {
              setNote(null);
              send.mutate(file);
            }
          }}
        />
      </div>
      {note && <p className="mt-2 px-1 text-sm text-[var(--dim)]">{note}</p>}
      {open && (
        <div className="mt-1.5 flex flex-col gap-2">
          {/* The Receipt log opens this dropdown (Beta 0.28):
              at the top inside Receipt scans — the tab's other
              dropdowns keep their own order above it. A read
              receipt is finished inside its own log entry
              (Derek, 2026-11-19): there is no separate review
              box — the entry's grouped item rows carry the
              quantity choosers and Add to inventory, and the
              Add click is the whole action — no log / Done
              finishing step after it. */}
          <ReceiptFilesArchive />
          {pending.map((scan) => (
            <div
              key={scan.id}
              className="rounded-xl px-3 py-2"
              style={{ backgroundColor: "var(--surface-alt)" }}
            >
              <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--text)]">
                <span>
                  Receipt photo sent {alertTime(scan.createdAt)} —
                  waiting to be read
                </span>
                <InfoButton ariaLabel="What Waiting to be read means">
                  <InfoText>
                    &ldquo;Waiting to be read&rdquo; means the
                    photo is saved but its read hasn&rsquo;t
                    finished yet. Reads run automatically — the
                    app scans the photo for the items you bought
                    — and the items appear here for your review
                    when one lands. Nothing is added to the
                    inventory until you confirm it. If a read
                    stalls, tap Read now to run it again on the
                    spot.
                  </InfoText>
                </InfoButton>
              </p>
              {scan.qrValue && (
                <p className="mt-0.5 text-xs text-[var(--dim)]">
                  QR code found — the reader can follow it to the
                  digital copy of this receipt.
                </p>
              )}
              {scan.note && (
                <p className="mt-0.5 text-xs text-[var(--dim)]">
                  {scan.note}
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-label="Read this receipt scan now"
                  disabled={readingIds.includes(scan.id)}
                  onClick={() => readNow.mutate(scan.id)}
                  className="rounded-full px-3 py-1 text-xs font-bold disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--accent)",
                    color: "var(--accent-text)",
                  }}
                >
                  {readingIds.includes(scan.id) ? "Reading…" : "Read now"}
                </button>
                <DismissPendingButton scanId={scan.id} onDone={setNote} />
              </div>
            </div>
          ))}
          {past.length > 0 && (
            // Past scans keep NO history lines here (Derek,
            // 2026-11-22): the "Confirmed · … — N items added
            // from the receipt · Total $X" briefs duplicated the
            // Receipt log directly above, which holds every
            // receipt's record — date, store, items and total.
            // A past scan shows a row ONLY when it still offers
            // the one remaining action: Find total, for a scan
            // whose photo was never read for a total. (The
            // Restore button a dismissed or undone scan used to
            // carry here was removed the same day at Derek's
            // direction — dismissal is permanent.)
            <ul className="flex flex-col gap-1 px-1">
              {past.map((scan) => {
                const needsTotal =
                  scan.total == null && scan.imageUrl != null;
                if (!needsTotal) return null;
                return (
                <li
                  key={scan.id}
                  className="text-xs text-[var(--dim)]"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    {`Receipt · ${alertTime(scan.createdAt)}`}
                  </span>
                  <button
                    type="button"
                    aria-label="Re-read this receipt photo to find its total"
                    disabled={rereadingIds.includes(scan.id)}
                    onClick={() => rereadScan.mutate(scan)}
                    className="rounded-full px-2.5 py-0.5 text-xs font-bold disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--surface)",
                      color: "var(--accent)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    {rereadingIds.includes(scan.id)
                      ? "Reading…"
                      : "Find total"}
                  </button>
                  </div>
                </li>
                );
              })}
            </ul>
          )}
          {rows.length === 0 && !scans.isPending && (
            <p className="px-1 text-xs text-[var(--dim)]">
              No receipt scans yet. Tap “Receipt scan” and photograph
              a store receipt — even one that&rsquo;s just a QR code
              for a digital receipt — and the items you purchased
              appear here to review and confirm, so they go back on
              the HIT List without adding them one by one.
            </p>
          )}
        </div>
      )}
      {popupScan && (
        <ReceiptScanPopup
          scan={popupScan}
          onClose={() => setPopupScanId(null)}
        />
      )}
    </section>
  );
}

function DismissPendingButton({
  scanId,
  onDone,
}: {
  scanId: number;
  onDone: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const dismissScan = useMutation({
    mutationFn: async () => await api.dismissReceiptScan({ id: scanId }),
    onSuccess: () => {
      onDone("Receipt scan dismissed — nothing was added.");
      queryClient.invalidateQueries({ queryKey: ["receipt-scans"] });
      queryClient.invalidateQueries({ queryKey: ["receipt-files"] });
    },
    onError: () => onDone("That scan couldn't be dismissed. Try again."),
  });
  return (
    <button
      type="button"
      aria-label="Dismiss this receipt scan"
      disabled={dismissScan.isPending}
      onClick={() => dismissScan.mutate()}
      className="rounded-full px-3 py-1 text-xs font-bold disabled:opacity-50"
      style={{
        backgroundColor: "var(--surface)",
        color: "var(--dim)",
        border: "1px solid var(--border)",
      }}
    >
      Dismiss
    </button>
  );
}
