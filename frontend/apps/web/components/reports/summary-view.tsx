import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dhulka/ui/table";
import { getFormatter } from "next-intl/server";
import type { Cell, CellKind, ReportTable } from "@/lib/server/report-table";

/**
 * View = Summary on the page: the same look as the detailed table. Text (the group's name) on the left, numbers on
 * the right, and the total line under the lines. The PDF and Excel files are built from the same table.
 */
export async function SummaryTable({ table }: { table: ReportTable }) {
  const format = await getFormatter();
  const text = (k: CellKind) => k === "text" || k === "mono";
  const show = (v: Cell, k: CellKind) =>
    v === null || v === ""
      ? ""
      : text(k)
        ? String(v)
        : k === "money"
          ? format.number(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : format.number(Number(v), { maximumFractionDigits: k === "int" ? 0 : 1 });
  const align = (k: CellKind) => (text(k) ? "" : "text-end tabular-nums");
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {table.columns.map((c) => (
            <TableHead key={c.label} className={text(c.kind) ? "" : "text-end"}>
              {c.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody footer={table.totals && (
          <TableRow>
            {table.totals.map((v, j) => (
              <TableCell
                key={j}
                className={`whitespace-nowrap font-medium ${j === 0 ? "" : align(table.columns[j]!.kind)}`}
              >
                {j === 0 ? String(v ?? "") : show(v, table.columns[j]!.kind)}
              </TableCell>
            ))}
          </TableRow>
        )}>
        {table.rows.map((r, i) => (
          <TableRow key={i}>
            {r.map((v, j) => (
              <TableCell
                key={j}
                className={`whitespace-nowrap text-sm ${align(table.columns[j]!.kind)}`}
              >
                {show(v, table.columns[j]!.kind)}
              </TableCell>
            ))}
          </TableRow>
        ))}
        </TableBody>
    </Table>
  );
}
