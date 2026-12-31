"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Location } from "@/types/inventory";
import {
  LockClosedIcon,
  MapPinIcon,
  PlusIcon,
} from "@heroicons/react/24/outline";
import { Input } from "@/components/ui/input";

// ─── LocationCombobox ────────────────────────────────────────────────────────

export function LocationCombobox({
  value,
  onChange,
  placeholder,
  inputClassName,
  "aria-label": ariaLabel,
}: {
  value: Location | null;
  onChange: (loc: Location) => void;
  placeholder: string;
  inputClassName?: string;
  "aria-label"?: string;
}) {
  const t = useTranslations("Inventory");
  const [inputValue, setInputValue] = useState(value?.name ?? "");
  const [suggestions, setSuggestions] = useState<Location[]>([]);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const fetchSuggestions = useCallback(async (query: string) => {
    try {
      const res = await fetch(
        `/api/inventory/locations?query=${encodeURIComponent(query)}`,
      );
      if (!res.ok) return;
      const data: Location[] = await res.json();
      setSuggestions(data);
    } catch {
      setSuggestions([]);
    }
  }, []);

  useEffect(() => {
    fetchSuggestions(inputValue);
  }, [inputValue, fetchSuggestions]);

  // Reset input when value prop changes from outside
  useEffect(() => {
    setInputValue(value?.name ?? "");
  }, [value]);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleCreateLocation = async () => {
    if (!inputValue.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/inventory/locations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: inputValue.trim() }),
      });
      if (!res.ok) return;
      const newLoc: Location = await res.json();
      onChange(newLoc);
      setInputValue(newLoc.name);
      setOpen(false);
    } finally {
      setCreating(false);
    }
  };

  const exactMatch = suggestions.some(
    (s) => s.name.toLowerCase() === inputValue.trim().toLowerCase(),
  );

  return (
    <div ref={containerRef} className="relative">
      <Input
        ref={inputRef}
        value={inputValue}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={inputClassName}
        autoComplete="off"
        onChange={(e) => {
          setInputValue(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
      />
      {open && (inputValue.length > 0 || suggestions.length > 0) && (
        <div className="absolute z-50 mt-1 w-full min-w-64 max-h-60 overflow-auto rounded-lg border border-nexus-accent/25 bg-popover text-popover-foreground shadow-xl shadow-black/40">
          {/*
            Trois groupes : les lieux du catalogue d'abord — ceux qui portent un
            `placeSlug` —, puis les lieux privés qu'il voit, puis ceux que le
            joueur a nommés lui-même. « Hangar de Karim » reste à sa place, il
            n'est pas au catalogue.
          */}
          {[
            {
              key: "catalogue",
              label: t("locationCatalogue"),
              rows: suggestions.filter((loc) => loc.placeSlug),
            },
            {
              key: "private",
              label: t("locationPrivate"),
              rows: suggestions.filter((loc) => loc.privatePlaceSlug),
            },
            {
              key: "mine",
              label: t("locationMine"),
              rows: suggestions.filter(
                (loc) => !loc.placeSlug && !loc.privatePlaceSlug,
              ),
            },
          ]
            .filter((group) => group.rows.length > 0)
            .map((group) => (
              <div key={group.key}>
                <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide opacity-60">
                  {group.label}
                </p>
                {group.rows.map((loc) => (
                  <button
                    key={loc.id}
                    type="button"
                    className="w-full text-left px-3 py-2 text-sm hover:bg-nexus-accent/10 flex items-center gap-2"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange(loc);
                      setInputValue(loc.name);
                      setOpen(false);
                    }}
                  >
                    {loc.privatePlaceSlug ? (
                      <LockClosedIcon className="size-4 shrink-0 text-[#c4b2ff]" />
                    ) : (
                      <MapPinIcon className="size-4 shrink-0 text-nexus-dim" />
                    )}
                    <span>{loc.name}</span>
                    {loc.system && (
                      <span className="ml-auto text-xs opacity-70">
                        {loc.system}
                      </span>
                    )}
                    {!loc.placeSlug && !loc.privatePlaceSlug && loc.userId && (
                      <span className="ml-auto text-xs text-nexus-dim">
                        {t("locationPersonal")}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ))}
          {inputValue.trim() && !exactMatch && (
            <button
              type="button"
              disabled={creating}
              className="w-full text-left px-3 py-2 text-sm hover:bg-nexus-accent/10 text-nexus-accent flex items-center gap-2 border-t border-nexus-accent/15"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleCreateLocation}
            >
              <PlusIcon className="size-4 shrink-0" />
              {t("locationCreate", { name: inputValue.trim() })}
            </button>
          )}
          {suggestions.length === 0 && !inputValue.trim() && (
            <p className="px-3 py-2 text-sm text-nexus-dim">
              {t("locationEmpty")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ─── useDebounce ──────────────────────────────────────────────────────────────

export function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
