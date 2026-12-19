import { RowsSelect } from "@dhulka/ui/table-body";
import { tableRows } from "@/lib/server/table-rows";
import { Button } from "@dhulka/ui/button";
import { Card } from "@dhulka/ui/card";
import { NativeSelect } from "@dhulka/ui/form-controls";
import { Input } from "@dhulka/ui/input";
import { EmptyState, Mono, PageHeader } from "@dhulka/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dhulka/ui/table";
import { Building2, Info } from "lucide-react";
import { getFormatter, getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { AutoSubmitForm } from "@/components/forms/auto-submit-form";
import { ParcelsTabs } from "@/components/shell/section-tabs";
import { Link } from "@/i18n/navigation";
import { requirePermission } from "@/lib/server/auth";
import { listApartments, listSingleBuildings } from "@/lib/server/apartments";
import { Pager } from "@/components/admin/pager";
import { fullHouseNo } from "@/lib/house-no";

export async function generateMetadata() {
  const t = await getTranslations("apartments");
  return { title: t("title") };
}

/** Apartment buildings split into flats · apartments with one owner · storey buildings with one owner · compounds. */
const KINDS = ["flats", "apartment", "storey", "compound"] as const;

/** Apartments: every flats building (or compound), how many flats it has, how many are registered, and what it owes. */
export default async function ApartmentsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const size = await tableRows();
  const viewer = await requirePermission(locale, "apartments.view");
  const tparcels = await getTranslations("parcels");
  const t = await getTranslations("apartments");
  const format = await getFormatter();
  const lang = await getLocale();
  const sp = await searchParams;
  // The old "single" tab (both types together) now opens Apartments.
  const asked = sp.kind === "single" ? "apartment" : (sp.kind ?? "");
  const kind = (KINDS as readonly string[]).includes(asked) ? (asked as (typeof KINDS)[number]) : "flats";
  const q = (sp.q ?? "").slice(0, 40);
  const owing = sp.owing === "1";
  const page = Math.max(1, Number(sp.page) || 1);
  const oneOwner = kind === "apartment" || kind === "storey";
  const single = oneOwner ? await listSingleBuildings({ q, owing, type: kind, page, size }) : null;
  const rows = kind === "flats" || kind === "compound" ? await listApartments({ layout: kind, q, owing }) : [];
  const usd = (n: number) => format.number(n, { style: "currency", currency: "USD" });
  const name = (x: { name_so: string; name_en: string } | null) => (x ? (lang === "so" ? x.name_so : x.name_en) : "");

  return (
    <>
      {/* A tab of Parcels: Partial registration · Registered · Apartments. */}
      <PageHeader title={tparcels("title")} description={t("subtitle")}>
        <ParcelsTabs viewer={viewer} active="apartments" />
      </PageHeader>
      <Card className="overflow-hidden">
        {/* Search, "All / Still owing" and the building type (dropdowns): all apply at once. */}
        <AutoSubmitForm className="flex flex-wrap items-center gap-3 border-b p-3">
          <Input name="q" defaultValue={q} placeholder={t("search")} aria-label={t("search")} className="max-w-md" />
          <NativeSelect name="owing" defaultValue={owing ? "1" : ""} aria-label={t("owingLabel")} className="w-auto min-w-40">
            <option value="">{t("all")}</option>
            <option value="1">{t("owing")}</option>
          </NativeSelect>
          <NativeSelect name="kind" defaultValue={kind} aria-label={t("kindLabel")} className="w-auto min-w-52">
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kinds.${k}`)}
              </option>
            ))}
          </NativeSelect>
          <RowsSelect bar />
          <span className="text-muted-foreground ms-auto text-xs">{t("count", { count: single ? single.total : rows.length })}</span>
        </AutoSubmitForm>
        {single ? (
          single.rows.length === 0 ? (
            <EmptyState icon={<Building2 />} title={t("emptyTitle")} description={t("singleEmpty")} />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("building")}</TableHead>
                    <TableHead className="hidden md:table-cell">{t("place")}</TableHead>
                    <TableHead>{t("owner")}</TableHead>
                    <TableHead className="text-end">{t("storeys")}</TableHead>
                    <TableHead className="text-end">{t("owed")}</TableHead>
                    <TableHead className="text-end">{t("actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody paged={false}>
                  {single.rows.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell>
                        <Link href={`/parcels/${b.id}`} className="font-medium hover:text-primary">
                          <Mono>{b.pun ?? "—"}</Mono>
                        </Link>
                        {b.house_no && <div className="text-xs text-muted-foreground">{fullHouseNo(b.neighbourhood?.code, b.house_no)}</div>}
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">
                        {name(b.neighbourhood)}
                        <div className="text-xs text-muted-foreground">{name(b.district)}</div>
                      </TableCell>
                      <TableCell className="max-w-56 truncate text-sm">{b.owners}</TableCell>
                      <TableCell className="text-end text-sm tabular-nums">{b.upper_storeys}</TableCell>
                      <TableCell className={`text-end text-sm tabular-nums ${b.owed > 0 ? "" : "text-muted-foreground"}`}>{b.owed > 0 ? usd(b.owed) : t("paid")}</TableCell>
                      <TableCell>
                        <div className="flex justify-end">
                          <Button asChild variant="ghost" size="icon-sm">
                            <Link href={`/parcels/${b.id}`} aria-label={t("openLand")} title={t("openLand")}>
                              <Info aria-hidden />
                            </Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pager
                page={page}
                pages={Math.max(1, Math.ceil(single.total / size))}
                href={(p) => `/apartments?${new URLSearchParams({ kind, page: String(p), ...(owing ? { owing: "1" } : {}), ...(q ? { q } : {}) })}`}
              />
            </>
          )
        ) : rows.length === 0 ? (
          <EmptyState icon={<Building2 />} title={t("emptyTitle")} description={t("emptyBody")} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("building")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("place")}</TableHead>
                <TableHead className="text-end">{kind === "flats" ? t("flats") : t("houses")}</TableHead>
                <TableHead className="text-end">{t("registered")}</TableHead>
                <TableHead className="text-end">{t("partial")}</TableHead>
                <TableHead className="text-end">{t("owed")}</TableHead>
                <TableHead className="hidden lg:table-cell">{t("manager")}</TableHead>
                <TableHead className="text-end">{t("actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>
                    <Link href={`/apartments/${b.id}`} className="hover:text-primary font-medium">
                      <Mono>{b.pun ?? b.house_no ?? "—"}</Mono>
                    </Link>
                    <div className="text-muted-foreground text-xs">
                      {[b.building_no && t("buildingNo", { no: b.building_no }), kind === "flats" && b.floors ? t("floorCount", { count: b.floors }) : null].filter(Boolean).join(" · ")}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-sm md:table-cell">
                    {name(b.neighbourhood)}
                    <div className="text-muted-foreground text-xs">{name(b.district)}</div>
                  </TableCell>
                  <TableCell className="text-end text-sm tabular-nums">{b.units}</TableCell>
                  <TableCell className="text-end text-sm tabular-nums">{b.registered}</TableCell>
                  <TableCell className="text-end text-sm tabular-nums">{b.partial}</TableCell>
                  <TableCell className={`text-end text-sm tabular-nums ${b.owed > 0 ? "" : "text-muted-foreground"}`}>{b.owed > 0 ? usd(b.owed) : t("paid")}</TableCell>
                  <TableCell className="hidden text-sm lg:table-cell">
                    {b.manager_name ?? "—"}
                    {b.manager_phone && <div className="text-muted-foreground text-xs">{b.manager_phone}</div>}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-0.5">
                      <Button asChild variant="ghost" size="icon-sm" className="text-status-partial">
                        <Link href={`/apartments/${b.id}`} aria-label={t("viewFlats")} title={t("viewFlats")}>
                          <Building2 aria-hidden />
                        </Link>
                      </Button>
                      <Button asChild variant="ghost" size="icon-sm">
                        <Link href={`/parcels/${b.id}`} aria-label={t("openLand")} title={t("openLand")}>
                          <Info aria-hidden />
                        </Link>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );
}
