import Link from "next/link";
import { ArrowUpRightIcon } from "@heroicons/react/24/outline";

interface ToolCardProps {
  href: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  tag?: string;
}

export default function ToolCard({
  href,
  icon,
  title,
  description,
  tag,
}: ToolCardProps) {
  return (
    <Link
      href={href}
      className="season-card group relative flex h-full flex-col overflow-hidden rounded-2xl border border-nexus-accent/15 bg-nexus-panel/50 p-6 backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:border-nexus-accent/40 hover:bg-nexus-panel/80 hover:shadow-xl hover:shadow-nexus-accent/5"
    >
      <div className="pointer-events-none absolute -top-24 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full bg-nexus-accent/10 opacity-0 blur-3xl transition-opacity duration-500 group-hover:opacity-100" />

      <div className="relative flex items-start justify-between gap-3">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-nexus-accent/20 bg-nexus-accent/10 transition-colors duration-300 group-hover:border-nexus-accent/40 group-hover:bg-nexus-accent/20">
          {icon}
        </span>
        {tag ? (
          <span className="rounded-full border border-nexus-accent/20 bg-nexus-accent/5 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-nexus-accent/80">
            {tag}
          </span>
        ) : null}
      </div>

      <p className="relative mt-5 flex items-center gap-1.5 text-base font-semibold tracking-tight text-nexus-fg transition-colors group-hover:text-white">
        {title}
        <ArrowUpRightIcon className="h-4 w-4 -translate-x-1 opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100" />
      </p>
      <p className="relative mt-2 text-sm leading-6 text-nexus-accent/75">
        {description}
      </p>
    </Link>
  );
}
