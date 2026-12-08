import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "./api";
import { InfoButton, InfoText } from "./InfoButton";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();

/**
 * Contribute an unrecognized barcode to HitBit's own barcode
 * database (Derek's request, 2026-11-19): when a scan comes back
 * "not in the database" — the crowdsourced library (Open Food
 * Facts and its sister libraries) doesn't carry the code as a
 * Canadian product and no Canadian page confirms it — the person
 * holding the product can teach the app what the code is.
 *
 * The contribution (product name, plus optional brand, size and
 * category, with the contributor's confirmation that the product
 * is sold in Canada) is saved through confirmBarcodeProduct onto
 * the code's barcode_lookups row. From then on, every scan of
 * that code — the HIT List's scan-to-add AND the BIT Inventory
 * Checks scanner — resolves to the contributed name, labelled as
 * a user contribution rather than a library identification.
 *
 * Contributing to the GLOBAL crowdsourced library itself is a
 * separate step the card links to: Open Food Facts accepts new
 * products from anyone, but writing there needs the contributor's
 * own free Open Food Facts account (their write API requires
 * authentication), so the app links out instead of collecting
 * credentials. The in-app contribution above needs no account
 * and works immediately for this app's own scans.
 */
export function BarcodeContributeCard({
  code,
  initialName,
  onSaved,
}: {
  /** The scanned / typed barcode the databases didn't know. */
  code: string;
  /** A name read off the label (photo scans), when there is one. */
  initialName?: string;
  /** Called with the saved formal name once the contribution lands. */
  onSaved?: (formalName: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initialName ?? "");
  const [brand, setBrand] = useState("");
  const [quantity, setQuantity] = useState("");
  const [categories, setCategories] = useState("");
  const [canadian, setCanadian] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () =>
      await api.confirmBarcodeProduct({
        code,
        formalName: name.trim(),
        brand: brand.trim() ? brand.trim() : null,
        quantity: quantity.trim() ? quantity.trim() : null,
        categories: categories.trim() ? categories.trim() : null,
      }),
    onSuccess: (res) => {
      setError(null);
      setSavedName(res.formalName);
      onSaved?.(res.formalName);
    },
    onError: () =>
      setError(
        "That contribution couldn't be saved — the code is unchanged; try again.",
      ),
  });

  if (savedName) {
    return (
      <div
        className="mt-2 rounded-lg border px-2.5 py-2"
        style={{
          borderColor: "var(--accent)",
          backgroundColor: "var(--accent-soft)",
        }}
      >
        <p className="text-xs font-bold">
          Saved to HitBit&rsquo;s barcode database
        </p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          Code {code} is now <strong>{savedName}</strong> — future
          scans of it, here and in Inventory Checks, will fill the
          name in as a Canadian product you confirmed.
        </p>
      </div>
    );
  }

  if (!open) {
    return (
      <div className="mt-2">
        <button
          type="button"
          aria-label={`Contribute barcode ${code} to the barcode database`}
          aria-expanded={false}
          onClick={() => setOpen(true)}
          className="rounded-full px-3 py-1.5 text-xs font-bold"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--accent)",
            border: "1.5px solid var(--accent)",
          }}
        >
          Contribute this barcode to the database
        </button>
        <p className="mt-1 text-xs text-[var(--dim)]">
          Holding the product? Teach HitBit what code {code} is —
          it&rsquo;s saved to the app&rsquo;s own barcode database,
          so the next person who scans it gets the name.
        </p>
      </div>
    );
  }

  const inputClass =
    "mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm text-[var(--text)]";
  const inputStyle = {
    borderColor: "var(--border)",
    backgroundColor: "var(--surface)",
  } as const;
  const labelClass = "mt-2 block text-xs font-bold text-[var(--text)]";

  return (
    <div
      className="mt-2 rounded-lg border px-2.5 py-2"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface-alt)",
      }}
    >
      <p className="flex items-center gap-1.5 text-xs font-bold">
        Contribute barcode {code}
        <InfoButton ariaLabel="About contributing a barcode">
          <InfoText>
            Read the details off the label in your hand. What
            you save here goes into HitBit&rsquo;s barcode
            database and is labelled as your confirmation — it
            never pretends to be a library or retailer
            identification.
          </InfoText>
        </InfoButton>
      </p>
      <label className={labelClass} htmlFor={`contrib-name-${code}`}>
        Product name (as sold)
      </label>
      <input
        {...FIELDS.confirmBarcodeProduct.formalName}
        id={`contrib-name-${code}`}
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="e.g. Purell Advanced Hand Sanitizer Gel"
        className={inputClass}
        style={inputStyle}
      />
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={labelClass} htmlFor={`contrib-brand-${code}`}>
            Brand <span className="font-normal">(optional)</span>
          </label>
          <input
            {...FIELDS.confirmBarcodeProduct.brand}
            id={`contrib-brand-${code}`}
            type="text"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            placeholder="e.g. Purell"
            className={inputClass}
            style={inputStyle}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor={`contrib-qty-${code}`}>
            Size <span className="font-normal">(optional)</span>
          </label>
          <input
            {...FIELDS.confirmBarcodeProduct.quantity}
            id={`contrib-qty-${code}`}
            type="text"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="e.g. 236 mL"
            className={inputClass}
            style={inputStyle}
          />
        </div>
      </div>
      <label className={labelClass} htmlFor={`contrib-cat-${code}`}>
        Category <span className="font-normal">(optional)</span>
      </label>
      <input
        {...FIELDS.confirmBarcodeProduct.categories}
        id={`contrib-cat-${code}`}
        type="text"
        value={categories}
        onChange={(e) => setCategories(e.target.value)}
        placeholder="e.g. Hand sanitizers"
        className={inputClass}
        style={inputStyle}
      />
      <label className="mt-3 flex items-start gap-2 text-xs font-semibold text-[var(--text)]">
        <input
          type="checkbox"
          checked={canadian}
          onChange={(e) => setCanadian(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0"
        />
        <span>
          I&rsquo;m holding this product and confirm it is sold in
          Canada.
        </span>
      </label>
      {error && (
        <p className="mt-1 text-xs" style={{ color: "var(--red)" }} role="alert">
          {error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          aria-label="Save this barcode contribution"
          disabled={save.isPending || !name.trim() || !canadian}
          onClick={() => {
            if (!name.trim()) {
              setError("Type the product's name first — that name is what gets saved for this code.");
              return;
            }
            if (!canadian) {
              setError("Tick the confirmation first — a contribution is your word that this product is sold in Canada.");
              return;
            }
            save.mutate();
          }}
          className="rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-50"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-text)",
          }}
        >
          {save.isPending ? "Saving…" : "Save to the barcode database"}
        </button>
        <button
          type="button"
          aria-label="Cancel contributing this barcode"
          onClick={() => setOpen(false)}
          className="rounded-full px-3 py-1.5 text-xs font-bold"
          style={{
            backgroundColor: "var(--surface)",
            color: "var(--dim)",
            border: "1px solid var(--border)",
          }}
        >
          Not now
        </button>
      </div>
      {(!name.trim() || !canadian) && (
        <p className="mt-1 text-xs text-[var(--dim)]">
          {!name.trim()
            ? "Type the product's name to enable saving."
            : "Tick the sold-in-Canada confirmation to enable saving."}
        </p>
      )}
      <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--dim)]">
        <span>
          Want it in the global library too, so every app finds
          it? Add it on Open Food Facts&rsquo;{" "}
          <a
            href="https://world.openproductsfacts.org/contribute"
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold underline"
            style={{ color: "var(--accent)" }}
          >
            Contribute page
          </a>
          .
        </span>
        <InfoButton ariaLabel="About the global barcode library">
          <InfoText>
            Open Food Facts is the crowdsourced library this app
            checks first — it takes new products from anyone
            with a free account. Saving here covers
            HitBit&rsquo;s own scans right away, with no account
            needed.
          </InfoText>
        </InfoButton>
      </p>
    </div>
  );
}
