import { cn } from "@dhulka/ui/lib/cn";

/** Seven bars, the busiest day highlighted with its count. */
export function WeekdayBars({ values, labels }: { values: number[]; labels: string[] }) {
  const max = Math.max(...values, 0);
  const top = max > 0 ? values.indexOf(max) : -1;
  return (
    <div
      className="flex h-44 items-end gap-2"
      role="img"
      aria-label={labels.map((l, i) => `${l} ${values[i]}`).join(", ")}
    >
      {values.map((v, i) => (
        <div
          key={labels[i]}
          className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
        >
          {i === top && <span className="text-xs font-semibold tabular-nums">{v}</span>}
          <div
            className={cn(
              "w-full max-w-9 rounded-md transition-all",
              i === top ? "bg-primary" : "bg-muted",
            )}
            style={{ height: `${max ? Math.max(8, (v / max) * 100) : 8}%` }}
          />
          <span
            className={cn(
              "text-[11px]",
              i === top ? "text-foreground font-medium" : "text-muted-foreground",
            )}
          >
            {labels[i]}
          </span>
        </div>
      ))}
    </div>
  );
}

/** A half-circle of ticks filled up to `pct` (0–100). */
export function Gauge({
  pct,
  label,
  caption,
}: {
  pct: number | null;
  label: string;
  caption: string;
}) {
  const ticks = 30;
  const filled = pct === null ? 0 : Math.round((Math.min(100, Math.max(0, pct)) / 100) * ticks);
  return (
    <div className="mx-auto w-full max-w-64">
      <div className="relative">
        <svg
          viewBox="0 0 200 110"
          className="w-full"
          role="img"
          aria-label={`${label}: ${pct ?? "—"}%`}
        >
          {Array.from({ length: ticks }, (_, i) => {
            const a = Math.PI - (i / (ticks - 1)) * Math.PI;
            const r1 = 70;
            const r2 = 92;
            return (
              <line
                key={i}
                x1={100 + r1 * Math.cos(a)}
                y1={100 - r1 * Math.sin(a)}
                x2={100 + r2 * Math.cos(a)}
                y2={100 - r2 * Math.sin(a)}
                stroke={i < filled ? "var(--color-success)" : "var(--color-border)"}
                strokeWidth="6"
                strokeLinecap="round"
              />
            );
          })}
        </svg>
        {/* The figure sits inside the arc; the caption goes below it, clear of the ticks. */}
        <p className="absolute inset-x-0 bottom-[6%] text-center text-3xl font-semibold tabular-nums">
          {pct === null ? "—" : `${pct}%`}
        </p>
      </div>
      <p className="text-muted-foreground mt-2 text-center text-xs">{caption}</p>
    </div>
  );
}

/** One side of a PushBar: its name, the amount as written, and the number that sets how much of the line it takes. */
type PushSide = { label: string; value: string; amount: number };

/**
 * One straight line shared by two amounts: the left one green, the right one orange. They start half and half, then
 * the bigger one pushes the other back to its real share; two big round heads meet where they push. A side with money in it always stays visible.
 */
export function PushBar({ left, right }: { left: PushSide; right: PushSide }) {
  const a = Math.max(0, left.amount);
  const b = Math.max(0, right.amount);
  const total = a + b;
  const share = total > 0 ? (a / total) * 100 : 0;
  return (
    <div>
      <dl className="flex items-end justify-between gap-4">
        {[left, right].map((s, i) => (
          <div key={s.label} className={cn("min-w-0", i === 1 && "text-end")}>
            <dt className={cn("text-muted-foreground flex items-center gap-1.5 text-xs", i === 1 && "justify-end")}>
              <span className={cn("size-2 shrink-0 rounded-full", i === 0 ? "bg-success" : "bg-warning")} aria-hidden />
              {s.label}
            </dt>
            <dd className="text-base font-semibold tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>
      {total === 0 ? (
        <div className="bg-border mt-3 mb-1.5 h-2 rounded-full" aria-hidden />
      ) : (
        <div className="mt-1.5 flex h-5 items-center" aria-hidden>
          {a > 0 && (
            <span className="push-line flex min-w-7 items-center" style={{ flexBasis: `${share}%` }}>
              <span className={cn("bg-success h-2 flex-1 rounded-s-full", b === 0 && "rounded-e-full")} />
              {b > 0 && <span className="bg-success -ms-1 size-5 shrink-0 rounded-full" />}
            </span>
          )}
          {b > 0 && (
            <span className="flex min-w-7 flex-1 items-center">
              {a > 0 && <span className="bg-warning -me-1 size-5 shrink-0 rounded-full" />}
              <span className={cn("bg-warning h-2 flex-1 rounded-e-full", a === 0 && "rounded-s-full")} />
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Coloured bars that share 100 %: one per fee type, with its amount. */
export function SplitBars({
  items,
}: {
  items: { label: string; value: string; share: number; color: string }[];
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <p className="flex items-center gap-1.5 text-lg font-semibold tabular-nums">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: it.color }} />
            {it.value}
          </p>
          <p className="text-muted-foreground truncate text-xs">{it.label}</p>
          <div className="bg-muted mt-2 h-1.5 overflow-hidden rounded-full">
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.max(2, it.share)}%`, background: it.color }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
