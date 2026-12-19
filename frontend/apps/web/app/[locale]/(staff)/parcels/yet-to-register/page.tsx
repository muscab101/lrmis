import { RowsSelect } from "@dhulka/ui/table-body";
import { tableRows } from "@/lib/server/table-rows";
import { Card, CardContent, CardHeader, CardTitle } from "@dhulka/ui/card";
import { NativeSelect } from "@dhulka/ui/form-controls";
import { EmptyState, Mono, PageHeader } from "@dhulka/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dhulka/ui/table";
import { MapPinOff } from "lucide-react";
import { getFormatter, getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { NumberPager } from "@/components/admin/number-pager";
import { StageCards } from "@/components/shell/stage-cards";
import { Link } from "@/i18n/navigation";
import { requirePermission } from "@/lib/server/auth";
import { ZoneAssigner } from "@/components/parcels/zone-assigner";
import { ZoneTable } from "@/components/parcels/zone-table";
import { neighbourhoodStatus } from "@/lib/server/parcels";
import { listRemapZones, listUnmappedLand, listZones, zoneFinished, zonePlaces } from "@/lib/server/zones";
import { UnmappedLandTable } from "@/components/parcels/unmapped-land-table";
import { RemapZoneTable } from "@/components/parcels/remap-zone-table";
import { listDistricts } from "@/lib/server/users";
import { createClient } from "@/lib/supabase/server";
import { tabClass } from "@/components/shell/tabs";
import { AutoSubmitForm } from "@/components/forms/auto-submit-form";

export async function generateMetadata() {
  const t = await getTranslations("yetToRegister");
  return { title: t("title") };
}

const TABS = ["zones", "waiting", "not_started"] as const;
type Tab = (typeof TABS)[number];

/**
 * Assign neighbourhoods to surveyors (district → section → sector → neighbourhood, its capacity, the
 * surveyor), follow the assigned zones, and see where land is waiting or nothing is registered yet.
 */
export default async function YetToRegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const size = await tableRows();
  const viewer = await requirePermission(locale, "parcels.yet_to_register");
  const t = await getTranslations("yetToRegister");
  const format = await getFormatter();
  const lang = await getLocale();
  const sp = await searchParams;
  // Survey zones are for survey staff; everyone else starts on the neighbourhoods still waiting.
  const seesZones = viewer.can("surveys.view");
  const tab: Tab =
    (TABS as readonly string[]).includes(sp.tab ?? "") && (sp.tab !== "zones" || seesZones)
      ? (sp.tab as Tab)
      : seesZones
        ? "zones"
        : "waiting";
  const supabase = await createClient();
  const [all, { data: mine }] = await Promise.all([
    listDistricts(),
    supabase.rpc("user_district_ids"),
  ]);
  const allowed = new Set((mine as string[] | null) ?? []);
  const districts = all.filter((d) => allowed.has(d.id));
  const district = districts.some((d) => d.id === sp.district) ? sp.district! : "";
  const canAssign = viewer.can("surveys.assign");
  // The Zones tab shows survey zones (new land), or with job=remap the remapping given out and how it goes.
  const remapView = sp.job === "remap";
  // Remapping shows the land with no real map yet (default), or the remapping given out and how it goes.
  const remapList = sp.list === "given" ? "given" : "unmapped";
  const LEVELS = ["district", "section", "sector", "neighbourhood"] as const;
  const remapArea =
    LEVELS.includes(sp.level as (typeof LEVELS)[number]) && /^[0-9a-f-]{36}$/i.test(sp.area ?? "")
      ? { level: sp.level as (typeof LEVELS)[number], id: sp.area! }
      : null;
  const unmappedPage = Math.max(Number(sp.upage) || 1, 1);
  const [allStatus, zones, remapZones, places, unmapped] = await Promise.all([
    // The assign box can pick any district, so the list's district filter is applied afterwards.
    neighbourhoodStatus(canAssign ? null : district || null),
    seesZones ? listZones(!canAssign, "any") : Promise.resolve([]),
    seesZones && remapView ? listRemapZones(!canAssign, sp.closed === "1") : Promise.resolve([]),
    canAssign ? zonePlaces(districts.map((d) => d.id)) : Promise.resolve(null),
    seesZones && remapView && remapList === "unmapped"
      ? listUnmappedLand(remapArea ?? (district ? { level: "district", id: district } : null), "all", unmappedPage, size).catch(() => ({ rows: [], counts: null }))
      : Promise.resolve(null),
  ]);
  const status = district ? allStatus.filter((r) => r.district_id === district) : allStatus;
  // Finished zones (closed, or every house recorded) leave the list; "Show finished zones too" brings them back.
  const districtZones = district ? zones.filter((z) => z.district_id === district) : zones;
  const openZones = districtZones.filter((z) => !zoneFinished(z));
  const shownZones = sp.closed === "1" ? districtZones : openZones;
  const shownRemaps = district ? remapZones.filter((z) => z.district_id === district) : remapZones;
  const openZoneBy = new Map(
    zones.filter((z) => z.status === "open").map((z) => [z.neighbourhood_id, z.surveyor ?? ""]),
  );
  // Only what the assign box has to say something about; it counts anything left out as nothing yet.
  const statusById = Object.fromEntries(
    allStatus
      .filter((r) => r.partial > 0 || r.registered > 0 || openZoneBy.has(r.id))
      .map((r) => [
        r.id,
        { partial: r.partial, registered: r.registered, openZone: openZoneBy.get(r.id) ?? null },
      ]),
  );
  const waiting = status
    .filter((r) => r.partial > 0 || r.open_applications > 0)
    .sort((a, b) => b.partial + b.open_applications - (a.partial + a.open_applications));
  const notStarted = status.filter((r) => r.registered === 0);
  const allRows = tab === "not_started" ? notStarted : waiting;
  const pages = Math.max(1, Math.ceil(allRows.length / size));
  const page = Math.min(Math.max(Number(sp.page) || 1, 1), pages);
  const rows = allRows.slice((page - 1) * size, page * size);
  const counts: Record<Tab, number> = {
    zones: remapView ? shownRemaps.filter((z) => z.done < z.total).length : openZones.length,
    waiting: waiting.length,
    not_started: notStarted.length,
  };
  const name = (o: { name_so: string; name_en: string }) => (lang === "so" ? o.name_so : o.name_en);
  const href = (k: Tab) =>
    `/parcels/yet-to-register?${new URLSearchParams({ tab: k, ...(district ? { district } : {}), ...(remapView ? { job: "remap" } : {}) })}`;
  const n = (v: number) => format.number(v);

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <StageCards
        label={t("title")}
        cards={TABS.filter((k) => k !== "zones" || seesZones).map((k) => ({
          key: k,
          href: href(k),
          active: tab === k,
          label: t(`tab_${k}`),
          count: n(counts[k]),
          line: t(`body_${k}`),
          tone:
            k === "zones"
              ? ("primary" as const)
              : k === "waiting"
                ? ("pending" as const)
                : ("muted" as const),
        }))}
      />
      {canAssign && places && (
        <Card className="mb-5" id="assign">
          <CardHeader>
            <CardTitle className="text-base">{t("assign.title")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ZoneAssigner
              key={sp.assign ?? ""}
              initialJob={sp.job === "remap" ? "remap" : "zone"}
              initialArea={remapArea}
              districts={districts}
              sections={places.sections}
              sectors={places.sectors}
              neighbourhoods={places.neighbourhoods}
              status={statusById}
              initialNeighbourhood={
                sp.assign && /^[0-9a-f-]{36}$/i.test(sp.assign) ? sp.assign : null
              }
            />
          </CardContent>
        </Card>
      )}
      <Card className="overflow-hidden">
        {districts.length > 1 && (
          <AutoSubmitForm className="flex flex-wrap items-center gap-3 border-b p-3">
            <input type="hidden" name="tab" value={tab} />
            {remapView && <input type="hidden" name="job" value="remap" />}
            <NativeSelect
              name="district"
              defaultValue={district}
              className="w-auto min-w-44"
              aria-label={t("district")}
            >
              <option value="">{t("allDistricts")}</option>
              {districts.map((d) => (
                <option key={d.id} value={d.id}>
                  {name(d)}
                </option>
              ))}
            </NativeSelect>
            <RowsSelect bar />
          </AutoSubmitForm>
        )}
        {tab === "zones" && remapView && (
          <div role="tablist" className="flex gap-5 border-b px-3 pt-2 text-sm">
            {(["unmapped", "given"] as const).map((l) => (
              <Link
                key={l}
                role="tab"
                aria-selected={remapList === l}
                scroll={false}
                href={`/parcels/yet-to-register?${new URLSearchParams({ tab: "zones", job: "remap", ...(district ? { district } : {}), ...(remapArea ? { level: remapArea.level, area: remapArea.id } : {}), ...(l === "given" ? { list: "given" } : {}) })}`}
                className={tabClass(remapList === l)}
              >
                {l === "unmapped" ? t("unmapped.tab") : t("unmapped.tabGiven", { count: n(shownRemaps.filter((z) => z.done < z.total).length) })}
              </Link>
            ))}
          </div>
        )}
        {tab === "zones" && !(remapView && remapList === "unmapped") && (
          <div className="border-b px-3 py-2 text-end text-xs">
            <Link
              href={`/parcels/yet-to-register?${new URLSearchParams({ tab: "zones", ...(district ? { district } : {}), ...(sp.closed === "1" ? {} : { closed: "1" }), ...(remapView ? { job: "remap" } : {}) })}`}
              className="text-primary underline"
            >
              {sp.closed === "1" ? t(remapView ? "remapZones.hideDone" : "zones.hideClosed") : t(remapView ? "remapZones.showDone" : "zones.showClosed")}
            </Link>
          </div>
        )}
        {tab === "zones" ? (
          // The table follows the assign box's choice: Survey zone shows the new-land zones, Remapping the remapping given out.
          remapView && remapList === "unmapped" && unmapped ? (
            <>
              <UnmappedLandTable
                rows={unmapped.rows}
                me={viewer.user.id}
              />
              {unmapped.counts && (
                <NumberPager
                  page={unmappedPage}
                  pages={Math.max(1, Math.ceil(unmapped.counts.all / size))}
                  total={unmapped.counts.all}
                  size={size}
                  href={(p) =>
                    `/parcels/yet-to-register?${new URLSearchParams({ tab: "zones", job: "remap", ...(district ? { district } : {}), ...(remapArea ? { level: remapArea.level, area: remapArea.id } : {}), upage: String(p) })}`
                  }
                />
              )}
            </>
          ) : remapView ? (
            <RemapZoneTable
              rows={shownRemaps}
              me={viewer.user.id}
              canRemapAny={viewer.can("applications.capture_location") && viewer.can("parcels.update")}
              canRemapOwn={viewer.can("applications.capture_location")}
              back={`/parcels/yet-to-register?${new URLSearchParams({ tab: "zones", job: "remap", ...(district ? { district } : {}) })}`}
            />
          ) : (
            <ZoneTable rows={shownZones} me={viewer.user.id} manage={{ change: canAssign && viewer.can("surveys.approve"), cancel: viewer.can("surveys.approve") }} />
          )
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<MapPinOff />}
            title={t(`empty_${tab}`)}
            description={t(`emptyBody_${tab}`)}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("neighbourhood")}</TableHead>
                <TableHead>{t("district")}</TableHead>
                <TableHead className="text-end">{t("partial")}</TableHead>
                <TableHead className="hidden text-end md:table-cell">{t("applications")}</TableHead>
                <TableHead className="text-end">{t("registered")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("boundary")}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody paged={false}>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-sm">
                    {name(r)}
                    <Mono className="text-muted-foreground ms-2 text-xs">{r.code}</Mono>
                  </TableCell>
                  <TableCell className="text-sm">
                    {lang === "so" ? r.district_so : r.district_en}
                  </TableCell>
                  <TableCell
                    className={`text-end text-sm tabular-nums ${r.partial > 0 ? "font-medium" : "text-muted-foreground"}`}
                  >
                    {n(r.partial)}
                  </TableCell>
                  <TableCell className="hidden text-end text-sm tabular-nums md:table-cell">
                    {n(r.open_applications)}
                  </TableCell>
                  <TableCell className="text-end text-sm tabular-nums">{n(r.registered)}</TableCell>
                  <TableCell className="hidden text-sm md:table-cell">
                    {r.has_boundary ? (
                      t("yes")
                    ) : (
                      <span className="text-status-pending">{t("no")}</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-end text-sm">
                    <span className="inline-flex gap-3">
                      {canAssign && !openZoneBy.has(r.id) && (
                        <Link
                          href={`/parcels/yet-to-register?${new URLSearchParams({ tab, ...(district ? { district } : {}), ...(page > 1 ? { page: String(page) } : {}), assign: r.id })}#assign`}
                          className="text-primary underline"
                        >
                          {t("assignZone")}
                        </Link>
                      )}
                      {canAssign && r.registered > 0 && (
                        <Link
                          href={`/parcels/yet-to-register?${new URLSearchParams({ tab, ...(district ? { district } : {}), ...(page > 1 ? { page: String(page) } : {}), assign: r.id, job: "remap" })}#assign`}
                          className="text-primary underline"
                        >
                          {t("assignRemap")}
                        </Link>
                      )}
                      {r.partial + r.registered > 0 && (
                        <Link
                          href={`/parcels?${new URLSearchParams({ stage: r.partial > 0 ? "draft" : "registered", nbhd: r.id })}`}
                          className="text-primary underline"
                        >
                          {t("showLand")}
                        </Link>
                      )}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {tab !== "zones" && allRows.length > 0 && (
          <NumberPager
            page={page}
            pages={pages}
            total={allRows.length}
            size={size}
            href={(p) =>
              `/parcels/yet-to-register?${new URLSearchParams({ tab, ...(district ? { district } : {}), page: String(p) })}`
            }
          />
        )}
      </Card>
    </>
  );
}
