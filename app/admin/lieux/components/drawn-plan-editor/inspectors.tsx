"use client";

import { useTranslations } from "next-intl";
import { TrashIcon } from "@heroicons/react/24/outline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  PLACE_SERVICE_GLYPHS,
  PLAN_GLYPHS,
  type PlanGlyph,
} from "@/lib/plan-symbols";
import {
  DOOR_KINDS,
  type DoorKind,
  type DrawnPlacePlan,
  PLACE_SERVICES,
  type PlacePlanMarker,
  type PlanDoor,
  type PlanRoom,
  ROOM_FILLS,
  ROOM_KINDS,
  type RoomKind,
} from "@/types/places";
import { SNAP_DEG, wrapDegrees } from "./use-plan-draft";
import { fillStyle, metres } from "./measures";

/* ------------------------------------------------------------------ */
/* Les trois visages de l'inspecteur                                   */
/* ------------------------------------------------------------------ */

/**
 * Le réglage d'orientation, commun à une pièce et à une porte.
 *
 * Une porte accrochée à un mur en biais en prend l'angle toute seule ; ce champ
 * est là pour la reprendre quand l'accrochage a visé le mauvais mur, ou quand on
 * veut une porte que rien ne porte.
 */
function OrientationField({
  rot,
  readOnly,
  onChange,
}: {
  rot: number;
  readOnly: boolean;
  onChange: (rot: number) => void;
}) {
  const t = useTranslations("Places");

  return (
    <div className="space-y-1.5">
      <Label>{t("Admin.orientation")}</Label>
      <div className="grid grid-cols-[auto_1fr_auto] gap-1.5">
        <Button
          variant="outline"
          size="sm"
          disabled={readOnly}
          onClick={() => onChange(wrapDegrees(rot - SNAP_DEG))}
        >
          −{SNAP_DEG}°
        </Button>
        <div className="flex h-8 items-center justify-center rounded-md border border-input bg-input/30 font-mono text-xs">
          {rot}°
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={readOnly}
          onClick={() => onChange(wrapDegrees(rot + SNAP_DEG))}
        >
          +{SNAP_DEG}°
        </Button>
      </div>
      <div className="flex flex-wrap gap-1">
        {[0, 15, 30, 45, 90].map((angle) => (
          <button
            key={angle}
            type="button"
            disabled={readOnly}
            onClick={() => onChange(angle)}
            className={`h-6 rounded border px-2 text-[11px] ${rot === angle ? "border-nexus-accent/45 bg-white/10 text-foreground" : "border-nexus-accent/15 text-muted-foreground"}`}
          >
            {angle}°
          </button>
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground">
        {t("Admin.orientationHint")}
      </p>
    </div>
  );
}

/**
 * Une porte : sa nature, et son angle.
 *
 * Il n'y en avait aucun. La sélection d'une porte existait déjà mais n'ouvrait
 * rien, donc ni sa nature — simple, double, sas — ni son orientation n'étaient
 * modifiables une fois posée.
 */
export function DoorInspector({
  door,
  readOnly,
  onPatch,
  onDelete,
}: {
  door: PlanDoor;
  readOnly: boolean;
  onPatch: (patch: Partial<PlanDoor>) => void;
  onDelete: () => void;
}) {
  const t = useTranslations("Places");

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-nexus-primary">
        {t("Admin.doorTitle")}
      </p>

      <div className="space-y-1.5">
        <Label htmlFor="door-kind">{t("Admin.doorKind")}</Label>
        <select
          id="door-kind"
          value={door.kind}
          disabled={readOnly}
          onChange={(event) =>
            onPatch({ kind: event.target.value as DoorKind })
          }
          className="h-8 w-full rounded-md border border-input bg-input/30 px-2 text-sm"
        >
          {DOOR_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`Admin.doorKinds.${kind}`)}
            </option>
          ))}
        </select>
      </div>

      <OrientationField
        rot={door.rot}
        readOnly={readOnly}
        onChange={(rot) => onPatch({ rot })}
      />

      {!readOnly && (
        <Button
          variant="outline"
          size="sm"
          className="w-full text-red-400"
          onClick={onDelete}
        >
          <TrashIcon className="size-4" />
          {t("Admin.doorDelete")}
        </Button>
      )}
    </div>
  );
}

export function RoomInspector({
  room,
  readOnly,
  onPatch,
  onDelete,
}: {
  room: PlanRoom;
  readOnly: boolean;
  onPatch: (patch: Partial<PlanRoom>) => void;
  onDelete: () => void;
}) {
  const t = useTranslations("Places");

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-nexus-primary">
        {t("Admin.roomTitle")}
      </p>

      <div className="space-y-1.5">
        <Label htmlFor="room-name">{t("Admin.roomName")}</Label>
        <Input
          id="room-name"
          value={room.name}
          disabled={readOnly}
          onChange={(event) => onPatch({ name: event.target.value })}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="room-kind">{t("Admin.roomKind")}</Label>
        <select
          id="room-kind"
          value={room.kind}
          disabled={readOnly}
          onChange={(event) =>
            onPatch({ kind: event.target.value as RoomKind })
          }
          className="h-9 w-full rounded-md border border-input bg-input/30 px-2 text-sm"
        >
          {ROOM_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`Admin.roomKinds.${kind}`)}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <Label>{t("Admin.roomFill")}</Label>
        <div className="flex gap-1.5">
          {ROOM_FILLS.map((fill) => {
            const paint = fillStyle(fill);
            return (
              <button
                key={fill}
                type="button"
                aria-label={t(`Admin.roomFills.${fill}`)}
                title={t(`Admin.roomFills.${fill}`)}
                aria-pressed={room.fill === fill}
                disabled={readOnly}
                onClick={() => onPatch({ fill })}
                className={`size-8 rounded-md border-2 ${room.fill === fill ? "ring-2 ring-ring" : ""}`}
                style={{
                  background: paint.background,
                  borderColor: paint.border,
                }}
              />
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label>{t("Admin.roomSize")}</Label>
        <div className="grid grid-cols-4 gap-1.5">
          {(["x", "y", "w", "h"] as const).map((axis) => (
            <label key={axis} className="block">
              <span className="sr-only">{axis}</span>
              <Input
                inputMode="decimal"
                disabled={readOnly || !!room.points?.length}
                className="h-8 px-1.5 text-center font-mono text-[11px]"
                value={metres(room[axis])}
                onChange={(event) => {
                  const parsed = Number(event.target.value.replace(",", "."));
                  if (Number.isFinite(parsed)) {
                    onPatch({
                      [axis]: Math.round(parsed * 100),
                    } as Partial<PlanRoom>);
                  }
                }}
              />
            </label>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground">
          {room.points?.length
            ? t("Admin.roomFreeHint")
            : t("Admin.roomSizeHint")}
        </p>
      </div>

      <OrientationField
        rot={room.rot}
        readOnly={readOnly}
        onChange={(rot) => onPatch({ rot })}
      />

      <div className="flex items-center justify-between text-sm">
        <span>{t("Admin.roomLabelShown")}</span>
        <input
          type="checkbox"
          checked={room.label}
          disabled={readOnly}
          onChange={(event) => onPatch({ label: event.target.checked })}
          className="size-4 accent-nexus-tint-89"
        />
      </div>

      <div className="flex items-center justify-between text-sm">
        <span>{t("Admin.roomStair")}</span>
        <select
          value={room.stair ?? ""}
          disabled={readOnly}
          onChange={(event) =>
            onPatch({
              stair: (event.target.value || undefined) as PlanRoom["stair"],
            })
          }
          className="h-8 rounded-md border border-input bg-input/30 px-2 text-sm"
        >
          <option value="">{t("Admin.roomStairNone")}</option>
          <option value="up">{t("Admin.roomStairUp")}</option>
          <option value="down">{t("Admin.roomStairDown")}</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="room-note">{t("Admin.roomNote")}</Label>
        <Input
          id="room-note"
          value={room.note ?? ""}
          disabled={readOnly}
          onChange={(event) => onPatch({ note: event.target.value })}
        />
      </div>

      {!readOnly && (
        <Button
          variant="outline"
          size="sm"
          className="w-full text-red-400"
          onClick={onDelete}
        >
          <TrashIcon className="size-4" />
          {t("Admin.roomDelete")}
        </Button>
      )}
    </div>
  );
}

type MarkerKind = "service" | "glyph";

/**
 * Les symboles qu'un repère peut porter quand il ne désigne pas un service.
 *
 * Tous les glyphes du plan n'ont pas leur place ici : une porte ou un escalier
 * se dessinent, ils ne se piquent pas sur une carte. Ceux-ci marquent ce qu'on
 * vient chercher dans un lieu, et ce qui s'y oppose.
 */
const MARKER_GLYPHS = [
  "crate",
  "container",
  "locker",
  "terminal",
  "key",
  "objective",
  "supply",
  "deposit",
  "wreck",
  "care",
  "spawn",
  "exit",
  "ladder",
  "lift",
  "camera",
  "turret",
  "breaker",
  "lockedDoor",
  "listening",
  "hazard",
] as const satisfies readonly PlanGlyph[];

/** Une grille de symboles cliquables, celle de la maquette. */
function SymbolGrid({
  entries,
  readOnly,
}: {
  entries: {
    key: string;
    d: string;
    title: string;
    on: boolean;
    pick: () => void;
  }[];
  readOnly: boolean;
}) {
  return (
    <div className="grid grid-cols-6 gap-1">
      {entries.map((entry) => (
        <button
          key={entry.key}
          type="button"
          title={entry.title}
          aria-label={entry.title}
          aria-pressed={entry.on}
          disabled={readOnly}
          onClick={entry.pick}
          className={`flex aspect-square items-center justify-center rounded border transition-colors disabled:opacity-40 ${
            entry.on
              ? "border-nexus-accent/50 bg-white/10 text-foreground"
              : "border-nexus-accent/15 text-muted-foreground hover:bg-accent"
          }`}
        >
          <svg
            viewBox="0 0 24 24"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={entry.d} />
          </svg>
        </button>
      ))}
    </div>
  );
}

export function MarkerInspector({
  marker,
  readOnly,
  onPatch,
  onDelete,
}: {
  marker: PlacePlanMarker;
  readOnly: boolean;
  onPatch: (patch: Partial<PlacePlanMarker>) => void;
  onDelete: () => void;
}) {
  const t = useTranslations("Places");
  const kind: MarkerKind = marker.glyph ? "glyph" : "service";

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-nexus-primary">
        {t("Admin.markerTitle")}
      </p>

      {/*
        Ce que le repère désigne. Il n'y avait pas de choix du tout : tout
        repère naissait « terminal vaisseaux » et le restait.
      */}
      <div className="flex gap-1 rounded-md border border-input p-0.5">
        {(["service", "glyph"] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            aria-pressed={kind === entry}
            disabled={readOnly}
            onClick={() =>
              onPatch(
                entry === "service"
                  ? { service: "asop", glyph: undefined }
                  : { service: undefined, glyph: "crate" },
              )
            }
            className={`h-7 flex-1 rounded text-[11px] font-medium transition-colors ${
              kind === entry
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent"
            }`}
          >
            {t(`Admin.markerKind.${entry}`)}
          </button>
        ))}
      </div>

      <SymbolGrid
        readOnly={readOnly}
        entries={
          kind === "service"
            ? PLACE_SERVICES.map((service) => ({
                key: service,
                d: PLACE_SERVICE_GLYPHS[service],
                title: t(`services.${service}`),
                on: marker.service === service,
                pick: () => onPatch({ service, glyph: undefined }),
              }))
            : MARKER_GLYPHS.map((name) => ({
                key: name,
                d: PLAN_GLYPHS[name],
                title: t(`Admin.glyphs.${name}`),
                on: marker.glyph === name,
                pick: () => onPatch({ glyph: name, service: undefined }),
              }))
        }
      />

      <div className="space-y-1.5">
        <Label htmlFor="marker-label">{t("Admin.markerLabel")}</Label>
        <Input
          id="marker-label"
          value={marker.label ?? ""}
          disabled={readOnly}
          onChange={(event) => onPatch({ label: event.target.value })}
        />
      </div>
      <p className="text-[10px] text-muted-foreground">
        {t("Admin.markerLabelHint")}
      </p>
      <p className="font-mono text-[11px] text-muted-foreground">
        {marker.x.toFixed(3)} · {marker.y.toFixed(3)}
      </p>
      {!readOnly && (
        <Button
          variant="outline"
          size="sm"
          className="w-full text-red-400"
          onClick={onDelete}
        >
          <TrashIcon className="size-4" />
          {t("Admin.markerDelete")}
        </Button>
      )}
    </div>
  );
}

export function PlanInspector({
  plan,
  levelName,
  readOnly,
  onPatch,
  onRenameLevel,
}: {
  plan: DrawnPlacePlan;
  levelName: string;
  readOnly: boolean;
  onPatch: (patch: Partial<DrawnPlacePlan>) => void;
  onRenameLevel: (name: string) => void;
}) {
  const t = useTranslations("Places");
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-nexus-primary">
        {t("Admin.planSettings")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("Admin.nothingSelected")}
      </p>

      <div className="space-y-1.5">
        <Label htmlFor="plan-name-drawn">{t("Admin.planName")}</Label>
        <Input
          id="plan-name-drawn"
          value={plan.name}
          disabled={readOnly}
          onChange={(event) => onPatch({ name: event.target.value })}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="level-name">{t("Admin.levelName")}</Label>
        <Input
          id="level-name"
          value={levelName}
          disabled={readOnly}
          onChange={(event) => onRenameLevel(event.target.value)}
        />
      </div>

      <div className="space-y-1.5">
        <Label>{t("Admin.planExtent")}</Label>
        <div className="grid grid-cols-2 gap-1.5">
          {(["widthCm", "heightCm"] as const).map((axis) => (
            <Input
              key={axis}
              inputMode="decimal"
              disabled={readOnly}
              className="h-8 text-center font-mono text-[11px]"
              value={metres(plan[axis])}
              onChange={(event) => {
                const parsed = Number(event.target.value.replace(",", "."));
                if (Number.isFinite(parsed) && parsed > 0) {
                  onPatch({
                    [axis]: Math.round(parsed * 100),
                  } as Partial<DrawnPlacePlan>);
                }
              }}
            />
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground">
          {t("Admin.planExtentHint")}
        </p>
      </div>
    </div>
  );
}
