import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { InfoButton, InfoText } from "./InfoButton";

/**
 * HIT starter packs (Smoother Inventory Input, slice S1): the
 * keep/remove way into a first inventory, offered in the HIT
 * setup flow (an optional, skippable step) and in the HIT List
 * empty state. Each pack is a list of common generic household
 * items with a HIT category. Every item starts KEPT at quantity
 * 1; tapping an item removes it (tap again to keep it). "Add
 * selected" adds all kept items at quantity 1 in one go through
 * `addHitStarterPackItems`, which never duplicates an item
 * already on the list — those are skipped and counted as
 * skipped in the confirmation shown here (and lifted to the
 * caller via onResult, so the HIT List can keep showing it
 * after the empty state gives way to the new list).
 */

export interface StarterPackItem {
  name: string;
  category: string;
}

export interface StarterPack {
  name: string;
  blurb: string;
  items: StarterPackItem[];
}

export const STARTER_PACKS: StarterPack[] = [
  {
    name: "Pantry basics",
    blurb: "Everyday cooking staples.",
    items: [
      { name: "Rice", category: "Kitchen Cooking" },
      { name: "Pasta", category: "Kitchen Cooking" },
      { name: "Olive Oil", category: "Kitchen Cooking" },
      { name: "Flour", category: "Kitchen Cooking" },
      { name: "Sugar", category: "Kitchen Cooking" },
      { name: "Salt", category: "Kitchen Cooking" },
      { name: "Black Pepper", category: "Kitchen Cooking" },
      { name: "Canned Tomatoes", category: "Kitchen Cooking" },
      { name: "Peanut Butter", category: "Kitchen Cooking" },
      { name: "Oats", category: "Kitchen Cooking" },
      { name: "Coffee", category: "Kitchen Cooking" },
      { name: "Tea", category: "Kitchen Cooking" },
    ],
  },
  {
    name: "Cleaning basics",
    blurb: "The usual cleaning cupboard.",
    items: [
      { name: "Dish Soap", category: "Kitchen Cleaning" },
      { name: "Dishwasher Pods", category: "Kitchen Cleaning" },
      { name: "Sponges", category: "Kitchen Cleaning" },
      { name: "All-Purpose Cleaner", category: "Gen Cleaning" },
      { name: "Glass Cleaner", category: "Gen Cleaning" },
      { name: "Disinfectant Wipes", category: "Gen Cleaning" },
      { name: "Paper Towels", category: "Gen Cleaning" },
      { name: "Garbage Bags", category: "Gen Cleaning" },
      { name: "Laundry Detergent", category: "Gen Cleaning" },
      { name: "Bleach", category: "Gen Cleaning" },
    ],
  },
  {
    name: "Bathroom basics",
    blurb: "Bathroom cabinet staples.",
    items: [
      { name: "Toilet Paper", category: "Bathroom" },
      { name: "Toothpaste", category: "Bathroom" },
      { name: "Shampoo", category: "Bathroom" },
      { name: "Conditioner", category: "Bathroom" },
      { name: "Body Wash", category: "Bathroom" },
      { name: "Hand Soap", category: "Bathroom" },
      { name: "Deodorant", category: "Bathroom" },
      { name: "Mouthwash", category: "Bathroom" },
      { name: "Cotton Swabs", category: "Bathroom" },
      { name: "Tissues", category: "Bathroom" },
    ],
  },
  {
    name: "Pet basics",
    blurb: "For homes with a dog or a cat.",
    items: [
      { name: "Dog Food", category: "Pet Supplies" },
      { name: "Cat Food", category: "Pet Supplies" },
      { name: "Cat Litter", category: "Pet Supplies" },
      { name: "Dog Treats", category: "Pet Supplies" },
      { name: "Cat Treats", category: "Pet Supplies" },
      { name: "Waste Bags", category: "Pet Supplies" },
      { name: "Pet Shampoo", category: "Pet Supplies" },
    ],
  },
];

function packResultText(
  pack: string,
  added: number,
  skipped: number,
): string {
  const parts: string[] = [];
  if (added > 0) {
    parts.push(
      `Added ${added} ${added === 1 ? "item" : "items"} from ${pack} to your HIT List.`,
    );
  } else {
    parts.push(
      `Nothing new was added from ${pack} — everything kept is already on your list.`,
    );
  }
  if (skipped > 0) {
    parts.push(
      `${skipped} ${skipped === 1 ? "item was" : "items were"} already on your list, so ${skipped === 1 ? "it was" : "they were"} skipped.`,
    );
  }
  return parts.join(" ");
}

export function StarterPacks({
  store,
  onResult,
}: {
  /** Store stamped on the added items (the setup flow passes the
      household's first chosen store); defaults server-side. */
  store?: string;
  /** Called with the confirmation text after a successful add. */
  onResult?: (text: string) => void;
}) {
  const queryClient = useQueryClient();
  const [openPack, setOpenPack] = useState<string | null>(null);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: async (args: { pack: string; items: StarterPackItem[] }) =>
      await api.addHitStarterPackItems({
        items: args.items.map((i) => ({
          item: i.name,
          category: i.category,
        })),
        store: store?.trim() ? store.trim() : null,
      }),
    onSuccess: (res, args) => {
      const text = packResultText(
        args.pack,
        res.added.length,
        res.skipped.length,
      );
      setResult(text);
      setAddError(null);
      onResult?.(text);
      void queryClient.invalidateQueries({ queryKey: ["hit"] });
    },
    onError: (error) => {
      setAddError(
        error instanceof Error
          ? error.message
          : "The pack couldn't be added. Please try again.",
      );
    },
  });

  const pack = STARTER_PACKS.find((p) => p.name === openPack) ?? null;
  const kept = pack
    ? pack.items.filter((i) => !removed.has(`${pack.name}::${i.name}`))
    : [];

  function toggleItem(packName: string, itemName: string) {
    const key = `${packName}::${itemName}`;
    setRemoved((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div>
      <p>
        <InfoButton ariaLabel="About starter packs">
          <InfoText>
            Start from a pack instead of typing: every item
            starts kept at quantity 1 — tap the ones you
            don&rsquo;t have to remove them, then add
            what&rsquo;s left.
          </InfoText>
        </InfoButton>
      </p>

      {result && (
        <p
          role="status"
          className="mt-3 rounded-xl border px-3 py-2 text-sm font-semibold"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--accent-soft)",
            color: "var(--text)",
          }}
        >
          {result}
        </p>
      )}

      {!pack ? (
        <div className="mt-3 flex flex-col gap-2">
          {STARTER_PACKS.map((p) => (
            <button
              key={p.name}
              type="button"
              aria-label={`Open the ${p.name} starter pack`}
              className="rounded-xl border px-3 py-2.5 text-left"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
              onClick={() => {
                setOpenPack(p.name);
                setAddError(null);
              }}
            >
              <span className="block text-base font-bold text-[var(--text)]">
                {p.name}
              </span>
              <span className="block text-sm text-[var(--dim)]">
                {p.blurb} {p.items.length} items.
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-base font-bold text-[var(--text)]">
              {pack.name}
            </p>
            <button
              type="button"
              className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold text-[var(--dim)]"
              style={{ backgroundColor: "var(--surface-alt)" }}
              onClick={() => setOpenPack(null)}
            >
              Choose a different pack
            </button>
          </div>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {kept.length} of {pack.items.length} kept · each one is
            added at quantity 1.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {pack.items.map((item) => {
              const isKept = !removed.has(`${pack.name}::${item.name}`);
              return (
                <button
                  key={item.name}
                  type="button"
                  aria-pressed={isKept}
                  aria-label={
                    isKept
                      ? `${item.name} — kept. Tap to remove it from the pack.`
                      : `${item.name} — removed. Tap to keep it in the pack.`
                  }
                  className="rounded-full border-2 px-3 py-1.5 text-sm font-bold"
                  style={
                    isKept
                      ? {
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-text)",
                          borderColor: "var(--accent)",
                        }
                      : {
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                          color: "var(--dim)",
                          textDecoration: "line-through",
                        }
                  }
                  onClick={() => toggleItem(pack.name, item.name)}
                >
                  {isKept ? `✓ ${item.name}` : item.name}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="mt-4 rounded-full px-5 py-2 text-sm font-bold disabled:opacity-50"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
            disabled={kept.length === 0 || add.isPending}
            onClick={() => {
              setResult(null);
              setAddError(null);
              add.mutate({ pack: pack.name, items: kept });
            }}
          >
            {add.isPending
              ? "Adding…"
              : `Add selected (${kept.length})`}
          </button>
          {kept.length === 0 && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              Everything is removed — tap an item above to keep it,
              or choose a different pack.
            </p>
          )}
          {addError && (
            <p
              role="alert"
              className="mt-2 text-sm font-semibold text-[var(--red)]"
            >
              {addError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
