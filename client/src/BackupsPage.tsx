import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { fmtDateTimeDMY } from "./dateFormat";
import { InfoButton, InfoText } from "./InfoButton";
import { RefreshProgress } from "./RefreshProgress";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();

/**
 * Backups & safeguards (Beta 0.29 — HIT To Do item 15, slice 1;
 * Beta 0.30 — Download becomes Download / Share via the native
 * share sheet, with Save to Files on iPhone and Android):
 * the safety net every later change stands on. One page, opened
 * from the Settings drawer on BOTH sides (the backup covers the
 * whole app — HIT and BIT together):
 *
 * - "Back up now" stores a complete snapshot of the app's data
 *   (every list, count and record on both sides) in the app's
 *   backup list; the newest 12 are kept.
 * - Cloud save path (2026-11-28): when a cloud is connected in
 *   Settings (Connect → Cloud), that cloud is the app's save
 *   path — every backup is also written there automatically,
 *   each row below says exactly where its copy went (provider
 *   and account), a restore can read the backup back FROM its
 *   cloud copy, and the "Take a backup now" section names the
 *   connected cloud. With NO cloud connected, tapping "Back up
 *   now" first pops up a prompt to connect one (its button
 *   jumps straight to the cloud connect flow via the
 *   onConnectCloud prop each side's mount passes); declining
 *   just takes the backup in the app, and Download / Share
 *   below remains the outside-copy route.
 * - Each backup can be shared / saved as a .json file to keep
 *   outside the app, and restored later — from the list, or by
 *   uploading that file back. Tapping Download opens the
 *   device's native share sheet (Web Share API with the backup
 *   as a File), so the user can pick Save to Files on iPhone
 *   (Files app), the Android equivalent in its share sheet
 *   (Save to Files / Files by Google / Downloads, whichever
 *   that device offers), AirDrop, Messages, Mail and every
 *   other share target the system offers. Where file sharing
 *   isn't available (most desktop browsers), it falls back to
 *   a plain browser download of the same file.
 * - Restoring is guarded: the backup is checked before anything
 *   changes, a safety backup of the current data is taken
 *   automatically first (so a restore can itself be undone by
 *   restoring that snapshot), and the restored row counts are
 *   verified against the backup before the page calls it done.
 *   Both Restore and Delete take a second confirming tap, in
 *   place — no browser dialogs. While a restore runs, its
 *   confirm button carries the same bottom-edge progress bar
 *   as the Shopping List Refresh button (RefreshProgress): it
 *   creeps while the restore runs and fills to 100% only when
 *   the restore actually completes.
 * - Photos (receipt and manifest scans) live in the app's file
 *   storage, not in the backup file; their records are backed
 *   up and a restore never touches the stored photos, so
 *   restored records still find them.
 */

type BackupMeta = ApiResponse<typeof api, "getAppBackups">["backups"][number];
type RestoreResult = ApiResponse<typeof api, "restoreAppBackup">;

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function countsLine(b: BackupMeta): string {
  return (
    `${b.tableCount} tables · ${b.totalRows.toLocaleString()} rows — ` +
    `HIT List ${b.hitItems} items · Shopping List ${b.shoppingItems} · ` +
    `Meals ${b.meals} · BIT ${b.bitBusinesses} ${
      b.bitBusinesses === 1 ? "business" : "businesses"
    }, ${b.bitItems.toLocaleString()} items · ` +
    `${b.receiptScans} receipt scans`
  );
}

export function BackupsPage({
  onConnectCloud,
}: {
  /** Jumps to the cloud connect flow (Settings → Connect →
      Cloud): on the HIT side it switches to BIT with its Connect
      Cloud panel open; on the BIT side it opens that panel.
      Passed by both mounts; used by the no-cloud pop-up. */
  onConnectCloud?: () => void;
}) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState<string | null>(null);
  const [noteIsError, setNoteIsError] = useState(false);
  const [label, setLabel] = useState("");
  const [labelError, setLabelError] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<number | null>(
    null,
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(
    null,
  );
  // Restore progress bar state (2026-11-28): the same bottom-edge
  // bar the Shopping List Refresh button uses, on the Restore
  // buttons for continuity. `restoreFailed` tells the bar never
  // to fill on a failed restore; `restoreSettling` keeps the
  // confirm panel open for a beat after a successful restore so
  // the bar's fill-to-100% is seen before the panel closes.
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [restoreSettling, setRestoreSettling] = useState(false);
  const [fileJson, setFileJson] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const backups = useQuery({
    queryKey: ["app-backups"],
    queryFn: async () => await api.getAppBackups({}),
  });

  // The cloud save path (2026-11-28): which cloud backups save
  // to, if any. Drives the "where backups go" line, the
  // no-cloud pop-up on "Back up now", and each row's cloud
  // copy actions.
  const cloud = useQuery({
    queryKey: ["app-backup-cloud"],
    queryFn: async () => await api.getAppBackupCloudStatus({}),
  });
  const [cloudPromptOpen, setCloudPromptOpen] = useState(false);

  const say = (text: string, isError = false) => {
    setNote(text);
    setNoteIsError(isError);
  };

  const afterRestore = (res: RestoreResult) => {
    if (res.ok) {
      setRestoreFailed(false);
      say(
        `Restore verified — ${res.tablesRestored} tables, ${res.rowsRestored.toLocaleString()} rows are back in place. ` +
          `Your data from just before the restore is saved as backup #${res.safetyBackupId} if you need to go back.`,
      );
      // Hold the confirm panel open briefly so the Restore
      // button's progress bar can snap to full and fade (its
      // completion animation runs ~850ms) before the panel
      // closes; the data itself is already restored.
      setRestoreSettling(true);
      window.setTimeout(() => {
        setConfirmRestoreId(null);
        setFileJson(null);
        setFileName(null);
        setRestoreSettling(false);
      }, 950);
      void queryClient.invalidateQueries();
    } else {
      setRestoreFailed(true);
      say(res.error ?? "That restore couldn't be finished.", true);
    }
  };

  const create = useMutation({
    mutationFn: async (lbl: string) =>
      await api.createAppBackup(lbl ? { label: lbl } : {}),
    onSuccess: (res) => {
      const b = res.backup;
      let where: string;
      if (b.cloudBackedUpAt) {
        where =
          ` It's also saved in ${b.cloudProviderName ?? "your cloud"}` +
          (b.cloudAccount ? ` (${b.cloudAccount})` : "") +
          ` — that's where backups go while that cloud is connected.`;
      } else if (b.cloudError) {
        where =
          ` The copy to your connected cloud didn't go through (${b.cloudError}) — ` +
          `the backup itself is saved in the app, and you can retry the cloud save from its row below.`;
      } else {
        where =
          " Use Download / Share below to save a copy to Files or share it outside the app too.";
      }
      say(`Backup saved — ${countsLine(b)}.${where}`);
      setLabel("");
      void queryClient.invalidateQueries({ queryKey: ["app-backups"] });
    },
    onError: (e) =>
      say(
        e instanceof Error
          ? e.message
          : "That backup couldn't be taken. Try again.",
        true,
      ),
  });

  const download = useMutation({
    mutationFn: async (id: number) => await api.downloadAppBackup({ id }),
    onSuccess: async (res) => {
      if (!res.ok || res.json == null || res.fileName == null) {
        say(res.error ?? "That backup couldn't be downloaded.", true);
        return;
      }
      const fileName = res.fileName;
      const blob = new Blob([res.json], { type: "application/json" });

      // Preferred path: the native share sheet, with the backup
      // itself as a file. That sheet is what surfaces Save to
      // Files on iPhone (into the Files app) and the Android
      // equivalents (Save to Files / Files by Google /
      // Downloads, whichever that device's sheet offers),
      // alongside AirDrop, Messages, Mail and the rest.
      const file =
        typeof File !== "undefined"
          ? new File([blob], fileName, { type: "application/json" })
          : null;
      if (
        file &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({ files: [file], title: fileName });
          say(
            `${fileName} shared — if you saved it to Files, it's in your Files app where you picked.`,
          );
          return;
        } catch (e) {
          // The user closing / cancelling the sheet is not an
          // error and must not trigger a surprise download.
          if (e instanceof DOMException && e.name === "AbortError") {
            say(
              "Share cancelled — nothing was saved outside the app. Tap Download / Share again whenever you're ready.",
            );
            return;
          }
          // Any other share failure (e.g. the sheet isn't
          // allowed outside a fresh tap) falls through to the
          // plain download below so the button still delivers
          // the file.
        }
      }

      // Fallback where the share sheet / file sharing isn't
      // available: a plain browser download of the same file.
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      say(
        `Downloading ${fileName} — keep it somewhere safe. (The share sheet isn't available in this browser, so it downloaded directly.)`,
      );
    },
    onError: (e) =>
      say(
        e instanceof Error
          ? e.message
          : "That backup couldn't be downloaded. Try again.",
        true,
      ),
  });

  const restoreStored = useMutation({
    mutationFn: async (id: number) => await api.restoreAppBackup({ id }),
    onMutate: () => setRestoreFailed(false),
    onSuccess: afterRestore,
    onError: () => {
      setRestoreFailed(true);
      say(
        "That restore couldn't be finished. Your data from before it is in the backup list as a safety backup.",
        true,
      );
    },
  });

  const restoreFile = useMutation({
    mutationFn: async (json: string) =>
      await api.restoreAppBackupFromFile({ json }),
    onMutate: () => setRestoreFailed(false),
    onSuccess: afterRestore,
    onError: () => {
      setRestoreFailed(true);
      say(
        "That restore couldn't be finished. Your data from before it is in the backup list as a safety backup.",
        true,
      );
    },
  });

  const restoreCloud = useMutation({
    mutationFn: async (id: number) =>
      await api.restoreAppBackupFromCloud({ id }),
    onMutate: () => setRestoreFailed(false),
    onSuccess: afterRestore,
    onError: () => {
      setRestoreFailed(true);
      say(
        "That restore couldn't be finished. Your data from before it is in the backup list as a safety backup.",
        true,
      );
    },
  });

  const cloudSave = useMutation({
    mutationFn: async (id: number) =>
      await api.retryAppBackupCloudSave({ id }),
    onSuccess: (res) => {
      if (res.ok) {
        say(
          `Saved to ${res.backup?.cloudProviderName ?? "the cloud"}` +
            (res.backup?.cloudAccount
              ? ` (${res.backup.cloudAccount})`
              : "") +
            ".",
        );
      } else {
        say(res.error ?? "That cloud save couldn't be finished.", true);
      }
      void queryClient.invalidateQueries({ queryKey: ["app-backups"] });
    },
    onError: (e) =>
      say(
        e instanceof Error
          ? e.message
          : "That cloud save couldn't be finished. Try again.",
        true,
      ),
  });

  const remove = useMutation({
    mutationFn: async (id: number) => await api.deleteAppBackup({ id }),
    onSuccess: (res) => {
      if (res.ok) {
        say("Backup deleted. Your live data was not touched.");
        setConfirmDeleteId(null);
        void queryClient.invalidateQueries({ queryKey: ["app-backups"] });
      } else {
        say(res.error ?? "That backup couldn't be deleted.", true);
      }
    },
    onError: () => say("That backup couldn't be deleted. Try again.", true),
  });

  const busy =
    create.isPending ||
    download.isPending ||
    restoreStored.isPending ||
    restoreFile.isPending ||
    restoreCloud.isPending ||
    cloudSave.isPending ||
    remove.isPending;

  const onPickFile = (file: File | undefined) => {
    setFileError(null);
    setFileJson(null);
    setFileName(null);
    if (!file) return;
    if (file.size > 60_000_000) {
      setFileError("That file is too large to be a HitBit backup.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setFileJson(typeof reader.result === "string" ? reader.result : null);
      setFileName(file.name);
    };
    reader.onerror = () =>
      setFileError("That file couldn't be read. Try again.");
    reader.readAsText(file);
  };

  const list = backups.data?.backups ?? [];

  return (
    <div className="pt-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-xl font-extrabold">
          Backups &amp; safeguards
          <InfoButton ariaLabel="About backups">
            <InfoText>
              A backup holds everything in the app — the HIT
              List, Shopping List, Meal Planner, receipt
              records, and every BIT business with its
              inventory, checks and requisitions. Take one
              before making a big change. When a cloud is
              connected (Settings → Connect → Cloud), every
              backup is also saved to that cloud automatically,
              and each backup below names the cloud and account
              holding its copy; a restore can also read a backup
              back from its cloud copy. With no cloud connected,
              Download / Share on a saved backup opens your
              phone&rsquo;s share sheet, where you can choose
              Save to Files (Files app on iPhone; Files /
              Downloads on Android) or share it somewhere else.
              Photos (receipt and manifest scans) stay in the
              app&rsquo;s own file storage and aren&rsquo;t
              inside the backup file; their records are backed
              up, and restoring never touches the stored photos.
            </InfoText>
          </InfoButton>
        </h2>
        {/* No Back button of its own (Derek, 2026-11-28): the
            Settings panel header's Back button above this page
            does the same job. */}
      </div>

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

      <section
        className="mt-3 rounded-2xl border p-4"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        <h3 className="flex items-center gap-1.5 text-base font-bold">
          Take a backup now
          <InfoButton ariaLabel="About saved backups">
            <InfoText>
              Backups are stored in the app&rsquo;s backup list
              below — the newest 12 are kept. When a cloud is
              connected (Settings → Connect → Cloud), every
              backup is also saved to that cloud automatically,
              so there&rsquo;s always a copy outside the app
              without sharing a file by hand.
            </InfoText>
          </InfoButton>
        </h3>
        {/* Where this backup will go (2026-11-28): the
            connected cloud's identity, named right where the
            backup is taken — or the honest no-cloud state. */}
        {cloud.data?.connected ? (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Backups save to{" "}
            <span className="font-bold text-[var(--text)]">
              {cloud.data.providerName}
              {cloud.data.account ? ` — ${cloud.data.account}` : ""}
            </span>{" "}
            (folder &ldquo;{cloud.data.folderName}&rdquo;, connected
            for {cloud.data.businessName}), and stay in the
            app&rsquo;s list below too.
          </p>
        ) : cloud.data ? (
          <p className="mt-2 text-sm text-[var(--dim)]">
            No cloud is connected, so backups are kept in the app
            only. Connect a cloud (Settings → Connect → Cloud)
            and backups will save there automatically;
            Download / Share on a saved backup still lets you
            keep a file copy outside the app.
          </p>
        ) : null}
        <label
          htmlFor="backup-label"
          className="mt-2 block text-sm font-semibold text-[var(--dim)]"
        >
          Label (optional)
        </label>
        <input
          id="backup-label"
          type="text"
          {...FIELDS.createAppBackup.label}
          value={label}
          onChange={(e) => {
            setLabel(e.target.value);
            setLabelError(null);
          }}
          placeholder="e.g. Before the counting changes"
          className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)]"
        />
        {labelError && (
          <p className="mt-1 text-sm font-semibold text-[var(--red)]">
            {labelError}
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            // No cloud connected (2026-11-28): prompt to
            // connect one first — the pop-up below. Declining
            // there still takes the backup in the app.
            if (cloud.data && !cloud.data.connected) {
              setCloudPromptOpen(true);
              return;
            }
            create.mutate(label.trim());
          }}
          className="mt-3 w-full rounded-full px-4 py-2.5 text-base font-bold disabled:opacity-50"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
        >
          {create.isPending ? "Backing up…" : "Back up now"}
        </button>
      </section>

      {/* No-cloud pop-up (2026-11-28): shown when a backup is
          started with no cloud connected. "Connect a cloud"
          jumps straight to the cloud connect flow; "Back up in
          the app only" declines and takes the backup anyway —
          Download / Share remains the outside-copy route. */}
      {cloudPromptOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center"
          style={{ backgroundColor: "rgba(0, 0, 0, 0.55)" }}
          role="dialog"
          aria-modal="true"
          aria-label="No cloud connected"
          onClick={() => setCloudPromptOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--surface)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">No cloud connected</h3>
            <p className="mt-2 text-sm text-[var(--dim)]">
              Connect a cloud and every backup saves there
              automatically — no sharing a file by hand and
              hunting for it afterwards. Without one, this backup
              is kept in the app only, and you can still use
              Download / Share on it to keep a copy outside the
              app.
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setCloudPromptOpen(false);
                  onConnectCloud?.();
                }}
                className="w-full rounded-full px-4 py-2.5 text-base font-bold"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                Connect a cloud
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setCloudPromptOpen(false);
                  create.mutate(label.trim());
                }}
                className="w-full rounded-full border border-[var(--border)] px-4 py-2.5 text-base font-bold disabled:opacity-50"
                style={{ color: "var(--text)" }}
              >
                Back up in the app only
              </button>
              <button
                type="button"
                onClick={() => setCloudPromptOpen(false)}
                className="w-full rounded-full px-4 py-2 text-base font-bold"
                style={{
                  backgroundColor: "var(--surface-alt)",
                  color: "var(--text)",
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <section
        className="mt-3 rounded-2xl border p-4"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        <h3 className="text-base font-bold">Saved backups</h3>
        {backups.isPending && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Loading the backup list…
          </p>
        )}
        {backups.isError && (
          <div className="mt-2">
            <p className="text-sm font-semibold text-[var(--red)]">
              The backup list couldn&rsquo;t load.
            </p>
            <button
              type="button"
              className="mt-2 rounded-full px-4 py-2 text-sm font-bold"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
              onClick={() => void backups.refetch()}
            >
              Try again
            </button>
          </div>
        )}
        {backups.data && list.length === 0 && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            No backups yet. Take the first one above — it&rsquo;s the
            safety net for every change that comes next.
          </p>
        )}
        <div className="mt-2 flex flex-col gap-3">
          {list.map((b) => (
            <div
              key={b.id}
              className="rounded-[var(--radius)] border border-[var(--border)] p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-bold">{b.label}</span>
                <span
                  className="rounded-full px-2 py-0.5 text-xs font-bold"
                  style={{
                    backgroundColor:
                      b.kind === "safety"
                        ? "var(--amber-soft)"
                        : "var(--accent-soft)",
                    color:
                      b.kind === "safety" ? "var(--amber)" : "var(--accent)",
                  }}
                >
                  {b.kind === "safety" ? "Safety backup" : "Manual backup"}
                </span>
              </div>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {fmtDateTimeDMY(b.createdAt)} ·{" "}
                {formatBytes(b.byteSize)}
              </p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {countsLine(b)}
              </p>
              {/* This backup's cloud copy (2026-11-28): where it
                  went, or why it isn't there — with the retry /
                  save-to-cloud action when a cloud is connected
                  now. */}
              {b.cloudBackedUpAt ? (
                <p className="mt-1 text-sm text-[var(--dim)]">
                  Saved to {b.cloudProviderName ?? "the cloud"}
                  {b.cloudAccount ? ` (${b.cloudAccount})` : ""} ·{" "}
                  {fmtDateTimeDMY(b.cloudBackedUpAt)}
                  {b.cloudUrl ? (
                    <>
                      {" · "}
                      <a
                        href={b.cloudUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-bold underline"
                        style={{ color: "var(--accent)" }}
                      >
                        View in the cloud
                      </a>
                    </>
                  ) : null}
                </p>
              ) : b.cloudError ? (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[var(--red)]">
                    Cloud save didn&rsquo;t go through: {b.cloudError}
                  </p>
                  {cloud.data?.connected && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => cloudSave.mutate(b.id)}
                      className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-bold disabled:opacity-50"
                      style={{ color: "var(--text)" }}
                    >
                      {cloudSave.isPending
                        ? "Saving…"
                        : "Retry cloud save"}
                    </button>
                  )}
                </div>
              ) : cloud.data?.connected ? (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="text-sm text-[var(--dim)]">
                    No copy in {cloud.data.providerName} yet.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => cloudSave.mutate(b.id)}
                    className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-bold disabled:opacity-50"
                    style={{ color: "var(--text)" }}
                  >
                    {cloudSave.isPending ? "Saving…" : "Save to cloud"}
                  </button>
                </div>
              ) : null}

              {confirmRestoreId === b.id ? (
                <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] p-3">
                  <p className="text-sm font-semibold">
                    Replace everything in the app with this backup?
                  </p>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    Current data is saved as a safety backup first, so
                    you can undo this restore by restoring that one.
                    The restored counts are checked against the
                    backup before it&rsquo;s called done.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={busy || restoreSettling}
                      onClick={() => restoreStored.mutate(b.id)}
                      className="relative flex-1 overflow-hidden rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
                      style={{
                        backgroundColor: "var(--red)",
                        color: "#ffffff",
                      }}
                    >
                      {restoreStored.isPending || restoreSettling
                        ? "Restoring…"
                        : "Yes, restore this backup"}
                      {/* Same bottom-edge progress bar as the
                          Shopping List Refresh button: creeps
                          while the restore runs, fills only when
                          it actually completes. */}
                      <RefreshProgress
                        active={restoreStored.isPending}
                        failed={restoreFailed}
                        label="Restore in progress"
                      />
                    </button>
                    <button
                      type="button"
                      disabled={busy || restoreSettling}
                      onClick={() => setConfirmRestoreId(null)}
                      className="rounded-full px-3 py-2 text-sm font-bold"
                      style={{
                        backgroundColor: "var(--surface-alt)",
                        color: "var(--text)",
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                  {/* Restore FROM the cloud copy (2026-11-28):
                      the same guarded restore, but the backup
                      is downloaded back from the connected
                      cloud it was saved to. Only offered when
                      this backup actually has a cloud copy. */}
                  {b.cloudBackedUpAt && (
                    <button
                      type="button"
                      disabled={busy || restoreSettling}
                      onClick={() => restoreCloud.mutate(b.id)}
                      className="relative mt-2 w-full overflow-hidden rounded-full border border-[var(--border)] px-3 py-2 text-sm font-bold disabled:opacity-50"
                      style={{ color: "var(--text)" }}
                    >
                      {restoreCloud.isPending || restoreSettling
                        ? "Restoring…"
                        : `Restore from the ${b.cloudProviderName ?? "cloud"} copy instead`}
                      <RefreshProgress
                        active={restoreCloud.isPending}
                        failed={restoreFailed}
                        label="Restore in progress"
                      />
                    </button>
                  )}
                </div>
              ) : confirmDeleteId === b.id ? (
                <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] p-3">
                  <p className="text-sm font-semibold">
                    Delete this backup copy? Your live data is not
                    touched.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => remove.mutate(b.id)}
                      className="flex-1 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
                      style={{
                        backgroundColor: "var(--red)",
                        color: "#ffffff",
                      }}
                    >
                      {remove.isPending ? "Deleting…" : "Yes, delete it"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-full px-3 py-2 text-sm font-bold"
                      style={{
                        backgroundColor: "var(--surface-alt)",
                        color: "var(--text)",
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Download or share backup ${b.label}`}
                    onClick={() => download.mutate(b.id)}
                    className="rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-text)",
                    }}
                  >
                    {download.isPending ? "Preparing…" : "Download / Share"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setConfirmRestoreId(b.id);
                      setConfirmDeleteId(null);
                    }}
                    className="rounded-full border border-[var(--border)] px-3 py-2 text-sm font-bold disabled:opacity-50"
                    style={{ color: "var(--text)" }}
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setConfirmDeleteId(b.id);
                      setConfirmRestoreId(null);
                    }}
                    className="rounded-full border border-[var(--border)] px-3 py-2 text-sm font-bold disabled:opacity-50"
                    style={{ color: "var(--red)" }}
                  >
                    Delete
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section
        className="mt-3 rounded-2xl border p-4"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--surface)",
        }}
      >
        <h3 className="flex items-center gap-1.5 text-base font-bold">
          Restore from a backup file
          <InfoButton ariaLabel="About restoring from a file">
            <InfoText>
              Pick a backup file you downloaded earlier.
              It&rsquo;s checked before anything changes — a
              file that isn&rsquo;t an intact HitBit backup
              changes nothing — and your current data is saved
              as a safety backup first, exactly like restoring
              from the list.
            </InfoText>
          </InfoButton>
        </h3>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          aria-label="Choose a backup file to restore"
          className="hidden"
          onChange={(e) => {
            onPickFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="mt-3 rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold disabled:opacity-50"
          style={{ color: "var(--text)" }}
        >
          {fileName ? "Choose a different file" : "Choose a backup file"}
        </button>
        {fileError && (
          <p className="mt-2 text-sm font-semibold text-[var(--red)]">
            {fileError}
          </p>
        )}
        {fileName && fileJson != null && (
          <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] p-3">
            <p className="text-sm font-semibold">{fileName}</p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Restore from this file? It replaces everything in the
              app; your current data is saved as a safety backup
              first, and the restored counts are checked before
              it&rsquo;s called done.
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={busy || restoreSettling}
                onClick={() => restoreFile.mutate(fileJson)}
                className="relative flex-1 overflow-hidden rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--red)",
                  color: "#ffffff",
                }}
              >
                {restoreFile.isPending || restoreSettling
                  ? "Restoring…"
                  : "Yes, restore from this file"}
                <RefreshProgress
                  active={restoreFile.isPending}
                  failed={restoreFailed}
                  label="Restore in progress"
                />
              </button>
              <button
                type="button"
                disabled={busy || restoreSettling}
                onClick={() => {
                  setFileJson(null);
                  setFileName(null);
                }}
                className="rounded-full px-3 py-2 text-sm font-bold"
                style={{
                  backgroundColor: "var(--surface-alt)",
                  color: "var(--text)",
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
