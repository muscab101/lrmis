import { ChevronDown, SlidersHorizontal } from "lucide-react";

/**
 * The one "Filter" button of a list: the choices (status, place, dates …) stay folded away until asked for, so the
 * page shows a search box, this button and the table. A dot on the button says a filter is in use.
 * Put it inside the list's search form; the fields inside are sent with the form even while it is closed.
 */
export function FilterMenu({
  label,
  active,
  children,
}: {
  label: string;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="relative">
      <summary className="bg-field hover:border-foreground/30 inline-flex h-10 cursor-pointer list-none items-center gap-1.5 rounded-md border px-3 text-sm font-medium select-none [&::-webkit-details-marker]:hidden">
        <SlidersHorizontal className="size-4" aria-hidden />
        {label}
        {active && <span className="bg-primary size-1.5 rounded-full" aria-hidden />}
        <ChevronDown className="text-muted-foreground size-4" aria-hidden />
      </summary>
      <div className="bg-popover absolute start-0 z-20 mt-2 grid w-[min(22rem,calc(100vw-3rem))] gap-3 rounded-lg border p-4 shadow-sm">
        {children}
      </div>
    </details>
  );
}

/** One labelled choice inside the Filter menu. */
export function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-muted-foreground text-xs">{label}</span>
      {children}
    </label>
  );
}
