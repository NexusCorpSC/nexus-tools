"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { PhotoIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isItemTooltip, type TooltipLot } from "@/lib/item-tooltip";
import { readItemTooltipCapture } from "@/lib/work-order-ocr";

type Capture = {
  key: number;
  preview: string;
  status: "waiting" | "reading" | "done" | "nothing" | "error";
  progress: number;
  /** What was read, to name it under the thumbnail. */
  summary?: string;
};

/** Thumbnails kept on screen: the last captures, enough to check against. */
const KEPT = 8;

/**
 * Screenshots of in-game item tooltips, pasted (Ctrl+V anywhere on the page),
 * dropped or picked, read by OCR one after another: each object read becomes
 * a row of the quick-add table, to check before anything is added — the same
 * principle as a refinery work order read from its capture.
 */
export function TooltipCapture({
  onLots,
}: {
  /** The lots one capture gave, in the order read. */
  onLots: (lots: TooltipLot[]) => void;
}) {
  const t = useTranslations("Inventory");
  const [captures, setCaptures] = useState<Capture[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextKey = useRef(0);
  // One OCR run at a time: several workers at once would only slow each
  // other down, and the rows must land in the order the captures came.
  const queue = useRef(Promise.resolve());
  const onLotsRef = useRef(onLots);
  useEffect(() => {
    onLotsRef.current = onLots;
  }, [onLots]);

  const update = (key: number, patch: Partial<Capture>) =>
    setCaptures((prev) =>
      prev.map((capture) =>
        capture.key === key ? { ...capture, ...patch } : capture,
      ),
    );

  const read = useCallback((files: File[]) => {
    for (const file of files) {
      if (!file.type.startsWith("image/")) continue;
      const key = nextKey.current++;
      const preview = URL.createObjectURL(file);
      setCaptures((prev) => {
        const next = [
          ...prev,
          { key, preview, status: "waiting" as const, progress: 0 },
        ];
        for (const dropped of next.slice(0, -KEPT)) {
          URL.revokeObjectURL(dropped.preview);
        }
        return next.slice(-KEPT);
      });

      queue.current = queue.current.then(async () => {
        update(key, { status: "reading" });
        try {
          const result = await readItemTooltipCapture(file, (progress) =>
            update(key, { progress }),
          );
          if (!isItemTooltip(result)) {
            update(key, { status: "nothing" });
            return;
          }
          onLotsRef.current(result.lots);
          update(key, {
            status: "done",
            summary: result.lots.map((lot) => lot.name || "?").join(", "),
          });
        } catch (cause) {
          console.error(cause);
          update(key, { status: "error" });
        }
      });
    }
  }, []);

  // Ctrl+V of a screenshot anywhere on the page: how a capture usually
  // arrives. A paste of text is left to the table.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.items ?? [])]
        .filter((item) => item.type.startsWith("image/"))
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null);
      if (files.length > 0) {
        event.preventDefault();
        read(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [read]);

  // The thumbnails' blobs, freed with the page.
  const capturesRef = useRef(captures);
  useEffect(() => {
    capturesRef.current = captures;
  }, [captures]);
  useEffect(
    () => () => {
      for (const capture of capturesRef.current) {
        URL.revokeObjectURL(capture.preview);
      }
    },
    [],
  );

  return (
    <div
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        read([...event.dataTransfer.files]);
      }}
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-dashed border-nexus-accent/30 bg-nexus-shade-26 px-4 py-3"
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        onChange={(event) => {
          read([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      <PhotoIcon className="size-5 shrink-0 text-nexus-accent" />
      <div className="min-w-64 flex-1">
        <p className="text-sm font-medium text-nexus-tint-95">
          {t("tooltipCaptureTitle")}
        </p>
        <p className="text-xs text-nexus-dim">{t("tooltipCaptureHint")}</p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => inputRef.current?.click()}
      >
        {t("tooltipCaptureChoose")}
      </Button>

      {captures.length > 0 && (
        <ul className="flex w-full flex-wrap gap-2">
          {captures.map((capture) => (
            <li
              key={capture.key}
              className={cn(
                "relative w-36 overflow-hidden rounded-md border bg-nexus-bg",
                capture.status === "done" && "border-emerald-400/40",
                (capture.status === "nothing" || capture.status === "error") &&
                  "border-red-400/40",
                (capture.status === "waiting" ||
                  capture.status === "reading") &&
                  "border-nexus-accent/20",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- local blob */}
              <img
                src={capture.preview}
                alt=""
                className="h-16 w-full object-cover object-left-top"
              />
              <p
                className={cn(
                  "truncate px-2 py-1 text-[11px]",
                  capture.status === "done"
                    ? "text-emerald-300"
                    : capture.status === "nothing" || capture.status === "error"
                      ? "text-red-300"
                      : "text-nexus-dim",
                )}
                title={capture.summary}
              >
                {capture.status === "waiting" && t("tooltipCaptureWaiting")}
                {capture.status === "reading" &&
                  t("tooltipCaptureReading", { progress: capture.progress })}
                {capture.status === "done" && capture.summary}
                {capture.status === "nothing" && t("tooltipCaptureNothing")}
                {capture.status === "error" && t("tooltipCaptureError")}
              </p>
              <button
                type="button"
                onClick={() =>
                  setCaptures((prev) => {
                    URL.revokeObjectURL(capture.preview);
                    return prev.filter((other) => other.key !== capture.key);
                  })
                }
                aria-label={t("tooltipCaptureDismiss")}
                className="absolute top-1 right-1 inline-flex size-5 items-center justify-center rounded bg-black/60 text-nexus-fg hover:text-red-300"
              >
                <XMarkIcon className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
