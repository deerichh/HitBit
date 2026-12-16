import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { api } from "./api";
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();

type RelatedFaq = {
  topicId: string;
  title: string;
  question: string;
  matchedWords: string[];
};

type ChatMessage = {
  role: "user" | "bot";
  text: string;
  steps?: string[];
  matchedTopicId?: string | null;
  isFallback?: boolean;
  /** FAQs offered off the words of a question the bot had no
      dedicated answer for — tapping one asks that exact FAQ. */
  relatedFaqs?: RelatedFaq[];
};

function downloadTextFile(text: string, filename: string): boolean {
  try {
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  } catch {
    return false;
  }
}

/**
 * BIT Help chat: a BIT-wide floating Help control opening a plain
 * chat window — an opening "How can I help you?" and a message
 * thread, nothing else. Answers come from the server's curated
 * knowledge base (askBitHelp) — plain language plus the exact tap
 * path — keyed to this business. When the bot has no curated
 * answer for the exact question it says so, and — when the
 * question's own words point at an area of the app — offers
 * related FAQs scored off those words as tappable follow-ups
 * (tapping one asks that FAQ by its topic id, so the answer
 * always lands). It also offers the escalation: Send support
 * report packages the conversation with a diagnostics snapshot
 * into one file for the producer. Every conversation is logged
 * server-side; the producer reviews them in Diagnostics →
 * Help & support. The bot never changes business data. Available
 * to every role — a Connected copy (Mark's) needs it most.
 */
export function BitHelpChat({
  businessId,
  businessName,
  startOpen = false,
}: {
  businessId: number;
  businessName: string;
  /** Lazy loading (Audit #29, 2026-12-16): the chat now mounts
      only when its Help button is first tapped, through the
      DeferredHelpChat gate — so it mounts already open, the
      tap that summoned it being the open action. */
  startOpen?: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(startOpen);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [resolved, setResolved] = useState<boolean | null>(null);
  const [reportNote, setReportNote] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Visual-viewport box for the overlay. On phones the on-screen
  // keyboard shrinks the visual viewport but not the layout
  // viewport, so a bottom-anchored 92dvh sheet gets pushed up and
  // its top (the greeting) scrolls out of sight. Tracking
  // visualViewport lets the chat stay pinned to the visible top
  // and collapse to exactly the visible height when the keyboard
  // opens, with the message list shrinking and the input staying
  // just above the keyboard.
  const [viewportBox, setViewportBox] = useState<{
    height: number;
    offsetTop: number;
    keyboardOpen: boolean;
  } | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open]);

  // Keep the most recent messages readable whenever the visible
  // height changes (keyboard opening / closing, rotation).
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [viewportBox?.height]);

  useEffect(() => {
    if (!open) {
      setViewportBox(null);
      return;
    }
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      // Desktop keeps the centred dialog; the viewport tracking
      // is only needed where a software keyboard resizes things.
      if (window.innerWidth >= 640) {
        setViewportBox(null);
        return;
      }
      // Keyboard is open when the visible height is well below
      // the layout viewport height (which the keyboard doesn't
      // shrink). A small delta is just browser chrome showing /
      // hiding, not a keyboard.
      const keyboardOpen = window.innerHeight - viewport.height > 120;
      setViewportBox({
        height: viewport.height,
        offsetTop: viewport.offsetTop,
        keyboardOpen,
      });
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [open ]);

  useEffect(() => {
    if (!open) return;
    // Don't auto-focus on touch devices: focusing on open popped
    // the phone keyboard immediately and shoved the greeting out
    // of view before the user could read it. The keyboard should
    // appear only when the user taps the input. Desktop (fine
    // pointer, physical keyboard) still focuses for convenience.
    if (window.matchMedia("(pointer: fine)").matches) {
      inputRef.current?.focus();
    }
  }, [open ]);

  const ask = useMutation({
    mutationFn: async (input: { question: string; topicId?: string }) =>
      await api.askBitHelp({
        businessId,
        conversationId,
        question: input.question,
        topicId: input.topicId ?? null,
      }),
    onSuccess: (res) => {
      setAskError(null);
      setConversationId(res.conversationId);
      setResolved(null);
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: res.answer,
          steps: res.steps,
          matchedTopicId: res.matchedTopicId,
          isFallback: res.isFallback,
          relatedFaqs: res.relatedFaqs,
        },
      ]);
    },
    onError: (e) =>
      setAskError(
        e instanceof Error ? e.message : "The help bot couldn't answer just now. Try again.",
      ),
  });

  const markResolved = useMutation({
    mutationFn: async (value: boolean) => {
      if (conversationId == null) return;
      await api.markBitHelpResolved({ conversationId, resolved: value });
    },
    onSuccess: (_res, value) => {
      setResolved(value);
      void queryClient.invalidateQueries({ queryKey: ["bit-diagnostics", businessId] });
      void queryClient.invalidateQueries({ queryKey: ["bit-help-support", businessId] });
    },
  });

  const sendReport = useMutation({
    mutationFn: async () => {
      if (conversationId == null) throw new Error("Ask a question first.");
      return await api.exportBitHelpSupportReport({ businessId, conversationId });
    },
    onSuccess: (res) => {
      const ok = downloadTextFile(res.reportJson, res.filename);
      setReportNote(
        ok
          ? `Saved ${res.filename} — send that file to the producer and they'll take it from there.`
          : "The report was built but the download couldn't start on this device.",
      );
    },
    onError: (e) =>
      setReportNote(e instanceof Error ? e.message : "The support report couldn't be built."),
  });

  const send = (raw: string, topicId?: string) => {
    const question = raw.trim();
    if (!question || ask.isPending) return;
    setMessages((prev) => [...prev, { role: "user", text: question }]);
    setInput("");
    ask.mutate({ question, topicId });
  };

  const lastBot = [...messages].reverse().find((m) => m.role === "bot");
  const showResolve = conversationId != null && lastBot != null && resolved === null;

  return (
    <>
      {!open && (
        <button
          type="button"
          aria-label="Open help chat"
          onClick={() => setOpen(true)}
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
      )}

      {open && (
        <div
          className="fixed inset-x-0 top-0 z-50 flex items-start justify-center sm:inset-0 sm:items-center"
          style={
            viewportBox
              ? { top: viewportBox.offsetTop, height: viewportBox.height, bottom: "auto" }
              : undefined
          }
          role="dialog"
          aria-modal="true"
          aria-label={`Help chat for ${businessName}`}
        >
          <button
            type="button"
            aria-label="Close help chat"
            className="absolute inset-0"
            style={{ backgroundColor: "rgba(0,0,0,0.55)" }}
            onClick={() => setOpen(false)}
          />
          <div
            className={
              viewportBox
                ? "pt-safe relative flex w-full max-w-md flex-col rounded-b-3xl sm:rounded-3xl"
                : "pt-safe relative flex h-[92dvh] w-full max-w-md flex-col rounded-b-3xl sm:h-[80dvh] sm:rounded-3xl"
            }
            style={{
              backgroundColor: "var(--surface)",
              color: "var(--text)",
              // Keyboard open: fill exactly the visible height so
              // the input sits right above the keyboard and the
              // message list collapses to what's left. Keyboard
              // closed: a top-pinned sheet at 92% of the visible
              // height, leaving the backdrop visible below it.
              height: viewportBox
                ? viewportBox.keyboardOpen
                  ? "100%"
                  : "92%"
                : undefined,
              maxHeight: viewportBox ? "100%" : undefined,
            }}
          >
            <div
              className="flex items-center gap-2 border-b px-4 py-3"
              style={{ borderColor: "var(--border)" }}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-base font-extrabold leading-tight">Help</span>
                <span
                  className="block truncate text-[13px] leading-tight"
                  style={{ color: "var(--dim)" }}
                >
                  {businessName}
                </span>
              </span>
              <button
                type="button"
                aria-label="Close help chat"
                onClick={() => setOpen(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-bold"
                style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
              >
                ✕
              </button>
            </div>

            <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              <ul className="flex flex-col gap-3">
                <li className="flex justify-start">
                  <div
                    className="max-w-[88%] rounded-2xl px-3 py-2.5"
                    style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
                  >
                    <p className="text-sm leading-snug">How can I help you?</p>
                  </div>
                </li>
                {messages.map((m, i) => (
                  <li key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
                    <div
                      className="max-w-[88%] rounded-2xl px-3 py-2.5"
                      style={
                        m.role === "user"
                          ? { backgroundColor: "var(--accent)", color: "var(--accent-text)" }
                          : { backgroundColor: "var(--surface-alt)", color: "var(--text)" }
                      }
                    >
                      <p className="text-sm leading-snug">{m.text}</p>
                      {m.steps && m.steps.length > 0 && (
                        <ol className="mt-2 flex list-none flex-col gap-1">
                          {m.steps.map((s, si) => (
                            <li key={si} className="flex gap-2 text-sm leading-snug">
                              <span
                                aria-hidden
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold"
                                style={{
                                  backgroundColor: "var(--accent)",
                                  color: "var(--accent-text)",
                                }}
                              >
                                {si + 1}
                              </span>
                              <span>{s}</span>
                            </li>
                          ))}
                        </ol>
                      )}
                      {m.relatedFaqs && m.relatedFaqs.length > 0 && (
                        <div className="mt-2.5 flex flex-col gap-1.5">
                          {m.relatedFaqs.map((faq) => (
                            <button
                              key={faq.topicId}
                              type="button"
                              aria-label={`Show the FAQ: ${faq.question}`}
                              disabled={ask.isPending}
                              onClick={() => send(faq.question, faq.topicId)}
                              className="rounded-xl border px-3 py-2 text-left disabled:opacity-60"
                              style={{
                                borderColor: "var(--border)",
                                backgroundColor: "var(--surface)",
                                color: "var(--text)",
                              }}
                            >
                              <span className="block text-sm font-bold leading-snug">
                                {faq.question}
                              </span>
                              <span
                                className="block text-[12px] font-semibold leading-snug"
                                style={{ color: "var(--dim)" }}
                              >
                                {faq.title} — matched on {faq.matchedWords.join(", ")}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {m.isFallback && (
                        <p className="mt-2 text-[13px] font-semibold">
                          Use “Send support report” below and the producer will pick this up.
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>

              {ask.isPending && (
                <p className="mt-3 text-sm" style={{ color: "var(--dim)" }} role="status">
                  Thinking…
                </p>
              )}
              {askError && (
                <p className="mt-3 text-sm font-semibold" style={{ color: "var(--red)" }} role="alert">
                  {askError}
                </p>
              )}

              {showResolve && (
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    aria-label="That helped — mark this conversation resolved"
                    disabled={markResolved.isPending}
                    onClick={() => markResolved.mutate(true)}
                    className="flex-1 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-60"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                  >
                    That helped
                  </button>
                  <button
                    type="button"
                    aria-label="Still stuck — leave this conversation unresolved"
                    disabled={markResolved.isPending}
                    onClick={() => markResolved.mutate(false)}
                    className="flex-1 rounded-full border px-3 py-2 text-sm font-bold disabled:opacity-60"
                    style={{ borderColor: "var(--border)", color: "var(--text)" }}
                  >
                    Still stuck
                  </button>
                </div>
              )}
              {resolved === true && (
                <p className="mt-3 text-sm font-semibold" role="status" style={{ color: "var(--green, #2ea05a)" }}>
                  Marked resolved — glad that helped.
                </p>
              )}
              {resolved === false && (
                <p className="mt-3 text-sm font-semibold" role="status">
                  Left unresolved — send the support report below so the producer sees exactly where you got stuck.
                </p>
              )}

              {conversationId != null && (
                <div className="mt-3">
                  {reportNote && (
                    <p className="mb-2 text-sm font-semibold" role="status">
                      {reportNote}
                    </p>
                  )}
                  <button
                    type="button"
                    aria-label="Send support report to the producer"
                    disabled={sendReport.isPending}
                    onClick={() => sendReport.mutate()}
                    className="w-full rounded-2xl border px-4 py-2.5 text-sm font-bold disabled:opacity-60"
                    style={{ borderColor: "var(--border)", color: "var(--text)" }}
                  >
                    {sendReport.isPending ? "Building report…" : "Send support report"}
                  </button>
                  <p className="mt-1.5 text-[12px]" style={{ color: "var(--dim)" }}>
                    Downloads one file: this conversation plus a diagnostics
                    snapshot of {businessName}. Send that file to the producer.
                  </p>
                </div>
              )}
            </div>

            <form
              className="flex gap-2 border-t px-4 py-3"
              style={{ borderColor: "var(--border)" }}
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
            >
              <label htmlFor="bit-help-input" className="sr-only">
                Ask the help bot a question
              </label>
              <input
                {...FIELDS.askBitHelp.question}
                ref={inputRef}
                id="bit-help-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask a question…"
                className="min-w-0 flex-1 rounded-full border px-4 py-2.5 text-base"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                }}
              />
              <button
                type="submit"
                aria-label="Send your help question"
                disabled={ask.isPending || !input.trim()}
                className="shrink-0 rounded-full px-4 py-2.5 text-sm font-extrabold disabled:opacity-50"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
              >
                Send
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
