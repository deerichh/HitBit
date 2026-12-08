import { useEffect, useRef, useState } from "react";
import {
  devicePermissionDeniedMessage,
  useDevicePermissionRef,
} from "./devicePermissions";

/**
 * Voice search — the standing rule for EVERY search bar in this
 * app (Derek's request, 2026-11-18, first built for BIT
 * Inventory Checks): each search bar gets a microphone button
 * beside it, and its results populate in a dropdown from the
 * search bar, live as words land.
 *
 * - One tap on the microphone button activates the microphone:
 *   where the view offers speech recognition (desktop Chrome /
 *   Safari) it listens and copies speech to text LIVE into the
 *   search bar — the results dropdown opens on the first word
 *   and keeps narrowing as more words land, exactly as if the
 *   words had been typed — and a second tap stops listening.
 * - Where no speech service exists — the in-app view has none —
 *   the tap instead raises the phone's own keyboard with the
 *   search bar focused, and the bar's placeholder switches to
 *   VOICE_SEARCH_HINT ("Activate mic on keyboard (bottom
 *   right)"), kept short enough to read in full at the bar's
 *   width, so the keyboard's microphone key starts the phone's
 *   own dictation straight into the bar. A page cannot switch
 *   the phone's dictation on by itself, so the tap brings the
 *   keyboard up ready for it. No note under the bar repeats the
 *   hint.
 * - Tapping or clicking OUT of the search bar ends the voice
 *   session on the spot (Derek, 2026-11-28) — the same tap-out
 *   gesture that dismisses the keyboard: the microphone turns
 *   off, capture stops, and the bar keeps the words it already
 *   holds. Taps on the bar itself or on the microphone button
 *   are not tap-outs. This holds for both session shapes (a
 *   live recognizer, and the keyboard-dictation hint).
 *
 * FUTURE SEARCH BARS: any new search bar added to this app
 * must use `useVoiceSearch` + `VoiceMicButton` from this file
 * (wire `onText` to the bar's query setter and render the
 * bar's results in a dropdown under the bar), so the option
 * is everywhere, not just on the bars that existed when the
 * rule was made. The one exception already in place is the
 * BIT Inventory Checks search, whose identical behaviour is
 * implemented inline in BitApp.tsx and predates this file.
 */
export const VOICE_SEARCH_HINT =
  "Activate mic on keyboard (bottom right)";

type SpeechRecognitionCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult:
    | ((e: {
        results: ArrayLike<
          ArrayLike<{ transcript: string }> & { isFinal: boolean }
        >;
      }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function useVoiceSearch(opts: {
  /** Land text in the search bar (the bar's query setter). */
  onText: (text: string) => void;
  /** Run when a final transcript lands (e.g. commit a search). */
  onCommit?: (text: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Set when the mic button has sent the user to the search
  // bar in a view with no speech service: the bar's
  // placeholder then reads VOICE_SEARCH_HINT until words land
  // in the bar.
  const [hint, setHint] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<{ stop: () => void } | null>(null);
  // Microphone permission, ask-once-and-remember (Derek,
  // 2026-11-28): the live grant state, kept in a ref so start()
  // can check it inside the tap. A remembered grant proceeds
  // with no confirmation; only a grant revoked in the phone's
  // settings ("denied") stops the start, with the plain-words
  // reason as the note.
  const micPermRef = useDevicePermissionRef("microphone");
  // Voice session generation (Derek, 2026-11-28): every start
  // and every stop bumps it, and a recognizer's callbacks only
  // count while their generation is the current one. Stopping
  // capture therefore freezes the search bar's text exactly as
  // it was at stop time — dictation results that were still in
  // flight when the session ended are discarded, never written
  // into the bar, and never re-trigger a search or a pop-up.
  const sessionRef = useRef(0);
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  useEffect(
    () => () => {
      try {
        recRef.current?.stop();
      } catch {
        /* already stopped */
      }
      recRef.current = null;
    },
    [],
  );

  function stop() {
    // End the session outright, even when this view has no
    // recognizer (there the "session" is the phone keyboard's
    // dictation into the focused bar, which the caller ends by
    // blurring the bar): bumping the generation discards any
    // results still in flight from this session, and the
    // recognizer is stopped and dropped so it can deliver no
    // more.
    sessionRef.current += 1;
    try {
      recRef.current?.stop();
    } catch {
      /* already stopped */
    }
    recRef.current = null;
    // Unconditional: a stop captured by an older render's
    // closure (its `listening` already false) must still
    // clear a live session's indicator, or the next mic tap
    // would read as a stop instead of a fresh start.
    setListening(false);
    // The keyboard-dictation hint is part of the session too:
    // ending the session disarms it, so the bar goes back to
    // its ordinary placeholder.
    setHint(false);
  }

  function start() {
    if (listening) return;
    setNote(null);
    setHint(false);
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (Ctor && micPermRef.current === "denied") {
      // The grant was revoked (or refused) in the phone's
      // settings: starting would only fail opaquely, so say
      // plainly why and where to turn it back on. A grant
      // still in place — or one never asked for — falls
      // through: the recognizer starts with no confirmation
      // from the app, and the platform's own one-time prompt
      // is the only ask there ever is.
      setNote(
        devicePermissionDeniedMessage(
          "microphone",
          "type in the search bar",
        ),
      );
      return;
    }
    if (!Ctor) {
      // No speech service in this view: raise the phone's own
      // keyboard with the search bar focused and scrolled into
      // view above it, so the keyboard's microphone key starts
      // the phone's own dictation straight into the search.
      // The search bar itself carries the instruction — its
      // placeholder switches to VOICE_SEARCH_HINT.
      const input = inputRef.current;
      input?.focus();
      input?.scrollIntoView({ behavior: "smooth", block: "center" });
      setHint(true);
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-CA";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    // This session's generation: once stop() (or a newer
    // start) moves past it, every callback below stands down.
    const session = ++sessionRef.current;
    rec.onresult = (e) => {
      if (session !== sessionRef.current) return;
      // Copy speech to text live: interim words land in the
      // search bar as they are heard; the final transcript
      // commits the search.
      let text = "";
      let isFinal = false;
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        const alt = res?.[0];
        if (alt?.transcript) text += alt.transcript;
        if (res?.isFinal) isFinal = true;
      }
      text = text.trim();
      if (!text) return;
      optsRef.current.onText(text);
      if (isFinal) optsRef.current.onCommit?.(text);
    };
    rec.onerror = () => {
      if (session !== sessionRef.current) return;
      setListening(false);
      recRef.current = null;
      setNote(
        "That listen didn't come through — try again, or type in the search bar.",
      );
    };
    rec.onend = () => {
      if (session !== sessionRef.current) return;
      setListening(false);
      recRef.current = null;
    };
    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
      recRef.current = null;
      setNote(
        "Voice couldn't start here — type in the search bar instead.",
      );
    }
  }

  // One tap toggles voice search: tap to activate the
  // microphone, tap again to stop. The click handler is where
  // the tap lands, so the keyboard focus in the no-recognizer
  // fallback happens inside the tap itself — the moment the
  // platform accepts for bringing the phone keyboard up.
  function toggle() {
    if (listening) stop();
    else start();
  }

  // Tap-out ends the session (Derek, 2026-11-28): while a
  // voice session is live — a running recognizer, or the
  // keyboard-dictation hint armed — a tap or click anywhere
  // outside the search bar stops it on the spot, the same
  // gesture that dismisses the keyboard: the microphone turns
  // off, capture stops, and the bar keeps the words it already
  // holds (stop()'s generation bump discards anything still
  // in flight). Taps on the bar itself keep the session; taps
  // on the microphone button are the button's own toggle, not
  // a tap-out — VoiceMicButton carries data-voice-mic so this
  // check can leave them to it.
  const sessionActive = listening || hint;
  useEffect(() => {
    if (!sessionActive) return;
    const onPress = (e: PointerEvent) => {
      if (!(e.target instanceof Node)) return;
      if (inputRef.current?.contains(e.target)) return;
      if (
        e.target instanceof Element &&
        e.target.closest("[data-voice-mic]")
      )
        return;
      stop();
    };
    window.addEventListener("pointerdown", onPress, true);
    return () => window.removeEventListener("pointerdown", onPress, true);
    // stop is this hook's own unconditional session ender: it
    // reads only refs and state setters, so the copy captured
    // here ends whatever session is live when a tap lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionActive]);

  return {
    inputRef,
    listening,
    note,
    hint,
    toggle,
    stop,
    /** Call when the user types, so a stale hint clears. */
    clearHint: () => setHint(false),
    /** The placeholder a search bar should show right now. */
    placeholder: (fallback: string) =>
      hint ? VOICE_SEARCH_HINT : fallback,
  };
}

/** The microphone button that sits beside every search bar. */
export function VoiceMicButton({
  listening,
  onToggle,
  subject,
}: {
  listening: boolean;
  onToggle: () => void;
  /** What the user is searching for, e.g. "an item name". */
  subject: string;
}) {
  return (
    <button
      type="button"
      data-voice-mic="true"
      aria-label={
        listening ? "Stop voice search" : `Speak ${subject}`
      }
      aria-pressed={listening}
      title={
        listening
          ? "Tap to stop listening"
          : `Tap to speak ${subject}`
      }
      onClick={onToggle}
      onContextMenu={(e) => e.preventDefault()}
      className="no-callout flex w-12 shrink-0 touch-none select-none items-center justify-center self-stretch rounded-full border"
      style={{
        borderColor: listening ? "var(--accent)" : "var(--border)",
        backgroundColor: listening
          ? "var(--accent)"
          : "var(--surface)",
        color: listening ? "var(--accent-text)" : "var(--accent)",
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" x2="12" y1="19" y2="22" />
      </svg>
    </button>
  );
}

/** The listening / couldn't-hear lines under a search bar. */
export function VoiceSearchStatus({
  listening,
  note,
}: {
  listening: boolean;
  note: string | null;
}) {
  return (
    <>
      {listening && (
        <p
          role="status"
          className="mt-1 text-xs font-semibold"
          style={{ color: "var(--accent)" }}
        >
          Listening… say it, then tap the microphone again to stop.
        </p>
      )}
      {note && !listening && (
        <p role="status" className="mt-1 text-xs text-[var(--dim)]">
          {note}
        </p>
      )}
    </>
  );
}
