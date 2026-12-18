import { Button } from "@dhulka/ui/button";
import { Card } from "@dhulka/ui/card";
import { NativeSelect } from "@dhulka/ui/form-controls";
import { Input } from "@dhulka/ui/input";
import { EmptyState, Mono, PageHeader } from "@dhulka/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dhulka/ui/table";
import { ArrowDown, ArrowUp, ArrowUpDown, Banknote, ChevronDown, Download, Eye, Receipt, SlidersHorizontal } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { NumberPager } from "@/components/admin/number-pager";
import { CancelInvoiceIcon } from "@/components/billing/invoice-actions";
import { InvoicePrintNow } from "@/components/billing/invoice-print-now";
import { InvoiceTools } from "@/components/billing/invoice-tools";
import { PAGE_SIZES } from "@/components/billing/page-sizes";
import { PlaceSelects } from "@/components/billing/place-selects";
import { InvoiceStatusBadge } from "@/components/billing/status";
import { EntriesSelect } from "@/components/billing/table-controls";
import { Link } from "@/i18n/navigation";
import { listedFeeTypes } from "@/lib/fees";
import { fullHouseNo } from "@/lib/house-no";
import { requirePermission } from "@/lib/server/auth";
import { billingCounts, INVOICE_LANDS, invoicePage, invoicePageFilters, type InvoiceFilter, type InvoicePageSort } from "@/lib/server/billing";
import { myDistricts } from "@/lib/server/scope";
import { createClient } from "@/lib/supabase/server";
import { SearchForm } from "@/components/forms/search-form";

export async function generateMetadata() {
  const t = await getTranslations("billing");
  return { title: t("invoicesTitle") };
}

// "All" first: the page opens on every bill, paid ones included.
const FILTERS: InvoiceFilter[] = ["any", "open", "overdue", "paid", "cancelled"];

/** Every bill in the user's districts: totals, search, filters, sorting, export, and the land and owner of each. */
export default async function InvoicesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requirePermission(locale, "invoices.view");
  const t = await getTranslations("billing");
  const format = await getFormatter();
  const sp = await searchParams;
  const canPrint = viewer.can("invoices.print");
  const canCancel = viewer.can("invoices.cancel");
  const canCollect = viewer.can("cashier.view");
  const f = invoicePageFilters(sp);
  const page = Math.max(1, Number(sp.page) || 1);
  const size = (PAGE_SIZES as readonly number[]).includes(Number(sp.size)) ? Number(sp.size) : 10;
  const supabase = await createClient();
  // The places under the chosen ones, so the filter opens showing them.
  const placeRows = (q: PromiseLike<{ data: unknown }> | null) => (q ? Promise.resolve(q).then((r) => (r.data ?? []) as { id: string; code: string | null; name_so: string; name_en: string }[]) : Promise.resolve([]));
  const [sectionOptions, sectorOptions, neighbourhoodOptions] = await Promise.all([
    placeRows(f.district ? supabase.from("sections").select("id, code, name_so, name_en").eq("district_id", f.district).order("code") : null),
    placeRows(f.section ? supabase.from("sectors").select("id, code, name_so, name_en").eq("section_id", f.section).order("code") : null),
    placeRows(f.sector ? supabase.from("neighbourhoods").select("id, code, name_so, name_en").eq("sector_id", f.sector).is("deleted_at", null).order("code") : null),
  ]);
  const [{ rows, total, sums }, counts, districts, fees, periods] = await Promise.all([
    invoicePage({ ...f, page, size }),
    billingCounts(),
    myDistricts(),
    supabase.from("fee_types").select("code, name_so, name_en, active").order("sort").order("name_en"),
    supabase.rpc("invoice_years"),
  ]);
  const years = (periods.data ?? []) as string[];
  const nm = (o: { name_so: string | null; name_en: string | null }) => (locale === "so" ? o.name_so : o.name_en) ?? "";

  // Everything the URL carries, so sorting, paging and the page size keep the filter and search.
  const query: Record<string, string> = Object.fromEntries(
    Object.entries({
      f: f.filter !== "any" ? f.filter : undefined,
      land: f.land,
      fee: f.fee,
      district: f.district,
      section: f.section,
      sector: f.sector,
      neighbourhood: f.neighbourhood,
      period: f.period,
      q: f.q,
      from: f.from,
      to: f.to,
      sort: f.sort,
      dir: f.sort ? f.dir : undefined,
      size: String(size),
    }).filter(([, v]) => v),
  ) as Record<string, string>;
  const link = (over: Record<string, string | undefined>) => {
    const next = new URLSearchParams(Object.entries({ ...query, ...over }).filter(([, v]) => v) as [string, string][]);
    return `/invoices?${next.toString()}`;
  };
  const exportHref = (fmt: string) => {
    const p = new URLSearchParams(Object.entries(query).filter(([k]) => k !== "size"));
    p.set("format", fmt);
    return `/api/exports/invoices?${p.toString()}`;
  };
  const day = (d: string) => format.dateTime(new Date(`${d.slice(0, 10)}T00:00:00`), { dateStyle: "medium" });
  const money = (n: number) => format.number(Number(n), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usd = (n: number) => format.number(Number(n), { style: "currency", currency: "USD" });
  const filtered = Object.keys(query).some((k) => k !== "size" && k !== "sort" && k !== "dir");

  const Sort = ({ by, children, end }: { by: InvoicePageSort; children: React.ReactNode; end?: boolean }) => (
    <Link
      href={link({ sort: by, dir: f.sort === by && f.dir === "desc" ? "asc" : "desc", page: undefined })}
      className={`inline-flex items-center gap-1 hover:text-foreground ${f.sort === by ? "text-primary" : ""} ${end ? "flex-row-reverse" : ""}`}
    >
      {children}
      {f.sort === by ? (
        f.dir === "asc" ? (
          <ArrowUp className="size-3.5" aria-hidden />
        ) : (
          <ArrowDown className="size-3.5" aria-hidden />
        )
      ) : (
        <ArrowUpDown className="size-3.5 opacity-50" aria-hidden />
      )}
    </Link>
  );

  return (
    <>
      <PageHeader title={t("invoicesTitle")} description={t("invoicesSubtitle")}>
        {/* The totals of everything the filters match (cancelled bills left out). */}
        {/* One slim line of figures, and a thin bar: paid / still owed (not yet due) / overdue, as parts of what was billed. */}
        <div className="space-y-2">
          <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
            <Sum label={t("sums.count")} value={format.number(total)} />
            <Sum label={t("sums.billed")} value={usd(sums.billed)} />
            <Sum label={t("sums.paid")} value={usd(sums.paid)} dot="bg-success" />
            <Sum label={t("sums.outstanding")} value={usd(sums.outstanding)} dot="bg-warning" />
            <Link href={link({ f: "overdue", page: undefined })} className="hover:underline">
              <Sum label={t("sums.overdue", { n: sums.overdue_count })} value={usd(sums.overdue)} dot="bg-danger" />
            </Link>
          </dl>
          {sums.billed > 0 && (
            <div className="bg-muted flex h-1.5 max-w-xl overflow-hidden rounded-full" aria-hidden>
              <div className="bg-success" style={{ width: `${(sums.paid / sums.billed) * 100}%` }} />
              <div className="bg-warning" style={{ width: `${(Math.max(sums.outstanding - sums.overdue, 0) / sums.billed) * 100}%` }} />
              <div className="bg-danger" style={{ width: `${(sums.overdue / sums.billed) * 100}%` }} />
            </div>
          )}
        </div>
      </PageHeader>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b p-3">
          <SearchForm className="flex w-full items-center text-sm sm:w-auto" role="search">
            {Object.entries(query)
              .filter(([k]) => k !== "q")
              .map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
            <Input id="invoice-search" name="q" defaultValue={f.q} placeholder={t("searchInvoicesMore")} aria-label={t("table.search")} className="w-full sm:w-80" />
          </SearchForm>
          <details className="relative">
            <summary className="bg-field hover:border-foreground/30 inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-md border px-3 text-sm font-medium select-none [&::-webkit-details-marker]:hidden">
              <SlidersHorizontal className="size-4" aria-hidden />
              {t("table.filter")}
              {filtered && <span className="bg-primary size-1.5 rounded-full" aria-hidden />}
              <ChevronDown className="text-muted-foreground size-4" aria-hidden />
            </summary>
            <SearchForm className="absolute start-0 z-20 mt-2 grid w-[min(22rem,calc(100vw-3rem))] gap-3 rounded-lg border bg-popover p-4 shadow-sm">
              <input type="hidden" name="size" value={size} />
              {f.q && <input type="hidden" name="q" value={f.q} />}
              <label className="grid gap-1 text-sm">
                <span className="text-xs text-muted-foreground">{t("statusLabel")}</span>
                <NativeSelect name="f" defaultValue={f.filter} className="h-9 w-auto">
                  {FILTERS.map((x) => (
                    <option key={x} value={x}>
                      {t(`filters.${x}`)}
                      {x === "overdue" && counts.invoices_overdue > 0 ? ` (${counts.invoices_overdue})` : ""}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="text-xs text-muted-foreground">{t("table.landFilter")}</span>
                <NativeSelect name="land" defaultValue={f.land ?? ""} className="h-9 w-auto">
                  <option value="">{t("land_any")}</option>
                  {INVOICE_LANDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`land_${k}`)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="text-xs text-muted-foreground">{t("feeType")}</span>
                <NativeSelect name="fee" defaultValue={f.fee ?? ""} className="h-9 w-auto">
                  <option value="">{t("table.allFees")}</option>
                  {listedFeeTypes((fees.data ?? []) as { code: string; name_so: string; name_en: string; active: boolean }[]).map((x) => (
                    <option key={x.code} value={x.code}>
                      {nm(x)}
                      {x.active ? "" : ` (${t("off")})`}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <PlaceSelects
                districts={districts}
                initial={{ district: f.district, section: f.section, sector: f.sector, neighbourhood: f.neighbourhood }}
                initialOptions={{ section: sectionOptions, sector: sectorOptions, neighbourhood: neighbourhoodOptions }}
                districtLabel={t("district")}
                anyDistrict={t("anyDistrict")}
              />
              <label className="grid gap-1 text-sm">
                <span className="text-xs text-muted-foreground">{t("year")}</span>
                <NativeSelect name="period" defaultValue={f.period ?? ""} className="h-9 w-auto">
                  <option value="">{t("anyYear")}</option>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 text-sm">
                  <span className="text-xs text-muted-foreground">{t("table.from")}</span>
                  <Input type="date" name="from" defaultValue={f.from ?? ""} />
                </label>
                <label className="grid gap-1 text-sm">
                  <span className="text-xs text-muted-foreground">{t("table.to")}</span>
                  <Input type="date" name="to" defaultValue={f.to ?? ""} />
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <Link href={`/invoices?size=${size}`} className="inline-flex h-9 items-center rounded-md border px-3 text-sm hover:bg-muted">
                  {t("table.clear")}
                </Link>
                <Button type="submit" size="sm">
                  {t("table.apply")}
                </Button>
              </div>
            </SearchForm>
          </details>
          <EntriesSelect size={size} query={query} />
          {filtered && (
            <Link href={`/invoices?size=${size}`} className="text-sm text-muted-foreground hover:text-foreground hover:underline">
              {t("table.clear")}
            </Link>
          )}
          <span className="ms-auto flex flex-wrap items-center gap-2">
            {viewer.can("invoices.export") && (
              <>
                <Button asChild size="sm" variant="outline">
                  <a href={exportHref("xlsx")}>
                    <Download aria-hidden />
                    Excel
                  </a>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a href={exportHref("pdf")}>
                    <Download aria-hidden />
                    PDF
                  </a>
                </Button>
              </>
            )}
            <InvoiceTools canFixDuplicates={viewer.can("invoices.cancel")} canCreateMissing={viewer.can("invoices.create")} canEditAmount={viewer.can("invoices.update")} />
          </span>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={<Receipt />} title={t("noInvoices")} description={t("noInvoicesBody")} />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <Sort by="number">{t("table.reference")}</Sort>
                  </TableHead>
                  <TableHead>
                    <Sort by="issue_date">{t("table.transactionDate")}</Sort>
                  </TableHead>
                  <TableHead>
                    <Sort by="due_date">{t("table.dateDue")}</Sort>
                  </TableHead>
                  <TableHead>{t("table.pun")}</TableHead>
                  <TableHead>{t("table.owner")}</TableHead>
                  <TableHead>{t("feeType")}</TableHead>
                  <TableHead className="text-end">
                    <Sort by="total" end>
                      {t("table.amount")}
                    </Sort>
                  </TableHead>
                  <TableHead className="text-end">
                    <Sort by="paid" end>
                      {t("table.paid")}
                    </Sort>
                  </TableHead>
                  <TableHead className="text-end">
                    <Sort by="balance" end>
                      {t("table.balance")}
                    </Sort>
                  </TableHead>
                  <TableHead>{t("statusLabel")}</TableHead>
                  <TableHead className="text-end">{t("actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((i) => {
                  const partial = ["draft", "surveyed", "verified"].includes(i.land_status ?? "");
                  const demolished = i.building_state === "demolished";
                  const open = (i.status === "issued" || i.status === "partially_paid") && Number(i.balance) > 0;
                  return (
                    <TableRow key={i.id}>
                      <TableCell>
                        <Link href={`/invoices/${i.id}`} className="hover:text-primary">
                          <Mono className="whitespace-nowrap">{i.number}</Mono>
                        </Link>
                        <span className="block text-xs text-muted-foreground">{i.period}</span>
                      </TableCell>
                      <TableCell className="text-sm whitespace-nowrap">{day(i.issue_date)}</TableCell>
                      <TableCell className={`text-sm whitespace-nowrap ${open && i.due_date < new Date().toISOString().slice(0, 10) ? "text-danger" : ""}`}>{day(i.due_date)}</TableCell>
                      <TableCell className="text-sm whitespace-nowrap">
                        {i.parcel_id ? (
                          <Link href={`/parcels/${i.parcel_id}`} className="hover:text-primary">
                            <Mono>{i.pun ?? i.account_no ?? "—"}</Mono>
                          </Link>
                        ) : (
                          "—"
                        )}
                        <span className="block text-xs text-muted-foreground">{[fullHouseNo(i.nb_code, i.house_no), nm({ name_so: i.district_so, name_en: i.district_en })].filter(Boolean).join(" · ")}</span>
                      </TableCell>
                      <TableCell className="max-w-48 text-sm">
                        <span className="block truncate" title={i.owners ?? ""}>
                          {i.owners ?? "—"}
                        </span>
                        {i.phone && (
                          <span className="text-xs text-muted-foreground tabular-nums" dir="ltr">
                            {i.phone}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">{nm({ name_so: i.fee_so, name_en: i.fee_en }) || "—"}</TableCell>
                      <TableCell className="text-end text-sm tabular-nums">{money(i.total)}</TableCell>
                      <TableCell className="text-end text-sm tabular-nums text-success">{Number(i.paid) > 0 ? money(i.paid) : "—"}</TableCell>
                      <TableCell className={`text-end text-sm font-medium tabular-nums ${open ? "text-warning" : ""}`}>{money(i.balance)}</TableCell>
                      <TableCell>
                        <InvoiceStatusBadge status={i.status} dueDate={i.due_date} />
                        {demolished ? (
                          <span className="block pt-1 text-xs text-muted-foreground">{t("landDemolishedShort")}</span>
                        ) : (
                          partial && <span className="block pt-1 text-xs text-muted-foreground">{t("landPartialShort")}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-0.5">
                          <Button variant="ghost" size="icon-sm" className="text-primary" asChild>
                            <Link href={`/invoices/${i.id}`} aria-label={t("viewInvoice")} title={t("viewInvoice")}>
                              <Eye aria-hidden />
                            </Link>
                          </Button>
                          {/* Take the money at the cashier: registered land only (district cashiers don't take partial land). */}
                          {canCollect && open && !partial && !demolished && (
                            <Button variant="ghost" size="icon-sm" className="text-success" asChild>
                              <Link href={`/cashier?find=${encodeURIComponent(i.number)}`} aria-label={t("takePayment")} title={t("takePayment")}>
                                <Banknote aria-hidden />
                              </Link>
                            </Button>
                          )}
                          {i.status !== "cancelled" && canPrint && <InvoicePrintNow id={i.id} iconOnly />}
                          {canCancel && i.status === "issued" && !(Number(i.paid) > 0) && <CancelInvoiceIcon id={i.id} number={i.number} />}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        <NumberPager page={page} pages={Math.max(1, Math.ceil(total / size))} total={total} size={size} href={(p) => link({ page: String(p) })} />
      </Card>
    </>
  );
}

/** One figure in the summary line: a small label, then the amount (with a coloured dot matching the bar below). */
function Sum({ label, value, dot }: { label: string; value: string; dot?: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-muted-foreground inline-flex items-center gap-1.5">
        {dot && <span className={`size-2 rounded-full ${dot}`} aria-hidden />}
        {label}
      </dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
