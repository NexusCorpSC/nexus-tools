import Link from "next/link";

interface NexusLinkButtonProps {
  href: string;
  children: React.ReactNode;
  variant?: "primary" | "ghost";
  className?: string;
}

export default function LinkButton({
  href,
  children,
  variant = "primary",
  className,
}: NexusLinkButtonProps) {
  const base = "rounded-lg px-6 py-3 text-sm font-semibold transition-colors";

  const variants = {
    primary:
      "bg-nexus-accent text-nexus-bg shadow-lg shadow-nexus-accent/20 hover:bg-nexus-bright",
    ghost:
      "border border-nexus-accent/30 bg-nexus-accent/10 text-nexus-fg hover:bg-nexus-accent/20 backdrop-blur-sm",
  };

  return (
    <Link href={href} className={`${base} ${variants[variant]} ${className ?? ""}`}>
      {children}
    </Link>
  );
}
