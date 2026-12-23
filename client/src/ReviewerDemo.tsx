// Reviewer demo loader (Audit fix sweep, 2026-12-23 — checks
// 58/71).
//
// The Settings entry that loads the reviewer demo: one tap calls
// seedReviewerDemo, which completes the household setup with
// demo answers (only when no setup exists yet) and creates the
// labelled "Reviewer Demo Store" sample business on the BIT
// side. The result note is shown in place. The full reviewer
// path is documented in REVIEW-NOTES.md at the repo root.

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export function ReviewerDemoItem() {
  const queryClient = useQueryClient();
  const [note, setNote] = useState<string | null>(null);

  const load = useMutation({
    mutationFn: async () => await api.seedReviewerDemo({}),
    onSuccess: (res) => {
      setNote(res.note);
      void queryClient.invalidateQueries();
    },
    onError: (e) =>
      setNote(
        e instanceof Error
          ? `The demo couldn't be loaded: ${e.message}`
          : "The demo couldn't be loaded.",
      ),
  });

  return (
    <div>
      <button
        type="button"
        onClick={() => load.mutate()}
        disabled={load.isPending}
        className="hit24y flex min-h-0 w-full items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-left text-base font-semibold text-[var(--text)]"
      >
        <span>{load.isPending ? "Loading reviewer demo…" : "Load reviewer demo data"}</span>
        <span aria-hidden="true" className="text-[var(--dim)]">
          ›
        </span>
      </button>
      {note ? (
        <p className="px-1 pt-1 text-sm" style={{ color: "var(--dim)" }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
