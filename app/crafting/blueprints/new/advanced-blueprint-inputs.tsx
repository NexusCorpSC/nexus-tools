"use client";

import { useState, useEffect, useCallback } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { PlusIcon, TrashIcon } from "@heroicons/react/24/outline";
import {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
} from "@/components/ui/combobox";
import type { BlueprintStatistics, BlueprintRecipe } from "@/types/crafting";
import { parseCraftingTime, formatCraftingTime } from "@/lib/crafting-time";

/* ─────────────────────────────────────────
   Generic autocomplete input
   Fetches suggestions from an API endpoint
   using the Combobox shadcn component
───────────────────────────────────────── */
function AutocompleteInput({
  value,
  onChange,
  placeholder,
  apiPath,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  /** e.g. "/api/blueprints/stat-names" */
  apiPath: string;
  className?: string;
}) {
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [inputValue, setInputValue] = useState(value);

  // Keep local input in sync when parent value changes
  useEffect(() => {
    setInputValue(value);
  }, [value]);

  const fetchSuggestions = useCallback(
    async (q: string) => {
      try {
        const res = await fetch(`${apiPath}?query=${encodeURIComponent(q)}`);
        const data: string[] = await res.json();
        setSuggestions(data);
      } catch {
        setSuggestions([]);
      }
    },
    [apiPath],
  );

  return (
    <div className={className}>
      <Combobox
        value={value}
        onValueChange={(val) => {
          const v = val ?? "";
          onChange(v);
          setInputValue(v);
        }}
      >
        <ComboboxInput
          placeholder={placeholder}
          autoComplete="off"
          showTrigger={false}
          value={inputValue}
          onChange={(e) => {
            const v = e.target.value;
            setInputValue(v);
            onChange(v);
            fetchSuggestions(v);
          }}
          onFocus={() => fetchSuggestions(inputValue)}
        />
        <ComboboxContent>
          <ComboboxList>
            <ComboboxEmpty />
            {suggestions.map((s) => (
              <ComboboxItem key={s} value={s}>
                {s}
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}

/* ─────────────────────────────────────────
   Statistics editor
───────────────────────────────────────── */
type StatRow = { name: string; value: string; unit: string };

function StatisticsEditor({
  tLabels,
  initial,
}: {
  tLabels: Record<string, string>;
  initial?: BlueprintStatistics;
}) {
  const toRows = (stats?: BlueprintStatistics): StatRow[] =>
    stats
      ? Object.entries(stats).map(([name, v]) => ({
          name,
          value: String(v.value),
          unit: v.unit ?? "",
        }))
      : [];

  const [rows, setRows] = useState<StatRow[]>(toRows(initial));

  function add() {
    setRows((r) => [...r, { name: "", value: "", unit: "" }]);
  }

  function remove(i: number) {
    setRows((r) => r.filter((_, idx) => idx !== i));
  }

  function update(i: number, key: keyof StatRow, val: string) {
    setRows((r) =>
      r.map((row, idx) => (idx === i ? { ...row, [key]: val } : row)),
    );
  }

  const serialized: BlueprintStatistics = {};
  rows.forEach((r) => {
    if (r.name) {
      serialized[r.name] = {
        value:
          isNaN(Number(r.value)) || r.value === "" ? r.value : Number(r.value),
        ...(r.unit ? { unit: r.unit } : {}),
      };
    }
  });

  return (
    <div className="space-y-2">
      <input
        type="hidden"
        name="statistics"
        value={JSON.stringify(serialized)}
      />
      {rows.map((row, i) => (
        <div key={i} className="flex gap-2 items-center">
          <AutocompleteInput
            value={row.name}
            onChange={(v) => update(i, "name", v)}
            placeholder={tLabels.statName}
            apiPath="/api/blueprints/stat-names"
            className="flex-1"
          />
          <Input
            placeholder={tLabels.statValue}
            value={row.value}
            onChange={(e) => update(i, "value", e.target.value)}
            className="flex-1"
          />
          <Input
            placeholder={tLabels.statUnit}
            value={row.unit}
            onChange={(e) => update(i, "unit", e.target.value)}
            className="w-24"
          />
          <button
            type="button"
            onClick={() => remove(i)}
            className="text-red-500 hover:text-red-700"
          >
            <TrashIcon className="size-4" />
          </button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={add}>
        <PlusIcon className="size-4 mr-1.5" />
        {tLabels.addStat}
      </Button>
    </div>
  );
}

/* ─────────────────────────────────────────
   Recipe editor
   One row = one option for one component slot.
   Multiple rows with the same componentName → multiple options for that slot.
───────────────────────────────────────── */
type RecipeRow = {
  componentName: string;
  optionName: string;
  quantity: string;
  minQuality: string;
};

function RecipeEditor({
  tLabels,
  initial,
}: {
  tLabels: Record<string, string>;
  initial?: BlueprintRecipe;
}) {
  const toRows = (recipe?: BlueprintRecipe): RecipeRow[] => {
    if (!recipe) return [];
    return recipe.components.flatMap((component) =>
      component.options.map((option) => ({
        componentName: component.name,
        optionName: option.name,
        quantity: String(option.quantity),
        minQuality: option.minQuality !== undefined ? String(option.minQuality) : "",
      })),
    );
  };

  const [rows, setRows] = useState<RecipeRow[]>(toRows(initial));

  function add() {
    setRows((r) => [
      ...r,
      { componentName: "", optionName: "", quantity: "", minQuality: "" },
    ]);
  }

  function remove(i: number) {
    setRows((r) => r.filter((_, idx) => idx !== i));
  }

  function update(i: number, key: keyof RecipeRow, val: string) {
    setRows((r) =>
      r.map((row, idx) => (idx === i ? { ...row, [key]: val } : row)),
    );
  }

  // Group rows by componentName to produce BlueprintRecipeComponent[]
  const components = Object.entries(
    rows
      .filter((r) => r.componentName && r.optionName)
      .reduce<Record<string, RecipeRow[]>>((acc, row) => {
        if (!acc[row.componentName]) acc[row.componentName] = [];
        acc[row.componentName].push(row);
        return acc;
      }, {}),
  ).map(([componentName, opts]) => {
    // Ce que l'éditeur ne montre pas (effets de qualité importés, unité)
    // reste attaché à l'emplacement du même nom.
    const previous = initial?.components.find((c) => c.name === componentName);
    return {
      name: componentName,
      options: opts.map((r) => {
        const unit = previous?.options.find((o) => o.name === r.optionName)?.unit;
        return {
          name: r.optionName,
          quantity: parseFloat(r.quantity) || 0,
          ...(r.minQuality !== "" ? { minQuality: parseInt(r.minQuality, 10) || 0 } : {}),
          ...(unit ? { unit } : {}),
        };
      }),
      ...(previous?.modifiers?.length ? { modifiers: previous.modifiers } : {}),
    };
  });

  // craftingTime is kept at 0 here; the form action merges it from the separate field
  const serialized: BlueprintRecipe = {
    craftingTime: 0,
    components,
    ...(initial?.craftedStats?.length
      ? { craftedStats: initial.craftedStats }
      : {}),
  };

  return (
    <div className="space-y-2">
      <input type="hidden" name="recipe" value={JSON.stringify(serialized)} />
      {rows.map((row, i) => (
        <div key={i} className="flex gap-2 items-center">
          <AutocompleteInput
            value={row.componentName}
            onChange={(v) => update(i, "componentName", v)}
            placeholder={tLabels.componentSlotName ?? tLabels.componentName}
            apiPath="/api/blueprints/component-names"
            className="flex-1"
          />
          <AutocompleteInput
            value={row.optionName}
            onChange={(v) => update(i, "optionName", v)}
            placeholder={tLabels.componentOptionName ?? tLabels.componentName}
            apiPath="/api/blueprints/component-names"
            className="flex-1"
          />
          <Input
            type="number"
            min={0}
            step="any"
            placeholder={tLabels.componentQuantity}
            value={row.quantity}
            onChange={(e) => update(i, "quantity", e.target.value)}
            className="w-28"
          />
          <Input
            type="number"
            min={0}
            step={1}
            placeholder={tLabels.componentMinQualityPlaceholder ?? "500"}
            value={row.minQuality}
            onChange={(e) => update(i, "minQuality", e.target.value)}
            className="w-24"
            title={tLabels.componentMinQuality}
          />
          <button
            type="button"
            onClick={() => remove(i)}
            className="text-red-500 hover:text-red-700"
          >
            <TrashIcon className="size-4" />
          </button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={add}>
        <PlusIcon className="size-4 mr-1.5" />
        {tLabels.addComponent}
      </Button>
    </div>
  );
}

/* ─────────────────────────────────────────
   Crafting time input
   Accepts "1j2h30m15s" text, stores seconds
───────────────────────────────────────── */
function CraftingTimeInput({
  tLabels,
  initialSeconds,
}: {
  tLabels: Record<string, string>;
  initialSeconds?: number;
}) {
  const [display, setDisplay] = useState(
    initialSeconds ? formatCraftingTime(initialSeconds) : "",
  );
  const [error, setError] = useState(false);

  const seconds = parseCraftingTime(display);

  function handleChange(val: string) {
    setDisplay(val);
    if (val.trim() !== "") {
      const parsed = parseCraftingTime(val);
      setError(parsed === 0);
    } else {
      setError(false);
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <Input
          id="craftingTimeDisplay"
          value={display}
          onChange={(e) => handleChange(e.target.value)}
          placeholder={tLabels.craftingTimePlaceholder}
          className={`w-48 ${error ? "border-red-400" : ""}`}
          autoComplete="off"
        />
        {display && !error && (
          <span className="text-sm text-nexus-accent/75">= {seconds}s</span>
        )}
      </div>
      {error && (
        <p className="text-xs text-red-500">{tLabels.craftingTimeInvalid}</p>
      )}
      <p className="text-xs text-nexus-accent/75">{tLabels.craftingTimeHint}</p>
      {/* Hidden field stores the value in seconds */}
      <input type="hidden" name="craftingTime" value={seconds || ""} />
    </div>
  );
}

/* ─────────────────────────────────────────
/* ─────────────────────────────────────────
   Main export
───────────────────────────────────────── */
export function AdvancedBlueprintInputs({
  tLabels,
  initialTier,
  initialCraftingTime,
  initialStatistics,
  initialRecipe,
}: {
  tLabels: Record<string, string>;
  initialTier?: number;
  initialCraftingTime?: number;
  initialStatistics?: BlueprintStatistics;
  initialRecipe?: BlueprintRecipe;
}) {
  return (
    <>
      {/* Tier */}
      <div className="space-y-1.5">
        <Label htmlFor="tier">{tLabels.fieldTier}</Label>
        <Input
          id="tier"
          name="tier"
          type="number"
          min={0}
          defaultValue={initialTier ?? 0}
          className="w-32"
        />
      </div>

      {/* Crafting time */}
      <div className="space-y-1.5">
        <Label htmlFor="craftingTimeDisplay">{tLabels.fieldCraftingTime}</Label>
        <CraftingTimeInput
          tLabels={tLabels}
          initialSeconds={initialCraftingTime}
        />
      </div>

      {/* Statistics */}
      <div className="space-y-1.5">
        <Label>{tLabels.fieldStatistics}</Label>
        <p className="text-xs text-nexus-accent/75">{tLabels.fieldStatisticsHint}</p>
        <StatisticsEditor tLabels={tLabels} initial={initialStatistics} />
      </div>

      {/* Recipe */}
      <div className="space-y-1.5">
        <Label>{tLabels.fieldRecipe}</Label>
        <p className="text-xs text-nexus-accent/75">{tLabels.fieldRecipeHint}</p>
        <RecipeEditor tLabels={tLabels} initial={initialRecipe} />
      </div>
    </>
  );
}
