import { Button } from "@dhulka/ui/button";
import { Card, CardContent } from "@dhulka/ui/card";
import { NativeSelect } from "@dhulka/ui/form-controls";
import { Input } from "@dhulka/ui/input";
import { EmptyState, Mono, PageHeader } from "@dhulka/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dhulka/ui/table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Download,
  FileSpreadsheet,
  FileText,
} from "lucide-react";
import { forbidden } from "next/navigation";
import { getFormatter, getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { AreaFilter } from "@/components/reports/area-filter";
import { AssistantPanel } from "@/components/reports/assistant-panel";
import { BarChart } from "@/components/reports/bar-chart";
import { GroupedBars } from "@/components/reports/charts";
import { ReportPicker } from "@/components/reports/report-picker";
import {
  DetailSwitch,
  ReportTotalsView,
  SUMMARY_TOPICS,
  SummaryView,
  summaryTopic,
  type SummaryTopic,
} from "@/components/reports/summary-view";
import { Link } from "@/i18n/navigation";
import { readShape, shapeTable } from "@/lib/report-shape";
import { requirePermission } from "@/lib/server/auth";
import { type Cell, type CellKind, reportTable } from "@/lib/server/report-table";
import {
  accountTotals,
  APPROVALS,
  AREA_REPORTS,
  BILL_STATES,
  CARD_REASONS,
  CARD_STATES,
  CERT_STATES,
  filterParams,
  findOwners,
  REG_TYPES,
  reportFilters,
  SINGLE_REPORTS,
  ZONE_STATES,
  REPORT_POWER,
  BASIS_REPORTS,
  BILL_STATUSES,
  billStatus as parseBillStatus,
  CHECK_STATUSES,
  checkStatus as parseCheckStatus,
  COLLECTION_BASIS,
  REVENUE_VIEWS,
  revenueView,
  COLLECTION_BY,
  collectionBasis,
  collectionBy,
  type CollectionsCashierRow,
  collectionsCompare,
  type CollectionsRow,
  collectionsStatus,
  FINANCE_REPORTS,
  POS_REPORTS,
  type BillingRow,
  DISTRICT_REPORTS,
  feeTypeCode,
  PAYMENT_METHODS,
  paymentMethod,
  type PaymentTypeRow,
  parcelKind,
  RELATED_REPORTS,
  REPORT_GROUPS,
  REPORTS,
  reportArea,
  SNAPSHOT_REPORTS,
  reportRange,
  type IncomeRow,
  runReport,
  type ArrearsRow,
  type CashierRow,
  type CollectionRow,
  type RegistrationRow,
  type ReportName,
  type RevenueRow,
} from "@/lib/server/reports";
import { myDistricts, myPointsOfSale, myScope } from "@/lib/server/scope";
import { listFeeTypes } from "@/lib/server/valuation";
import { CHANNELS } from "@/lib/server/collections";
import { zonePlaces } from "@/lib/server/zones";
import { createClient } from "@/lib/supabase/server";
import { ReportParamsForm } from "@/components/reports/report-params-form";
import { ReportPrintButton } from "@/components/reports/report-print-button";

/** The chosen owner's name and phone for the Land Owner Statement (as far as this user may see them). */
async function findOwnerName(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("parties").select("full_name, phone").eq("id", id).maybeSingle();
  return data as { full_name: string; phone: string | null } | null;
}

export async function generateMetadata() {
  const t = await getTranslations("reports");
  return { title: t("title") };
}

export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requirePermission(locale, "reports.view");
  const t = await getTranslations("reports");
  const tc = await getTranslations("collections");
  const format = await getFormatter();
  const lang = await getLocale();
  const sp = await searchParams;
  // Reports this person may open: each report has its own power (0324).
  const canOpen = (r: ReportName) => viewer.can(REPORT_POWER[r]);
  const groups = REPORT_GROUPS.map((g) => ({ ...g, reports: g.reports.filter(canOpen) })).filter(
    (g) => g.reports.length > 0,
  );
  const picked = (REPORTS as readonly string[]).includes(sp.r ?? "") ? (sp.r as ReportName) : null;
  // The report asked for, else the first one they may open; none at all: they may not use Reports.
  const first = groups[0]?.reports[0];
  if (!first) forbidden();
  const report: ReportName = picked && canOpen(picked) ? picked : first;
  const { from, to } = reportRange(sp);
  // Only the districts (and desks) the user covers are offered; the figures are limited by the database anyway.
  const districts = await myDistricts();
  const places = await zonePlaces(districts.map((d) => d.id));
  // Each level must sit inside the one above it; anything else is dropped.
  const a = reportArea(sp);
  const district =
    districts.length === 1
      ? districts[0]!.id
      : districts.some((d) => d.id === a.district)
        ? a.district!
        : "";
  const section =
    places.sections.find((x) => x.id === a.section && x.parent === district)?.id ?? "";
  const sector = places.sectors.find((x) => x.id === a.sector && x.parent === section)?.id ?? "";
  const nbhd =
    places.neighbourhoods.find((x) => x.id === a.neighbourhood && x.parent === sector)?.id ?? "";
  // The place filter only shows the lists for the current choice (each choice reloads the page): the sections of the
  // chosen district, the sectors of the chosen section, the neighbourhoods of the chosen sector. Sending all ~5,300
  // neighbourhoods made every Reports page about 1 MB heavier.
  const areaPlaces = {
    sections: places.sections.filter((x) => x.parent === district),
    sectors: places.sectors.filter((x) => x.parent === section),
    neighbourhoods: places.neighbourhoods.filter((x) => x.parent === sector),
  };
  // "Less data": the period's key figures only; "More data" (default): the chosen report in full. Both keep the
  // period and the place when switching.
  const detail = sp.d === "less" ? "less" : "more";
  const placeParams = {
    ...(district ? { district } : {}),
    ...(section ? { section } : {}),
    ...(sector ? { sector } : {}),
    ...(nbhd ? { nbhd } : {}),
  };
  const topic = summaryTopic(sp.show);
  // The overview is asked for by name (show=…); otherwise Less data shows a report's totals, Revenue by default.
  const lessHref = (show: SummaryTopic = topic) =>
    `/reports?${new URLSearchParams({ d: "less", show, from, to, ...placeParams }).toString()}`;
  const lessReportHref = (r: ReportName) =>
    `/reports?${new URLSearchParams({ d: "less", r, from, to, ...placeParams }).toString()}`;
  if (detail === "less") {
    const lessReport = sp.show ? null : report;
    const moreHref = `/reports?${new URLSearchParams({ r: report, from, to, ...placeParams }).toString()}`;
    // The same files as "More data" (all lines), for the chosen period and place.
    const exportQs = lessReport
      ? new URLSearchParams({
          lang,
          ...(!SNAPSHOT_REPORTS.includes(lessReport) ? { from, to } : {}),
          ...(DISTRICT_REPORTS.includes(lessReport) || AREA_REPORTS.includes(lessReport)
            ? { ...(district ? { district } : {}) }
            : {}),
          ...(AREA_REPORTS.includes(lessReport)
            ? { ...(section ? { section } : {}), ...(sector ? { sector } : {}), ...(nbhd ? { nbhd } : {}) }
            : {}),
          ...(POS_REPORTS.includes(lessReport) ? { pos: "all" } : {}),
        }).toString()
      : "";
    return (
      <>
        <PageHeader
          title={t("title")}
          description={t("summary.subtitle")}
          actions={<DetailSwitch detail="less" lessHref={lessReport ? lessReportHref(lessReport) : lessHref()} moreHref={moreHref} />}
        >
          <ReportPicker
            label={t("report")}
            current={lessReport ?? `overview:${topic}`}
            groups={[
              {
                label: t("summary.showGroup"),
                reports: SUMMARY_TOPICS.map((k) => ({ value: `overview:${k}`, label: t(`summary.topics.${k}`), href: lessHref(k) })),
              },
              ...groups.map((g) => ({
                label: t(`groups.${g.key}`),
                reports: g.reports.map((r) => ({ value: r, label: t(`names.${r}`), href: lessReportHref(r) })),
              })),
            ]}
          />
        </PageHeader>
        {lessReport ? (
          <ReportTotalsView
            report={lessReport}
            from={from}
            to={to}
            withRange={!SNAPSHOT_REPORTS.includes(lessReport)}
            place={{ district, section, sector, nbhd }}
            districts={districts}
            places={areaPlaces}
            moreHref={moreHref}
            exportHref={viewer.can("reports.export") ? `/api/exports/reports/${lessReport}?${exportQs}` : null}
          />
        ) : (
          <SummaryView
            from={from}
            to={to}
            topic={topic}
            place={{ district, section, sector, nbhd }}
            districts={districts}
            places={areaPlaces}
          />
        )}
      </>
    );
  }
  const kind = parcelKind(sp.kind);
  // Like the old LRMIS: the report runs only when Generate Report is pressed (go=1); one owner or one land needs
  // choosing first.
  const filters = reportFilters(report, sp);
  const single = SINGLE_REPORTS.includes(report);
  const ready =
    report === "ownerStatement" ? !!filters.owner : report === "parcelStatement" ? !!filters.pun : report === "parcelCard" ? !!filters.account : true;
  const go = sp.go === "1" && ready;
  const ownerQuery = report === "ownerStatement" ? (sp.q ?? "").trim().slice(0, 60) : "";
  const ownerMatches = report === "ownerStatement" && !filters.owner && sp.go === "1" && ownerQuery.length >= 3 ? await findOwners(ownerQuery) : [];
  const ownerChosen =
    report === "ownerStatement" && filters.owner ? (await findOwnerName(filters.owner)) : null;
  // Payments: by way of paying and by fee type.
  const method = report === "payments" ? paymentMethod(sp.method) : null;
  const fee = report === "payments" ? feeTypeCode(sp.fee) : null;
  const feeTypes = report === "payments" ? await listFeeTypes() : [];
  // Collections reports: day / week / month, and verified payments only (default) or everything recorded.
  // Point of sale: a user assigned to a desk sees that desk's takings by default; "all" shows every desk.
  const usesPos = POS_REPORTS.includes(report);
  const [scope, desks] = usesPos ? await Promise.all([myScope(), myPointsOfSale()]) : [null, []];
  // A desk user only ever sees their own desk (the database enforces it too).
  const locked = Boolean(scope?.locked && scope.pos);
  const pos = !usesPos
    ? ""
    : locked
      ? scope!.pos!.id
      : sp.pos === "all"
        ? ""
        : desks.some((p) => p.id === sp.pos)
          ? sp.pos!
          : sp.pos === undefined && scope?.pos && desks.some((p) => p.id === scope.pos!.id)
            ? scope.pos.id
            : "";
  const by = collectionBy(sp.by);
  const basis = collectionBasis(sp.basis);
  const isRevenue = report === "revenue";
  const checkSt = isRevenue ? parseCheckStatus(sp.check) : null;
  const billSt = isRevenue ? parseBillStatus(sp.bill) : null;
  const view = isRevenue ? revenueView(sp.view) : "summary";
  const usesArea = AREA_REPORTS.includes(report);
  const rows = !go ? [] : await runReport(report, {
    from,
    to,
    district: district || null,
    kind,
    method,
    feeType: fee,
    by,
    basis,
    pos: pos || null,
    checkStatus: checkSt,
    billStatus: billSt,
    view,
    filters,
    ...(usesArea
      ? { section: section || null, sector: sector || null, neighbourhood: nbhd || null }
      : {}),
  });
  const usd = (n: number | string) =>
    format.number(Number(n), { style: "currency", currency: "USD" });
  const usd0 = (n: number) =>
    format.number(n, { style: "currency", currency: "USD", notation: "compact" });
  const name = (r: { district_so: string; district_en: string }) =>
    lang === "so" ? r.district_so : r.district_en;
  const shape = readShape(sp);
  const usesRange = !SNAPSHOT_REPORTS.includes(report);
  const usesDistrict = DISTRICT_REPORTS.includes(report);
  const qs = new URLSearchParams({
    lang,
    ...(usesRange ? { from, to } : {}),
    ...(usesDistrict && district ? { district } : {}),
    ...(usesArea && section ? { section } : {}),
    ...(usesArea && sector ? { sector } : {}),
    ...(usesArea && nbhd ? { nbhd } : {}),
    ...(report === "parcels" ? { kind } : {}),
    ...(method ? { method } : {}),
    ...(fee ? { fee } : {}),
    ...(report === "collections" ? { by } : {}),
    ...(usesPos ? { pos: pos || "all" } : {}),
    ...(BASIS_REPORTS.includes(report) ? { basis } : {}),
    ...(checkSt ? { check: checkSt } : {}),
    ...(billSt ? { bill: billSt } : {}),
    ...(isRevenue && view === "detail" ? { view } : {}),
    ...filterParams(filters),
    // The files follow the page's sort and summary.
    ...(shape.sort !== null ? { sort: String(shape.sort), dir: shape.dir } : {}),
    ...(shape.group !== null ? { group: String(shape.group) } : {}),
  }).toString();
  const areaArgs = {
    from,
    to,
    district: district || null,
    basis,
    pos: pos || null,
    section: section || null,
    sector: sector || null,
    neighbourhood: nbhd || null,
  };
  const [compare, status] = go && FINANCE_REPORTS.includes(report)
    ? await Promise.all([
        BASIS_REPORTS.includes(report) ? collectionsCompare(areaArgs) : Promise.resolve(null),
        collectionsStatus(areaArgs),
      ])
    : [null, null];
  /** The same filters on another report, so moving between related reports keeps the place and the period. */
  const reportHref = (r: ReportName, over: Record<string, string> = {}) =>
    `/reports?${new URLSearchParams({
      r,
      from,
      to,
      ...(district ? { district } : {}),
      ...(section ? { section } : {}),
      ...(sector ? { sector } : {}),
      ...(nbhd ? { nbhd } : {}),
      go: "1",
      ...over,
    }).toString()}`;
  /** A district row opens that district's bills for the same period. */
  const districtBills = (id: string, label: string) => (
    <Link
      href={reportHref("invoices", { district: id, section: "", sector: "", nbhd: "" })}
      className="underline-offset-2 hover:underline"
    >
      {label}
    </Link>
  );
  const cell = (v: Cell, k: CellKind) =>
    v === null || v === ""
      ? "—"
      : k === "money"
        ? usd(v)
        : k === "int" || k === "num"
          ? format.number(Number(v), { maximumFractionDigits: 2 })
          : k === "pct"
            ? `${format.number(Number(v), { maximumFractionDigits: 1 })} %`
            : k === "datetime"
              ? format.dateTime(new Date(String(v)), { dateStyle: "medium", timeStyle: "short" })
              : String(v);
  const right = (k: CellKind) => k === "money" || k === "int" || k === "num" || k === "pct";
  const PAGE_ROWS = 500;
  const monthLabel = (m: string) =>
    format.dateTime(new Date(`${m}-01T00:00:00`), { month: "short", year: "2-digit" });

  let body: React.ReactNode;
  if (!go && report === "ownerStatement" && sp.go === "1")
    body =
      ownerMatches.length === 0 ? (
        <EmptyState icon={<BarChart3 />} title={t("ownerNone")} description={t("ownerNoneBody")} />
      ) : (
        <div className="divide-y">
          <p className="text-muted-foreground px-4 py-2 text-xs">{t("ownerChoose")}</p>
          {ownerMatches.map((o) => (
            <Link
              key={o.party_id}
              href={`/reports?${new URLSearchParams({ r: report, from, to, owner: o.party_id, go: "1" }).toString()}`}
              className="hover:bg-muted flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm"
            >
              <span className="font-medium">{o.full_name}</span>
              <span className="text-muted-foreground">{o.phone ?? "—"}</span>
              <span className="text-muted-foreground">{lang === "so" ? o.district_so : o.district_en}</span>
              <span className="text-muted-foreground ms-auto text-xs">{t("ownerLands", { count: Number(o.lands) })}</span>
            </Link>
          ))}
        </div>
      );
  else if (!go)
    body = (
      <EmptyState
        icon={<BarChart3 />}
        title={t("pressGenerate")}
        description={single ? t(`needKey.${report}`) : t("pressGenerateBody")}
      />
    );
  else if (rows.length === 0)
    body = <EmptyState icon={<BarChart3 />} title={t("empty")} description={t("emptyBody")} />;
  else if (
    (report === "revenue" && view === "detail") ||
    !["revenue", "income", "arrears", "collection", "cashiers"].includes(report)
  ) {
    // The listing reports draw straight from the same table the PDF and Excel files use.
    // Detailed (every row) or summed up by one column, sorted by any column: the files get the same view.
    const base = await reportTable(report, rows, lang, reportHref);
    const table = shapeTable(base, shape, t("rowsLabel"));
    const shapeHref = (over: Record<string, string | null>) => {
      const next = new URLSearchParams(sp);
      for (const [k, v] of Object.entries(over)) {
        if (v === null) next.delete(k);
        else next.set(k, v);
      }
      return `/reports?${next.toString()}`;
    };
    const shown = table.rows.slice(0, PAGE_ROWS);
    let chart: React.ReactNode = null;
    if (report === "paymentTypes" || report === "collections" || report === "collectionsCashier") {
      const r = rows as (PaymentTypeRow | CollectionsRow | CollectionsCashierRow)[];
      chart = (
        <CardContent className="pt-5">
          <BarChart
            label={t(`names.${report}`)}
            format={usd0}
            data={
              report === "collections"
                ? (r as CollectionsRow[]).map((x, i) => ({
                    label: String(base.rows[i]?.[0] ?? x.period),
                    value: Number(x.total),
                  }))
                : CHANNELS.map((c) => ({
                    label: tc(`channels.${c}`),
                    value: r.reduce((sum, x) => sum + Number(x[c]), 0),
                  }))
            }
          />
        </CardContent>
      );
    }
    if (report === "registrations") {
      const r = rows as RegistrationRow[];
      chart = (
        <CardContent className="pt-5">
          <BarChart
            label={t("names.registrations")}
            format={(n) => String(n)}
            data={r.map((x) => ({ label: monthLabel(x.month), value: Number(x.registered) }))}
          />
        </CardContent>
      );
    }
    if (report === "billing") {
      const r = rows as BillingRow[];
      const months = [...new Set(r.map((x) => x.month))];
      const sumBy = (m: string, k: "billed" | "collected" | "outstanding") =>
        r.filter((x) => x.month === m).reduce((s, x) => s + Number(x[k]), 0);
      chart = (
        <CardContent className="pt-5">
          <GroupedBars
            label={t("names.billing")}
            format={usd0}
            categories={months.map(monthLabel)}
            series={[
              { label: t("billed"), values: months.map((m) => sumBy(m, "billed")) },
              {
                label: t("collected"),
                values: months.map((m) => sumBy(m, "collected")),
                color: "var(--color-status-approved)",
              },
              {
                label: t("outstanding"),
                values: months.map((m) => sumBy(m, "outstanding")),
                color: "var(--color-status-pending)",
              },
            ]}
          />
        </CardContent>
      );
    }
    body = (
      <>
        {chart}
        <Table>
          <TableHeader>
            <TableRow>
              {table.columns.map((c, j) => {
                const on = shape.sort === j;
                return (
                  <TableHead key={c.label} className={right(c.kind) ? "text-end" : ""}>
                    <Link
                      href={shapeHref({ sort: String(j), dir: on && shape.dir === "desc" ? "asc" : "desc" })}
                      className={`hover:text-foreground inline-flex items-center gap-1 ${on ? "text-primary" : ""} ${right(c.kind) ? "flex-row-reverse" : ""}`}
                      title={t("sortBy", { column: c.label })}
                    >
                      {c.label}
                      {on ? shape.dir === "asc" ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden /> : <ArrowUpDown className="size-3.5 opacity-40" aria-hidden />}
                    </Link>
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((r, i) => (
              <TableRow key={i}>
                {r.map((v, j) => {
                  const k = table.columns[j]!.kind;
                  const href = table.links[i]?.[j];
                  return (
                    <TableCell
                      key={j}
                      className={`text-sm ${right(k) ? "text-end tabular-nums" : ""} ${k === "mono" ? "whitespace-nowrap font-mono text-xs" : ""}`}
                    >
                      {href && v !== null && v !== "" ? (
                        <Link
                          href={href}
                          className="text-primary underline-offset-2 hover:underline"
                        >
                          {cell(v, k)}
                        </Link>
                      ) : (
                        cell(v, k)
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
            {table.totals && (
              <TableRow>
                {table.totals.map((v, j) => (
                  <TableCell
                    key={j}
                    className={`font-medium ${right(table.columns[j]!.kind) ? "text-end tabular-nums" : ""}`}
                  >
                    {v === null
                      ? ""
                      : j === 0 && !table.columns[0]!.sum
                        ? String(v)
                        : cell(v, table.columns[j]!.kind)}
                  </TableCell>
                ))}
              </TableRow>
            )}
          </TableBody>
        </Table>
        <p className="text-muted-foreground border-t px-4 py-2 text-xs">
          {table.rows.length > PAGE_ROWS
            ? t("showing", { shown: PAGE_ROWS, count: table.rows.length })
            : t("rowsCount", { count: table.rows.length })}
        </p>
      </>
    );
  } else if (report === "revenue") {
    const r = rows as RevenueRow[];
    const months = [...new Set(r.map((x) => x.month))];
    body = (
      <>
        <CardContent className="pt-5">
          <BarChart
            label={t("names.revenue")}
            format={usd0}
            data={months.map((m) => ({
              label: monthLabel(m),
              value: r.filter((x) => x.month === m).reduce((s, x) => s + Number(x.amount), 0),
            }))}
          />
        </CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("month")}</TableHead>
              <TableHead>{t("feeType")}</TableHead>
              <TableHead className="text-end">{t("payments")}</TableHead>
              <TableHead className="text-end">{t("amount")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.map((x) => (
              <TableRow key={x.month + x.fee_type}>
                <TableCell className="font-mono text-sm">{x.month}</TableCell>
                <TableCell className="text-sm">
                  {lang === "so" ? x.fee_name_so : x.fee_name_en}
                </TableCell>
                <TableCell className="text-end text-sm tabular-nums">{x.payments}</TableCell>
                <TableCell className="text-end text-sm tabular-nums">{usd(x.amount)}</TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell colSpan={3} className="font-medium">
                {t("total")}
              </TableCell>
              <TableCell className="text-end font-medium tabular-nums">
                {usd(r.reduce((s, x) => s + Number(x.amount), 0))}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </>
    );
  } else if (report === "income") {
    const r = rows as IncomeRow[];
    const accounts = (await accountTotals(from, to)).filter(
      (a) => Number(a.debit) !== 0 || Number(a.credit) !== 0,
    );
    const sum = (k: keyof IncomeRow) => r.reduce((s2, x) => s2 + Number(x[k]), 0);
    body = (
      <>
        <CardContent className="grid gap-6 pt-5 lg:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-medium">{t("cashFlow")}</h3>
            <GroupedBars
              label={t("cashFlow")}
              format={usd0}
              categories={r.map((x) => monthLabel(x.month))}
              series={[
                {
                  label: t("cashIn"),
                  values: r.map((x) => Number(x.cash_in)),
                  color: "var(--color-status-approved)",
                },
                {
                  label: t("cashOut"),
                  values: r.map((x) => Number(x.cash_out)),
                  color: "var(--color-status-rejected)",
                },
              ]}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium">{t("earned")}</h3>
            <GroupedBars
              label={t("earned")}
              format={usd0}
              categories={r.map((x) => monthLabel(x.month))}
              series={[
                { label: t("incomeLabel"), values: r.map((x) => Number(x.income)) },
                {
                  label: t("expensesLabel"),
                  values: r.map((x) => Number(x.expenses)),
                  color: "var(--color-status-pending)",
                },
              ]}
            />
          </div>
        </CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("month")}</TableHead>
              <TableHead className="text-end">{t("incomeLabel")}</TableHead>
              <TableHead className="text-end">{t("expensesLabel")}</TableHead>
              <TableHead className="text-end">{t("cashIn")}</TableHead>
              <TableHead className="text-end">{t("cashOut")}</TableHead>
              <TableHead className="text-end">{t("netCash")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.map((x) => (
              <TableRow key={x.month}>
                <TableCell className="font-mono text-sm">{x.month}</TableCell>
                <TableCell className="text-end text-sm tabular-nums">{usd(x.income)}</TableCell>
                <TableCell className="text-end text-sm tabular-nums">{usd(x.expenses)}</TableCell>
                <TableCell className="text-end text-sm tabular-nums">{usd(x.cash_in)}</TableCell>
                <TableCell className="text-end text-sm tabular-nums">{usd(x.cash_out)}</TableCell>
                <TableCell className="text-end text-sm font-medium tabular-nums">
                  {usd(x.net)}
                </TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell className="font-medium">{t("total")}</TableCell>
              {(["income", "expenses", "cash_in", "cash_out", "net"] as const).map((k) => (
                <TableCell key={k} className="text-end font-medium tabular-nums">
                  {usd(sum(k))}
                </TableCell>
              ))}
            </TableRow>
          </TableBody>
        </Table>
        {accounts.length > 0 && (
          <>
            <h3 className="border-t px-4 pt-4 text-sm font-medium">{t("byAccount")}</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("account")}</TableHead>
                  <TableHead className="text-end">{t("debit")}</TableHead>
                  <TableHead className="text-end">{t("credit")}</TableHead>
                  <TableHead className="text-end">{t("net")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.map((a) => (
                  <TableRow key={a.code}>
                    <TableCell className="text-sm">
                      <Mono className="me-2 text-xs">{a.code}</Mono>
                      {lang === "so" ? a.name_so : a.name_en}
                    </TableCell>
                    <TableCell className="text-end text-sm tabular-nums">{usd(a.debit)}</TableCell>
                    <TableCell className="text-end text-sm tabular-nums">{usd(a.credit)}</TableCell>
                    <TableCell className="text-end text-sm font-medium tabular-nums">
                      {usd(a.net)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </>
    );
  } else if (report === "arrears") {
    const r = rows as ArrearsRow[];
    const cols = ["not_due", "d1_30", "d31_90", "d91_180", "d180", "total"] as const;
    body = (
      <>
        <CardContent className="pt-5">
          <BarChart
            label={t("names.arrears")}
            format={usd0}
            data={cols
              .slice(0, 5)
              .map((c) => ({
                label: t(`buckets.${c}`),
                value: r.reduce((s, x) => s + Number(x[c]), 0),
              }))}
          />
        </CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("district")}</TableHead>
              <TableHead className="text-end">{t("invoices")}</TableHead>
              {cols.map((c) => (
                <TableHead key={c} className="text-end">
                  {t(`buckets.${c}`)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.map((x) => (
              <TableRow key={x.district_id}>
                <TableCell className="text-sm">{districtBills(x.district_id, name(x))}</TableCell>
                <TableCell className="text-end text-sm tabular-nums">{x.invoices}</TableCell>
                {cols.map((c) => (
                  <TableCell
                    key={c}
                    className={`text-end text-sm tabular-nums ${c === "total" ? "font-medium" : ""}`}
                  >
                    {usd(x[c])}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </>
    );
  } else if (report === "collection") {
    const r = rows as CollectionRow[];
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("district")}</TableHead>
            <TableHead className="text-end">{t("invoices")}</TableHead>
            <TableHead className="text-end">{t("billed")}</TableHead>
            <TableHead className="text-end">{t("collected")}</TableHead>
            <TableHead className="text-end">{t("credited")}</TableHead>
            <TableHead className="text-end">{t("outstanding")}</TableHead>
            <TableHead className="text-end">{t("rate")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {r.map((x) => (
            <TableRow key={x.district_id}>
              <TableCell className="text-sm">{districtBills(x.district_id, name(x))}</TableCell>
              <TableCell className="text-end text-sm tabular-nums">{x.invoices}</TableCell>
              <TableCell className="text-end text-sm tabular-nums">{usd(x.billed)}</TableCell>
              <TableCell className="text-end text-sm tabular-nums">{usd(x.collected)}</TableCell>
              <TableCell className="text-end text-sm tabular-nums">{usd(x.credited)}</TableCell>
              <TableCell className="text-end text-sm tabular-nums">{usd(x.outstanding)}</TableCell>
              <TableCell className="text-end text-sm font-medium tabular-nums">
                {x.rate} %
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  } else {
    const r = rows as CashierRow[];
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("cashier")}</TableHead>
            <TableHead className="text-end">{t("shifts")}</TableHead>
            <TableHead className="text-end">{t("payments")}</TableHead>
            <TableHead className="text-end">{t("amount")}</TableHead>
            <TableHead className="text-end">{t("difference")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {r.map((x) => (
            <TableRow key={x.cashier_id}>
              <TableCell className="text-sm">{x.cashier_name}</TableCell>
              <TableCell className="text-end text-sm tabular-nums">{x.shifts}</TableCell>
              <TableCell className="text-end text-sm tabular-nums">{x.payments}</TableCell>
              <TableCell className="text-end text-sm tabular-nums">{usd(x.amount)}</TableCell>
              <TableCell
                className={`text-end text-sm tabular-nums ${Number(x.difference) !== 0 ? "text-status-rejected" : ""}`}
              >
                {usd(x.difference)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }

  // Format (old LRMIS "Summary / Detailed"): every line, or summed up by one of the report's name or date columns.
  const listing =
    (report === "revenue" && view === "detail") ||
    !["revenue", "income", "arrears", "collection", "cashiers"].includes(report);
  const formatCols =
    listing && !single
      ? await reportTable(report, [], lang).then((x) =>
          x.columns.some((c) => c.sum)
            ? x.columns
                .map((c, index) => ({ label: c.label, index, ok: !c.sum && (c.kind === "text" || c.kind === "date") }))
                .filter((c) => c.ok)
            : [],
        )
      : [];
  const field = (label: string, control: React.ReactNode) => (
    <label className="grid gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      {control}
    </label>
  );
  const choice = (name: string, label: string, value: string, options: readonly string[], ns: string) =>
    field(
      label,
      <NativeSelect name={name} defaultValue={value} className="w-full">
        <option value="">{t("allLabel")}</option>
        {options.map((k) => (
          <option key={k} value={k}>
            {t(`${ns}.${k}`)}
          </option>
        ))}
      </NativeSelect>,
    );
  const periodLabel = usesRange ? `${from} – ${to}` : t("asOf", { date: new Date().toISOString().slice(0, 10) });

  return (
    <>
      <style>{`@media print { body * { visibility: hidden !important; } [data-report-print], [data-report-print] * { visibility: visible !important; } [data-report-print] { position: absolute; inset: 0 auto auto 0; width: 100%; } [data-report-print] .print-hide { display: none !important; } }`}</style>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={<DetailSwitch detail="more" lessHref={lessReportHref(report)} moreHref={reportHref(report)} />}
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-4">
          <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
            {/* Left: Report Types. Right: Report Parameters, which change with the report chosen. */}
            <Card>
              <CardContent className="space-y-3 pt-5">
                <h2 className="text-sm font-semibold">{t("reportTypes")}</h2>
                <ReportPicker
                  label={t("report")}
                  current={report}
                  groups={groups.map((g) => ({
                    label: t(`groups.${g.key}`),
                    reports: g.reports.map((r) => ({
                      value: r,
                      label: t(`names.${r}`),
                      href: `/reports?${new URLSearchParams({ r, from, to, ...placeParams }).toString()}`,
                    })),
                  }))}
                />
                <p className="text-muted-foreground text-xs">{t(`notes.${report}`)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-5">
                <h2 className="mb-3 text-sm font-semibold">{t("reportParams")}</h2>
                <ReportParamsForm className="space-y-4 text-sm">
                  <input type="hidden" name="r" value={report} />
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 [&_select]:w-full [&_select]:min-w-0">
                    {usesArea && (
                      <AreaFilter
                        key={`${district}/${section}/${sector}/${nbhd}`}
                        districts={districts}
                        sections={areaPlaces.sections}
                        sectors={areaPlaces.sectors}
                        neighbourhoods={areaPlaces.neighbourhoods}
                        initial={{ district, section, sector, nbhd }}
                      />
                    )}
                    {usesDistrict &&
                      !usesArea &&
                      districts.length > 1 &&
                      field(
                        t("district"),
                        <NativeSelect name="district" defaultValue={district} className="w-full">
                          <option value="">{t("allDistricts")}</option>
                          {districts.map((d) => (
                            <option key={d.id} value={d.id}>
                              {lang === "so" ? d.name_so : d.name_en}
                            </option>
                          ))}
                        </NativeSelect>,
                      )}
                    {report === "ownerStatement" &&
                      (ownerChosen ? (
                        <div className="grid gap-1 sm:col-span-2">
                          <span className="text-muted-foreground text-xs">{t("ownerLabel")}</span>
                          <input type="hidden" name="owner" value={filters.owner!} />
                          <p className="flex h-10 items-center gap-3 rounded-md border px-3">
                            <span className="font-medium">{ownerChosen.full_name}</span>
                            <span className="text-muted-foreground">{ownerChosen.phone ?? ""}</span>
                            <Link
                              href={`/reports?${new URLSearchParams({ r: report, from, to }).toString()}`}
                              className="text-primary ms-auto text-xs underline-offset-2 hover:underline"
                            >
                              {t("ownerChange")}
                            </Link>
                          </p>
                        </div>
                      ) : (
                        field(t("ownerLabel"), <Input name="q" defaultValue={ownerQuery} placeholder={t("ownerSearch")} />)
                      ))}
                    {report === "parcelStatement" && field(t("pun"), <Input name="pun" defaultValue={filters.pun ?? ""} className="font-mono" required />)}
                    {report === "parcelCard" && field(t("accountNo"), <Input name="account" defaultValue={filters.account ?? ""} className="font-mono" required />)}
                    {report === "certificates" && (
                      <>
                        {field(t("pun"), <Input name="pun" defaultValue={filters.pun ?? ""} className="font-mono" />)}
                        {field(t("serialNo"), <Input name="serial" defaultValue={filters.serial ?? ""} className="font-mono" />)}
                      </>
                    )}
                    {usesPos &&
                      desks.length > 0 &&
                      field(
                        t("pos"),
                        <NativeSelect name="pos" defaultValue={pos || "all"} className="w-full">
                          {!locked && <option value="all">{t("allPos")}</option>}
                          {desks.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.code} · {p.name}
                            </option>
                          ))}
                        </NativeSelect>,
                      )}
                    {report === "payments" && (
                      <>
                        {field(
                          t("receiptType"),
                          <NativeSelect name="fee" defaultValue={fee ?? ""} className="w-full">
                            <option value="">{t("allLabel")}</option>
                            {feeTypes.map((f) => (
                              <option key={f.code} value={f.code}>
                                {lang === "so" ? f.name_so : f.name_en}
                              </option>
                            ))}
                            <option value="credit">{t("unallocated")}</option>
                          </NativeSelect>,
                        )}
                        {choice("method", t("method"), method ?? "", PAYMENT_METHODS, "methods")}
                      </>
                    )}
                    {report === "invoices" && choice("state", t("status"), filters.state ?? "", BILL_STATES, "billStates")}
                    {report === "parcels" && (
                      <>
                        {choice("approval", t("approval"), filters.approval ?? "", APPROVALS, "approvals")}
                        {choice("type", t("typeLabel"), filters.regType ?? "", REG_TYPES, "regTypes")}
                      </>
                    )}
                    {report === "surveyZones" && choice("state", t("status"), filters.state ?? "", ZONE_STATES, "zoneStates")}
                    {report === "cards" && (
                      <>
                        {choice("state", t("status"), filters.state ?? "", CARD_STATES, "cardStates")}
                        {choice("reason", t("reason"), filters.reason ?? "", CARD_REASONS, "cardReasons")}
                      </>
                    )}
                    {report === "certificates" && choice("state", t("status"), filters.state ?? "", CERT_STATES, "certStates")}
                    {isRevenue && (
                      <>
                        {choice("check", t("checkStatusLabel"), checkSt ?? "", CHECK_STATUSES, "checkStatus")}
                        {choice("bill", t("billStatusLabel"), billSt ?? "", BILL_STATUSES, "billStatus")}
                        {field(
                          t("viewLabel"),
                          <NativeSelect name="view" defaultValue={view} className="w-full">
                            {REVENUE_VIEWS.map((k) => (
                              <option key={k} value={k}>
                                {t(`views.${k}`)}
                              </option>
                            ))}
                          </NativeSelect>,
                        )}
                      </>
                    )}
                    {report === "collections" &&
                      field(
                        t("groupBy"),
                        <NativeSelect name="by" defaultValue={by} className="w-full">
                          {COLLECTION_BY.map((b) => (
                            <option key={b} value={b}>
                              {t(`by.${b}`)}
                            </option>
                          ))}
                        </NativeSelect>,
                      )}
                    {BASIS_REPORTS.includes(report) &&
                      field(
                        t("basisLabel"),
                        <NativeSelect name="basis" defaultValue={basis} className="w-full">
                          {COLLECTION_BASIS.map((b) => (
                            <option key={b} value={b}>
                              {t(`basis.${b}`)}
                            </option>
                          ))}
                        </NativeSelect>,
                      )}
                    {formatCols.length > 0 &&
                      field(
                        t("format"),
                        <NativeSelect name="group" defaultValue={shape.group === null ? "" : String(shape.group)} className="w-full">
                          <option value="">{t("formatDetailed")}</option>
                          {formatCols.map((c) => (
                            <option key={c.index} value={c.index}>
                              {t("formatSummaryBy", { column: c.label })}
                            </option>
                          ))}
                        </NativeSelect>,
                      )}
                    {usesRange && (
                      <>
                        {field(t("startDate"), <Input type="date" name="from" defaultValue={from} />)}
                        {field(t("endDate"), <Input type="date" name="to" defaultValue={to} />)}
                      </>
                    )}
                  </div>
                  <div className="flex justify-end border-t pt-4">
                    <Button type="submit" name="go" value="1">
                      <BarChart3 aria-hidden />
                      {t("generate")}
                    </Button>
                  </div>
                </ReportParamsForm>
              </CardContent>
            </Card>
          </div>
          <div className={`flex flex-wrap items-center gap-2 text-xs ${go ? "" : "hidden"}`}>
            <span className="text-muted-foreground">{t("related")}</span>
            {RELATED_REPORTS[report].filter(canOpen).map((r) => (
              <Link
                key={r}
                href={reportHref(r)}
                className="hover:bg-muted rounded-full border px-2.5 py-0.5"
              >
                {t(`names.${r}`)}
              </Link>
            ))}
          </div>
          {status && (
            <Card>
              <CardContent className="grid gap-4 pt-5 lg:grid-cols-[1fr_1.2fr]">
                <div className="space-y-2 text-sm">
                  <p className="font-medium">{t("verificationTitle")}</p>
                  <ul className="grid grid-cols-2 gap-2">
                    {(["reconciled", "verified", "pending", "disputed"] as const).map((k) => (
                      <li key={k} className="rounded-md border px-3 py-2">
                        <span className="text-muted-foreground block text-xs">
                          {tc(`status.${k}`)}
                        </span>
                        <span className="font-medium tabular-nums">{usd(status[k].amount)}</span>{" "}
                        <span className="text-muted-foreground text-xs">· {status[k].n}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-muted-foreground text-xs">
                    {t("approvalsLine", { approved: status.approved, waiting: status.waiting })}
                    {status.approvers
                      ? ` · ${t("approvedByLine", { names: status.approvers })}`
                      : ""}
                  </p>
                </div>
                {compare && (
                  <div className="text-sm">
                    <p className="mb-2 font-medium">
                      {t("compareTitle", {
                        from: compare[0]!.previous_from,
                        to: compare[0]!.previous_to,
                      })}
                    </p>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead />
                          <TableHead className="text-end">{t("thisPeriod")}</TableHead>
                          <TableHead className="text-end">{t("previousPeriod")}</TableHead>
                          <TableHead className="text-end">{t("change")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {[
                          ...compare.filter((c) => c.current_amount || c.previous_amount),
                          {
                            channel: "total",
                            current_amount: compare.reduce((s, c) => s + c.current_amount, 0),
                            previous_amount: compare.reduce((s, c) => s + c.previous_amount, 0),
                          },
                        ].map((c) => {
                          const change = c.previous_amount
                            ? ((c.current_amount - c.previous_amount) / c.previous_amount) * 100
                            : null;
                          return (
                            <TableRow
                              key={c.channel}
                              className={c.channel === "total" ? "font-medium" : ""}
                            >
                              <TableCell>
                                {c.channel === "total"
                                  ? t("grandTotal")
                                  : tc(`channels.${c.channel}`)}
                              </TableCell>
                              <TableCell className="text-end tabular-nums">
                                {usd(c.current_amount)}
                              </TableCell>
                              <TableCell className="text-end tabular-nums">
                                {usd(c.previous_amount)}
                              </TableCell>
                              <TableCell
                                className={`text-end tabular-nums ${change === null ? "" : change < 0 ? "text-status-rejected" : "text-status-approved"}`}
                              >
                                {change === null
                                  ? "—"
                                  : `${change > 0 ? "+" : ""}${format.number(change, { maximumFractionDigits: 1 })} %`}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          <Card className="overflow-hidden" data-report-print>
            {go && (
              <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
                <div className="min-w-0">
                  <h2 className="font-semibold">{t(`names.${report}`)}</h2>
                  <p className="text-muted-foreground text-xs">
                    {[
                      ownerChosen?.full_name,
                      filters.pun,
                      filters.account,
                      district ? districts.find((d) => d.id === district)?.[lang === "so" ? "name_so" : "name_en"] : t("allDistricts"),
                      single && report !== "ownerStatement" ? null : periodLabel,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {rows.length > 0 && (
                  <div className="print-hide ms-auto flex flex-wrap gap-1">
                    <ReportPrintButton label={t("print")} />
                    {viewer.can("reports.export") && (
                      <>
                        <Button size="sm" variant="outline" asChild>
                          <a href={`/api/exports/reports/${report}?format=pdf&${qs}`}>
                            <FileText aria-hidden />
                            {t("pdf")}
                          </a>
                        </Button>
                        <Button size="sm" variant="outline" asChild>
                          <a href={`/api/exports/reports/${report}?format=xlsx&${qs}`}>
                            <FileSpreadsheet aria-hidden />
                            {t("xlsx")}
                          </a>
                        </Button>
                        <Button size="sm" variant="ghost" asChild>
                          <a href={`/api/exports/reports/${report}?format=csv&${qs}`}>
                            <Download aria-hidden />
                            {t("csv")}
                          </a>
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
            {body}
          </Card>
        </div>
        {viewer.can("reports.assistant") && <AssistantPanel />}
      </div>
    </>
  );
}
