import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dhulka/ui/table";
import { getFormatter, getTranslations } from "next-intl/server";
import type { Cell, ReportTable } from "@/lib/server/report-table";
import type { InvoicesSummaryLine, ParcelsSummaryLine, PaymentsSummary } from "@/lib/server/reports";

type SummaryCell = { label: string; value: string };

/**
 * The old-LRMIS summary: one header row, then the lines (one, or one per group), and a total line when there are
 * several.
 */
function SummaryTable({ head, rows, total }: { head: string[]; rows: string[][]; total?: string[] }) {
  return (
    <div className="p-4">
      <Table className="rounded-md border">
        <TableHeader>
          <TableRow className="bg-muted/60">
            {head.map((h) => (
              <TableHead key={h} className="text-center font-semibold">
                {h}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={i}>
              {r.map((v, j) => (
                <TableCell key={j} className="text-center text-base whitespace-nowrap tabular-nums">
                  {v}
                </TableCell>
              ))}
            </TableRow>
          ))}
          {total && rows.length > 1 && (
            <TableRow className="bg-muted/40 font-semibold">
              {total.map((v, j) => (
                <TableCell key={j} className="text-center text-base whitespace-nowrap tabular-nums">
                  {v}
                </TableCell>
              ))}
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

const oneLine = (cells: SummaryCell[]) => <SummaryTable head={cells.map((c) => c.label)} rows={[cells.map((c) => c.value)]} />;

/** Invoices, View = Summary: per receipt type — bills, houses, invoiced, paid, outstanding — and the total. */
export async function InvoicesSummaryTable({ lines }: { lines: InvoicesSummaryLine[] }) {
  const t = await getTranslations("reports.summary");
  const format = await getFormatter();
  const n = (v: number) => format.number(Number(v));
  const money = (v: number) => format.number(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sum = (k: "bills" | "invoiced" | "paid" | "outstanding") => lines.reduce((x, l) => x + Number(l[k]), 0);
  return (
    <SummaryTable
      head={[t("receiptType"), t("bills"), t("houses"), t("invoiced"), t("paid"), t("outstanding")]}
      rows={lines.map((l) => [
        l.kind === "service_charge" ? t("serviceCharge") : t("tax"),
        n(l.bills),
        n(l.houses),
        money(l.invoiced),
        money(l.paid),
        money(l.outstanding),
      ])}
      total={[t("total"), n(sum("bills")), "", money(sum("invoiced")), money(sum("paid")), money(sum("outstanding"))]}
    />
  );
}

/** Parcel Registrations, View = Summary: per status, how many parcels and their area, and the total. */
export async function ParcelsSummaryTable({ lines }: { lines: ParcelsSummaryLine[] }) {
  const t = await getTranslations("reports.summary");
  const st = await getTranslations("stage.parcelStatus");
  const r = await getTranslations("reports");
  const format = await getFormatter();
  const n = (v: number) => format.number(Number(v));
  const area = (v: number) => format.number(Number(v), { maximumFractionDigits: 1 });
  return (
    <SummaryTable
      head={[t("status"), t("parcels"), t("area")]}
      rows={lines.map((l) => {
        // Same wording as the detailed list: anything not yet registered is marked partial.
        const name = st.has(l.status) ? st(l.status) : l.status;
        return [l.status === "registered" ? name : `${name} · ${r("partialShort")}`, n(l.parcels), area(l.area)];
      })}
      total={[
        t("total"),
        n(lines.reduce((x, l) => x + Number(l.parcels), 0)),
        area(lines.reduce((x, l) => x + Number(l.area), 0)),
      ]}
    />
  );
}

/** Payments, View = Summary: houses, service charge, tax, credit and total (all the payments asked for). */
export async function PaymentsSummaryRow({ s }: { s: PaymentsSummary }) {
  const t = await getTranslations("reports.summary");
  const format = await getFormatter();
  const money = (v: number) => format.number(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const cells: SummaryCell[] = [
    { label: t("houses"), value: format.number(Number(s.houses)) },
    { label: t("serviceCharge"), value: money(s.service_charge) },
    { label: t("tax"), value: money(s.tax) },
    ...(Number(s.credit) > 0 ? [{ label: t("credit"), value: money(s.credit) }] : []),
    { label: t("total"), value: money(s.total) },
  ];
  return oneLine(cells);
}

/**
 * Any other report, View = Summary: one line — how many houses (when it lists land) and the total of every
 * column it adds up — for the same report, dates and filters.
 */
export async function ReportSummary({ table }: { table: ReportTable }) {
  const t = await getTranslations("reports");
  const format = await getFormatter();
  const pun = table.columns.findIndex((c) => c.label === t("pun"));
  const value = (v: Cell, kind: string) =>
    v === null || v === ""
      ? "—"
      : kind === "pct"
        ? `${format.number(Number(v), { maximumFractionDigits: 1 })} %`
        : kind === "money"
          ? format.number(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : format.number(Number(v), { maximumFractionDigits: 2 });
  const sums: SummaryCell[] = table.columns
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.sum && (c.kind === "money" || c.kind === "int" || c.kind === "num"))
    .map(({ c, i }) => ({
      label: c.label,
      value: value(table.totals?.[i] ?? table.rows.reduce((sum, r) => sum + (Number(r[i] ?? 0) || 0), 0), c.kind),
    }));
  const houses =
    pun >= 0
      ? [{ label: t("summary.houses"), value: format.number(new Set(table.rows.map((r) => r[pun]).filter((v) => v !== null && v !== "")).size) }]
      : [];
  const cells = [...houses, ...sums];
  return oneLine(cells.length ? cells : [{ label: t("rowsLabel"), value: format.number(table.rows.length) }]);
}
