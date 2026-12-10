import * as React from "react";
import { cn } from "../lib/cn";

export function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div className="relative w-full overflow-x-auto">
      <table className={cn("w-full caption-bottom text-sm tabular", className)} {...props} />
    </div>
  );
}
export function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead className={cn("bg-primary/[0.07] dark:bg-primary/[0.05] [&_tr]:border-b [&_tr]:border-foreground/10 [&_tr:hover]:bg-transparent", className)} {...props} />;
}
/** Glass stripes: rows alternate a see-through white and clear, so the page shows through like the rest of the site; the
 * hovered row turns a soft blue. Also for hand-built tables: put it on their <tbody>. */
export const zebraRows =
  "[&>tr:nth-child(odd)]:bg-white/40 [&>tr:nth-child(even)]:bg-transparent dark:[&>tr:nth-child(odd)]:bg-white/[0.012] [&>tr:hover]:bg-primary-soft/80 dark:[&>tr:hover]:bg-primary-soft";

export function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      className={cn(
        "[&_tr:last-child]:border-0",
        zebraRows,
        className,
      )}
      {...props}
    />
  );
}
export function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return <tr className={cn("border-b border-foreground/[0.07] transition-colors data-[state=selected]:bg-primary-soft", className)} {...props} />;
}
export function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      className={cn("label-caps h-10 px-3 text-start align-middle whitespace-nowrap text-foreground/75", className)}
      {...props}
    />
  );
}
export function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return <td className={cn("px-3 py-2.5 align-middle", className)} {...props} />;
}
