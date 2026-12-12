// ---- Quick business intake → sample business (Derek, 2026-12-07) ----
// The short prospect intake on the Business page's Business
// profiles tab: a couple of minutes of mostly tap-to-pick
// questions — name, type, the areas they keep stock in, their
// stock categories, how they order, their main suppliers, how
// often they count and order, roughly how many staff and in
// what roles, and the items they always need — and one tap at
// the end creates a SAMPLE business in BIT from the answers
// (createBitSampleBusiness): their categories and areas, their
// essentials on the list, their suppliers on file, and their
// roles as sample profiles on the Staff & Scheduling tab. The
// sample is labelled as one everywhere it shows; it sits
// alongside Derek's businesses, never inside them, until he
// decides what to do with it. Suggestions for areas, categories
// and essential items come from the chosen type's starter pack
// (bitPacks.ts) — every list also takes the prospect's own
// additions. Nothing is pre-filled with anyone's real data: a
// question left blank stays blank in the sample.

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { api } from "./api";
import type { Actions } from "../../server/src/actions";
import { PACKS_TYPED, packCategoryOptions } from "./bitPacks";

const FIELDS = actionFields<typeof Actions>();

const INTAKE_TYPES = [
  "Ice Cream Shop",
  "Restaurant",
  "Café / Coffee Shop",
  "Bar / Pub",
  "Bakery",
  "Food Truck",
  "Retail Store",
  "Other",
] as const;

const ROLE_SUGGESTIONS: Record<string, string[]> = {
  "Ice Cream Shop": ["Scooper", "Counter", "Production", "Supervisor", "Manager"],
  Restaurant: ["Server", "Cook", "Prep", "Dishwasher", "Host", "Bartender", "Manager"],
  "Café / Coffee Shop": ["Barista", "Counter", "Baker", "Supervisor", "Manager"],
  "Bar / Pub": ["Bartender", "Server", "Cook", "Door staff", "Manager"],
  Bakery: ["Baker", "Counter", "Decorator", "Manager"],
  "Food Truck": ["Cook", "Service window", "Prep", "Driver", "Manager"],
  "Retail Store": ["Sales associate", "Cashier", "Stockroom", "Manager"],
  Other: ["Team member", "Supervisor", "Manager"],
};

const COUNT_FREQUENCIES = [
  "Daily",
  "Twice a week",
  "Weekly",
  "Every two weeks",
  "Monthly",
];
const ORDER_FREQUENCIES = [
  "Twice a week",
  "Weekly",
  "Every two weeks",
  "Monthly",
  "As needed",
];
const STAFF_COUNTS = [
  "Just me",
  "2–3",
  "4–6",
  "7–10",
  "11–20",
  "More than 20",
];

const inputClass =
  "mt-1 w-full rounded-lg border px-2.5 py-2 text-sm text-[var(--text)]";
const inputStyle = {
  borderColor: "var(--border)",
  backgroundColor: "var(--surface)",
} as const;
const labelClass = "mt-4 block text-sm font-bold text-[var(--text)] first:mt-0";

function Chip({
  label,
  selected,
  onToggle,
}: {
  label: string;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      className="rounded-full px-3 py-1.5 text-sm font-bold"
      style={
        selected
          ? { backgroundColor: "var(--accent)", color: "var(--accent-text)" }
          : { backgroundColor: "var(--surface-alt)", color: "var(--text)" }
      }
    >
      {selected ? "✓ " : "+ "}
      {label}
    </button>
  );
}

/** A pick-list with an add-your-own box: suggestion chips toggle,
    and anything typed in joins the list as a selected chip. */
function PickList({
  label,
  hint,
  suggestions,
  selected,
  onChange,
  addPlaceholder,
}: {
  label: string;
  hint?: string;
  suggestions: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  addPlaceholder: string;
}) {
  const [draft, setDraft] = useState("");
  const pool = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const s of [...suggestions, ...selected]) {
      const key = s.trim().toLowerCase();
      if (s.trim() && !seen.has(key)) {
        seen.add(key);
        out.push(s);
      }
    }
    return out;
  }, [suggestions, selected]);
  const toggle = (value: string) => {
    const key = value.trim().toLowerCase();
    if (selected.some((s) => s.trim().toLowerCase() === key)) {
      onChange(selected.filter((s) => s.trim().toLowerCase() !== key));
    } else {
      onChange([...selected, value]);
    }
  };
  const add = () => {
    const v = draft.trim();
    if (!v) return;
    if (!selected.some((s) => s.trim().toLowerCase() === v.toLowerCase())) {
      onChange([...selected, v]);
    }
    setDraft("");
  };
  return (
    <div>
      <p className={labelClass}>{label}</p>
      {hint && <p className="mt-0.5 text-sm text-[var(--dim)]">{hint}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {pool.map((s) => (
          <Chip
            key={s}
            label={s}
            selected={selected.some(
              (x) => x.trim().toLowerCase() === s.trim().toLowerCase(),
            )}
            onToggle={() => toggle(s)}
          />
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          aria-label={`Add your own — ${label}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder={addPlaceholder}
          className="min-w-0 flex-1 rounded-lg border px-2.5 py-2 text-sm text-[var(--text)]"
          style={inputStyle}
        />
        <button
          type="button"
          onClick={add}
          disabled={!draft.trim()}
          className="shrink-0 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
          style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

/** A single-pick chip row (frequencies, staff count). */
function SinglePick({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <p className={labelClass}>{label}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {options.map((o) => (
          <Chip
            key={o}
            label={o}
            selected={value === o}
            onToggle={() => onChange(o)}
          />
        ))}
      </div>
    </div>
  );
}

type EssentialPick = { name: string; category: string };

export function SampleIntakeCard({
  onPick,
}: {
  /** Opens the created sample business (the Business page's pick). */
  onPick: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [typeKey, setTypeKey] = useState<string>("Ice Cream Shop");
  const [customType, setCustomType] = useState("");
  const [zones, setZones] = useState<string[]>(
    () => PACKS_TYPED["Ice Cream Shop"]?.zones ?? [],
  );
  const [categories, setCategories] = useState<string[]>(() => {
    const pack = PACKS_TYPED["Ice Cream Shop"];
    return pack ? packCategoryOptions(pack) : [];
  });
  const [orderModel, setOrderModel] = useState<"pars" | "count_needed">("pars");
  const [suppliers, setSuppliers] = useState<string[]>([]);
  const [supplierDraft, setSupplierDraft] = useState("");
  const [countFrequency, setCountFrequency] = useState("Weekly");
  const [orderFrequency, setOrderFrequency] = useState("Weekly");
  const [staffCount, setStaffCount] = useState<string>("2–3");
  const [roles, setRoles] = useState<string[]>([]);
  const [essentials, setEssentials] = useState<EssentialPick[]>([]);
  const [essentialDraft, setEssentialDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    businessId: number;
    itemCount: number;
    supplierCount: number;
    roleCount: number;
    businessName: string;
  } | null>(null);

  const pack = PACKS_TYPED[typeKey];
  const zoneSuggestions = useMemo(
    () => pack?.zoneOptions ?? [],
    [pack],
  );
  const categorySuggestions = useMemo(
    () => (pack ? packCategoryOptions(pack) : []),
    [pack],
  );
  const roleSuggestions = ROLE_SUGGESTIONS[typeKey] ?? ROLE_SUGGESTIONS["Other"] ?? [];
  const essentialSuggestions = useMemo(() => {
    if (!pack) return [] as EssentialPick[];
    const seen = new Set<string>();
    const out: EssentialPick[] = [];
    for (const item of pack.items) {
      const itemName = item[0];
      const itemCategory = item[1];
      if (!itemName || !itemCategory) continue;
      const key = itemName.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: itemName, category: itemCategory });
      if (out.length >= 12) break;
    }
    return out;
  }, [pack]);
  const visibleEssentialSuggestions = essentialSuggestions.filter((s) =>
    categories.some(
      (c) => c.trim().toLowerCase() === s.category.trim().toLowerCase(),
    ),
  );

  const pickType = (t: string) => {
    setTypeKey(t);
    const p = PACKS_TYPED[t];
    if (p) {
      setZones(p.zones);
      setCategories(packCategoryOptions(p));
    }
    setRoles([]);
    setEssentials([]);
  };

  const toggleEssential = (pick: EssentialPick) => {
    const key = pick.name.trim().toLowerCase();
    if (essentials.some((e) => e.name.trim().toLowerCase() === key)) {
      setEssentials(essentials.filter((e) => e.name.trim().toLowerCase() !== key));
    } else {
      setEssentials([...essentials, pick]);
    }
  };
  const addEssential = () => {
    const v = essentialDraft.trim();
    if (!v) return;
    const fallbackCategory = categories[0];
    if (!fallbackCategory) {
      setError("Pick at least one stock category before adding essentials.");
      return;
    }
    if (!essentials.some((e) => e.name.trim().toLowerCase() === v.toLowerCase())) {
      setEssentials([...essentials, { name: v, category: fallbackCategory }]);
    }
    setEssentialDraft("");
  };
  const addSupplier = () => {
    const v = supplierDraft.trim();
    if (!v) return;
    if (!suppliers.some((s) => s.trim().toLowerCase() === v.toLowerCase())) {
      setSuppliers([...suppliers, v]);
    }
    setSupplierDraft("");
  };

  const create = useMutation({
    mutationFn: async () =>
      await api.createBitSampleBusiness({
        name,
        businessType: typeKey,
        customType: typeKey === "Other" ? (customType.trim() ? customType : null) : null,
        categories,
        zones,
        orderModel,
        suppliers,
        countFrequency,
        orderFrequency,
        staffCount,
        staffRoles: roles,
        essentials,
      }),
    onSuccess: (res) => {
      setDone({
        businessId: res.businessId,
        itemCount: res.itemCount,
        supplierCount: res.supplierCount,
        roleCount: res.roleCount,
        businessName: name.trim(),
      });
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["bit"] });
    },
    onError: () =>
      setError("The sample couldn't be created. Please try again."),
  });

  const submit = () => {
    if (!name.trim()) {
      setError("Start with the business's name — it's the first question.");
      return;
    }
    if (categories.length === 0) {
      setError("Pick at least one stock category — the sample is organised by them.");
      return;
    }
    setError(null);
    create.mutate();
  };

  const reset = () => {
    setDone(null);
    setOpen(false);
    setName("");
    setCustomType("");
    pickType("Ice Cream Shop");
    setOrderModel("pars");
    setSuppliers([]);
    setSupplierDraft("");
    setCountFrequency("Weekly");
    setOrderFrequency("Weekly");
    setStaffCount("2–3");
    setError(null);
  };

  return (
    <section
      aria-label="Quick sample for a business"
      className="rounded-3xl border-2 px-4 py-3"
      style={{ borderColor: "var(--accent)", backgroundColor: "var(--surface)" }}
    >
      <h3 className="text-base font-bold">Quick sample for a business</h3>
      <p className="pt-1 text-sm text-[var(--dim)]">
        A couple of minutes of questions — mostly picking from suggestions —
        and BIT builds a sample business from the answers: their areas,
        categories, suppliers and staff roles, ready to show them what
        they&rsquo;d be getting. The sample is labelled as a sample and sits
        alongside your businesses, not inside them.
      </p>

      {!open && !done && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-3 w-full rounded-2xl px-4 py-3 text-base font-bold"
          style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
        >
          Start the quick intake
        </button>
      )}

      {done && (
        <div className="mt-3 rounded-2xl p-3" style={{ backgroundColor: "var(--surface-alt)" }}>
          <p className="text-sm font-bold">
            Sample created: {done.businessName}
          </p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {done.itemCount} essential item{done.itemCount === 1 ? "" : "s"} on
            the list, {done.supplierCount} supplier
            {done.supplierCount === 1 ? "" : "s"} on file, {done.roleCount}{" "}
            staff role{done.roleCount === 1 ? "" : "s"} on the Staff tab —
            counts and pars start at zero, ready for their first real count.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onPick(done.businessId)}
              className="rounded-full px-4 py-2 text-sm font-bold"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
            >
              Open the sample business
            </button>
            <button
              type="button"
              onClick={reset}
              className="rounded-full px-4 py-2 text-sm font-bold"
              style={{ backgroundColor: "var(--surface)", color: "var(--text)" }}
            >
              Make another sample
            </button>
          </div>
        </div>
      )}

      {open && !done && (
        <div className="pt-1">
          <div>
            <label className={labelClass} htmlFor="intake-name">
              1 · Business name
            </label>
            <input
              {...FIELDS.createBitSampleBusiness.name}
              id="intake-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. The Scoop Shop"
              className={inputClass}
              style={inputStyle}
            />
          </div>

          <div>
            <p className={labelClass}>2 · What kind of business is it?</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {INTAKE_TYPES.map((t) => (
                <Chip
                  key={t}
                  label={t}
                  selected={typeKey === t}
                  onToggle={() => pickType(t)}
                />
              ))}
            </div>
            {typeKey === "Other" && (
              <>
                <label className={labelClass} htmlFor="intake-custom-type">
                  Their kind of business
                </label>
                <input
                  {...FIELDS.createBitSampleBusiness.customType}
                  id="intake-custom-type"
                  value={customType}
                  onChange={(e) => setCustomType(e.target.value)}
                  placeholder="e.g. Butcher shop"
                  className={inputClass}
                  style={inputStyle}
                />
              </>
            )}
          </div>

          <PickList
            label="3 · Where do they keep and count stock?"
            hint="The areas their stock lives in — these become the sample's areas."
            suggestions={zoneSuggestions}
            selected={zones}
            onChange={setZones}
            addPlaceholder="Add an area of theirs…"
          />

          <PickList
            label="4 · Their main stock categories"
            hint="How their stock groups up — the sample's inventory is organised by these."
            suggestions={categorySuggestions}
            selected={categories}
            onChange={setCategories}
            addPlaceholder="Add a category of theirs…"
          />

          <div>
            <p className={labelClass}>5 · How do they order?</p>
            <div className="mt-2 flex flex-col gap-2">
              {(
                [
                  [
                    "pars",
                    "Set pars / reorder points",
                    "Keep a set level of everything; order what drops below it.",
                  ],
                  [
                    "count_needed",
                    "Count what's needed",
                    "Walk the shelves each order and order what's needed this time.",
                  ],
                ] as const
              ).map(([value, title, sub]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={orderModel === value}
                  onClick={() => setOrderModel(value)}
                  className="rounded-2xl border px-3 py-2.5 text-left"
                  style={
                    orderModel === value
                      ? { borderColor: "var(--accent)", backgroundColor: "var(--accent-soft)" }
                      : { borderColor: "var(--border)", backgroundColor: "var(--surface)" }
                  }
                >
                  <span className="block text-sm font-bold">{title}</span>
                  <span className="block pt-0.5 text-sm text-[var(--dim)]">{sub}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className={labelClass}>
              6 · Their main suppliers <span className="font-normal text-[var(--dim)]">(optional — skip if they&rsquo;d rather not say)</span>
            </p>
            {suppliers.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {suppliers.map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-label={`Remove supplier ${s}`}
                    onClick={() =>
                      setSuppliers(suppliers.filter((x) => x !== s))
                    }
                    className="rounded-full px-3 py-1.5 text-sm font-bold"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
                  >
                    {s} ×
                  </button>
                ))}
              </div>
            )}
            <div className="mt-2 flex gap-2">
              <input
                aria-label="Supplier name"
                value={supplierDraft}
                onChange={(e) => setSupplierDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addSupplier();
                  }
                }}
                placeholder="Supplier name…"
                className="min-w-0 flex-1 rounded-lg border px-2.5 py-2 text-sm text-[var(--text)]"
                style={inputStyle}
              />
              <button
                type="button"
                onClick={addSupplier}
                disabled={!supplierDraft.trim()}
                className="shrink-0 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
                style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
              >
                Add
              </button>
            </div>
          </div>

          <SinglePick
            label="7 · How often do they count stock?"
            options={COUNT_FREQUENCIES}
            value={countFrequency}
            onChange={setCountFrequency}
          />
          <SinglePick
            label="How often do they order?"
            options={ORDER_FREQUENCIES}
            value={orderFrequency}
            onChange={setOrderFrequency}
          />

          <SinglePick
            label="8 · Roughly how many staff?"
            options={STAFF_COUNTS}
            value={staffCount}
            onChange={setStaffCount}
          />
          <PickList
            label="And what roles?"
            hint="Each role becomes a sample profile on their Staff tab, ready to put a real name to."
            suggestions={roleSuggestions}
            selected={roles}
            onChange={setRoles}
            addPlaceholder="Add a role of theirs…"
          />

          <div>
            <p className={labelClass}>
              9 · Items they always need in stock{" "}
              <span className="font-normal text-[var(--dim)]">(their essentials — tap any that fit, add their own)</span>
            </p>
            {visibleEssentialSuggestions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {visibleEssentialSuggestions.map((s) => (
                  <Chip
                    key={s.name}
                    label={s.name}
                    selected={essentials.some(
                      (e) => e.name.trim().toLowerCase() === s.name.trim().toLowerCase(),
                    )}
                    onToggle={() => toggleEssential(s)}
                  />
                ))}
              </div>
            )}
            {essentials.length > 0 && (
              <p className="mt-2 text-sm text-[var(--dim)]">
                {essentials.length} essential{essentials.length === 1 ? "" : "s"}{" "}
                picked: {essentials.map((e) => e.name).join(", ")}
              </p>
            )}
            <div className="mt-2 flex gap-2">
              <input
                aria-label="An item they always need"
                value={essentialDraft}
                onChange={(e) => setEssentialDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addEssential();
                  }
                }}
                placeholder="An item they always need…"
                className="min-w-0 flex-1 rounded-lg border px-2.5 py-2 text-sm text-[var(--text)]"
                style={inputStyle}
              />
              <button
                type="button"
                onClick={addEssential}
                disabled={!essentialDraft.trim()}
                className="shrink-0 rounded-full px-3 py-2 text-sm font-bold disabled:opacity-50"
                style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
              >
                Add
              </button>
            </div>
          </div>

          {error && (
            <p role="alert" className="mt-3 text-sm font-semibold text-[var(--red)]">
              {error}
            </p>
          )}
          <button
            type="button"
            disabled={create.isPending}
            onClick={submit}
            className="mt-4 w-full rounded-2xl px-4 py-3 text-base font-bold disabled:opacity-60"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-text)" }}
          >
            {create.isPending ? "Building the sample…" : "Create the sample business"}
          </button>
          <p className="mt-2 text-center text-sm text-[var(--dim)]">
            One tap builds it from these answers — nothing here changes your
            own businesses.
          </p>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mt-1 w-full rounded-full px-4 py-2 text-sm font-bold"
            style={{ backgroundColor: "var(--surface-alt)", color: "var(--text)" }}
          >
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
