import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between",
        className
      )}
    >
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">{title}</h2>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-zinc-500">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  accent = false,
  className,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  icon?: React.ReactNode;
  accent?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "card relative overflow-hidden p-5 transition-colors",
        accent && "border-accent-500/25",
        className
      )}
    >
      {accent && (
        <div
          aria-hidden
          className="glow glow-red -right-6 -top-6 h-24 w-24 opacity-50"
          style={{ filter: "blur(30px)" }}
        />
      )}
      <div className="relative flex items-center justify-between gap-3">
        <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-zinc-600">
          {label}
        </p>
        {icon && (
          <span
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-lg",
              accent ? "bg-accent-500/12 text-accent-400" : "bg-white/[0.05] text-zinc-500"
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <p className="relative mt-3 text-2xl font-semibold tracking-tight text-white">{value}</p>
      {sub && <div className="relative mt-1.5 text-[12.5px] text-zinc-500">{sub}</div>}
    </div>
  );
}

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("card", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
        <div>
          <h3 className="text-[15px] font-semibold tracking-tight text-zinc-100">{title}</h3>
          {description && <p className="mt-1 text-[13px] text-zinc-500">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="px-5 pb-5 pt-4">{children}</div>
    </section>
  );
}
