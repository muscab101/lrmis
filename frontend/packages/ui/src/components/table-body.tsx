"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import * as React from "react";
import { flushSync } from "react-dom";
import { cn } from "../lib/cn";
import { ROW_CHOICES, TABLE_ROWS, zebraRows } from "../lib/table";
import { Button } from "./button";
import { NativeSelect } from "./form-controls";

export interface TablePagerLabels {
  previous: string;
  next: string;
  rows: string;
  pageOf: (page: number, pages: number) => string;
}

interface TablePaging {
  labels: TablePagerLabels;
  /** Rows a table shows at a time. */
  rows: number;
  /** Another number chosen; without it the choice isn't offered. */
  onRows?: (rows: number) => void;
}

const Paging = React.createContext<TablePaging>({
  labels: { previous: "Previous", next: "Next", rows: "Rows", pageOf: (page, pages) => `Page ${page} of ${pages}` },
  rows: TABLE_ROWS,
});

/** The words of the pager in the page's language, and how many rows this person wants. */
export function TablePagerProvider({ labels, rows = TABLE_ROWS, onRows, children }: Omit<TablePaging, "rows"> & { rows?: number; children: React.ReactNode }) {
  return <Paging.Provider value={{ labels, rows, onRows }}>{children}</Paging.Provider>;
}

/** "Rows 15 / 20 / 50 / 100": one choice for every table. `bar`: in the page's filter bar, so its tables don't repeat it. */
export function RowsSelect({ className, bar }: { className?: string; bar?: boolean }) {
  const { labels, rows, onRows } = React.useContext(Paging);
  if (!onRows) return null;
  return (
    <label data-rows-bar={bar ? "" : undefined} className={cn("text-muted-foreground flex items-center gap-2 text-sm whitespace-nowrap", className)}>
      {labels.rows}
      <NativeSelect
        className={cn("text-foreground w-20", bar ? "h-10" : "h-8")}
        value={rows}
        onChange={(e) => {
          // Inside a filter form this is not a filter.
          e.stopPropagation();
          onRows(Number(e.target.value));
        }}
      >
        {ROW_CHOICES.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}

/**
 * A table shows 15 rows (or as many as the person chose), then Previous and Next. Lists the server already pages have
 * their own pager: `paged={false}`. `footer` rows (totals) stay on every page, and printing prints every row.
 */
export function TableBody({ className, children, footer, paged = true, ...props }: React.ComponentProps<"tbody"> & { footer?: React.ReactNode; paged?: boolean }) {
  const { labels, rows: size } = React.useContext(Paging);
  const rows = React.Children.toArray(children);
  const pages = paged ? Math.max(1, Math.ceil(rows.length / size)) : 1;
  const [chosen, setChosen] = React.useState(1);
  const [printing, setPrinting] = React.useState(false);
  const page = Math.min(chosen, pages);

  // Another filter, sort or search is another list: start it from the first page.
  const address = React.useRef<string | null>(null);
  React.useEffect(() => {
    const now = window.location.pathname + window.location.search;
    if (address.current !== null && address.current !== now) setChosen(1);
    address.current = now;
  }, [children]);

  React.useEffect(() => {
    if (pages < 2) return;
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, [pages]);

  return (
    <>
      <tbody data-long={!paged || rows.length > TABLE_ROWS ? "" : undefined} className={cn("[&_tr:last-child]:border-0", zebraRows, className)} {...props}>
        {pages < 2 || printing ? rows : rows.slice((page - 1) * size, page * size)}
        {footer}
      </tbody>
      {paged && rows.length > TABLE_ROWS && (
        <tfoot className="print:hidden">
          <tr className="border-t border-foreground/10">
            <td colSpan={100} className="p-3">
              {/* Both ends stay in view when a wide table is scrolled sideways. */}
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground sticky start-3 whitespace-nowrap" aria-live="polite">
                  {labels.pageOf(page, pages)}
                </span>
                <div className="sticky end-3 flex gap-2">
                  <Button type="button" variant="outline" size="sm" className="whitespace-nowrap" disabled={page <= 1} onClick={() => setChosen(page - 1)}>
                    <ChevronLeft className="rtl:rotate-180" aria-hidden />
                    {labels.previous}
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="whitespace-nowrap" disabled={page >= pages} onClick={() => setChosen(page + 1)}>
                    {labels.next}
                    <ChevronRight className="rtl:rotate-180" aria-hidden />
                  </Button>
                </div>
              </div>
            </td>
          </tr>
        </tfoot>
      )}
    </>
  );
}
