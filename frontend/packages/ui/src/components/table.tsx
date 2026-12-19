import * as React from "react";
import { cn } from "../lib/cn";

export { zebraRows } from "../lib/table";
export { TableBody } from "./table-body";
import { RowsSelect } from "./table-body";

export function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div className="group/table w-full">
      {/* How many rows to see: above a long table, unless the page has it in its filter bar (<RowsSelect bar />). */}
      <RowsSelect className="hidden justify-end border-b px-3 py-2 group-has-[tbody[data-long]]/table:flex print:hidden [body:has([data-rows-bar])_&]:hidden!" />
      <div className="relative w-full overflow-x-auto">
        <table className={cn("w-full caption-bottom text-sm tabular", className)} {...props} />
      </div>
    </div>
  );
}
export function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead className={cn("bg-primary/[0.07] dark:bg-primary/[0.05] [&_tr]:border-b [&_tr]:border-foreground/10 [&_tr:hover]:bg-transparent", className)} {...props} />;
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
