"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import {
  CONTRACT_KINDS,
  DEFAULT_MERIT_PER_UNIT,
  DEFAULT_RELEASE_AFTER_DAYS,
  RECURRENCE_DAYS,
  RELEASE_AFTER_DAYS,
  type ContractActor,
  type ContractKind,
  type ContractMode,
  type OrgContract,
} from "@/types/job-board";
import { FIELD, GHOST_BUTTON, GHOST_BUTTON_SM, JOB_BUTTON, LABEL, MUTED } from "./ui";

type Choice = { id: string; title: string; subtitle?: string };

/** Une saisie qui propose des résultats de recherche ; `load` les fournit. */
function SearchPicker({
  label,
  value,
  onChange,
  load,
  placeholder,
  required,
}: {
  label: string;
  value: Choice | null;
  onChange: (value: Choice | null) => void;
  load: (query: string) => Promise<Choice[]>;
  placeholder?: string;
  required?: boolean;
}) {
  const t = useTranslations("JobBoard.form");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Choice[]>([]);

  useEffect(() => {
    if (query.trim().length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      void load(query.trim()).then((found) => live && setResults(found));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, load]);

  if (value) {
    return (
      <div>
        <span className={LABEL}>{label}</span>
        <div className="flex items-center gap-2 rounded-lg border border-[#F5C46B]/40 bg-nexus-shade-29 px-3 py-1.5 text-sm">
          <span className="min-w-0 flex-1 truncate text-nexus-ink">
            {value.title}
            {value.subtitle && <span className={cn("ml-2 text-xs", MUTED)}>{value.subtitle}</span>}
          </span>
          <button type="button" className={GHOST_BUTTON_SM} onClick={() => onChange(null)}>
            {t("change")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <label className="relative block">
      <span className={LABEL}>{label}</span>
      <input
        className={FIELD}
        value={query}
        required={required}
        placeholder={placeholder}
        onChange={(event) => {
          setQuery(event.target.value);
          if (event.target.value.trim().length < 2) setResults([]);
        }}
      />
      {results.length > 0 && query.trim().length >= 2 && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-nexus-accent/20 bg-nexus-panel shadow-xl">
          {results.map((result) => (
            <li key={result.id}>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-sm text-nexus-ink hover:bg-nexus-accent/10"
                onClick={() => {
                  onChange(result);
                  setQuery("");
                  setResults([]);
                }}
              >
                {result.title}
                {result.subtitle && <span className={cn("ml-2 text-xs", MUTED)}>{result.subtitle}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </label>
  );
}

async function search(query: string, type: string): Promise<(Choice & { url: string })[]> {
  const response = await fetch(
    `/api/search?query=${encodeURIComponent(query)}&types=${type}&limit=8`,
  ).catch(() => null);
  if (!response?.ok) return [];
  const body = (await response.json()) as {
    results: { id: string; title: string; subtitle?: string; url: string }[];
  };
  return body.results.map((result) => ({
    id: result.id,
    title: result.title,
    subtitle: result.subtitle,
    url: result.url,
  }));
}

const searchMissions = (query: string) => search(query, "mission");
const searchItems = async (query: string) =>
  (await search(query, "item")).map((item) => ({ ...item, id: item.url.split("/").pop() ?? item.id }));

/** Les lieux publics, et les lieux privés de l'orga : une base, un QG. */
function placeSearch(orgId: string) {
  return async (query: string): Promise<Choice[]> => {
    const [found, prives] = await Promise.all([
      search(query, "place"),
      fetch(`/api/lieux/prives?query=${encodeURIComponent(query)}`)
        .then((response) => (response.ok ? response.json() : { places: [] }))
        .catch(() => ({ places: [] })) as Promise<{
        places: { slug: string; name: string; org?: { id: string; name: string }; bodyName?: string }[];
      }>,
    ]);
    return [
      ...prives.places
        .filter((place) => place.org?.id === orgId)
        .map((place) => ({ id: place.slug, title: place.name, subtitle: place.org?.name })),
      ...found.map((place) => ({
        id: place.url.split("/").pop() ?? place.id,
        title: place.title,
        subtitle: place.subtitle,
      })),
    ];
  };
}

type SlotDraft = { id?: string; start: string; end: string };

/** « 2026-12-05T20:00 » pour un champ datetime-local, à l'heure du navigateur. */
function localInput(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Publier ou modifier un contrat. Le genre et l'objet ne changent plus une fois publié. */
export function ContractForm({
  orgId,
  members,
  me,
  contract,
}: {
  orgId: string;
  members: ContractActor[];
  me: string;
  contract?: OrgContract;
}) {
  const t = useTranslations("JobBoard");
  const router = useRouter();
  const editing = !!contract;
  const [kind, setKind] = useState<ContractKind>(contract?.kind ?? "collect");
  const [mode, setMode] = useState<ContractMode>(contract?.mode ?? "team");
  const [title, setTitle] = useState(contract?.title ?? "");
  const [titleTouched, setTitleTouched] = useState(editing);
  const [note, setNote] = useState(contract?.note ?? "");
  const [item, setItem] = useState<Choice | null>(
    contract?.itemSlug ? { id: contract.itemSlug, title: contract.name ?? "" } : null,
  );
  const [name, setName] = useState(contract?.itemSlug ? "" : (contract?.name ?? ""));
  const [unit, setUnit] = useState<string>(contract ? (contract.unit ?? "") : "SCU");
  const [minQuality, setMinQuality] = useState(contract?.minQuality?.toString() ?? "");
  const [mission, setMission] = useState<Choice | null>(
    contract?.mission ? { id: contract.mission.id, title: contract.mission.title } : null,
  );
  const [place, setPlace] = useState<Choice | null>(
    contract?.place ? { id: contract.place.slug, title: contract.place.name } : null,
  );
  const [slots, setSlots] = useState<SlotDraft[]>(
    contract?.slots?.map((slot) => ({ id: slot.id, start: localInput(slot.start), end: localInput(slot.end) })) ?? [],
  );
  const [target, setTarget] = useState(contract?.target.toString() ?? "");
  const [perPlayerCap, setPerPlayerCap] = useState(contract?.perPlayerCap?.toString() ?? "");
  const [maxParticipants, setMaxParticipants] = useState(contract?.maxParticipants?.toString() ?? "");
  const [releaseAfterDays, setReleaseAfterDays] = useState(
    String(contract?.releaseAfterDays ?? DEFAULT_RELEASE_AFTER_DAYS),
  );
  const [receiverId, setReceiverId] = useState(contract?.receiver.id ?? me);
  const [rewardKind, setRewardKind] = useState<string>(contract?.reward.kind ?? "none");
  const [rewardAmount, setRewardAmount] = useState(
    contract && (contract.reward.kind === "perUnit" || contract.reward.kind === "pool")
      ? String(contract.reward.amount)
      : "",
  );
  const [rewardText, setRewardText] = useState(contract?.reward.kind === "text" ? contract.reward.text : "");
  const [merit, setMerit] = useState(
    String(contract?.meritPerUnit ?? DEFAULT_MERIT_PER_UNIT[contract?.kind ?? "collect"]),
  );
  const [meritTouched, setMeritTouched] = useState(editing);
  const [dueAt, setDueAt] = useState(contract?.recurrence ? "" : localInput(contract?.dueAt));
  const [period, setPeriod] = useState(contract?.recurrence ? String(contract.recurrence.periodDays) : "");
  const [carryOver, setCarryOver] = useState(contract?.recurrence?.carryOver ?? false);
  const [priority, setPriority] = useState(contract?.priority ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Le titre et le mérite se proposent tant qu'on ne les a pas écrits soi-même.
  const objectName = item?.title ?? name;
  const count = target || "…";
  const autoTitle =
    kind === "collect" && objectName
      ? t("form.autoTitle.collect", { count, unit: unit || "", name: objectName }).replace(/\s+/g, " ")
      : kind === "mission" && mission
        ? t("form.autoTitle.mission", { title: mission.title })
        : kind === "patrol" && place
          ? t("form.autoTitle.patrol", { place: place.title })
          : "";
  const shownTitle = titleTouched ? title : autoTitle;
  const shownMerit = meritTouched ? merit : String(DEFAULT_MERIT_PER_UNIT[kind]);

  function addSlot() {
    const last = slots[slots.length - 1];
    if (last?.start && last.end) {
      const duration = new Date(last.end).getTime() - new Date(last.start).getTime();
      const start = new Date(new Date(last.end).getTime());
      const end = new Date(start.getTime() + duration);
      setSlots([...slots, { start: localInput(start.toISOString()), end: localInput(end.toISOString()) }]);
    } else {
      setSlots([...slots, { start: "", end: "" }]);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const number = (value: string) => (value.trim() === "" ? null : Number(value.replace(",", ".")));
    const body: Record<string, unknown> = {
      title: shownTitle,
      note: note || null,
      target: number(target),
      perPlayerCap: mode === "team" ? number(perPlayerCap) : null,
      maxParticipants: mode === "team" ? number(maxParticipants) : null,
      releaseAfterDays: Number(releaseAfterDays),
      receiverId,
      reward:
        rewardKind === "text"
          ? { kind: "text", text: rewardText }
          : rewardKind === "none"
            ? { kind: "none" }
            : { kind: rewardKind, amount: number(rewardAmount) },
      meritPerUnit: number(shownMerit),
      dueAt: fromLocalInput(dueAt),
      recurrence: period ? { periodDays: Number(period), carryOver } : null,
      priority,
    };
    if (kind === "collect") body.minQuality = number(minQuality);
    if (kind === "patrol") {
      body.placeSlug = place?.id ?? null;
      body.slots = slots
        .filter((slot) => slot.start && slot.end)
        .map((slot) => ({ id: slot.id, start: fromLocalInput(slot.start), end: fromLocalInput(slot.end) }));
    }
    if (!editing) {
      body.kind = kind;
      body.mode = mode;
      if (kind === "collect") {
        if (item) body.itemSlug = item.id;
        else body.name = name;
        body.unit = unit || null;
      }
      if (kind === "mission") body.missionId = mission?.id;
    }
    try {
      const response = await fetch(
        editing ? `/api/job-board/${encodeURIComponent(contract.id)}` : `/api/orgs/${orgId}/job-board`,
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = (data as { error?: string; detail?: string }).error;
        setError(
          code === "invalid" && (data as { detail?: string }).detail
            ? t("errors.invalidDetail", { detail: (data as { detail: string }).detail })
            : t.has(`errors.${code}`)
              ? t(`errors.${code}`)
              : t("errors.generic"),
        );
        return;
      }
      router.push(`/orgs/${orgId}/job-board/${(data as OrgContract).id}`);
      router.refresh();
    } catch {
      setError(t("errors.generic"));
    } finally {
      setBusy(false);
    }
  }

  const slotted = kind === "patrol" && slots.length > 0;
  const unitLabel = kind === "collect" ? unit || t("units") : t(`form.targetUnit.${kind}`);

  return (
    <form onSubmit={submit} className="space-y-5">
      {!editing && (
        <fieldset className="space-y-2">
          <legend className={LABEL}>{t("form.kind")}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {CONTRACT_KINDS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setKind(value)}
                aria-pressed={kind === value}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                  kind === value
                    ? "border-[#F5C46B] bg-[#F5C46B]/10 text-nexus-ink"
                    : "border-nexus-accent/20 text-nexus-soft hover:border-nexus-accent/50",
                )}
              >
                <span className="block font-semibold">{t(`kinds.${value}`)}</span>
                <span className="block text-xs opacity-80">{t(`form.kindHint.${value}`)}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {(["team", "solo"] as const).map((value) => (
              <label key={value} className="flex items-center gap-2 text-sm text-nexus-bright">
                <input
                  type="radio"
                  name="mode"
                  checked={mode === value}
                  onChange={() => setMode(value)}
                  className="accent-[#F5C46B]"
                />
                {t(`modes.${value}`)} <span className={cn("text-xs", MUTED)}>{t(`form.modeHint.${value}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {kind === "collect" && (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
          {editing ? (
            <div>
              <span className={LABEL}>{t("form.material")}</span>
              <p className="text-sm text-nexus-ink">{contract.name}</p>
            </div>
          ) : item ? (
            <SearchPicker label={t("form.material")} value={item} onChange={setItem} load={searchItems} />
          ) : (
            <div className="space-y-1">
              <SearchPicker
                label={t("form.material")}
                value={null}
                onChange={(picked) => {
                  setItem(picked);
                  setName("");
                }}
                load={searchItems}
                placeholder={t("form.materialPlaceholder")}
              />
              <input
                className={cn(FIELD, "h-8 text-xs")}
                value={name}
                placeholder={t("form.freeName")}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          )}
          <label className="block">
            <span className={LABEL}>{t("form.unit")}</span>
            <select
              className={FIELD}
              value={unit}
              disabled={editing}
              onChange={(event) => setUnit(event.target.value)}
            >
              <option value="SCU">SCU</option>
              <option value="cSCU">cSCU</option>
              <option value="">{t("units")}</option>
            </select>
          </label>
          <label className="block">
            <span className={LABEL}>{t("form.minQuality")}</span>
            <input
              className={FIELD}
              inputMode="numeric"
              value={minQuality}
              placeholder="800"
              onChange={(event) => setMinQuality(event.target.value)}
            />
          </label>
        </div>
      )}

      {kind === "mission" &&
        (editing ? (
          <div>
            <span className={LABEL}>{t("fields.mission")}</span>
            <p className="text-sm text-nexus-ink">{contract.mission?.title}</p>
          </div>
        ) : (
          <SearchPicker
            label={t("fields.mission")}
            value={mission}
            onChange={setMission}
            load={searchMissions}
            placeholder={t("form.missionPlaceholder")}
            required
          />
        ))}

      {kind === "patrol" && (
        <div className="space-y-3">
          <SearchPicker
            label={t("fields.place")}
            value={place}
            onChange={setPlace}
            load={placeSearch(orgId)}
            placeholder={t("form.placePlaceholder")}
          />
          <div className="space-y-2">
            <span className={LABEL}>{t("slots.title")}</span>
            {slots.map((slot, index) => (
              <div key={slot.id ?? index} className="flex flex-wrap items-center gap-2">
                <input
                  type="datetime-local"
                  className={cn(FIELD, "w-auto")}
                  value={slot.start}
                  aria-label={t("form.slotStart")}
                  onChange={(event) =>
                    setSlots(slots.map((one, at) => (at === index ? { ...one, start: event.target.value } : one)))
                  }
                />
                <span className={MUTED}>→</span>
                <input
                  type="datetime-local"
                  className={cn(FIELD, "w-auto")}
                  value={slot.end}
                  aria-label={t("form.slotEnd")}
                  onChange={(event) =>
                    setSlots(slots.map((one, at) => (at === index ? { ...one, end: event.target.value } : one)))
                  }
                />
                <button
                  type="button"
                  className={GHOST_BUTTON_SM}
                  onClick={() => setSlots(slots.filter((_, at) => at !== index))}
                >
                  {t("form.removeSlot")}
                </button>
              </div>
            ))}
            <button type="button" className={GHOST_BUTTON_SM} onClick={addSlot}>
              {t("form.addSlot")}
            </button>
            <p className={cn("text-xs", MUTED)}>{t("form.slotsHint")}</p>
          </div>
        </div>
      )}

      <label className="block">
        <span className={LABEL}>{t("form.title")}</span>
        <input
          className={FIELD}
          required
          maxLength={120}
          value={shownTitle}
          onChange={(event) => {
            setTitle(event.target.value);
            setTitleTouched(true);
          }}
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-3">
        {!slotted && (
          <label className="block">
            <span className={LABEL}>{t("form.target", { unit: unitLabel })}</span>
            <input
              className={FIELD}
              inputMode="decimal"
              required={kind === "collect"}
              value={target}
              placeholder={kind === "collect" ? "10" : "1"}
              onChange={(event) => setTarget(event.target.value)}
            />
          </label>
        )}
        {mode === "team" && (
          <>
            <label className="block">
              <span className={LABEL}>{t("form.perPlayerCap")}</span>
              <input
                className={FIELD}
                inputMode="decimal"
                value={perPlayerCap}
                placeholder={t("form.none")}
                onChange={(event) => setPerPlayerCap(event.target.value)}
              />
            </label>
            <label className="block">
              <span className={LABEL}>{t("form.maxParticipants")}</span>
              <input
                className={FIELD}
                inputMode="numeric"
                value={maxParticipants}
                placeholder={t("form.none")}
                onChange={(event) => setMaxParticipants(event.target.value)}
              />
            </label>
          </>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={LABEL}>{t("fields.reward")}</span>
          <select className={FIELD} value={rewardKind} onChange={(event) => setRewardKind(event.target.value)}>
            {(["none", "perUnit", "pool", "text"] as const).map((value) => (
              <option key={value} value={value}>
                {t(`form.rewardKind.${value}`)}
              </option>
            ))}
          </select>
        </label>
        {(rewardKind === "perUnit" || rewardKind === "pool") && (
          <label className="block">
            <span className={LABEL}>
              {rewardKind === "perUnit" ? t("form.rewardPerUnit", { unit: unitLabel }) : t("form.rewardPool")}
            </span>
            <input
              className={FIELD}
              inputMode="numeric"
              required
              value={rewardAmount}
              onChange={(event) => setRewardAmount(event.target.value)}
            />
          </label>
        )}
        {rewardKind === "text" && (
          <label className="block">
            <span className={LABEL}>{t("form.rewardText")}</span>
            <input
              className={FIELD}
              required
              maxLength={200}
              value={rewardText}
              onChange={(event) => setRewardText(event.target.value)}
            />
          </label>
        )}
        <label className="block">
          <span className={LABEL}>{t("form.merit", { unit: unitLabel })}</span>
          <input
            className={FIELD}
            inputMode="decimal"
            value={shownMerit}
            onChange={(event) => {
              setMerit(event.target.value);
              setMeritTouched(true);
            }}
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={LABEL}>{t("fields.receiver")}</span>
          <select className={FIELD} value={receiverId} onChange={(event) => setReceiverId(event.target.value)}>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>{t("form.recurrence")}</span>
          <select className={FIELD} value={period} onChange={(event) => setPeriod(event.target.value)}>
            <option value="">{t("form.once")}</option>
            {RECURRENCE_DAYS.map((days) => (
              <option key={days} value={days}>
                {t("recurring", { days })}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>{period ? t("form.firstRenewal") : t("fields.due")}</span>
          <input
            type="datetime-local"
            className={FIELD}
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
          />
        </label>
      </div>
      {period && (
        <label className="flex items-start gap-2 text-sm text-nexus-bright">
          <input
            type="checkbox"
            checked={carryOver}
            onChange={(event) => setCarryOver(event.target.checked)}
            className="mt-1 accent-[#F5C46B]"
          />
          {t("form.carryOver")}
        </label>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {kind !== "patrol" && (
          <label className="block">
            <span className={LABEL}>{t("form.release")}</span>
            <select
              className={FIELD}
              value={releaseAfterDays}
              onChange={(event) => setReleaseAfterDays(event.target.value)}
            >
              {RELEASE_AFTER_DAYS.map((days) => (
                <option key={days} value={days}>
                  {days === 0 ? t("form.releaseNever") : t("form.releaseDays", { days })}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-nexus-bright">
          <input
            type="checkbox"
            checked={priority}
            onChange={(event) => setPriority(event.target.checked)}
            className="accent-[#F5C46B]"
          />
          {t("form.priority")}
        </label>
      </div>

      <label className="block">
        <span className={LABEL}>{t("form.note")}</span>
        <textarea
          className={cn(FIELD, "h-28 py-2")}
          maxLength={2000}
          value={note}
          placeholder={t("form.notePlaceholder")}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>

      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={JOB_BUTTON} disabled={busy}>
          {editing ? t("form.save") : t("form.publish")}
        </button>
        <button type="button" className={GHOST_BUTTON} onClick={() => router.back()}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
