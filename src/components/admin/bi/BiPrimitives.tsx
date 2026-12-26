import type { ReactNode } from "react";

export const BI_COLORS = {
  espresso: "#3B2618",
  clay: "#B86B35",
  amber: "#D48C46",
  sage: "#6E8565",
  slate: "#5C6F7E",
  rust: "#B24C4C",
  sand: "#C8B39A",
  cream: "#F8F3EC",
};

export const BI_PALETTE = [
  BI_COLORS.clay,
  BI_COLORS.espresso,
  BI_COLORS.sage,
  BI_COLORS.amber,
  BI_COLORS.slate,
  BI_COLORS.rust,
  BI_COLORS.sand,
];

export function KpiCard({
  label,
  value,
  sublabel,
  tone = "default",
}: {
  label: string;
  value: string;
  sublabel?: string;
  tone?: "default" | "positive" | "warning" | "accent";
}) {
  const accentClass =
    tone === "positive"
      ? "border-l-4 border-l-emerald-600"
      : tone === "warning"
      ? "border-l-4 border-l-amber-600"
      : tone === "accent"
      ? "border-l-4 border-l-accent"
      : "border-l-4 border-l-primary/50";

  return (
    <div className={`rounded-xl border border-border bg-card p-4 shadow-xs ${accentClass}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="mt-1.5 font-display text-2xl font-bold tracking-tight text-foreground">
        {value}
      </p>
      {sublabel && <p className="mt-1 text-xs text-muted-foreground">{sublabel}</p>}
    </div>
  );
}

export function ChartCard({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-xl border border-border bg-card p-4 sm:p-5 shadow-xs ${className}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold text-foreground">{title}</h3>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}
