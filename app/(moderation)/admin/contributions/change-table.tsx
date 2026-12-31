"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import type {
  ConfirmProposal,
  Contribution,
  ContributionChange,
} from "@/types/contributions";

/** Le nom lisible d'un champ, « vehicle.speedMax » compris. */
export function useFieldLabel() {
  const t = useTranslations("Contributions.fields");
  return (field: string) => {
    if (field === "*") return t("whole");
    const [head, ...rest] = field.split(".");
    const label = t.has(head) ? t(head) : head;
    return rest.length > 0 ? `${label} · ${rest.join(".")}` : label;
  };
}

/** Champ / Avant / Proposé : ce que la relecture compare. */
export function ChangeTable({
  changes,
  beforeLabel,
  afterLabel,
}: {
  changes: ContributionChange[];
  beforeLabel?: string;
  afterLabel?: string;
}) {
  const t = useTranslations("Contributions.Admin");
  const label = useFieldLabel();

  return (
    <div className="overflow-x-auto rounded-lg border border-nexus-accent/12">
      <table className="w-full min-w-[480px] text-left text-xs">
        <thead className="bg-nexus-shade-22 text-nexus-accent/80">
          <tr>
            <th className="w-40 px-3 py-1.5 font-medium">{t("diffField")}</th>
            <th className="px-3 py-1.5 font-medium">
              {beforeLabel ?? t("diffBefore")}
            </th>
            <th className="px-3 py-1.5 font-medium">
              {afterLabel ?? t("diffAfter")}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-nexus-accent/8">
          {changes.map((change) => (
            <tr key={change.field} className="align-top">
              <td className="px-3 py-1.5 text-nexus-accent/80">
                {label(change.field)}
              </td>
              <td className="whitespace-pre-line break-words px-3 py-1.5 text-red-200/80">
                {change.before ?? <span className="text-nexus-accent/75">—</span>}
              </td>
              <td className="whitespace-pre-line break-words px-3 py-1.5 text-emerald-200">
                {change.after ?? <span className="text-nexus-accent/75">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Ce qu'une contribution propose, quelle qu'en soit la nature : images, plan, champs. */
export function ContributionBody({
  contribution,
  media = [],
}: {
  contribution: Contribution;
  media?: { id: string; url: string; caption?: string }[];
}) {
  const t = useTranslations("Contributions.Admin");
  const tConfirm = useTranslations("Contributions.Confirm");
  const confirm =
    contribution.kind === "confirm"
      ? (contribution.proposal as ConfirmProposal | undefined)
      : undefined;

  return (
    <div className="space-y-2">
      {confirm && (
        <p className="text-xs text-nexus-bright">
          {tConfirm(`${confirm.subject}.title`)}
          {" · "}
          <span
            className={confirm.accurate ? "text-emerald-200" : "text-[#F7D2AE]"}
          >
            {confirm.accurate
              ? tConfirm("accurate")
              : tConfirm(`${confirm.subject}.outdated`)}
          </span>
          {confirm.comment && <> · « {confirm.comment} »</>}
        </p>
      )}
      {media.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {media.map((image) => (
            <a
              key={image.id}
              href={image.url}
              target="_blank"
              rel="noreferrer"
              title={image.caption}
              className="relative block h-14 w-24 overflow-hidden rounded-md border border-nexus-accent/20"
            >
              <Image
                src={image.url}
                alt={image.caption ?? ""}
                fill
                sizes="96px"
                className="object-cover"
              />
            </a>
          ))}
        </div>
      )}
      {contribution.preview && (
        <a
          href={contribution.preview.url}
          target="_blank"
          rel="noreferrer"
          className="relative block h-40 w-64 overflow-hidden rounded-md border border-nexus-accent/20 bg-black/30"
        >
          <Image
            src={contribution.preview.url}
            alt=""
            fill
            sizes="256px"
            className="object-contain"
          />
        </a>
      )}
      {contribution.changes && contribution.changes.length > 0 && (
        <ChangeTable changes={contribution.changes} />
      )}
      {contribution.source && (
        <p className="break-words text-xs text-nexus-accent/80">
          {t("source")}{" "}
          {/^https?:\/\//.test(contribution.source) ? (
            <a
              href={contribution.source}
              target="_blank"
              rel="noreferrer nofollow"
              className="text-nexus-bright underline"
            >
              {contribution.source}
            </a>
          ) : (
            <span className="text-nexus-bright">{contribution.source}</span>
          )}
        </p>
      )}
    </div>
  );
}
