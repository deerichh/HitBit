import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { api } from "./api";
import { InfoButton, InfoText } from "./InfoButton";
import { RefreshProgress } from "./RefreshProgress";
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();

/**
 * Sale Search Area — HIT Settings entry (Derek, 2026-11-22).
 *
 * Derek's sale-search procedure anchors every search — the
 * daily morning refresh and a manual Refresh press alike — on
 * the household's inputted address and chosen radius: the
 * search builds its store list from the stores near that
 * address within that radius, checks each store's flyer on
 * Flipp first and then on the store's own website, and
 * cross-references the flyers against the Shopping List. This
 * Settings entry is where the address and radius are entered
 * and kept (saveSaleSearchSettings); until they're set, the
 * search runs around Newmarket, Ontario as it did before.
 *
 * The same entry shows the per-store flyer tracking the
 * searches maintain (store_flyer_status, read back through
 * getSaleSearchSettings): where each store's flyer was found,
 * or how far its flyerless confirmation has run — a store is
 * provisionally flyerless after the first full no-flyer search
 * (the user is notified in the Shopping List alerts feed at
 * that point) and confirmed flyerless only after 7 more
 * consecutive no-flyer searches; a flyer turning up resets it
 * to found. Display only here — the statuses change only when
 * a sale search reports.
 *
 * REFRESH MOVED OUT (Derek, 2026-11-28): the on-demand sales
 * Refresh button and its Updated stamp no longer live in
 * this entry — they moved into the Settings drawer's own
 * Refresh category, together with the Calendar refresh, as
 * SalesRefreshItem below. This entry now holds just the
 * address / radius search settings and the store-flyer
 * tracking. SalesRefreshItem runs the same refreshList
 * search as before; its running state and the stamp both
 * read the shared ["list"] query (getList's saleSearch +
 * updatedStamp), polled while a run is in flight, exactly
 * as the Shopping List reads them. A Refresh that couldn't
 * start reports inline there (the bell on the Shopping List
 * only carries finished / failed run outcomes now).
 */

const RADIUS_OPTIONS = [5, 10, 15, 25, 50];

type StoreStatus = {
  store: string;
  status: "found" | "not_found" | "provisional_flyerless" | "confirmed_flyerless";
  flyerSource: "flipp" | "website" | null;
  flyerUrl: string | null;
  missCount: number;
  lastCheckedAt: string | null;
};

function storeStatusText(s: StoreStatus): string {
  switch (s.status) {
    case "found":
      return s.flyerSource === "website"
        ? "Flyer found on the store's website"
        : "Flyer found on Flipp";
    case "provisional_flyerless":
      return `No flyer found — provisionally flyerless (check ${s.missCount} of 8)`;
    case "confirmed_flyerless":
      return "Confirmed flyerless — still re-checked each search";
    default:
      return "No flyer found yet";
  }
}

export function SaleSearchSettingsItem() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [msgIsError, setMsgIsError] = useState(false);

  const settings = useQuery({
    queryKey: ["saleSearchSettings"],
    queryFn: async () => await api.getSaleSearchSettings({}),
  });

  // The form drafts seed from the saved values once they load
  // (and again after a save, from the saved result); typing is
  // never overwritten by a background refetch in between.
  const [address, setAddress] = useState("");
  const [radius, setRadius] = useState("");
  const [seeded, setSeeded] = useState(false);
  useEffect(() => {
    if (!settings.data || seeded) return;
    setAddress(settings.data.homeAddress ?? "");
    setRadius(
      settings.data.radiusKm != null ? String(settings.data.radiusKm) : "",
    );
    setSeeded(true);
  }, [settings.data, seeded]);

  const save = useMutation({
    mutationFn: async () =>
      await api.saveSaleSearchSettings({
        homeAddress: address.trim(),
        radiusKm: radius === "" ? null : Number(radius),
      }),
    onSuccess: () => {
      setMsg(
        "Saved — the next sale search will look for stores near this address.",
      );
      setMsgIsError(false);
      setSeeded(false);
      void queryClient.invalidateQueries({
        queryKey: ["saleSearchSettings"],
      });
    },
    onError: (err) => {
      setMsg(
        err instanceof Error ? err.message : "That couldn't be saved. Try again.",
      );
      setMsgIsError(true);
    },
  });

  const savedAddress = settings.data?.homeAddress ?? null;
  const stores = settings.data?.stores ?? [];

  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} Sale Search Area settings`}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-0 flex-1 items-center justify-between gap-2 px-4 py-1.5 text-left"
        >
          <span className="min-w-0">
            <span className="block text-base font-semibold text-[var(--text)]">
              Sale Search Area
            </span>
            {/* Address display (Derek, 2026-11-27): the saved
                address is shown cut off after its first 15
                characters with "..." after it, so a long
                address fits its box. Display only — the stored
                address stays complete and the sale searches
                keep using the full address. */}
            <span className="block truncate text-sm text-[var(--dim)]">
              {settings.isPending
                ? "Loading…"
                : savedAddress
                  ? savedAddress.length > 15
                    ? `${savedAddress.slice(0, 15)}...`
                    : savedAddress
                  : "No address set — searches run around Newmarket"}
            </span>
          </span>
          <span aria-hidden="true" className="shrink-0 text-[var(--dim)]">
            {open ? "▴" : "▾"}
          </span>
        </button>
        <span className="pr-3">
          <InfoButton ariaLabel="About the sale search area" align="right">
            <InfoText>
              Every sale search — the daily morning refresh and
              the Sales refresh in Settings &rarr; Refresh — looks
              for stores near this address within the radius,
              checks each store&rsquo;s flyer on Flipp and then
              on the store&rsquo;s own website, and matches the
              flyers against your list.
            </InfoText>
          </InfoButton>
        </span>
      </div>
      {open && (
        <div className="flex flex-col gap-3 px-4 pb-4">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-[var(--text)]">
              Home address
            </span>
            <input
              {...FIELDS.saveSaleSearchSettings.homeAddress}
              type="text"
              aria-label="Home address for sale searches"
              placeholder="e.g. 123 Main St, Newmarket, ON"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-[var(--text)]">
              Search radius
            </span>
            <select
              aria-label="Sale search radius"
              value={radius}
              onChange={(e) => setRadius(e.target.value)}
              className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)]"
            >
              <option value="">Not set (15 km)</option>
              {RADIUS_OPTIONS.map((km) => (
                <option key={km} value={String(km)}>
                  {km} km
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={save.isPending || settings.isPending}
            onClick={() => save.mutate()}
            className="rounded-full px-4 py-2 text-base font-bold disabled:opacity-50"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {save.isPending ? "Saving…" : "Save address & radius"}
          </button>
          {msg && (
            <p
              className="text-sm font-semibold"
              style={{ color: msgIsError ? "var(--red)" : "var(--accent)" }}
              role="status"
            >
              {msg}
            </p>
          )}
          <div>
            <h3 className="text-sm font-semibold text-[var(--text)]">
              Store flyers
            </h3>
            {stores.length === 0 ? (
              <p className="pt-1 text-sm text-[var(--dim)]">
                No stores tracked yet — the first sale search starts
                tracking the stores it checks.
              </p>
            ) : (
              <ul className="flex flex-col pt-1">
                {stores.map((s) => (
                  <li
                    key={s.store}
                    className="flex items-baseline justify-between gap-3 py-1"
                  >
                    <span className="min-w-0 font-medium text-[var(--text)]">
                      {s.store}
                    </span>
                    <span className="shrink-0 text-right text-sm text-[var(--dim)]">
                      {s.flyerUrl ? (
                        <a
                          href={s.flyerUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Open the ${s.store} flyer page`}
                          className="font-semibold underline"
                          style={{ color: "var(--accent)" }}
                        >
                          {storeStatusText(s)}
                        </a>
                      ) : (
                        storeStatusText(s)
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The sales refresh as a Settings item (Derek, 2026-11-28):
 * the Refresh button + Updated stamp that used to sit under
 * the Sale Search Area header, now in the Settings drawer's
 * own Refresh category beside the Calendar refresh, in the
 * same bordered-box shape as CalendarRefreshItem. The button
 * runs an on-demand sale search — Flipp plus the wider
 * internet — for the items on the list; the stamp underneath
 * shows when the list was last updated, with "searching…"
 * while a run is in flight. The run state and the stamp come
 * from the shared ["list"] query — the same getList payload
 * the Shopping List reads — polled while a search is running
 * so the button and stamp land the run's outcome on their
 * own. A Refresh that couldn't start reports inline here.
 */
export function SalesRefreshItem() {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: ["list"],
    queryFn: () => api.getList({}),
    refetchInterval: (query) =>
      query.state.data?.saleSearch?.status === "running" ? 4000 : false,
  });
  const saleSearch = list.data?.saleSearch ?? null;
  const searchRunning = saleSearch?.status === "running";
  // The progress fill along the Refresh button's bottom edge
  // fades out as a failure while set: a run that finished
  // failed, or a Refresh that couldn't start, sets it; a
  // started or finished-okay run clears it.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!saleSearch) return;
    if (saleSearch.status === "failed") setRefreshFailed(true);
    if (saleSearch.status === "done") setRefreshFailed(false);
  }, [saleSearch]);

  const refresh = useMutation({
    mutationFn: async () => await api.refreshList({}),
    onSuccess: (res) => {
      if (res.started) {
        setRefreshFailed(false);
        setRefreshMsg(null);
        void queryClient.invalidateQueries({ queryKey: ["list"] });
      } else if (res.error) {
        setRefreshFailed(true);
        setRefreshMsg(`Couldn't start the sale search: ${res.error}`);
      }
    },
    onError: (err) => {
      setRefreshFailed(true);
      setRefreshMsg(
        err instanceof Error
          ? err.message
          : "The sale search couldn't be started.",
      );
    },
  });

  return (
    <div>
      <div className="flex w-full items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5">
        <span className="text-base font-semibold text-[var(--text)]">
          Sales refresh
        </span>
        <button
          type="button"
          aria-label="Refresh sales — search Flipp and the web for current sales and prices"
          onClick={() => refresh.mutate()}
          disabled={refresh.isPending || searchRunning}
          className="relative shrink-0 overflow-hidden rounded-full px-3 py-1.5 text-sm font-bold whitespace-nowrap disabled:opacity-50"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--accent)",
            border: "1.5px solid var(--accent)",
          }}
        >
          {searchRunning ? "Searching…" : "Refresh"}
          {/* Progress fill along the button's bottom edge */}
          <RefreshProgress active={searchRunning} failed={refreshFailed} />
        </button>
      </div>
      <p className="px-1 pt-1.5 text-sm text-[var(--dim)]">
        {list.data?.updatedStamp ?? "Not loaded yet"}
        {searchRunning && " · searching…"}
      </p>
      {refreshMsg && (
        <p
          className="px-1 pt-1 text-sm font-semibold"
          style={{ color: "var(--red)" }}
          role="status"
        >
          {refreshMsg}
        </p>
      )}
    </div>
  );
}
