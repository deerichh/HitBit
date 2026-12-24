import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { clearOutbox } from "./offlineOutbox";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();

/**
 * Delete account (Audit check 45, gate N7): the in-app account
 * deletion flow, opened from Settings on BOTH sides — HIT
 * Settings → App → Delete account, BIT Settings → App → Delete
 * account — so a reviewer (or any user) can find it from
 * Settings without instructions.
 *
 * The flow, in order:
 *  1. Explanation — plainly, what will be deleted (all household
 *     data, all businesses and their data, the backups stored
 *     in the app, settings and profile), with the account's real
 *     headline counts, and that deleting is permanent and
 *     cannot be undone. There is no safety backup and no
 *     restore afterwards.
 *  2. Export first — a button straight to Backups & safeguards
 *     so the user can take a backup and download it outside the
 *     app BEFORE proceeding. Deleting removes the stored
 *     backups too, so a backup only survives deletion if it
 *     was downloaded first.
 *  3. Deliberate confirmation — a separate step (the Continue
 *     button must be tapped first) where the user types DELETE
 *     in capitals; the final button stays disabled until the
 *     text matches exactly, so it cannot be fat-fingered. The
 *     server enforces the same text, the Primary role, and the
 *     tight backup-restore-delete rate limit (5/hour).
 *  4. The deletion runs server-side (deleteAccount purges every
 *     user-data table and every stored photo/file), the
 *     on-device offline outbox is cleared so a queued count can
 *     never resurrect deleted data, every cached query is
 *     dropped, and the app returns to the entry chooser — the
 *     genuine first-run state, with both setup questionnaires
 *     armed exactly as on a fresh install.
 *
 * Deletion is online, deliberate and in-session only: this page
 * never enqueues anything in the offline outbox (the outbox
 * carries count actions only), and an offline attempt is
 * refused here before the action is ever called.
 */
export function DeleteAccountPage({
  onGoBackups,
  onDeleted,
}: {
  /** Jumps to Backups & safeguards (same Settings panel) so the
      user can take and download a backup before deleting. */
  onGoBackups: () => void;
  /** Called after a successful deletion, once local state is
      cleared: the app returns to the entry chooser. */
  onDeleted: () => void;
}) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<"explain" | "confirm">("explain");
  const [typed, setTyped] = useState("");
  const [typedError, setTypedError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [noteIsError, setNoteIsError] = useState(false);

  const summary = useQuery({
    queryKey: ["delete-account-summary"],
    queryFn: async () => await api.getDeleteAccountSummary({}),
  });
  const data = summary.data;
  const isPrimary = data?.role !== "connected";

  const del = useMutation({
    mutationFn: async (confirmation: string) =>
      await api.deleteAccount({ confirmation }),
    onSuccess: (res) => {
      if (!res.ok) {
        setNote(res.error ?? "The account couldn't be deleted.");
        setNoteIsError(true);
        return;
      }
      // First-run state, device side: drop every queued count
      // (it must never replay into the fresh install) and every
      // cached query, then hand back to the entry chooser.
      clearOutbox();
      queryClient.clear();
      onDeleted();
    },
    onError: (e) => {
      setNote(
        e instanceof Error
          ? e.message
          : "The account couldn't be deleted. Try again.",
      );
      setNoteIsError(true);
    },
  });

  const countsLine = data
    ? `${data.hitItems} HIT List items · ${data.meals} meals · ` +
      `${data.bitBusinesses} ${data.bitBusinesses === 1 ? "business" : "businesses"} with ${data.bitItems} BIT items · ` +
      `${data.backups} stored ${data.backups === 1 ? "backup" : "backups"} · ${data.receiptScans} receipt scans`
    : null;

  return (
    <div className="pt-1">
      <h2 className="text-lg font-extrabold">Delete account</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        This deletes the whole account in this app — not just one
        list or one business.
      </p>

      {note && (
        <p
          className="mt-3 rounded-[var(--radius)] border px-3 py-2 text-sm font-semibold"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
            color: noteIsError ? "var(--red)" : "var(--accent)",
          }}
          role="status"
        >
          {note}
        </p>
      )}

      {!isPrimary && data && (
        <p
          className="mt-3 rounded-lg px-3 py-2 text-sm font-semibold"
          style={{
            backgroundColor: "var(--amber-soft)",
            color: "var(--amber)",
          }}
          role="status"
        >
          Only the Primary user can delete the account — this copy
          is acting as a Connected account, so deletion is not
          available here.
        </p>
      )}

      <section
        className="mt-3 rounded-xl border px-3 py-2.5"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        <h3 className="text-base font-bold">What will be deleted</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>
            All household data — the HIT List, Shopping List, Meal
            Planner, receipt scans and records, price history and
            analytics.
          </li>
          <li>
            All businesses and their data — inventory, counts,
            requisitions, staff and schedules, suppliers, POS
            records and analytics, for every business in the app.
          </li>
          <li>
            Employee connections and messages, help conversations,
            and the diagnostics log.
          </li>
          <li>
            The backups stored in the app, and every photo and
            file stored with your records (receipt and manifest
            photos).
          </li>
          <li>Your settings and profile in this app.</li>
        </ul>
        {summary.isPending && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Counting what this account holds…
          </p>
        )}
        {countsLine && (
          <p className="mt-2 text-sm font-semibold">
            Right now this account holds: {countsLine}.
          </p>
        )}
        <p
          className="mt-2 text-sm font-bold"
          style={{ color: "var(--red)" }}
        >
          Deleting is permanent and cannot be undone. There is no
          safety backup — once it is done, this data is gone.
        </p>
      </section>

      <section
        className="mt-3 rounded-xl border px-3 py-2.5"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        <h3 className="text-base font-bold">Save a copy first</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
          If you might want this data again, take a backup and
          download it outside the app before you delete — deleting
          removes the backups stored in the app too, so only a
          downloaded copy survives.
        </p>
        <button
          type="button"
          onClick={onGoBackups}
          className="mt-2 w-full rounded-full px-4 py-2.5 text-base font-bold"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
        >
          Go to Backups &amp; safeguards
        </button>
      </section>

      {step === "explain" ? (
        <button
          type="button"
          disabled={!isPrimary || del.isPending}
          onClick={() => {
            setNote(null);
            setStep("confirm");
          }}
          className="mt-3 w-full rounded-full border px-4 py-2.5 text-base font-bold disabled:opacity-50"
          style={{ borderColor: "var(--red)", color: "var(--red)" }}
        >
          Continue to delete
        </button>
      ) : (
        <section
          className="mt-3 rounded-xl border px-3 py-2.5"
          style={{
            borderColor: "var(--red)",
            backgroundColor: "var(--surface)",
          }}
        >
          <h3 className="text-base font-bold">
            Confirm — type DELETE to delete the account
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Type the word DELETE in capitals, then tap Delete
            account permanently. This runs right away and cannot
            be undone.
          </p>
          <label
            htmlFor="delete-account-confirmation"
            className="mt-2 block text-sm font-semibold text-[var(--dim)]"
          >
            Type DELETE to confirm
          </label>
          <input
            id="delete-account-confirmation"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            {...FIELDS.deleteAccount.confirmation}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setTypedError(null);
            }}
            placeholder="DELETE"
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)]"
          />
          {typedError && (
            <p className="mt-1 text-sm font-semibold text-[var(--red)]">
              {typedError}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={typed !== "DELETE" || del.isPending || !isPrimary}
              onClick={() => {
                if (typed !== "DELETE") {
                  setTypedError(
                    "Type DELETE in capitals to enable deletion.",
                  );
                  return;
                }
                if (
                  typeof navigator !== "undefined" &&
                  navigator.onLine === false
                ) {
                  setNote(
                    "You're offline — deleting the account needs a connection, so nothing was deleted. Go online and try again.",
                  );
                  setNoteIsError(true);
                  return;
                }
                setNote(null);
                del.mutate(typed);
              }}
              className="flex-1 rounded-full px-3 py-2.5 text-base font-bold disabled:opacity-50"
              style={{ backgroundColor: "var(--red)", color: "#ffffff" }}
            >
              {del.isPending ? "Deleting…" : "Delete account permanently"}
            </button>
            <button
              type="button"
              disabled={del.isPending}
              onClick={() => {
                setStep("explain");
                setTyped("");
                setTypedError(null);
              }}
              className="rounded-full px-3 py-2.5 text-base font-bold"
              style={{
                backgroundColor: "var(--surface-alt)",
                color: "var(--text)",
              }}
            >
              Cancel
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
