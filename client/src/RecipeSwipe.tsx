import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { fetchFullHitList } from "./pagedFetch";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { TopPopupShell } from "./TopPopup";
import { todayKeyInZone } from "./dateFormat";

const FIELDS = actionFields<typeof Actions>();

/**
 * Recipe Swipe — the Meal Planner's "Suggest a meal" flow
 * (Derek, 2026-11-27, per the SWIPE FLOW SPEC — FINAL).
 *
 * The "Suggest a meal" button beside a day view's "Choose a
 * meal" dropdown opens this full-screen window. First a
 * one-page questionnaire: protein choices (the defaults —
 * Chicken, Beef, Pork, Eggs, Seafood, Vegetarian, Vegan — plus
 * the inventory's own proteins and any the user adds,
 * duplicates removed; picking one that isn't in the inventory
 * pops up "you still need to buy this item", and the pick still
 * counts), a "use up what's expiring first" toggle, the
 * food-restrictions dropdown, an allergies box, and Start
 * swiping.
 *
 * The deck is a standing float of 30 recipes at the chosen
 * specificity, built server-side by a strict word-scan over
 * three layers (the reserve ready pool first, then the wider
 * recipe database until 30 matches or the source is exhausted,
 * then — only when both come up empty — the wider web). When a
 * recipe is chosen, a top-up call brings another matching one
 * in so the float stays at 30; changing the picks repopulates.
 * Found counts are never shown.
 *
 * Swiping is "The Peek": a round green ✓ / red ✕ badge slides
 * out from behind the PHOTO as the card moves (tucked under
 * the picture, not the card edge). Right = yes — the recipe is
 * added to the recipe list (the Meal List) through the
 * generator's own save path, so it leaves the generator pool
 * completely. Left = no — back into the pool for one more
 * round; a second pass removes it for good. A wrong swipe is
 * undone by shaking the device, or by the Undo chip at the
 * bottom of the photo.
 *
 * The card's photo fills the whole screen (Derek, 2026-11-27):
 * there are no pick buttons — the swipe itself is the pick
 * (the arrow keys do the same on a keyboard) — and the
 * ingredients and cooking instructions live in a dropdown
 * near the top of the photo. There is no "finish and see
 * results" button (Derek, 2026-11-27): the exit button in
 * the top right of the picture is the way out of the
 * suggestions, and pushing it automatically opens the
 * summary window, which confirms
 * every kept meal's place on the recipe list and offers each
 * one an add-to-the-day button that puts it on the calendar
 * for the day the swipe was opened from. Running the deck
 * out lands on the same summary. The first build asks for a
 * small deck so swiping starts quickly; the standing float
 * tops itself back up in the background as cards are used.
 */

type MealType = "breakfast" | "lunch" | "dinner" | "snack";
type FoodRestriction = "none" | "dairy-free" | "vegetarian" | "vegan";
type SwipeRecipe = ApiResponse<typeof api, "buildSwipeDeck">["recipes"][number];
type Stage =
  | "questionnaire"
  | "loading"
  | "websearch"
  | "swiping"
  | "summary"
  | "empty";

const RESTRICTION_OPTIONS: { id: FoodRestriction; label: string }[] = [
  { id: "none", label: "None" },
  { id: "dairy-free", label: "Dairy-free" },
  { id: "vegetarian", label: "Vegetarian" },
  { id: "vegan", label: "Vegan" },
];

const MEAL_TYPE_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
};

/** The words of a picked protein that get highlighted on the
 *  card and (server-side) scanned for: the pick's own words,
 *  with the seafood family spelled out for a Seafood pick.
 *  Mirrors swipeScanWords in actions.ts. */
function highlightWordsFor(picks: string[]): Set<string> {
  const words = new Set<string>();
  const add = (w: string) => {
    const clean = w.toLowerCase();
    if (clean.length > 2) {
      words.add(clean);
      if (clean.endsWith("s")) words.add(clean.slice(0, -1));
    }
  };
  for (const pick of picks) {
    const key = pick.trim().toLowerCase();
    if (key === "seafood") {
      for (const w of [
        "seafood", "fish", "salmon", "tuna", "shrimp", "prawn", "crab",
        "lobster", "oyster", "mussel", "clam", "squid", "octopus",
        "herring", "mackerel", "sardine", "trout", "cod", "haddock",
        "tilapia", "halibut", "anchovy", "scallop",
      ]) {
        add(w);
      }
      continue;
    }
    if (key === "vegetarian" || key === "vegan") continue;
    for (const w of pick.split(/\s+/)) add(w);
    // The protein keyword inside a longer name ("Chicken
    // Breasts" highlights "chicken" wherever it appears).
    const kw = pick
      .toLowerCase()
      .match(
        /chicken|beef|pork|lamb|turkey|duck|goat|veal|bison|salmon|tuna|shrimp|prawn|fish|bacon|sausage|ham|egg|tofu|steak/,
      );
    if (kw) add(kw[0]);
  }
  return words;
}

/** Renders text with the picked proteins' words highlighted. */
function Highlighted({ text, words }: { text: string; words: Set<string> }) {
  if (words.size === 0) return <>{text}</>;
  const parts = text.split(/([A-Za-z]+)/g);
  return (
    <>
      {parts.map((part, i) => {
        const lower = part.toLowerCase();
        const hit =
          /^[A-Za-z]+$/.test(part) &&
          (words.has(lower) ||
            (lower.endsWith("s") && words.has(lower.slice(0, -1))));
        return hit ? (
          <mark
            key={i}
            className="rounded-sm px-0.5"
            style={{
              backgroundColor: "var(--amber-soft)",
              color: "var(--text)",
            }}
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        );
      })}
    </>
  );
}

type KeptEntry = {
  recipe: SwipeRecipe;
  mealId: number | null;
  saveError: string | null;
  addedToDay: boolean;
  pickError: string | null;
};

type HistoryEntry = {
  recipe: SwipeRecipe;
  verdict: "keep" | "pass";
  /** For a pass: 1 when it sent the recipe to the back of the
   *  deck for one more round, 2 when it removed it for good. */
  passRound: 1 | 2;
};

export function RecipeSwipeOverlay({
  dateKey,
  mealType,
  onClose,
  onPickAdded,
}: {
  dateKey: string;
  mealType: MealType;
  onClose: () => void;
  /** Called when a kept recipe is added to the day's picks, so
   *  the planner behind the window refreshes. */
  onPickAdded: () => void;
}) {
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<Stage>("questionnaire");

  // ---- Questionnaire state (kept across Back to questionnaire) ----
  const options = useQuery({
    queryKey: ["swipe-options"],
    queryFn: () => api.getSwipeOptions({}),
  });
  const swipeSettings = useQuery({
    queryKey: ["swipe-settings"],
    queryFn: () => api.getSwipeSettings({}),
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [customDraft, setCustomDraft] = useState("");
  const [expiringFirst, setExpiringFirst] = useState(false);
  const [restriction, setRestriction] = useState<FoodRestriction | null>(null);
  const [allergies, setAllergies] = useState<string | null>(null);
  const [buyNotice, setBuyNotice] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const effRestriction: FoodRestriction =
    restriction ?? options.data?.foodRestriction ?? "none";
  const effAllergies = allergies ?? options.data?.allergies ?? "";
  const includeSaved = swipeSettings.data?.includeSaved ?? false;

  // The HIT List, for the kept recipe's protein groups on save
  // (the same ["hit"] query the rest of the planner runs).
  const hit = useQuery({
    queryKey: ["hit"],
    queryFn: () => fetchFullHitList(),
  });
  const foodItems = (hit.data?.items ?? []).filter((i) =>
    hitItemIsFood(i.category, i.item),
  );

  // ---- Deck state ----
  const [deck, setDeck] = useState<SwipeRecipe[]>([]);
  const [kept, setKept] = useState<KeptEntry[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [verdictFlash, setVerdictFlash] = useState<string | null>(null);
  const [webSearchId, setWebSearchId] = useState<number | null>(null);
  const seenIds = useRef<Set<string>>(new Set());
  const passedOnce = useRef<Set<string>>(new Set());
  const exhausted = useRef(false);
  const refillBusy = useRef(false);
  const answers = useRef<{
    proteins: string[];
    foodRestriction: FoodRestriction;
    allergies: string;
    expiringFirst: boolean;
    includeSaved: boolean;
  } | null>(null);
  const pickedRef = useRef<string[]>([]);
  pickedRef.current = picked;

  const flash = (text: string) => {
    setVerdictFlash(text);
    window.setTimeout(() => setVerdictFlash(null), 1700);
  };

  // ---- Mutations ----
  const buildDeck = useMutation({
    mutationFn: async (args: {
      proteins: string[];
      foodRestriction: FoodRestriction;
      allergies: string;
      expiringFirst: boolean;
      includeSaved: boolean;
      excludeIds: string[];
      limit: number;
    }) => await api.buildSwipeDeck({ mealType, ...args }),
    onError: () => undefined,
  });

  const startWeb = useMutation({
    mutationFn: async (args: {
      proteins: string[];
      foodRestriction: FoodRestriction;
      allergies: string;
    }) => await api.startSwipeWebSearch(args),
    onError: () => undefined,
  });

  const passMutation = useMutation({
    mutationFn: async (recipeId: string) =>
      await api.recordSwipePass({ mealType, recipeId }),
    onError: () => undefined,
  });

  const pickMutation = useMutation({
    mutationFn: async (recipeId: string) =>
      await api.pickReserveRecipe({ recipeId }),
    onError: () => undefined,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["recipe-reserves"] }),
  });

  const saveKept = useMutation({
    mutationFn: async (r: SwipeRecipe) => {
      // The generator's own save path (RecipeLibrarySearch in
      // MealPlannerTab.tsx): the meal's protein groups are the
      // picked proteins that are HIT List FOOD items; the
      // library id rides on the meal so the generator excludes
      // the recipe by id from then on (web-tier recipes carry
      // no library id — their name match excludes them).
      const groups = pickedRef.current
        .map((n) =>
          foodItems.find(
            (i) => i.item.trim().toLowerCase() === n.trim().toLowerCase(),
          ),
        )
        .filter((m): m is NonNullable<typeof m> => m != null)
        .map((m) => [{ label: m.item, sheetName: m.item }]);
      const added = await api.addMeal({
        name: r.name,
        mealType,
        libraryRecipeId: r.id.startsWith("web-swipe-") ? null : r.id,
        groups,
      });
      await api.setMealIngredients({
        mealId: added.id,
        ingredients: r.ingredients.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
        })),
      });
      if (r.sourceUrl) {
        await api.setMealSource({
          mealId: added.id,
          sourceName: r.name,
          sourceSite: r.sourceSite ?? "TheMealDB",
          sourceUrl: r.sourceUrl,
        });
      }
      return added.id;
    },
    onSuccess: (mealId, r) => {
      if (!r.id.startsWith("web-swipe-")) pickMutation.mutate(r.id);
      setKept((prev) =>
        prev.map((k) =>
          k.recipe.id === r.id ? { ...k, mealId, saveError: null } : k,
        ),
      );
      queryClient.invalidateQueries({ queryKey: ["planner"] });
      queryClient.invalidateQueries({ queryKey: ["recipe-needs"] });
    },
    onError: (error, r) => {
      setKept((prev) =>
        prev.map((k) =>
          k.recipe.id === r.id
            ? {
                ...k,
                saveError: error.message
                  ? error.message
                  : "That recipe couldn't be added to the recipe list.",
              }
            : k,
        ),
      );
    },
  });

  const deleteMeal = useMutation({
    mutationFn: async (mealId: number) => await api.deleteMeal({ mealId }),
    onError: () => undefined,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["planner"] });
      queryClient.invalidateQueries({ queryKey: ["recipe-reserves"] });
    },
  });

  const addPick = useMutation({
    mutationFn: async (mealId: number) =>
      await api.setPick({
        date: dateKey,
        mealType,
        mealId,
        pickId: null,
        proteinId: null,
        servings: 2,
      }),
    onSuccess: (_res, mealId) => {
      setKept((prev) =>
        prev.map((k) =>
          k.mealId === mealId ? { ...k, addedToDay: true, pickError: null } : k,
        ),
      );
      onPickAdded();
    },
    onError: (error, mealId) => {
      setKept((prev) =>
        prev.map((k) =>
          k.mealId === mealId
            ? {
                ...k,
                pickError: error.message
                  ? error.message
                  : "That meal couldn't be added to the day.",
              }
            : k,
        ),
      );
    },
  });

  const saveCustomProteins = useMutation({
    mutationFn: async (list: string[]) =>
      await api.setSwipeSettings({ customProteins: list }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["swipe-options"] });
      queryClient.invalidateQueries({ queryKey: ["swipe-settings"] });
    },
    onError: () => undefined,
  });

  // ---- Deck population ----
  const refill = useCallback(
    (currentDeck: SwipeRecipe[]) => {
      const a = answers.current;
      if (!a || exhausted.current || refillBusy.current) return;
      if (currentDeck.length > 6) return;
      refillBusy.current = true;
      buildDeck
        .mutateAsync({
          ...a,
          excludeIds: [...seenIds.current],
          limit: 30,
        })
        .then((res) => {
          for (const r of res.recipes) seenIds.current.add(r.id);
          // No new matches means the float can't grow back —
          // stop asking (the source may be unreachable, and
          // retrying on every swipe would just spin).
          exhausted.current = res.exhausted || res.recipes.length === 0;
          if (res.recipes.length > 0) {
            setDeck((d) => [...d, ...res.recipes]);
          }
        })
        .catch(() => {
          exhausted.current = true;
        })
        .finally(() => {
          refillBusy.current = false;
        });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const startSwiping = async () => {
    if (picked.length === 0) return;
    const a = {
      proteins: [...picked],
      foodRestriction: effRestriction,
      allergies: effAllergies.trim(),
      expiringFirst,
      includeSaved,
    };
    answers.current = a;
    seenIds.current = new Set();
    passedOnce.current = new Set();
    exhausted.current = false;
    refillBusy.current = false;
    setDeck([]);
    setKept([]);
    setHistory([]);
    setWebSearchId(null);
    setStartError(null);
    setStage("loading");
    try {
      // A small first deck, so the wait before the first card
      // is short; the refill tops the float back up in the
      // background as cards are swiped through.
      const res = await buildDeck.mutateAsync({
        ...a,
        excludeIds: [],
        limit: 10,
      });
      for (const r of res.recipes) seenIds.current.add(r.id);
      exhausted.current = res.exhausted;
      if (res.recipes.length === 0) {
        // Both the ready pool and the wider database came up
        // empty — the third tier: the wider web.
        const started = await startWeb.mutateAsync({
          proteins: a.proteins,
          foodRestriction: a.foodRestriction,
          allergies: a.allergies,
        });
        setWebSearchId(started.searchId);
        setStage("websearch");
        return;
      }
      setDeck(res.recipes);
      setStage("swiping");
    } catch (error) {
      setStage("questionnaire");
      setStartError(
        error instanceof Error && error.message
          ? error.message
          : "The recipes couldn't be loaded just now. Try again.",
      );
    }
  };

  // The web tier, polled while it runs.
  const webSearch = useQuery({
    queryKey: ["swipe-web-search", webSearchId],
    queryFn: () => api.getSwipeWebSearch({ searchId: webSearchId ?? 0 }),
    enabled: stage === "websearch" && webSearchId != null,
    refetchInterval: (q) =>
      q.state.data?.status === "pending" ? 3000 : false,
  });
  useEffect(() => {
    if (stage !== "websearch" || !webSearch.data) return;
    const d = webSearch.data;
    if (d.status === "done") {
      if (d.recipes.length > 0) {
        for (const r of d.recipes) seenIds.current.add(r.id);
        exhausted.current = true;
        setDeck(d.recipes);
        setStage("swiping");
      } else {
        setStage("empty");
      }
    } else if (d.status === "failed") {
      setStage("empty");
    }
  }, [stage, webSearch.data]);

  // ---- Verdicts ----
  const applyVerdict = useCallback(
    (recipe: SwipeRecipe, verdict: "keep" | "pass") => {
      if (verdict === "keep") {
        flash("Yes — added to recipe list");
        setHistory((h) => [...h, { recipe, verdict, passRound: 1 }]);
        setKept((prev) =>
          prev.some((k) => k.recipe.id === recipe.id)
            ? prev
            : [
                ...prev,
                {
                  recipe,
                  mealId: null,
                  saveError: null,
                  addedToDay: false,
                  pickError: null,
                },
              ],
        );
        saveKept.mutate(recipe);
        setDeck((d) => {
          const next = d.slice(1);
          if (next.length === 0) {
            window.setTimeout(() => setStage("summary"), 350);
          } else {
            refill(next);
          }
          return next;
        });
      } else {
        flash("No - show me another recipe");
        passMutation.mutate(recipe.id);
        const secondPass = passedOnce.current.has(recipe.id);
        if (secondPass) {
          passedOnce.current.delete(recipe.id);
        } else {
          passedOnce.current.add(recipe.id);
        }
        setHistory((h) => [
          ...h,
          { recipe, verdict, passRound: secondPass ? 2 : 1 },
        ]);
        setDeck((d) => {
          const rest = d.slice(1);
          const next = secondPass ? rest : [...rest, recipe];
          if (next.length === 0) {
            window.setTimeout(() => setStage("summary"), 350);
          } else {
            refill(next);
          }
          return next;
        });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refill],
  );

  const undoLast = useCallback(() => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    if (last.verdict === "keep") {
      const entry = kept.find((k) => k.recipe.id === last.recipe.id);
      if (entry?.mealId != null) deleteMeal.mutate(entry.mealId);
      setKept((prev) => prev.filter((k) => k.recipe.id !== last.recipe.id));
      setDeck((d) => [last.recipe, ...d]);
    } else {
      if (last.passRound === 1) {
        passedOnce.current.delete(last.recipe.id);
      } else {
        passedOnce.current.add(last.recipe.id);
      }
      setDeck((d) => {
        const idx = d.map((x) => x.id).lastIndexOf(last.recipe.id);
        const copy = [...d];
        if (idx >= 0) copy.splice(idx, 1);
        return [last.recipe, ...copy];
      });
    }
    if (stage === "summary" || stage === "empty") setStage("swiping");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, kept, stage]);
  const undoLastRef = useRef(undoLast);
  undoLastRef.current = undoLast;

  // ---- Shake to undo ----
  const motionApi =
    typeof window !== "undefined"
      ? (window.DeviceMotionEvent as unknown as
          | { requestPermission?: () => Promise<string> }
          | undefined)
      : undefined;
  const needsMotionPermission =
    typeof motionApi?.requestPermission === "function";
  const [motionGranted, setMotionGranted] = useState(!needsMotionPermission);
  const requestMotion = async () => {
    try {
      const res = await motionApi?.requestPermission?.();
      setMotionGranted(res === "granted");
    } catch {
      setMotionGranted(false);
    }
  };
  useEffect(() => {
    if (stage !== "swiping" || !motionGranted) return;
    let lastX = 0;
    let lastY = 0;
    let lastZ = 0;
    let lastShake = 0;
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a) return;
      const x = a.x ?? 0;
      const y = a.y ?? 0;
      const z = a.z ?? 0;
      const delta =
        Math.abs(x - lastX) + Math.abs(y - lastY) + Math.abs(z - lastZ);
      lastX = x;
      lastY = y;
      lastZ = z;
      const now = Date.now();
      if (delta > 48 && now - lastShake > 1200) {
        lastShake = now;
        undoLastRef.current();
      }
    };
    window.addEventListener("devicemotion", onMotion);
    return () => window.removeEventListener("devicemotion", onMotion);
  }, [stage, motionGranted]);

  // Escape closes the window (except while a pop-up sits on
  // it) — but mid-swiping it ends the suggestions the same way
  // the exit button does: through the summary window.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || buyNotice != null) return;
      if (stage === "swiping") setStage("summary");
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, buyNotice, stage]);

  const toggleProtein = (name: string, inInventory: boolean) => {
    if (picked.some((p) => p.toLowerCase() === name.toLowerCase())) {
      setPicked((prev) =>
        prev.filter((p) => p.toLowerCase() !== name.toLowerCase()),
      );
      return;
    }
    setPicked((prev) => [...prev, name]);
    if (!inInventory) setBuyNotice(name);
  };

  const addCustomProtein = () => {
    const clean = customDraft.trim();
    if (!clean) return;
    setCustomDraft("");
    const known = (options.data?.proteins ?? []).some(
      (p) => p.name.toLowerCase() === clean.toLowerCase(),
    );
    if (!known) {
      const current = swipeSettings.data?.customProteins ?? [];
      if (
        !current.some((c) => c.toLowerCase() === clean.toLowerCase())
      ) {
        saveCustomProteins.mutate([...current, clean]);
      }
    }
    if (!picked.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      setPicked((prev) => [...prev, clean]);
      const opt = (options.data?.proteins ?? []).find(
        (p) => p.name.toLowerCase() === clean.toLowerCase(),
      );
      if (!opt) setBuyNotice(clean);
    }
  };

  const highlightWords = highlightWordsFor(answers.current?.proteins ?? picked);
  const topCard = deck[0] ?? null;
  const nextCard = deck[1] ?? null;
  const isToday = dateKey === todayKeyInZone();

  return (
    <div
      className="fixed inset-0 flex flex-col overflow-hidden"
      style={{ backgroundColor: "var(--bg)", color: "var(--text)", zIndex: 60 }}
      role="dialog"
      aria-modal="true"
      aria-label="Suggest a meal"
    >
      {/* Header */}
      <div
        className="flex items-center justify-between gap-2 px-4 pb-2"
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        {stage === "swiping" || stage === "summary" ? (
          <button
            type="button"
            onClick={() => setStage("questionnaire")}
            className="min-h-0 shrink-0 rounded-full px-3 py-1.5 text-sm font-bold"
            style={{
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
          >
            ‹ Back to questionnaire
          </button>
        ) : (
          <span className="text-lg font-bold">Suggest a meal</span>
        )}
        <span className="min-w-0 flex-1 truncate text-right text-sm text-[var(--dim)]">
          {MEAL_TYPE_LABELS[mealType]} · {dateKey}
        </span>
        {/* No ✕ here while swiping: the exit button sits in
            the top right of the picture itself (Derek,
            2026-11-27), and pushing it opens the summary
            window — a plain close here would skip it. */}
        {stage !== "swiping" && (
          <button
            type="button"
            aria-label="Close suggest a meal"
            onClick={onClose}
            className="flex shrink-0 items-center justify-center rounded-full text-lg leading-none font-bold"
            style={{
              width: 32,
              height: 32,
              minHeight: 32,
              backgroundColor: "var(--surface-alt)",
              color: "var(--text)",
            }}
          >
            ✕
          </button>
        )}
      </div>

      {stage === "questionnaire" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
          <h2 className="text-xl font-bold">What are you cooking with?</h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Pick the proteins you want the recipe to use — every pick
            has to be in the recipe. Picking one you don&rsquo;t have
            is fine; it just means a shopping trip.
          </p>

          {options.isPending ? (
            <p className="mt-4 text-sm text-[var(--dim)]">
              Loading your protein choices…
            </p>
          ) : (
            <div
              className="mt-4 flex flex-wrap gap-1.5"
              aria-label="Protein choices"
            >
              {(options.data?.proteins ?? []).map((p) => {
                const isPicked = picked.some(
                  (x) => x.toLowerCase() === p.name.toLowerCase(),
                );
                return (
                  <button
                    key={p.name}
                    type="button"
                    aria-pressed={isPicked}
                    onClick={() => toggleProtein(p.name, p.inInventory)}
                    className={`rounded-full px-3.5 py-2 text-sm ${
                      isPicked
                        ? "bg-[var(--accent)] font-medium text-[var(--accent-text)]"
                        : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
              {picked
                .filter(
                  (x) =>
                    !(options.data?.proteins ?? []).some(
                      (p) => p.name.toLowerCase() === x.toLowerCase(),
                    ),
                )
                .map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={true}
                    onClick={() => toggleProtein(name, false)}
                    className="rounded-full bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--accent-text)]"
                  >
                    {name}
                  </button>
                ))}
            </div>
          )}

          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addCustomProtein();
            }}
          >
            <input
              type="text"
              value={customDraft}
              onChange={(e) => setCustomDraft(e.target.value)}
              {...FIELDS.setSwipeSettings.customProteins}
              aria-label="Add a protein"
              placeholder="Add a protein — bison, tofu…"
              className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--text)]"
            />
            <button
              type="submit"
              disabled={!customDraft.trim()}
              className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 font-medium disabled:opacity-40"
            >
              Add
            </button>
          </form>

          <div className="mt-5 flex items-center justify-between gap-3">
            <span className="text-base font-medium" id="swipe-expiring-label">
              Use up what&rsquo;s expiring first
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={expiringFirst}
              aria-labelledby="swipe-expiring-label"
              onClick={() => setExpiringFirst((v) => !v)}
              className="relative shrink-0 rounded-full"
              style={{
                width: 52,
                height: 30,
                minHeight: 30,
                backgroundColor: expiringFirst
                  ? "var(--accent)"
                  : "var(--border)",
              }}
            >
              <span
                className="absolute top-[3px] block rounded-full bg-white shadow"
                style={{
                  width: 24,
                  height: 24,
                  left: expiringFirst ? 25 : 3,
                  transition: "left 0.15s ease-out",
                }}
              />
            </button>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="swipe-restrictions"
                className="block text-sm font-medium text-[var(--dim)]"
              >
                Food restrictions
              </label>
              <div className="relative mt-1">
                <select
                  id="swipe-restrictions"
                  value={effRestriction}
                  onChange={(e) =>
                    setRestriction(e.target.value as FoodRestriction)
                  }
                  className="w-full appearance-none rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 pr-11 text-base text-[var(--text)]"
                >
                  {RESTRICTION_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-[var(--dim)]"
                >
                  ▾
                </span>
              </div>
            </div>
            <div>
              <label
                htmlFor="swipe-allergies"
                className="block text-sm font-medium text-[var(--dim)]"
              >
                Allergies
              </label>
              <input
                id="swipe-allergies"
                type="text"
                {...FIELDS.buildSwipeDeck.allergies}
                value={effAllergies}
                onChange={(e) => setAllergies(e.target.value)}
                placeholder="e.g. peanuts, shellfish"
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--text)]"
              />
            </div>
          </div>

          {needsMotionPermission && !motionGranted && (
            <div className="mt-5 rounded-lg bg-[var(--surface-alt)] px-3.5 py-3">
              <p className="text-sm">
                Want to undo a swipe by shaking your phone? That needs
                permission to sense the shake.
              </p>
              <button
                type="button"
                onClick={requestMotion}
                className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
              >
                Turn on shake to undo
              </button>
            </div>
          )}

          {startError && (
            <p className="mt-4 text-sm" style={{ color: "var(--out-text)" }}>
              {startError}
            </p>
          )}

          <button
            type="button"
            disabled={picked.length === 0 || buildDeck.isPending}
            onClick={() => void startSwiping()}
            className="mt-6 w-full rounded-lg bg-[var(--accent)] px-4 py-3 text-base font-semibold text-[var(--accent-text)] disabled:opacity-40"
          >
            Start swiping
          </button>
          {picked.length === 0 && (
            <p className="mt-2 text-center text-sm text-[var(--dim)]">
              Pick at least one protein to start.
            </p>
          )}
        </div>
      )}

      {(stage === "loading" || stage === "websearch") && (
        <div className="flex flex-1 flex-col items-center justify-center px-6">
          <p className="text-center text-lg font-semibold">
            {stage === "loading"
              ? "Finding recipes…"
              : "Searching the wider web…"}
          </p>
          <p className="mt-1 max-w-sm text-center text-sm text-[var(--dim)]">
            {stage === "loading"
              ? "Checking your ready pool first, then the wider recipe library, for recipes that use every pick."
              : "Your pool and the recipe library came up empty for those picks, so we're looking across the web before giving up."}
          </p>
          <div
            className="mt-5 h-2.5 w-full max-w-sm overflow-hidden rounded-full"
            style={{ backgroundColor: "var(--surface-alt)" }}
            role="progressbar"
            aria-label="Finding recipes"
          >
            <div className="swipe-progress-fill h-full w-2/5 rounded-full" />
          </div>
        </div>
      )}

      {stage === "swiping" && (
        <SwipeDeckView
          topCard={topCard}
          nextCard={nextCard}
          picks={answers.current?.proteins ?? picked}
          highlightWords={highlightWords}
          verdictFlash={verdictFlash}
          canUndo={history.length > 0}
          onVerdict={applyVerdict}
          onUndo={undoLast}
          onExit={() => setStage("summary")}
          shakeReady={motionGranted}
        />
      )}

      {stage === "empty" && (
        <div className="flex flex-1 flex-col items-center justify-center px-6">
          <p className="text-center text-lg font-semibold">No recipes found</p>
          <p className="mt-1 max-w-sm text-center text-sm text-[var(--dim)]">
            Nothing turned up for {(answers.current?.proteins ?? []).join(", ") || "those picks"} —
            not in your ready pool, not in the wider recipe library, and
            not on the wider web. Try different proteins, or loosen the
            restrictions.
          </p>
          <button
            type="button"
            onClick={() => setStage("questionnaire")}
            className="mt-5 rounded-lg bg-[var(--accent)] px-4 py-2.5 font-medium text-[var(--accent-text)]"
          >
            Back to questionnaire
          </button>
        </div>
      )}

      {stage === "summary" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
          <h2 className="text-xl font-bold">Summary</h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            For {MEAL_TYPE_LABELS[mealType].toLowerCase()} · {dateKey}
          </p>
          {kept.length === 0 ? (
            <p className="mt-4 text-sm text-[var(--dim)]">
              Nothing was kept this time, so nothing was added to
              your recipe list. Back to the questionnaire to try
              another set of proteins.
            </p>
          ) : (
            <p className="mt-4 text-sm">
              You kept {kept.length}{" "}
              {kept.length === 1 ? "meal" : "meals"} — each one is
              added to your recipe list (the Meal List), confirmed
              below. From here you can also put any of them on{" "}
              {isToday ? "today's" : "this day's"} meal.
            </p>
          )}
          {kept.length > 0 && (
            <ul className="mt-4 space-y-3">
              {kept.map((k) => (
                <li
                  key={k.recipe.id}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5"
                >
                  <p className="font-semibold">{k.recipe.name}</p>
                  <p className="mt-0.5 text-sm text-[var(--dim)]">
                    {k.mealId != null
                      ? "On your recipe list ✓"
                      : k.saveError
                        ? k.saveError
                        : "Adding to your recipe list…"}
                  </p>
                  {k.pickError && (
                    <p
                      className="mt-0.5 text-sm"
                      style={{ color: "var(--out-text)" }}
                    >
                      {k.pickError}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {k.mealId == null && k.saveError && (
                      <button
                        type="button"
                        disabled={saveKept.isPending}
                        onClick={() => saveKept.mutate(k.recipe)}
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium disabled:opacity-40"
                      >
                        Try adding again
                      </button>
                    )}
                    {k.mealId != null &&
                      (k.addedToDay ? (
                        <span className="rounded-lg bg-[var(--accent-soft)] px-3.5 py-2 text-sm font-medium">
                          Added to the day ✓
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={addPick.isPending}
                          onClick={() => addPick.mutate(k.mealId!)}
                          className="rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-medium text-[var(--accent-text)] disabled:opacity-40"
                        >
                          {isToday
                            ? "Add to today's meal"
                            : "Add to this day's meal"}
                        </button>
                      ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {kept.some((k) => k.mealId == null) && (
            <button
              type="button"
              disabled={saveKept.isPending}
              onClick={() => {
                for (const k of kept) {
                  if (k.mealId == null) saveKept.mutate(k.recipe);
                }
              }}
              className="mt-4 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium disabled:opacity-40"
            >
              Send all to recipe list
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="mt-3 w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 font-medium text-[var(--accent-text)]"
          >
            Done
          </button>
        </div>
      )}

      {/* The "still need to buy this item" pop-up (Derek,
          2026-11-27): naming the picked protein that isn't in
          the inventory. The pick still counts — closing this
          changes nothing. */}
      {buyNotice != null && (
        <TopPopupShell
          label="You still need to buy this item"
          zIndex={70}
          onBackdropClick={() => setBuyNotice(null)}
        >
          <div
            className="w-[330px] max-w-full rounded-[var(--radius)] border border-[var(--border)] p-4"
            style={{
              backgroundColor: "var(--surface)",
              color: "var(--text)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-base font-semibold">
              You still need to buy this item
            </p>
            <p className="mt-1.5 text-sm text-[var(--dim)]">
              “{buyNotice}” isn&rsquo;t in your inventory. The pick
              still counts — recipes using it will be searched too.
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => setBuyNotice(null)}
              className="mt-3 w-full rounded-lg bg-[var(--accent)] px-4 py-2 font-medium text-[var(--accent-text)]"
            >
              Got it
            </button>
          </div>
        </TopPopupShell>
      )}
    </div>
  );
}

/**
 * The deck itself: the top card drags (pointer events) and
 * its photo fills the whole screen. The Peek badges ride with
 * it at a slower rate so they slide out from the photo's
 * trailing edge as the swipe commits. There are no pick
 * buttons (Derek, 2026-11-27) — the swipe is the pick, and
 * the arrow keys run the same verdicts on a keyboard. The
 * ingredients and method sit in a dropdown near the top of
 * the photo; the bottom of the photo carries only the Undo
 * chip (the fallback where shake isn't available). Ending
 * the suggestions is the exit button's job: it sits in the
 * top right of the picture, fixed over the photo (it does
 * not ride with the swiping card), and pushing it opens the
 * summary. The ingredients-and-method panel is translucent
 * (Derek, 2026-11-27) so the picture shows through it, with
 * light text and a blur keeping it legible.
 */
function SwipeDeckView({
  topCard,
  nextCard,
  picks,
  highlightWords,
  verdictFlash,
  canUndo,
  onVerdict,
  onUndo,
  onExit,
  shakeReady,
}: {
  topCard: SwipeRecipe | null;
  nextCard: SwipeRecipe | null;
  picks: string[];
  highlightWords: Set<string>;
  verdictFlash: string | null;
  canUndo: boolean;
  onVerdict: (recipe: SwipeRecipe, verdict: "keep" | "pass") => void;
  onUndo: () => void;
  onExit: () => void;
  shakeReady: boolean;
}) {
  const [dx, setDx] = useState(0);
  const [fly, setFly] = useState<"left" | "right" | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const drag = useRef<{ id: number; startX: number } | null>(null);
  const cardKey = topCard?.id ?? "none";

  // A new top card starts centred, details closed, whatever
  // the last one did.
  useEffect(() => {
    setDx(0);
    setFly(null);
    setInfoOpen(false);
    drag.current = null;
  }, [cardKey]);

  const commit = (verdict: "keep" | "pass") => {
    if (!topCard || fly) return;
    setFly(verdict === "keep" ? "right" : "left");
    const recipe = topCard;
    window.setTimeout(() => onVerdict(recipe, verdict), 200);
  };

  // The arrow keys run the same verdicts as the swipes — the
  // pick mechanism for anyone on a keyboard, now that there
  // are no pick buttons.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") commit("keep");
      else if (e.key === "ArrowLeft") commit("pass");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });

  if (!topCard) {
    // No button here either: the parent moves on to the
    // summary on its own the moment the deck runs out.
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6">
        <p className="text-center text-sm text-[var(--dim)]">
          That&rsquo;s the deck — no more cards to show.
        </p>
      </div>
    );
  }

  const flyOffset = fly === "right" ? 480 : fly === "left" ? -480 : 0;
  const shownDx = dx + flyOffset;
  const yesOpacity = Math.max(0, Math.min(1, shownDx / 90));
  const noOpacity = Math.max(0, Math.min(1, -shownDx / 90));

  return (
    <div className="relative min-h-0 flex-1">
      {nextCard && (
        <div
          aria-hidden="true"
          className="absolute inset-0 overflow-hidden opacity-60"
          style={{
            backgroundColor: "var(--surface-alt)",
            transform: "scale(0.97) translateY(6px)",
          }}
        >
          {nextCard.imageUrl ? (
            <img
              src={nextCard.imageUrl}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-6 text-center">
              <span className="text-lg font-semibold">{nextCard.name}</span>
            </div>
          )}
        </div>
      )}

      <div
        role="group"
        aria-label={`Recipe: ${topCard.name}. Swipe right for yes, left for no, or use the right and left arrow keys.`}
        className="absolute inset-0 touch-pan-y overflow-hidden shadow-lg"
        style={{
          backgroundColor: "var(--surface)",
          transform: `translateX(${shownDx}px) rotate(${shownDx * 0.05}deg)`,
          transition: fly
            ? "transform 0.2s ease-in"
            : drag.current
              ? "none"
              : "transform 0.18s ease-out",
        }}
        onPointerDown={(e) => {
          if (fly) return;
          drag.current = { id: e.pointerId, startX: e.clientX };
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current || drag.current.id !== e.pointerId) return;
          setDx(e.clientX - drag.current.startX);
        }}
        onPointerUp={(e) => {
          if (!drag.current || drag.current.id !== e.pointerId) return;
          const finalDx = dx;
          drag.current = null;
          if (finalDx > 90) commit("keep");
          else if (finalDx < -90) commit("pass");
          else setDx(0);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDx(0);
        }}
      >
        {/* The photo fills the whole card (Derek, 2026-11-27). */}
        {topCard.imageUrl ? (
          <img
            src={topCard.imageUrl}
            alt={`Photo of ${topCard.name}`}
            className="absolute inset-0 h-full w-full object-cover"
            draggable={false}
          />
        ) : (
          <div
            className="absolute inset-0 flex items-center justify-center px-6 text-center"
            style={{ backgroundColor: "var(--surface-alt)" }}
          >
            <span className="text-xl font-semibold">{topCard.name}</span>
          </div>
        )}

        {/* The Peek badges: they ride at 0.35× the card's travel
            on top of their starting offset off the card's edge,
            so as the card moves they slide in from the trailing
            edge while their opacity ramps up — green ✓ on the
            left when the card moves right (yes), red ✕ on the
            right when it moves left (no). */}
        <div
          aria-hidden="true"
          className="absolute top-1/2 left-3 flex h-14 w-14 items-center justify-center rounded-full text-2xl font-bold text-white shadow-lg"
          style={{
            backgroundColor: "#1e9e4a",
            opacity: yesOpacity,
            transform: `translate(${shownDx * 0.35 - 34}px, -50%)`,
            zIndex: 2,
          }}
        >
          ✓
        </div>
        <div
          aria-hidden="true"
          className="absolute top-1/2 right-3 flex h-14 w-14 items-center justify-center rounded-full text-2xl font-bold text-white shadow-lg"
          style={{
            backgroundColor: "#d43a2a",
            opacity: noOpacity,
            transform: `translate(${shownDx * 0.35 + 34}px, -50%)`,
            zIndex: 2,
          }}
        >
          ✕
        </div>

        {/* Title block over the top of the photo, with the
            ingredients-and-method dropdown (Derek, 2026-11-27):
            it sits near the top of the picture and opens over
            it, so the photo keeps the whole screen. Interacting
            with the dropdown doesn't drag the card. */}
        <div
          className="absolute inset-x-0 top-0 px-4 pt-3 pb-10"
          style={{
            zIndex: 3,
            // Room on the right for the exit button, which
            // sits over the picture's top right corner.
            paddingRight: "6.5rem",
            background:
              "linear-gradient(to bottom, rgba(0,0,0,0.66), rgba(0,0,0,0))",
          }}
        >
          <h3
            className="text-2xl font-bold text-white"
            style={{ textShadow: "0 1px 6px rgba(0,0,0,0.5)" }}
          >
            {topCard.name}
          </h3>
          {/* Tag row: the picked proteins as plain tags named
              as the proteins themselves, beside the recipe's
              own category / area tags. */}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {picks.map((p) => (
              <span
                key={p}
                className="rounded-full px-2.5 py-1 text-[13px] font-medium"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--text)",
                }}
              >
                {p}
              </span>
            ))}
            {[topCard.category, topCard.area]
              .filter((t): t is string => !!t)
              .map((t) => (
                <span
                  key={t}
                  className="rounded-full border border-white/60 px-2.5 py-1 text-[13px] text-white"
                >
                  {t}
                </span>
              ))}
          </div>
          <button
            type="button"
            aria-expanded={infoOpen}
            aria-controls="swipe-recipe-details"
            onClick={() => setInfoOpen((v) => !v)}
            onPointerDown={(e) => e.stopPropagation()}
            className="mt-3 rounded-full px-3.5 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: "rgba(0,0,0,0.55)", minHeight: 40 }}
          >
            Ingredients &amp; method {infoOpen ? "▴" : "▾"}
          </button>
          {infoOpen && (
            <div
              id="swipe-recipe-details"
              onPointerDown={(e) => e.stopPropagation()}
              className="mt-2 max-h-[54vh] overflow-y-auto rounded-lg p-3.5 shadow-xl"
              style={{
                // Translucent (Derek, 2026-11-27): the photo
                // shows through the panel; the dark tint and
                // blur keep the light text legible over it.
                backgroundColor: "rgba(18, 16, 14, 0.58)",
                backdropFilter: "blur(10px)",
                WebkitBackdropFilter: "blur(10px)",
                color: "#fff",
              }}
            >
              <h4 className="text-sm font-semibold">
                Ingredients · as listed by{" "}
                {topCard.sourceSite ?? "TheMealDB"}
              </h4>
              <ul className="mt-1.5 space-y-1 text-sm">
                {topCard.ingredients.map((ing, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-2">
                    <span className="w-24 shrink-0 font-medium">
                      {ing.measure}
                    </span>
                    <span className="min-w-0 flex-1">
                      <Highlighted text={ing.name} words={highlightWords} />
                    </span>
                  </li>
                ))}
              </ul>
              {topCard.steps.length > 0 && (
                <>
                  <h4 className="mt-4 text-sm font-semibold">Method</h4>
                  <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed">
                    {topCard.steps.map((step, i) => (
                      <li key={i}>
                        <Highlighted text={step} words={highlightWords} />
                      </li>
                    ))}
                  </ol>
                </>
              )}
              {topCard.sourceUrl && (
                <p className="mt-3 text-sm">
                  <a
                    href={topCard.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                    style={{ color: "var(--accent)" }}
                  >
                    View the recipe at {topCard.sourceSite ?? "its source"}
                  </a>
                </p>
              )}
            </div>
          )}
        </div>

        {/* Bottom of the photo: the verdict flash and the
            Undo chip (the fallback where shake isn't
            available). There are deliberately no pick buttons
            down here — the swipe is the pick — and no finish
            button either: the exit button in the picture's
            top right ends the suggestions into the summary
            window. */}
        <div
          className="absolute inset-x-0 bottom-0 px-4 pt-12"
          style={{
            zIndex: 3,
            background:
              "linear-gradient(to top, rgba(0,0,0,0.66), rgba(0,0,0,0))",
            paddingBottom: "max(0.9rem, env(safe-area-inset-bottom))",
          }}
        >
          {verdictFlash && (
            <p
              role="status"
              className="mb-2 text-center text-sm font-semibold text-white"
              style={{ textShadow: "0 1px 6px rgba(0,0,0,0.5)" }}
            >
              {verdictFlash}
            </p>
          )}
          <div className="flex flex-col items-start gap-1.5">
            {canUndo && (
              <button
                type="button"
                onClick={onUndo}
                onPointerDown={(e) => e.stopPropagation()}
                className="rounded-full px-4 py-2.5 text-sm font-semibold text-white"
                style={{
                  backgroundColor: "rgba(0,0,0,0.55)",
                  minHeight: 44,
                }}
              >
                ↩ Undo
              </button>
            )}
            {shakeReady && (
              <p className="text-[13px] text-white/85">
                Tip: shake your phone to undo a swipe.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* The exit button (Derek, 2026-11-27): top right of
          the picture, a sibling of the card so it stays put
          while the card swipes beneath it. Pushing it doesn't
          close outright — it automatically opens the summary
          window, so the picks are never skipped. */}
      <button
        type="button"
        aria-label="Exit suggestions and see your picks"
        onClick={onExit}
        className="absolute top-3 right-3 flex items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold text-white shadow-lg"
        style={{
          zIndex: 5,
          minHeight: 44,
          backgroundColor: "rgba(0,0,0,0.55)",
        }}
      >
        <span aria-hidden="true" className="text-base leading-none">
          ✕
        </span>
        Exit
      </button>
    </div>
  );
}

/** True when a HIT List item counts as food for recipe
 *  purposes — the client's copy of the server rule (and of
 *  hitItemIsFood in MealPlannerTab.tsx); keep the three in
 *  step. Used only to decide a kept recipe's protein groups. */
const NON_FOOD_CATEGORY_RE =
  /clean|laundry|detergent|household supplies|\bpets?\b|bath|personal care|hygiene|toiletr|beauty|cosmetic|outdoor|garden|yard|hardware|automotive|office supplies/;
const FOOD_CATEGORY_RE =
  /food|grocer|pantry|freezer|frozen|fridge|refrigerat|dairy|produce|fruit|vegetab|\bveg\b|meat|seafood|protein|bakery|baking|bread|cooking|spice|herb|condiment|sauce|snack|beverage|drink|canned|breakfast|cereal|deli/;
const NON_FOOD_ITEM_RE =
  /swiffer|cleaner|cleaning|detergent|disinfect|bleach|\bsoap\b|garbage|trash|\bbags?\b|\bfoil\b|saran|cling|parchment|paper towel|toilet paper|napkin|tissue|sponge|scrub|dishwasher|\bfilters?\b|batter(?:y|ies)|\bbulb\b|poop|litter|\bpee pads?\b|deodor|shampoo|toothpaste|toothbrush|mouth ?wash|lotion|sunscreen|air freshener|wallflower/;
const FOOD_ITEM_RE =
  /chicken|beef|pork|lamb|turkey|bacon|sausage|\bham\b|fish|salmon|tuna|shrimp|\beggs?\b|milk|cheese|butter|cream|yogurt|rice|pasta|noodle|bread|flour|sugar|\bsalt\b|pepper|\boil\b|sauce|fruit|apple|banana|potato|onion|garlic|tomato|carrot|\bbeans?\b|lentil|oat|cereal|coffee|\btea\b|juice|honey|\bjam\b|peanut|almond|walnut|dumpling|bison|hemp|protein powder/;

function hitItemIsFood(category: string, item: string): boolean {
  const cat = category.trim().toLowerCase();
  const name = item.trim().toLowerCase();
  if (NON_FOOD_CATEGORY_RE.test(cat)) return false;
  if (NON_FOOD_ITEM_RE.test(name)) return false;
  if (FOOD_CATEGORY_RE.test(cat)) return true;
  return FOOD_ITEM_RE.test(name);
}

/**
 * The HIT Settings "Recipe Swipe" page (Derek, 2026-11-27):
 * the home for anything that needs adjusting for the swipe,
 * starting with the include-recipes-already-in-my-list choice.
 * Opens in-panel like the other Settings entries.
 */
export function SwipeSettingsPage() {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ["swipe-settings"],
    queryFn: () => api.getSwipeSettings({}),
  });
  const [msg, setMsg] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (includeSaved: boolean) =>
      await api.setSwipeSettings({ includeSaved }),
    onSuccess: () => {
      setMsg("Saved.");
      queryClient.invalidateQueries({ queryKey: ["swipe-settings"] });
    },
    onError: (error) =>
      setMsg(
        error.message
          ? error.message
          : "That setting couldn't be saved just now.",
      ),
  });
  const includeSaved = settings.data?.includeSaved ?? false;
  const customProteins = settings.data?.customProteins ?? [];

  return (
    <div>
      <h3 className="text-lg font-bold">Recipe Swipe</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Adjustments for the Meal Planner&rsquo;s Suggest a meal
        swiping.
      </p>

      <div className="mt-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-medium" id="swipe-include-saved-label">
            Include recipes already in my list
          </p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            On: recipes you&rsquo;ve already saved to your recipe
            list can turn up in the swipe deck, for fun. Off: the
            deck stays all fresh — saved recipes never appear,
            like the recipe generator. Recipes passed over twice
            stay out either way.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={includeSaved}
          aria-labelledby="swipe-include-saved-label"
          disabled={settings.isPending || save.isPending}
          onClick={() => save.mutate(!includeSaved)}
          className="relative mt-1 shrink-0 rounded-full disabled:opacity-40"
          style={{
            width: 52,
            height: 30,
            minHeight: 30,
            backgroundColor: includeSaved ? "var(--accent)" : "var(--border)",
          }}
        >
          <span
            className="absolute top-[3px] block rounded-full bg-white shadow"
            style={{
              width: 24,
              height: 24,
              left: includeSaved ? 25 : 3,
              transition: "left 0.15s ease-out",
            }}
          />
        </button>
      </div>

      {customProteins.length > 0 && (
        <div className="mt-5">
          <p className="text-base font-medium">Proteins you&rsquo;ve added</p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            These join the swipe questionnaire&rsquo;s choices
            alongside the defaults and your inventory&rsquo;s
            proteins.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {customProteins.map((name) => (
              <span
                key={name}
                className="rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-sm"
              >
                {name}
              </span>
            ))}
          </div>
        </div>
      )}

      {msg && (
        <p className="mt-3 text-sm" role="status">
          {msg}
        </p>
      )}

      {/* No Back button of its own (Derek, 2026-11-28): the
          Settings panel header's Back button above this page
          does the same job. */}
    </div>
  );
}
