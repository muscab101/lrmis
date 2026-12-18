import "server-only";
import { getTranslations } from "next-intl/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reportTable, type Cell, type Column, type ReportTable } from "./report-table";
import {
  invoicesSummary,
  parcelsSummary,
  paymentsSummary,
  runReport,
  type ReportArgs,
  type ReportName,
} from "./reports";

/**
 * A report's View = Summary as a plain table, so the page, the PDF and the Excel file show the same thing:
 *   Payments             → one line: houses, service charge, tax, credit (when any), total
 *   Invoices             → one line per receipt type and a total line
 *   Parcel Registrations → one line per status and a total line
 *   any other report     → one line: houses (when it lists land) and the total of each column it adds up
 * The first three count every record in the database; the others sum the report's own lines.
 */
export async function summaryTable(
  report: ReportName,
  args: ReportArgs,
  locale: string,
  client?: SupabaseClient,
): Promise<ReportTable> {
  const t = await getTranslations({ locale, namespace: "reports" });
  const s = (k: string) => t(`summary.${k}`);
  const title = `${t(`names.${report}`)} · ${t("detailLess")}`;
  // The files also show the key figures large and how the whole splits (highlights, split); the page shows the table.
  const make = (
    columns: Column[],
    rows: Cell[][],
    totals: Cell[] | null = null,
    extra: Pick<ReportTable, "highlights" | "split"> = {},
  ): ReportTable => ({
    title,
    columns,
    rows,
    totals: rows.length > 1 ? totals : null,
    links: [],
    ...(rows.length ? extra : {}),
  });
  const n = (v: unknown) => Number(v ?? 0);
  const add = <T>(lines: T[], k: keyof T) => lines.reduce((x, l) => x + n(l[k]), 0);

  if (report === "payments") {
    const p = await paymentsSummary(args);
    if (!n(p.payments)) return make([], []);
    const credit = n(p.credit) > 0;
    return make(
      [
        { label: s("houses"), kind: "int" },
        { label: s("serviceCharge"), kind: "money" },
        { label: s("tax"), kind: "money" },
        ...(credit ? [{ label: s("credit"), kind: "money" as const }] : []),
        { label: s("total"), kind: "money" },
      ],
      [[n(p.houses), n(p.service_charge), n(p.tax), ...(credit ? [n(p.credit)] : []), n(p.total)]],
      null,
      {
        highlights: [
          { label: s("houses"), value: n(p.houses), kind: "int" },
          { label: t("payments"), value: n(p.payments), kind: "int" },
          { label: s("total"), value: n(p.total), kind: "money" },
        ],
        split: {
          title: s("splitKind"),
          kind: "money",
          parts: [
            { label: s("tax"), value: n(p.tax), tone: "main" },
            { label: s("serviceCharge"), value: n(p.service_charge), tone: "good" },
            { label: s("credit"), value: n(p.credit), tone: "muted" },
          ],
        },
      },
    );
  }

  if (report === "invoices") {
    const lines = await invoicesSummary(args);
    return make(
      [
        { label: s("receiptType"), kind: "text" },
        { label: s("bills"), kind: "int" },
        { label: s("houses"), kind: "int" },
        { label: s("invoiced"), kind: "money" },
        { label: s("paid"), kind: "money" },
        { label: s("outstanding"), kind: "money" },
      ],
      lines.map((l) => [
        l.kind === "service_charge" ? s("serviceCharge") : s("tax"),
        n(l.bills),
        n(l.houses),
        n(l.invoiced),
        n(l.paid),
        n(l.outstanding),
      ]),
      // Houses are not added up: one house can have both kinds of bill.
      [
        s("total"),
        add(lines, "bills"),
        null,
        add(lines, "invoiced"),
        add(lines, "paid"),
        add(lines, "outstanding"),
      ],
      {
        highlights: [
          { label: s("bills"), value: add(lines, "bills"), kind: "int" },
          { label: s("invoiced"), value: add(lines, "invoiced"), kind: "money" },
          { label: s("paid"), value: add(lines, "paid"), kind: "money" },
          { label: s("outstanding"), value: add(lines, "outstanding"), kind: "money" },
        ],
        split: {
          title: s("splitPaid"),
          kind: "money",
          parts: [
            { label: s("paid"), value: add(lines, "paid"), tone: "good" },
            { label: s("outstanding"), value: add(lines, "outstanding"), tone: "warn" },
          ],
        },
      },
    );
  }

  if (report === "parcels") {
    const lines = await parcelsSummary(args);
    const st = await getTranslations({ locale, namespace: "stage.parcelStatus" });
    const registered = lines.filter((l) => l.status === "registered");
    const partial = lines.filter((l) => l.status !== "registered");
    const partialLabel = t("partialShort").charAt(0).toUpperCase() + t("partialShort").slice(1);
    return make(
      [
        { label: s("status"), kind: "text" },
        { label: s("parcels"), kind: "int" },
        { label: s("area"), kind: "num" },
      ],
      lines.map((l) => {
        // Same wording as the detailed list: anything not yet registered is marked partial.
        const name = st.has(l.status) ? st(l.status) : l.status;
        return [
          l.status === "registered" ? name : `${name} · ${t("partialShort")}`,
          n(l.parcels),
          n(l.area),
        ];
      }),
      [s("total"), add(lines, "parcels"), add(lines, "area")],
      {
        highlights: [
          { label: s("parcels"), value: add(lines, "parcels"), kind: "int" },
          { label: st("registered"), value: add(registered, "parcels"), kind: "int" },
          { label: partialLabel, value: add(partial, "parcels"), kind: "int" },
          { label: s("area"), value: add(lines, "area"), kind: "num" },
        ],
        split: {
          title: s("splitStatus"),
          kind: "int",
          parts: [
            { label: st("registered"), value: add(registered, "parcels"), tone: "good" },
            { label: partialLabel, value: add(partial, "parcels"), tone: "warn" },
          ],
        },
      },
    );
  }

  const base = await reportTable(
    report,
    (await runReport(report, args, client)) as unknown[],
    locale,
  );
  if (!base.rows.length) return make([], []);
  const pun = base.columns.findIndex((c) => c.label === t("pun"));
  const sums = base.columns
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.sum && (c.kind === "money" || c.kind === "int" || c.kind === "num"));
  const columns: Column[] = [
    ...(pun >= 0 ? [{ label: s("houses"), kind: "int" as const }] : []),
    ...sums.map(({ c }) => ({ label: c.label, kind: c.kind })),
  ];
  const row: Cell[] = [
    ...(pun >= 0
      ? [new Set(base.rows.map((r) => r[pun]).filter((v) => v !== null && v !== "")).size]
      : []),
    ...sums.map(
      ({ i }) =>
        base.totals?.[i] ?? base.rows.reduce<number>((x, r) => x + (Number(r[i] ?? 0) || 0), 0),
    ),
  ];
  return columns.length
    ? make(columns, [row], null, {
        highlights: columns
          .slice(0, 4)
          .map((c, i) => ({ label: c.label, value: row[i] ?? null, kind: c.kind })),
      })
    : make([{ label: t("rowsLabel"), kind: "int" }], [[base.rows.length]]);
}
