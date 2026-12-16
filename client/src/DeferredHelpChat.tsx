import { lazy, Suspense, useState } from "react";

// ---- Deferred BIT Help chat (Audit #29 lazy loading,
// 2026-12-16) --------------------------------------------------
// The Help chat used to mount on every BIT tab (and across the
// whole employee side) the moment the side opened — its module
// evaluated and its floating button rendered whether or not
// Help was ever tapped. The chat is a tap-to-open overlay, so
// nothing of it is needed before that tap: this gate renders
// the chat's own closed-state button (same look, same label)
// and only mounts the real chat — behind the #27 lazy seam —
// on the first tap, passing startOpen so the tap lands
// straight in the open chat. Once activated it stays mounted,
// so closing and reopening the chat behaves exactly as before.

const BitHelpChat = lazy(
  () => import("./BitHelpChat").then((m) => ({ default: m.BitHelpChat })),
);

export function DeferredHelpChat({
  businessId,
  businessName,
}: {
  businessId: number;
  businessName: string;
}) {
  const [activated, setActivated] = useState(false);
  if (activated) {
    return (
      <Suspense fallback={null}>
        <BitHelpChat
          businessId={businessId}
          businessName={businessName}
          startOpen
        />
      </Suspense>
    );
  }
  return (
    <button
      type="button"
      aria-label="Open help chat"
      onClick={() => setActivated(true)}
      className="bottom-safe-offset-4 fixed right-4 z-40 flex items-center gap-2 rounded-full px-4 py-3 text-sm font-extrabold shadow-lg"
      style={{
        backgroundColor: "var(--accent)",
        color: "var(--accent-text)",
        boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
      }}
    >
      <span
        aria-hidden
        className="flex h-5 w-5 items-center justify-center rounded-full border-2 text-[13px] font-extrabold leading-none"
        style={{ borderColor: "var(--accent-text)" }}
      >
        ?
      </span>
      Help
    </button>
  );
}
